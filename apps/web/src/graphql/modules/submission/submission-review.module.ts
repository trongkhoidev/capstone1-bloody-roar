import { z } from "zod";
import { reviewCriteria } from "@bloody-roar/shared/ai/review";
import { submissionPatch } from "@bloody-roar/shared/test-runner";
import { builder } from "../../builder";
import { requireAuth } from "../../context";
import { gqlError, parseOrThrow } from "../../errors";

const submissionId = z.string().uuid().or(z.string().regex(/^c[a-z0-9]{24}$/));
const json = (value: unknown) => value == null ? null : JSON.stringify(value);

export const SubmissionReviewRef = builder.prismaObject("SubmissionReview", { fields: (t) => ({
  id: t.exposeID("id"), submissionId: t.exposeString("submissionId"), patchSha256: t.exposeString("patchSha256"), status: t.string({ resolve: (r) => r.status }),
  lint: t.string({ nullable: true, resolve: (r) => json(r.lint) }), flags: t.string({ nullable: true, resolve: (r) => json(r.flags) }), ai: t.string({ nullable: true, resolve: (r) => json(r.ai) }),
  aiModel: t.exposeString("aiModel", { nullable: true }), error: t.exposeString("error", { nullable: true }),
  criteria: t.string({ nullable: true, resolve: async (review, _args, ctx) => {
    const { issue } = await ctx.db.submission.findUniqueOrThrow({ where: { id: review.submissionId }, select: { issue: { select: { id: true, description: true } } } });
    const cases = await ctx.db.testCase.findMany({ where: { issueId: issue.id, isApproved: true }, orderBy: { createdAt: "asc" } });
    return JSON.stringify(reviewCriteria(issue.description, cases));
  } }),
  patchUrl: t.string({ nullable: true, resolve: async (review, _args, ctx) => {
    const submission = await ctx.db.submission.findUniqueOrThrow({ where: { id: review.submissionId } });
    const patch = await submissionPatch(ctx.db, submission);
    if (!patch || patch.sha256 !== review.patchSha256) return null;
    const url = new URL(patch.fileUrl, "http://localhost");
    return url.pathname === "/api/uploads" && url.searchParams.has("key") ? url.pathname + url.search : null;
  } }),
  createdAt: t.field({ type: "DateTime", resolve: (r) => r.createdAt }), finishedAt: t.field({ type: "DateTime", nullable: true, resolve: (r) => r.finishedAt }),
}) });

builder.queryField("submissionReview", (t) => t.prismaField({
  type: SubmissionReviewRef, nullable: true, args: { submissionId: t.arg.id({ required: true }) },
  resolve: async (query, _root, args, ctx) => {
    const user = requireAuth(ctx);
    const id = parseOrThrow(submissionId, args.submissionId);
    const submission = await ctx.db.submission.findUnique({ where: { id }, include: { issue: { select: { clientId: true, developerId: true } } } });
    if (!submission) return null;
    const isDeveloper = submission.developerId === user.id, isClient = submission.issue.clientId === user.id;
    if (user.role !== "ADMIN" && !isDeveloper && !(isClient && submission.status !== "DRAFT" && !(submission.status === "SUPERSEDED" && !submission.onChainEventId))) throw gqlError("The report is private to task participants", "FORBIDDEN");
    const patch = await submissionPatch(ctx.db, submission);
    if (!patch?.sha256) return null;
    return ctx.db.submissionReview.findUnique({ ...query, where: { submissionId_patchSha256: { submissionId: submission.id, patchSha256: patch.sha256 } } });
  },
}));
