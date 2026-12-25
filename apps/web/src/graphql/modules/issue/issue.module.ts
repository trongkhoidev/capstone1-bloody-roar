import { sourceReleased } from "@bloody-roar/shared/source-security";
// apps/web/src/graphql/modules/issue/issue.module.ts
// Issue / Bounty module — Homepage backend (B-1 · B-2 · B-3)
// - issues(query): filter + sort + cursor pagination
// - issue(id): detail (client + token + applicationCount)
// - createIssue(input): post a new bounty (auth required)

import { randomUUID } from "node:crypto";
import { DAY_MS } from "@bloody-roar/shared/constants";
import { executableCases } from "@bloody-roar/shared/test-runner";
import { guardMessage } from "../../../ai/guard/service";
import {
  builder,
  parseTokenAmountInput,
  tokenAmount,
  TokenAmountRef,
  type TokenAmountValue,
} from "../../builder";
import { formatTokenAmount } from "@bloody-roar/shared/money";
import { ESCROW_CONSTANTS } from "@bloody-roar/shared/escrow";
import { requireAuth } from "../../context";
import { gqlError, parseOrThrow } from "../../errors";
import type { Prisma } from "@bloody-roar/database";
import { IssueCategory, IssueStatus, UserRole, ApplicationStatus } from "@bloody-roar/database";
import { createNotificationSafely } from "../../../lib/services/notifications";
import { detectSimilarIssuesInBackground, suggestSimilarIssues, type SimilarIssue } from "../../../lib/services/similar-issues";
import { rateLimit } from "../../../lib/rate-limit";
import { UserRef } from "../user/user.module";
import { AttachmentRef } from "../chat/chat.module";
import { z } from "zod";
import { notifyIssueAccessChanged } from "../../../socket/handlers";
import {
  ISSUE_CATEGORIES,
  ISSUE_STATUSES,
  ISSUE_SORT_BY,
  ISSUE_DIFFICULTY,
  BOUNTY_MIN_AMOUNT,
  BOUNTY_MAX_AMOUNT,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  ACTIVE_CHAIN_ID,
} from "@bloody-roar/shared";

// Ngân sách lưu ở numeric(20,6), nên input chỉ nhận tối đa 6 chữ số thập phân để không bị làm tròn
const BOUNTY_TEXT = /^\d+(\.\d{1,6})?$/;

function issueBountyRaw(issue: { bountyAmount: { toFixed(): string }; token: { decimals: number } }) {
  return parseTokenAmountInput(issue.bountyAmount.toFixed(), issue.token);
}

function assertBountyRange(raw: bigint, token: { decimals: number }) {
  const min = parseTokenAmountInput(String(BOUNTY_MIN_AMOUNT), token);
  const max = parseTokenAmountInput(String(BOUNTY_MAX_AMOUNT), token);
  if (raw < min || raw > max) throw gqlError("Budget is outside the allowed range", "BAD_USER_INPUT");
}

// ---------------------------------------------------------------------------
// GraphQL enums (map từ Prisma enum / shared constants)
// ---------------------------------------------------------------------------

const IssueCategoryEnum = builder.enumType(IssueCategory, {
  name: "IssueCategory",
});

const IssueStatusEnum = builder.enumType(IssueStatus, {
  name: "IssueStatus",
});

const IssueSortByEnum = builder.enumType("IssueSortBy", {
  values: ISSUE_SORT_BY,
});

const SortOrderEnum = builder.enumType("SortOrder", {
  values: ["ASC", "DESC"] as const,
});

// ---------------------------------------------------------------------------
// Token object — bounty currency
// ---------------------------------------------------------------------------

const TokenRef = builder.prismaObject("Token", {
  description: "Whitelisted ERC-20 token used for bounties",
  fields: (t) => ({
    id: t.exposeID("id"),
    symbol: t.exposeString("symbol"),
    name: t.exposeString("name"),
    address: t.exposeString("address"),
    decimals: t.exposeInt("decimals"),
    chainId: t.exposeInt("chainId"),
    isActive: t.exposeBoolean("isActive"),
    isNative: t.exposeBoolean("isNative"),
    logoUrl: t.exposeString("logoUrl", { nullable: true }),
  }),
});

// ---------------------------------------------------------------------------
// Issue object
// ---------------------------------------------------------------------------

/** Include dùng chung cho mọi query Issue (relations + count) */
export const ISSUE_INCLUDE = {
  token: true,
  client: true,
  developer: true,
  attachments: { where: { purpose: "ISSUE_IMAGE", status: "ATTACHED", fileMime: { startsWith: "image/" } } },
  _count: { select: { applications: { where: { status: { not: "WITHDRAWN" } } }, comments: true } },
} satisfies Prisma.IssueInclude;

/** Shape của 1 dòng Issue sau khi include relations */
type IssueNode = Prisma.IssueGetPayload<{ include: typeof ISSUE_INCLUDE }>;

export const IssueRef = builder.prismaObject("Issue", {
  description: "Bounty task posted by a client",
  include: ISSUE_INCLUDE,
  fields: (t) => ({
    id: t.exposeID("id"),
    title: t.exposeString("title"),
    description: t.exposeString("description"),
    category: t.expose("category", { type: IssueCategoryEnum }),
    status: t.expose("status", { type: IssueStatusEnum }),
    bountyAmount: t.field({
      type: TokenAmountRef,
      description: "Budget in token units: raw, decimals, symbol, formatted",
      resolve: (issue) => tokenAmount(issueBountyRaw(issue), issue.token),
    }),
    bountyAmountRaw: t.string({
      description: "Budget in the token's smallest unit (integer string)",
      resolve: (issue) => issueBountyRaw(issue).toString(),
    }),
    noExecutableTests: t.boolean({
      description: "True when this bounty has no approved executable checks",
      nullable: false,
      resolve: async (issue, _args, ctx) => (await executableCases(ctx.db, issue.id, true)).length === 0,
    }),
    requiredSkills: t.exposeStringList("requiredSkills"),
    difficulty: t.exposeString("difficulty", { nullable: true }),
    timeEstimate: t.exposeString("timeEstimate", { nullable: true }),
    viewCount: t.exposeInt("viewCount"),
    clientId: t.exposeString("clientId"),
    developerId: t.exposeString("developerId", { nullable: true }),
    cursor: t.string({ resolve: (issue) => encodeCursor(issue.id) }),
    githubRepo: t.exposeString("githubRepo", { nullable: true }),
    termsVersion: t.exposeInt("termsVersion"),
    deliveryDeadline: t.string({
      nullable: true,
      description: "ISO 8601",
      resolve: (issue) => issue.deliveryDeadline?.toISOString() ?? null,
    }),
    expiresAt: t.string({
      nullable: true,
      description: "ISO 8601",
      resolve: (issue) => issue.expiresAt?.toISOString() ?? null,
    }),
    createdAt: t.string({
      description: "ISO 8601",
      resolve: (issue) => issue.createdAt.toISOString(),
    }),
    updatedAt: t.string({
      description: "ISO 8601",
      resolve: (issue) => issue.updatedAt.toISOString(),
    }),
    // Relations (luôn include sẵn — include khai báo ở type level)
    token: t.field({
      type: TokenRef,
      description: "Bounty currency",
      resolve: (issue) => issue.token,
    }),
    client: t.field({
      type: UserRef,
      description: "Task owner",
      resolve: (issue) => issue.client,
    }),
    developer: t.field({
      type: UserRef,
      nullable: true,
      description: "Assigned developer",
      resolve: (issue) => issue.developer,
    }),
    applicationCount: t.int({
      description: "Number of active (non-withdrawn) applications",
      resolve: (issue) => issue._count.applications,
    }),
    commentCount: t.int({
      description: "Number of comments on the bounty",
      resolve: (issue) => issue._count.comments,
    }),
    attachments: t.field({
      type: [AttachmentRef],
      description: "Public image attachments used as bounty previews",
      resolve: (issue) => issue.attachments,
    }),
  }),
});

// ---------------------------------------------------------------------------
// Cursor pagination helpers + Connection types
// ---------------------------------------------------------------------------

export function encodeCursor(id: string): string {
  return Buffer.from(id, "utf8").toString("base64");
}

export function decodeCursor(cursor: string): string {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cursor)) {
    throw gqlError("Invalid cursor", "INVALID_CURSOR");
  }
  const id = Buffer.from(cursor, "base64").toString("utf8");
  if (
    !id ||
    Buffer.from(id, "utf8").toString("base64").replace(/=+$/, "") !== cursor.replace(/=+$/, "")
  ) {
    throw gqlError("Invalid cursor", "INVALID_CURSOR");
  }
  return id;
}

type IssueEdgeShape = { node: IssueNode; cursor: string };

type PageInfoShape = {
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  startCursor: string | null;
  endCursor: string | null;
};

type IssuePageShape = {
  edges: IssueEdgeShape[];
  pageInfo: PageInfoShape;
};

type IssueConnectionShape = {
  page: () => Promise<IssuePageShape>;
  count: () => Promise<number>;
};

const IssueEdgeRef = builder.objectRef<IssueEdgeShape>("IssueEdge").implement({
  description: "Edge trong connection issues",
  fields: (t) => ({
    node: t.field({ type: IssueRef, resolve: (edge) => edge.node }),
    cursor: t.exposeString("cursor"),
  }),
});

const PageInfoRef = builder.objectRef<PageInfoShape>("PageInfo").implement({
  description: "Pagination metadata",
  fields: (t) => ({
    hasNextPage: t.exposeBoolean("hasNextPage"),
    hasPreviousPage: t.exposeBoolean("hasPreviousPage"),
    startCursor: t.exposeString("startCursor", { nullable: true }),
    endCursor: t.exposeString("endCursor", { nullable: true }),
  }),
});

const IssueConnectionRef = builder.objectRef<IssueConnectionShape>("IssueConnection").implement({
  description: "Issues connection with cursor pagination",
  fields: (t) => ({
    edges: t.field({
      type: [IssueEdgeRef],
      resolve: async (conn) => (await conn.page()).edges,
    }),
    pageInfo: t.field({
      type: PageInfoRef,
      resolve: async (conn) => (await conn.page()).pageInfo,
    }),
    totalCount: t.int({ resolve: (conn) => conn.count() }),
  }),
});

type MarketplaceStats = {
  openBounties: number;
  bountyPool: TokenAmountValue[];
  activeHunters: number;
};

const MarketplaceStatsRef = builder.objectRef<MarketplaceStats>("MarketplaceStats").implement({
  fields: (t) => ({
    openBounties: t.exposeInt("openBounties"),
    bountyPool: t.field({
      type: [TokenAmountRef],
      resolve: (stats) => stats.bountyPool,
    }),
    activeHunters: t.exposeInt("activeHunters"),
  }),
});

builder.queryField("marketplaceStats", (t) =>
  t.field({
    type: MarketplaceStatsRef,
    resolve: async (_root, _args, ctx) => {
      const where = { status: IssueStatus.OPEN, isDraft: false, hiddenAt: null };
      const [openBounties, bountyByToken, hunters] = await Promise.all([
        ctx.db.issue.count({ where }),
        ctx.db.issue.groupBy({
          by: ["tokenId"],
          where,
          _sum: { bountyAmount: true },
        }),
        ctx.db.application.findMany({
          where: { issue: { status: IssueStatus.OPEN, isDraft: false, hiddenAt: null } },
          distinct: ["developerId"],
          select: { developerId: true },
        }),
      ]);
      const tokens = await ctx.db.token.findMany({
        where: { id: { in: bountyByToken.map((row) => row.tokenId) } },
        select: { id: true, symbol: true, decimals: true },
      });
      const tokenById = new Map(tokens.map((token) => [token.id, token]));
      return {
        openBounties,
        bountyPool: bountyByToken.flatMap((row) => {
          const token = tokenById.get(row.tokenId);
          return token && row._sum.bountyAmount
            ? [tokenAmount(parseTokenAmountInput(row._sum.bountyAmount.toFixed(), token), token)]
            : [];
        }),
        activeHunters: hunters.length,
      };
    },
  }),
);

// ---------------------------------------------------------------------------
// Zod validation
// ---------------------------------------------------------------------------

const IssuesQuerySchema = z.object({
  first: z.number().int().min(1).max(MAX_PAGE_SIZE).nullish(),
  // Chuỗi rỗng = bỏ qua filter (FE xoá ô search không bị lỗi validate)
  after: z.string().max(256).nullish(),
  category: z.enum(ISSUE_CATEGORIES).nullish(),
  status: z.enum(ISSUE_STATUSES).nullish(),
  bountyMin: z.string().regex(BOUNTY_TEXT).nullish(),
  bountyMax: z.string().regex(BOUNTY_TEXT).nullish(),
  skill: z.string().max(40).nullish(),
  search: z.string().max(100).nullish(),
  sortBy: z.enum(ISSUE_SORT_BY).nullish(),
  sortOrder: z.enum(["ASC", "DESC"]).nullish(),
});

const CreateIssueSchema = z.object({
  title: z.string().min(10).max(120),
  description: z.string().min(30).max(5000),
  category: z.enum(ISSUE_CATEGORIES),
  bountyAmount: z.string().regex(BOUNTY_TEXT, "Budget must be a number with at most 6 decimal places"),
  tokenId: z.string().min(1),
  deliveryDeadline: z
    .string()
    .datetime()
    .refine(
      (s) => {
        const deadline = new Date(s).getTime();
        return (
          deadline > Date.now() && deadline <= Date.now() + ESCROW_CONSTANTS.MAX_DELIVERY_DAYS * DAY_MS
        );
      },
      { message: "The delivery deadline must be in the future and within 180 days" },
    )
    .nullish(),
  requiredSkills: z.array(z.string().min(1).max(40)).max(10).nullish(),
  difficulty: z.enum(ISSUE_DIFFICULTY).nullish(),
  timeEstimate: z.string().max(50).nullish(),
  expiresAt: z
    .string()
    .datetime()
    .refine((s) => new Date(s).getTime() > Date.now(), {
      message: "expiresAt must be in the future",
    })
    .nullish(),
  isDraft: z.boolean().nullish(),
  githubRepo: z
    .string()
    .url()
    .max(200)
    .refine((value) => {
      const repositoryUrl = new URL(value);
      return repositoryUrl.protocol === "https:" && repositoryUrl.hostname === "github.com";
    }, "Repository URL must be an HTTPS GitHub URL")
    .nullish(),
});

// ---------------------------------------------------------------------------
// B-1 — issues: list + filter + sort + cursor pagination
// ---------------------------------------------------------------------------

builder.queryField("issues", (t) =>
  t.field({
    description:
      "Bounty list: filter (category/status/bounty/skill/search) + sort + cursor pagination",
    type: IssueConnectionRef,
    args: {
      first: t.arg.int({ required: false }),
      after: t.arg.string({ required: false }),
      category: t.arg({ type: IssueCategoryEnum, required: false }),
      status: t.arg({ type: IssueStatusEnum, required: false }),
      bountyMin: t.arg.string({ required: false }),
      bountyMax: t.arg.string({ required: false }),
      skill: t.arg.string({ required: false }),
      search: t.arg.string({ required: false }),
      sortBy: t.arg({ type: IssueSortByEnum, required: false }),
      sortOrder: t.arg({ type: SortOrderEnum, required: false }),
    },
    resolve: async (_root, args, ctx) => {
      const q = parseOrThrow(IssuesQuerySchema, args);

      // Prisma's scalar-list `has` does not support case-insensitive matching.
      const skillIds = q.skill ? await ctx.db.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM issues WHERE EXISTS (
          SELECT 1 FROM unnest("requiredSkills") AS skill WHERE lower(skill) = lower(${q.skill})
        )
      ` : null;

      // Smart keyword search: every word must appear in the title, description, repo or a skill, in any order.
      const words = (q.search ?? "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5);
      const wordClauses: Prisma.IssueWhereInput[] = await Promise.all(words.map(async (word) => {
        const hits = await ctx.db.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM issues WHERE EXISTS (
            SELECT 1 FROM unnest("requiredSkills") AS skill WHERE strpos(lower(skill), ${word}) > 0
          )
        `;
        return { OR: [
          { title: { contains: word, mode: "insensitive" } },
          { description: { contains: word, mode: "insensitive" } },
          { githubRepo: { contains: word, mode: "insensitive" } },
          { id: { in: hits.map((row) => row.id) } },
        ] };
      }));

      // Build where clause (homepage chỉ hiển thị task đã publish)
      const where: Prisma.IssueWhereInput = {
        isDraft: false,
        hiddenAt: null,
        ...(q.category ? { category: q.category } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.bountyMin != null || q.bountyMax != null
          ? {
              bountyAmount: {
                ...(q.bountyMin != null ? { gte: q.bountyMin } : {}),
                ...(q.bountyMax != null ? { lte: q.bountyMax } : {}),
              },
            }
          : {}),
        ...(skillIds ? { id: { in: skillIds.map((row) => row.id) } } : {}),
        ...(wordClauses.length ? { AND: wordClauses } : {}),
      };

      // Sort (luôn kèm id tiebreaker để cursor phân trang ổn định)
      const direction: Prisma.SortOrder = (q.sortOrder ?? "DESC") === "ASC" ? "asc" : "desc";
      const sortBy = q.sortBy ?? "CREATED_AT";
      const orderBy: Prisma.IssueOrderByWithRelationInput[] =
        sortBy === "BOUNTY_AMOUNT"
          ? [{ bountyAmount: direction }, { id: "asc" }]
          : sortBy === "VIEW_COUNT"
            ? [{ viewCount: direction }, { id: "asc" }]
            : sortBy === "DEADLINE"
              ? [
                  { expiresAt: { sort: direction, nulls: "last" } },
                  { createdAt: "desc" },
                  { id: "asc" },
                ]
              : [{ createdAt: direction }, { id: "asc" }];

      // Fetch take + 1 để tính hasNextPage
      const take = q.first ?? DEFAULT_PAGE_SIZE;
      const cursorId = q.after ? decodeCursor(q.after) : null;
      if (cursorId) {
        const cursorIssue = await ctx.db.issue.findFirst({
          where: { AND: [where, { id: cursorId }] },
          select: { id: true },
        });
        if (!cursorIssue)
          throw gqlError("Cursor does not belong to the current bounty list", "INVALID_CURSOR");
      }
      const fetchPage = async () => {
        const rows = await ctx.db.issue.findMany({
          where,
          orderBy,
          take: take + 1,
          ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
          include: ISSUE_INCLUDE,
        });
        const hasNextPage = rows.length > take;
        const issues = hasNextPage ? rows.slice(0, take) : rows;
        const firstIssue = issues[0];
        const lastIssue = issues.at(-1);
        return {
          edges: issues.map((issue) => ({ node: issue, cursor: encodeCursor(issue.id) })),
          pageInfo: {
            hasNextPage,
            hasPreviousPage: Boolean(q.after),
            startCursor: firstIssue ? encodeCursor(firstIssue.id) : null,
            endCursor: lastIssue ? encodeCursor(lastIssue.id) : null,
          },
        };
      };

      let page: Promise<IssuePageShape> | undefined;
      let count: Promise<number> | undefined;
      return {
        page: () => page ??= fetchPage(),
        count: () => count ??= ctx.db.issue.count({ where }),
      };
    },
  }),
);

const SimilarIssueRef = builder.objectRef<SimilarIssue>("SimilarIssue").implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    title: t.exposeString("title"),
    status: t.exposeString("status"),
    mine: t.exposeBoolean("mine"),
    verdict: t.exposeString("verdict", { description: "DUPLICATE, RELATED or SIMILAR_WORDING" }),
  }),
});

builder.queryField("similarIssues", (t) =>
  t.field({
    description: "Public bounties that look like the one being written; advisory only",
    type: [SimilarIssueRef],
    args: { title: t.arg.string({ required: true }), description: t.arg.string({ required: true }), githubRepo: t.arg.string() },
    resolve: (_root, args, ctx) => {
      const user = requireAuth(ctx);
      const draft = parseOrThrow(z.object({ title: z.string().trim().min(10).max(120), description: z.string().trim().min(30).max(5000), githubRepo: z.string().max(300).nullish() }), args);
      if (!rateLimit(`similar-search:${user.id}`, { limit: 60, windowMs: 3_600_000 }).ok) throw gqlError("Too many similarity checks. Try again later.", "RATE_LIMITED");
      return suggestSimilarIssues(ctx.db, draft, user);
    },
  }),
);

// Active bounty tokens for create-task forms.
builder.queryField("tokens", (t) =>
  t.prismaField({
    type: [TokenRef],
    resolve: (query, _root, _args, ctx) =>
      ctx.db.token.findMany({
        ...query,
        where: { isActive: true, chainId: ACTIVE_CHAIN_ID },
        orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }],
      }),
  }),
);

// Personal work queue includes drafts and assigned issues; never expose another
// user's private drafts through the public marketplace query.
builder.queryField("myIssues", (t) =>
  t.prismaField({
    type: [IssueRef],
    args: { first: t.arg.int(), after: t.arg.string() },
    resolve: async (query, _root, args, ctx) => {
      const user = requireAuth(ctx);
      const page = parseOrThrow(z.object({ first: z.number().int().min(1).max(MAX_PAGE_SIZE).nullish(), after: z.string().max(256).nullish() }), args);
      const where: Prisma.IssueWhereInput = { OR: [{ clientId: user.id }, { developerId: user.id }] };
      const cursor = page.after ? decodeCursor(page.after) : null;
      if (cursor && !await ctx.db.issue.findFirst({ where: { ...where, id: cursor }, select: { id: true } }))
        throw gqlError("Cursor does not belong to this bounty list", "INVALID_CURSOR");
      return ctx.db.issue.findMany({ ...query, where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: page.first ?? DEFAULT_PAGE_SIZE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}), include: ISSUE_INCLUDE });
    },
  }),
);

// ---------------------------------------------------------------------------
// B-2 — issue(id): chi tiết + client + token + applicationCount
// ---------------------------------------------------------------------------

builder.queryField("issue", (t) =>
  t.field({
    description: "One bounty by id",
    type: IssueRef,
    nullable: true,
    args: {
      id: t.arg.id({ required: true }),
    },
    resolve: async (_root, args, ctx) => {
      const issue = await ctx.db.issue.findUnique({
        where: { id: args.id },
        include: ISSUE_INCLUDE,
      });
      if (!issue) return null;

      // Draft chỉ hiển thị với chủ task
      if (issue.isDraft && ctx.user?.id !== issue.clientId) return null;

      // Issue bị ẩn chỉ hiển thị với client, developer và admin
      const viewer = ctx.user;
      const canSeeHidden = viewer && (viewer.role === "ADMIN" || viewer.id === issue.clientId || viewer.id === issue.developerId);
      if (issue.hiddenAt && !canSeeHidden) return null;

      return issue;
    },
  }),
);

builder.mutationField("recordIssueView", (t) => t.boolean({
  args: { issueId: t.arg.id({ required: true }) },
  resolve: async (_root, args, ctx) => {
    const user = requireAuth(ctx), issueId = String(args.issueId);
    const [result] = await ctx.db.$queryRaw<{ visible: boolean; counted: boolean }[]>`
      WITH eligible AS (
        SELECT id FROM issues
        WHERE id = ${issueId} AND (NOT "isDraft" OR "clientId" = ${user.id})
        FOR NO KEY UPDATE
      ), recorded AS (
        INSERT INTO issue_views (id, "issueId", "userId", "viewedAt")
        SELECT ${randomUUID()}, id, ${user.id}, now() AT TIME ZONE 'UTC' FROM eligible
        ON CONFLICT ("issueId", "userId") DO UPDATE SET "viewedAt" = EXCLUDED."viewedAt"
        WHERE issue_views."viewedAt" <= EXCLUDED."viewedAt" - interval '1 hour'
        RETURNING "issueId"
      ), counted AS (
        UPDATE issues SET "viewCount" = "viewCount" + 1, "updatedAt" = now() AT TIME ZONE 'UTC'
        FROM recorded WHERE issues.id = recorded."issueId"
        RETURNING issues.id
      )
      SELECT EXISTS (SELECT 1 FROM eligible) AS visible, EXISTS (SELECT 1 FROM counted) AS counted
    `;
    if (!result?.visible) throw gqlError("Bounty not found", "NOT_FOUND");
    return result.counted;
  },
}));

// ---------------------------------------------------------------------------
// B-3 — createIssue: đăng bounty mới (auth required)
// ---------------------------------------------------------------------------

builder.mutationField("createIssue", (t) =>
  t.fieldWithInput({
    description: "Post a new bounty (wallet sign-in required)",
    type: IssueRef,
    typeOptions: { name: "CreateIssueInput" },
    input: {
      title: t.input.string({ required: true }),
      description: t.input.string({ required: true }),
      category: t.input.field({ type: IssueCategoryEnum, required: true }),
      bountyAmount: t.input.string({ required: true }),
      tokenId: t.input.id({ required: true }),
      requiredSkills: t.input.stringList({ required: false }),
      difficulty: t.input.string({ required: false }),
      timeEstimate: t.input.string({ required: false }),
      expiresAt: t.input.string({ required: false }),
      deliveryDeadline: t.input.string({ required: false }),
      githubRepo: t.input.string({ required: false }),
      isDraft: t.input.boolean({ required: false, description: "Keep the bounty private until publishIssue (default false)" }),
    },
    resolve: async (_root, args, ctx) => {
      const user = requireAuth(ctx);
      if (user.role === UserRole.ADMIN)
        throw gqlError("Admins cannot post bounties", "ADMIN_NOT_ALLOWED");

      const input = parseOrThrow(CreateIssueSchema, args.input);

      // Token phải nằm trong whitelist
      const token = await ctx.db.token.findUnique({
        where: { id: input.tokenId },
      });
      if (!token || !token.isActive || token.chainId !== ACTIVE_CHAIN_ID) {
        throw gqlError(
          "Bounty token does not exist or is not supported on the current chain",
          "INVALID_TOKEN",
        );
      }

      const bountyRaw = parseTokenAmountInput(input.bountyAmount, token);
      assertBountyRange(bountyRaw, token);

      const description = (await guardMessage(input.description)).content;
      const created = await ctx.db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`issue-create:${user.id}`}))`;
        const recent = await tx.issue.count({ where: { clientId: user.id, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
        const limit = Number(process.env.ISSUE_DAILY_LIMIT ?? 5);
        if (recent >= limit) throw gqlError(`You can post up to ${limit} bounties a day. Try again tomorrow.`, "RATE_LIMITED");
        return tx.issue.create({
        data: {
          title: input.title,
          description,
          category: input.category,
          bountyAmount: formatTokenAmount(bountyRaw, token.decimals),
          tokenId: input.tokenId,
          requiredSkills: input.requiredSkills ?? [],
          ...(input.difficulty != null ? { difficulty: input.difficulty } : {}),
          ...(input.timeEstimate != null ? { timeEstimate: input.timeEstimate } : {}),
          ...(input.expiresAt ? { expiresAt: new Date(input.expiresAt) } : {}),
          ...(input.deliveryDeadline ? { deliveryDeadline: new Date(input.deliveryDeadline) } : {}),
          ...(input.githubRepo != null ? { githubRepo: input.githubRepo } : {}),
          clientId: user.id,
          status: IssueStatus.OPEN,
          isDraft: input.isDraft ?? false,
          publishedAt: input.isDraft ? null : new Date(),
        },
        include: ISSUE_INCLUDE,
      });
      });
      if (!created.isDraft) detectSimilarIssuesInBackground(ctx.db, created.id, user);
      return created;
    },
  }),
);

const PUBLISH_BLOCK_MESSAGES = {
  NOT_FOUND: "Bounty not found",
  ISSUE_NOT_DRAFT: "This bounty is already published",
  ISSUE_EXPIRED: "This bounty has expired. Change its expiry date before publishing",
  DELIVERY_DEADLINE_PASSED: "The delivery deadline has passed. Change it before publishing",
  SOURCE_SECURITY_PENDING: "Review and complete source security checks before publishing",
} as const;

export function publishBlockReason(
  issue: { clientId: string; isDraft: boolean; expiresAt: Date | null; deliveryDeadline: Date | null },
  userId: string | undefined,
  now: Date,
): keyof typeof PUBLISH_BLOCK_MESSAGES | null {
  if (issue.clientId !== userId) return "NOT_FOUND";
  if (!issue.isDraft) return "ISSUE_NOT_DRAFT";
  if (issue.expiresAt && issue.expiresAt <= now) return "ISSUE_EXPIRED";
  if (issue.deliveryDeadline && issue.deliveryDeadline <= now) return "DELIVERY_DEADLINE_PASSED";
  return null;
}

builder.mutationField("publishIssue", (t) =>
  t.field({
    description: "Owner publishes a draft bounty to the marketplace",
    type: IssueRef,
    args: { id: t.arg.id({ required: true }) },
    resolve: async (_root, args, ctx) => {
      const user = requireAuth(ctx);
      const id = String(args.id);
      await ctx.db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM issues WHERE id = ${id} FOR UPDATE`;
        const issue = await tx.issue.findUnique({ where: { id }, select: { clientId: true, isDraft: true, expiresAt: true, deliveryDeadline: true } });
        const reason = issue ? publishBlockReason(issue, user.id, new Date()) : "NOT_FOUND";
        if (reason) throw gqlError(PUBLISH_BLOCK_MESSAGES[reason], reason);
        const source = await tx.sourceSnapshot.findUnique({ where: { issueId: id } });
        if (source && !sourceReleased(source)) throw gqlError(PUBLISH_BLOCK_MESSAGES.SOURCE_SECURITY_PENDING, "SOURCE_SECURITY_PENDING");
        const published = await tx.issue.updateMany({ where: { id, clientId: user.id, isDraft: true }, data: { isDraft: false, publishedAt: new Date() } });
        if (published.count !== 1) throw gqlError(PUBLISH_BLOCK_MESSAGES.ISSUE_NOT_DRAFT, "ISSUE_NOT_DRAFT");
      });
      detectSimilarIssuesInBackground(ctx.db, id, user);
      return ctx.db.issue.findUniqueOrThrow({ where: { id }, include: ISSUE_INCLUDE });
    },
  }),
);

const UpdateIssueSchema = CreateIssueSchema.partial()
  .extend({
    title: z.string().min(10).max(120).optional(),
    description: z.string().min(30).max(5000).optional(),
    category: z.enum(ISSUE_CATEGORIES).optional(),
    tokenId: z.string().min(1).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Change at least one field");

const CLEARABLE_ISSUE_FIELDS = new Set(["timeEstimate", "expiresAt", "githubRepo"]);

builder.mutationField("updateIssue", (t) =>
  t.fieldWithInput({
    type: IssueRef,
    nullable: true,
    typeOptions: { name: "UpdateIssueInput" },
    input: {
      id: t.input.id({ required: true }),
      title: t.input.string({ required: false }),
      description: t.input.string({ required: false }),
      category: t.input.field({ type: IssueCategoryEnum, required: false }),
      bountyAmount: t.input.string({ required: false }),
      tokenId: t.input.id({ required: false }),
      requiredSkills: t.input.stringList({ required: false }),
      difficulty: t.input.string({ required: false }),
      timeEstimate: t.input.string({ required: false }),
      expiresAt: t.input.string({ required: false }),
      deliveryDeadline: t.input.string({ required: false }),
      githubRepo: t.input.string({ required: false }),
    },
    resolve: async (_root, args, ctx) => {
      const user = requireAuth(ctx);
      const current = await ctx.db.issue.findUnique({
        where: { id: String(args.input.id) },
        include: ISSUE_INCLUDE,
      });
      if (!current) return null;
      if (current.clientId !== user.id)
        throw gqlError("Only the bounty owner can edit it", "FORBIDDEN");
      if (current.status !== IssueStatus.OPEN)
        throw gqlError("A bounty that has been taken cannot be edited", "ISSUE_NOT_EDITABLE");

      const raw = Object.fromEntries(
        Object.entries(args.input).filter(([key, value]) => key !== "id" && (value !== null || CLEARABLE_ISSUE_FIELDS.has(key))),
      );
      const input = parseOrThrow(UpdateIssueSchema, raw);
      // Đổi token thì ngân sách được quy đổi theo token mới; không đổi thì dùng token hiện tại
      const token = input.tokenId
        ? await ctx.db.token.findFirst({
            where: {
              id: input.tokenId,
              isActive: true,
              chainId: ACTIVE_CHAIN_ID,
            },
          })
        : current.token;
      if (!token)
        throw gqlError("Bounty token does not exist or is not supported", "INVALID_TOKEN");

      const bountyRaw = parseTokenAmountInput(
        input.bountyAmount ?? current.bountyAmount.toFixed(),
        token,
      );
      if (input.bountyAmount !== undefined) assertBountyRange(bountyRaw, token);
      const deadline =
        input.deliveryDeadline != null ? new Date(input.deliveryDeadline) : current.deliveryDeadline;

      const description = input.description === undefined
        ? undefined
        : (await guardMessage(input.description, { issueId: current.id })).content;
      const categoryChanged = input.category !== undefined && input.category !== current.category;
      const material =
        bountyRaw !== issueBountyRaw(current) ||
        (input.tokenId !== undefined && input.tokenId !== current.tokenId) ||
        deadline?.getTime() !== current.deliveryDeadline?.getTime() ||
        (input.githubRepo !== undefined && input.githubRepo !== current.githubRepo) ||
        (input.title !== undefined && input.title !== current.title) ||
        (description !== undefined && description !== current.description) ||
        categoryChanged;

      const updateData: Prisma.IssueUncheckedUpdateManyInput = {};
      if (input.title !== undefined) updateData.title = input.title;
      if (description !== undefined) updateData.description = description;
      if (input.category !== undefined) updateData.category = input.category;
      if (input.bountyAmount !== undefined)
        updateData.bountyAmount = formatTokenAmount(bountyRaw, token.decimals);
      if (input.tokenId !== undefined) updateData.tokenId = input.tokenId;
      if (input.requiredSkills != null) updateData.requiredSkills = input.requiredSkills;
      if (input.difficulty !== undefined) updateData.difficulty = input.difficulty;
      if (input.timeEstimate !== undefined) updateData.timeEstimate = input.timeEstimate;
      if (input.expiresAt !== undefined) updateData.expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
      if (input.deliveryDeadline != null) updateData.deliveryDeadline = deadline;
      if (input.githubRepo !== undefined) updateData.githubRepo = input.githubRepo;
      if (material) updateData.termsVersion = { increment: 1 };

      const update = {
        where: { id: current.id, clientId: user.id, status: IssueStatus.OPEN, termsVersion: current.termsVersion, updatedAt: current.updatedAt },
        data: updateData,
      };
      const updated = categoryChanged
        ? await ctx.db.$transaction(async (tx) => {
            const result = await tx.issue.updateMany(update);
            if (result.count === 1) {
              await tx.testCase.updateMany({ where: { issueId: current.id }, data: { isApproved: false } });
            }
            return result;
          })
        : await ctx.db.issue.updateMany(update);
      if (updated.count !== 1) {
        const latest = await ctx.db.issue.findUnique({ where: { id: current.id }, select: { status: true } });
        if (latest?.status === IssueStatus.OPEN) throw gqlError("This bounty changed in another tab. Refresh and try again.", "CONFLICT");
        throw gqlError("This bounty was just taken and can no longer be edited", "ISSUE_NOT_EDITABLE");
      }
      return ctx.db.issue.findUniqueOrThrow({
        where: { id: current.id },
        include: ISSUE_INCLUDE,
      });
    },
  }),
);

builder.mutationField("cancelIssue", (t) =>
  t.field({
    type: IssueRef,
    nullable: true,
    args: { id: t.arg.id({ required: true }) },
    resolve: async (_root, args, ctx) => {
      const user = requireAuth(ctx);
      const result = await ctx.db.$transaction(async (tx) => {
        const issue = await tx.issue.findUnique({ where: { id: String(args.id) } });
        if (!issue) return null;
        if (issue.clientId !== user.id) throw gqlError("Only the bounty owner can cancel it", "FORBIDDEN");
        if (issue.status !== IssueStatus.OPEN) {
          throw gqlError("Only open bounties can be cancelled. A funded bounty must end through the escrow.", "ISSUE_NOT_CANCELLABLE");
        }

        await tx.issue.update({
          where: { id: issue.id },
          data: { status: IssueStatus.CANCELLED },
        });

        const pendingApps = await tx.application.findMany({
          where: { issueId: issue.id, status: ApplicationStatus.PENDING },
          select: { developerId: true },
        });
        await tx.application.updateMany({
          where: { issueId: issue.id, status: ApplicationStatus.PENDING },
          data: { status: ApplicationStatus.REJECTED },
        });

        return {
          issue,
          pendingApplicantIds: pendingApps.map((a) => a.developerId),
        };
      });

      if (!result) return null;
      notifyIssueAccessChanged(result.issue.id);

      await Promise.all(
        result.pendingApplicantIds.map((devId) =>
          createNotificationSafely(ctx.db, {
            userId: devId,
            type: "APPLICATION_REJECTED",
            title: "Bounty cancelled",
            body: `The client cancelled “${result.issue.title}”.`,
            actorId: user.id,
            link: `/issues/${result.issue.id}`,
            data: { issueId: result.issue.id },
          }),
        ),
      );

      return ctx.db.issue.findUnique({ where: { id: result.issue.id }, include: ISSUE_INCLUDE });
    },
  }),
);

builder.mutationField("attachIssueFile", (t) => t.field({
  type: AttachmentRef,
  args: { issueId: t.arg.id({ required: true }), attachmentId: t.arg.id({ required: true }) },
  resolve: async (_root, args, ctx) => {
    const user = requireAuth(ctx), issueId = String(args.issueId), attachmentId = String(args.attachmentId);
    return ctx.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM issues WHERE id = ${issueId} FOR UPDATE`;
      const issue = await tx.issue.findUnique({ where: { id: issueId }, select: { clientId: true, status: true } });
      if (!issue) throw gqlError("Bounty not found", "NOT_FOUND");
      if (issue.clientId !== user.id) throw gqlError("Only the bounty owner can attach images", "FORBIDDEN");
      if (issue.status !== IssueStatus.OPEN) throw gqlError("This bounty can no longer be edited", "ISSUE_NOT_EDITABLE");
      const attachment = await tx.attachment.findUnique({ where: { id: attachmentId } });
      if (!attachment || attachment.uploaderId !== user.id || attachment.purpose !== "ISSUE_IMAGE" || attachment.status !== "ATTACHED" ||
          !attachment.fileMime.toLowerCase().startsWith("image/") || attachment.messageId || (attachment.issueId && attachment.issueId !== issueId))
        throw gqlError("Invalid attachment", "INVALID_ATTACHMENT");
      if (attachment.issueId === issueId) return attachment;
      if ((await tx.attachment.count({ where: { issueId, purpose: "ISSUE_IMAGE", status: "ATTACHED" } })) >= 4)
        throw gqlError("At most 4 images per bounty", "TOO_MANY_ATTACHMENTS");
      const moved = await tx.attachment.updateMany({ where: { id: attachmentId, uploaderId: user.id, purpose: "ISSUE_IMAGE", status: "ATTACHED", issueId: null, messageId: null }, data: { issueId } });
      if (!moved.count) throw gqlError("This file was just attached elsewhere", "INVALID_ATTACHMENT");
      return tx.attachment.findUniqueOrThrow({ where: { id: attachmentId } });
    });
  },
}));

builder.mutationField("detachIssueImage", (t) => t.boolean({
  description: "Remove an image from a draft bounty",
  args: { issueId: t.arg.id({ required: true }), attachmentId: t.arg.id({ required: true }) },
  resolve: async (_root, args, ctx) => {
    const user = requireAuth(ctx), issueId = String(args.issueId);
    const issue = await ctx.db.issue.findUnique({ where: { id: issueId }, select: { clientId: true, isDraft: true } });
    if (!issue) throw gqlError("Bounty not found", "NOT_FOUND");
    if (issue.clientId !== user.id) throw gqlError("Only the bounty owner can remove images", "FORBIDDEN");
    if (!issue.isDraft) throw gqlError("Images can only be removed before publishing", "ISSUE_NOT_EDITABLE");
    const removed = await ctx.db.attachment.updateMany({ where: { id: String(args.attachmentId), issueId, purpose: "ISSUE_IMAGE", status: "ATTACHED" }, data: { status: "REJECTED" } });
    return removed.count > 0;
  },
}));
