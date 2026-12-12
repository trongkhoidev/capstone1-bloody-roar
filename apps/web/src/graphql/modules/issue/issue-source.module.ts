import { validateSourceBatch } from "@bloody-roar/shared/source-upload";
import { sourceReleased, type SecurityReport } from "@bloody-roar/shared/source-security";
import { z } from "zod";
import { Prisma } from "@bloody-roar/database";
import { validSourceRef, validSourceRepo, retryableSource } from "@bloody-roar/shared/source-request";
import { builder } from "../../builder";
import { requireAuth } from "../../context";
import { gqlError, parseOrThrow } from "../../errors";
import { lockCriteriaIssue } from "../ai/ai.module";

const SourceFileRef = builder.objectRef<{ path: string; size: number }>("SourceFile").implement({
  fields: (t) => ({ path: t.exposeString("path"), size: t.exposeInt("size") }),
});

const SourceRef = builder.prismaObject("SourceSnapshot", { fields: (t) => ({
  securityStatus: t.exposeString("securityStatus"),
  securityReport: t.string({ nullable: true, select: { issue: { select: { clientId: true } } }, resolve: (s, _, ctx) => s.issue.clientId === ctx.user?.id && s.securityReport ? JSON.stringify(s.securityReport) : null }),
  acknowledgement: t.string({ nullable: true, select: { issue: { select: { clientId: true } } }, resolve: (s, _, ctx) => s.issue.clientId === ctx.user?.id ? s.acknowledgement : null }),
  attempt: t.exposeInt("attempt"),
  requestedAt: t.field({ type: "DateTime", resolve: (s) => s.requestedAt }),
  errorCode: t.exposeString("errorCode", { nullable: true }),
  canRetry: t.boolean({ resolve: (s) => retryableSource(s) }),
  affectedTestCount: t.int({
    select: { issue: { select: { clientId: true } }, issueId: true },
    resolve: (s, _, ctx) => s.issue.clientId === ctx.user?.id
      ? ctx.db.testCase.count({ where: { issueId: s.issueId, isApproved: true, testCode: { not: null } } }) : 0,
  }),
  affectedDraftCount: t.int({
    select: { issue: { select: { clientId: true } }, issueId: true },
    resolve: (s, _, ctx) => s.issue.clientId === ctx.user?.id
      ? ctx.db.testCase.count({ where: { issueId: s.issueId, isApproved: false, testCode: { not: null } } }) : 0,
  }),
  affectedRunCount: t.int({
    select: { issue: { select: { clientId: true } }, issueId: true },
    resolve: async (s, _, ctx) => {
      if (s.issue.clientId !== ctx.user?.id) return 0;
      const where = { issueId: s.issueId, status: { in: ["QUEUED", "RUNNING"] as ("QUEUED" | "RUNNING")[] } };
      const [runs, generations] = await Promise.all([ctx.db.testRun.count({ where }), ctx.db.testGenRun.count({ where })]);
      return runs + generations;
    },
  }),
  fileTree: t.field({
    type: [SourceFileRef], nullable: true, select: { fileTree: true },
    description: "Paths and byte sizes of sanitized snapshot files, visible only to the bounty owner",
    resolve: (source) => source.fileTree as Array<{ path: string; size: number }> | null,
  }),
  archiveName: t.string({
    nullable: true, select: { attachmentId: true, issueId: true },
    resolve: async (source, _args, ctx) => {
      if (!source.attachmentId) return null;
      const attachment = await ctx.db.attachment.findFirst({
        where: { id: source.attachmentId, issueId: source.issueId, purpose: "SOURCE", status: "ATTACHED" },
        select: { fileName: true },
      });
      return attachment?.fileName ?? null;
    },
  }),
  downloadUrl: t.string({ nullable: true, resolve: async (source, _args, ctx) => {
    if (!ctx.user || !sourceReleased(source)) return null;
    const issue = await ctx.db.issue.findUnique({ where: { id: source.issueId }, select: { clientId: true, developerId: true, status: true } });
    return issue && (issue.clientId === ctx.user.id || issue.developerId === ctx.user.id || (ctx.user.role === "ADMIN" && issue.status === "DISPUTED")) ? `/api/source-snapshots/${source.id}` : null;
  } }),
  id: t.exposeID("id"), repoUrl: t.exposeString("repoUrl", { nullable: true }), ref: t.exposeString("ref", { nullable: true }),
  commitSha: t.exposeString("commitSha", { nullable: true }), framework: t.string({ nullable: true, resolve: (s) => s.framework }),
  status: t.string({ resolve: (s) => s.status }), updatedAt: t.field({ type: "DateTime", resolve: (s) => s.updatedAt }), error: t.exposeString("error", { nullable: true }), context: t.exposeString("context", { nullable: true }),
}) });
builder.queryField("issueSource", (t) => t.prismaField({
  type: SourceRef, nullable: true, args: { issueId: t.arg.id({ required: true }) },
  resolve: async (query, _root, args, ctx) => {
    const issueId = String(args.issueId);
    const issue = await ctx.db.issue.findUnique({ where: { id: issueId }, select: { clientId: true, isDraft: true, hiddenAt: true } });
    if (!issue) return null;
    const owner = issue.clientId === ctx.user?.id;
    if (!owner && (issue.isDraft || issue.hiddenAt)) throw gqlError("Source is private", "FORBIDDEN");
    const source = await ctx.db.sourceSnapshot.findUnique({ ...query, where: { issueId } });
    if (!source || (!owner && !sourceReleased(source))) return null;
    return owner ? source : { ...source, attachmentId: null, fileTree: null, context: null, error: null, errorCode: null };
  },
}));
const inputSchema = z.object({
  repoUrl: z.string().refine(validSourceRepo, "Use the root URL of a public GitHub repository").optional(),
  ref: z.string().refine(validSourceRef, "Invalid branch or tag").optional(), attachmentId: z.string().min(1).optional(), attachmentIds: z.array(z.string().min(1)).min(1).max(20).optional(),
}).refine((v) => Boolean(v.repoUrl) !== Boolean(v.attachmentId || v.attachmentIds) && (!v.ref || v.repoUrl), "Choose either a GitHub repository or source files");
builder.mutationField("setIssueSource", (t) => t.prismaField({
  type: SourceRef, args: { issueId: t.arg.id({ required: true }), repoUrl: t.arg.string(), ref: t.arg.string(), attachmentId: t.arg.id(), attachmentIds: t.arg.idList(), expectedId: t.arg.id(), expectedAttempt: t.arg.int(), expectNone: t.arg.boolean() },
  resolve: async (query, _root, args, ctx) => {
    const user = requireAuth(ctx), issueId = String(args.issueId);
    const input = parseOrThrow(inputSchema, Object.fromEntries(Object.entries({ repoUrl: args.repoUrl, ref: args.ref, attachmentId: args.attachmentId, attachmentIds: args.attachmentIds }).filter(([, v]) => v != null)));
    return ctx.db.$transaction(async (tx) => {
      await lockCriteriaIssue(tx, issueId, user.id);
      const ids = input.attachmentIds ?? (input.attachmentId ? [input.attachmentId] : []);
      if (input.attachmentId && input.attachmentIds) throw gqlError("Choose one source batch", "INVALID_ATTACHMENT");
      if (ids.length) {
        const uploads = await tx.attachment.findMany({ where: { id: { in: ids }, issueId, uploaderId: user.id, purpose: "SOURCE", status: "ATTACHED", sha256: { not: null } } });
        if (uploads.length !== ids.length) throw gqlError("Invalid source upload", "INVALID_ATTACHMENT");
        validateSourceBatch(uploads);
      }
      const current = await tx.sourceSnapshot.findUnique({ where: { issueId }, include: { attachments: { select: { id: true } } } });
      const ref = input.repoUrl ? input.ref ?? "HEAD" : null;
      const sameActive = current && ["PENDING", "PROCESSING"].includes(current.status)
        && (current.repoUrl ?? null) === (input.repoUrl ?? null) && JSON.stringify((current.attachments?.map(a => a.id) ?? (current.attachmentId ? [current.attachmentId] : [])).sort()) === JSON.stringify([...ids].sort())
        && (current.repoUrl ? current.ref ?? "HEAD" : null) === ref;
      if ((args.expectNone && current && !sameActive) || (args.expectedId != null && args.expectedId !== current?.id)
        || (args.expectedAttempt != null && args.expectedAttempt !== current?.attempt
          && !(sameActive && current.attempt === args.expectedAttempt + 1))) throw gqlError("Source has changed. Refresh its status.", "CONFLICT");
      if (sameActive) return tx.sourceSnapshot.findUniqueOrThrow({ ...query, where: { issueId } });
      // Changing the source invalidates the red check, including already approved executable cases.
      await tx.testCase.updateMany({ where: { issueId, testCode: { not: null } }, data: { baseStatus: null, baseFailureKind: null, validation: Prisma.DbNull, criterionRef: null, isApproved: false } });
      await tx.testCase.updateMany({ where: { issueId, isApproved: false }, data: { testCode: null, baseStatus: null, baseFailureKind: null } });
      await tx.testRun.updateMany({ where: { issueId, status: { in: ["QUEUED", "RUNNING"] } }, data: { status: "ERROR", log: "Source changed", finishedAt: new Date() } });
      await tx.testGenRun.updateMany({ where: { issueId, status: { in: ["QUEUED", "RUNNING"] } }, data: { status: "CANCELLED", candidates: Prisma.DbNull, finishedAt: new Date() } });
      await tx.issue.update({ where: { id: issueId }, data: { termsVersion: { increment: 1 } } });
      const data = { repoUrl: input.repoUrl ?? null, ref, attachmentId: ids[0] ?? null, attachments: { connect: ids.map(id => ({ id })) }, securityStatus: "PENDING", securityReport: Prisma.DbNull, contentHash: null, acknowledgement: null, acknowledgedBy: null, acknowledgedAt: null, commitSha: null, storagePath: null, sha256: null, context: null, fileTree: Prisma.DbNull, skeleton: Prisma.DbNull, symbols: Prisma.DbNull, error: null, errorCode: null, requestedAt: new Date(), attempts: 0, framework: null, installCommand: null, status: "PENDING" as const, processingToken: null };
      return tx.sourceSnapshot.upsert({ ...query, where: { issueId }, create: { issueId, ...data }, update: { ...data, attachments: { set: ids.map(id => ({ id })) }, attempt: { increment: 1 } } });
    });
  },
}));

builder.mutationField("retryIssueSource", (t) => t.prismaField({
  type: SourceRef, args: { issueId: t.arg.string({ required: true }), id: t.arg.string({ required: true }), attempt: t.arg.int({ required: true }) },
  resolve: async (query, _, { issueId, id, attempt }, ctx) => {
    const user = requireAuth(ctx);
    return ctx.db.$transaction(async (tx) => {
      await lockCriteriaIssue(tx, issueId, user.id);
      const source = await tx.sourceSnapshot.findUnique({ where: { issueId } });
      if (source?.id !== id) throw gqlError("Source has changed. Refresh its status.", "CONFLICT");
      if (source.attempt === attempt + 1 && source.attempts > 0 && ["PENDING", "PROCESSING"].includes(source.status))
        return tx.sourceSnapshot.findUniqueOrThrow({ ...query, where: { id } });
      if (source.attempt !== attempt || !retryableSource(source)) throw gqlError("This source attempt cannot be retried", "CONFLICT");
      const saved = await tx.sourceSnapshot.updateMany({ where: { id, attempt, status: "FAILED" }, data: {
        securityStatus: "PENDING", securityReport: Prisma.DbNull, acknowledgement: null, acknowledgedBy: null, acknowledgedAt: null, status: "PENDING", attempt: { increment: 1 }, attempts: { increment: 1 }, requestedAt: new Date(), error: null, errorCode: null, processingToken: null,
      } });
      if (!saved.count) throw gqlError("Source has changed. Refresh its status.", "CONFLICT");
      return tx.sourceSnapshot.findUniqueOrThrow({ ...query, where: { id } });
    });
  },
}));

builder.mutationField("acknowledgeSourceWarnings", (t) => t.prismaField({
  type: SourceRef, args: { issueId: t.arg.id({ required: true }), attempt: t.arg.int({ required: true }), version: t.arg.string({ required: true }) },
  resolve: async (query, _, args, ctx) => {
    const user = requireAuth(ctx), issueId = String(args.issueId);
    return ctx.db.$transaction(async tx => {
      await lockCriteriaIssue(tx, issueId, user.id);
      const source = await tx.sourceSnapshot.findUnique({ where: { issueId } });
      const report = source?.securityReport as SecurityReport | null;
      if (!source || source.attempt !== args.attempt || source.securityStatus !== "WARNING" || source.status !== "FAILED" || !report?.complete || report.version !== args.version || !source.contentHash || source.contentHash !== report.contentHash || !source.storagePath)
        throw gqlError("Source report changed or cannot be acknowledged", "CONFLICT");
      return tx.sourceSnapshot.update({ ...query, where: { id: source.id }, data: { status: "PENDING", acknowledgement: args.version, acknowledgedBy: user.id, acknowledgedAt: new Date(), requestedAt: new Date(), processingToken: null, error: null, errorCode: null } });
    });
  },
}));
