import { type Prisma, SubmissionStatus } from "@bloody-roar/database";
import { submissionPatch } from "@bloody-roar/shared/test-runner";
import { builder } from "../../builder";
import { requireAuth, type GraphQLContext } from "../../context";
import { gqlError } from "../../errors";
import { ISSUE_INCLUDE, IssueRef } from "../issue/issue.module";
import { UserRef } from "../user/user.module";

const SubmissionStatusEnum = builder.enumType(SubmissionStatus, {
  name: "SubmissionStatus",
});
export const SUBMISSION_INCLUDE = {
  developer: true,
  issue: { include: ISSUE_INCLUDE },
} satisfies Prisma.SubmissionInclude;

type DeliveryFile = { name: string; size: number; sha256: string; url: string };
const DeliveryFileRef = builder.objectRef<DeliveryFile>("DeliveryFile").implement({ fields: (t) => ({
  name: t.exposeString("name"), size: t.exposeInt("size"), sha256: t.exposeString("sha256"), url: t.exposeString("url"),
}) });

export const SubmissionRef = builder.prismaObject("Submission", {
  include: SUBMISSION_INCLUDE,
  fields: (t) => ({
    id: t.exposeID("id"),
    issueId: t.exposeString("issueId"),
    developerId: t.exposeString("developerId"),
    description: t.exposeString("description", { nullable: true }),
    pullRequestUrl: t.exposeString("pullRequestUrl", { nullable: true }),
    prNumber: t.exposeInt("prNumber", { nullable: true }),
    prState: t.exposeString("prState", { nullable: true }),
    status: t.expose("status", { type: SubmissionStatusEnum }),
    onChain: t.boolean({ resolve: s => s.onChainEventId !== null }),
    deliveryHash: t.exposeString("deliveryHash", { nullable: true }),
    patchUrl: t.string({
      nullable: true,
      resolve: async (submission, _, ctx) => {
        if (ctx.user?.id !== submission.issue.clientId || !submission.manifest) return null;
        const patch = await submissionPatch(ctx.db, submission);
        if (!patch) return null;
        const url = new URL(patch.fileUrl, "http://localhost");
        return url.pathname === "/api/uploads" ? url.pathname + url.search : null;
      },
    }),
    changesRequested: t.exposeBoolean("changesRequested"),
    submittedAt: t.string({
      resolve: (submission) => submission.submittedAt.toISOString(),
    }),
    reviewedAt: t.string({
      nullable: true,
      resolve: (submission) => submission.reviewedAt?.toISOString() ?? null,
    }),
    reviewNotes: t.exposeString("reviewNotes", { nullable: true }),
    files: t.field({
      type: [DeliveryFileRef],
      resolve: async (submission, _args, ctx) => {
        const listed = (submission.manifest as { attachments?: Array<{ key: string; sha256: string; size: number }> } | null)?.attachments ?? [];
        if (!listed.length) return [];
        const issue = await ctx.db.issue.findUniqueOrThrow({ where: { id: submission.issueId }, select: { clientId: true, developerId: true, status: true } });
        if (ctx.user?.id !== issue.clientId && ctx.user?.id !== issue.developerId && !(ctx.user?.role === "ADMIN" && issue.status === "DISPUTED")) return [];
        const stored = await ctx.db.attachment.findMany({ where: { issueId: submission.issueId, purpose: "DELIVERY", fileUrl: { in: listed.map((file) => file.key) } }, select: { fileUrl: true, fileName: true } });
        const names = new Map(stored.map((file) => [file.fileUrl, file.fileName]));
        return listed.map((file) => {
          const url = new URL(file.key, "http://local");
          return { name: names.get(file.key) ?? "file", size: file.size, sha256: file.sha256, url: url.pathname + url.search };
        });
      },
    }),
    developer: t.field({
      type: UserRef,
      resolve: (submission) => submission.developer,
    }),
    issue: t.field({
      type: IssueRef,
      resolve: (submission) => submission.issue,
    }),
  }),
});

function submissionList(ctx: GraphQLContext, issue: { id: string; clientId: string; developerId: string | null }, query: object = {}) {
  const user = ctx.user;
  const clientOnly = user?.role !== "ADMIN" && issue.clientId === user?.id && issue.developerId !== user.id;
  return ctx.db.submission.findMany({
    ...query,
    where: { issueId: issue.id, ...(clientOnly && { status: { not: SubmissionStatus.DRAFT }, NOT: { status: SubmissionStatus.SUPERSEDED, onChainEventId: null } }) },
    orderBy: [{ submittedAt: "desc" }, { id: "asc" }],
    include: SUBMISSION_INCLUDE,
  });
}

builder.prismaObjectFields(IssueRef, (t) => ({
  viewerSubmissions: t.field({
    type: [SubmissionRef],
    resolve: (issue, _args, ctx) => {
      const user = ctx.user;
      if (!user || (user.id !== issue.clientId && user.id !== issue.developerId && !(user.role === "ADMIN" && issue.status === "DISPUTED"))) return [];
      return submissionList(ctx, issue);
    },
  }),
}));

builder.queryField("submissions", (t) =>
  t.prismaField({
    type: [SubmissionRef],
    args: { issueId: t.arg.string({ required: true }) },
    resolve: async (query, _root, args, ctx) => {
      const user = requireAuth(ctx);
      const issue = await ctx.db.issue.findUnique({
        where: { id: args.issueId },
        select: { clientId: true, developerId: true },
      });
      if (!issue) throw gqlError("Bounty not found", "NOT_FOUND");
      if (user.role !== "ADMIN" && issue.clientId !== user.id && issue.developerId !== user.id)
        throw gqlError("Only participants or admins can view submissions", "FORBIDDEN");
      return submissionList(ctx, { ...issue, id: args.issueId }, query);
    },
  }),
);
