import { builder } from "../../builder";
import { requireAuth } from "../../context";
import { gqlError } from "../../errors";

const json = (value: unknown) => value == null ? null : JSON.stringify(value);

export const SubmissionReviewRef = builder.prismaObject("SubmissionReview", { fields: (t) => ({
  id: t.exposeID("id"), submissionId: t.exposeString("submissionId"), patchSha256: t.exposeString("patchSha256"), status: t.string({ resolve: (r) => r.status }),
  lint: t.string({ nullable: true, resolve: (r) => json(r.lint) }), flags: t.string({ nullable: true, resolve: (r) => json(r.flags) }), ai: t.string({ nullable: true, resolve: (r) => json(r.ai) }),
  aiModel: t.exposeString("aiModel", { nullable: true }), error: t.exposeString("error", { nullable: true }),
  createdAt: t.field({ type: "DateTime", resolve: (r) => r.createdAt }), finishedAt: t.field({ type: "DateTime", nullable: true, resolve: (r) => r.finishedAt }),
}) });

builder.queryField("submissionReview", (t) => t.prismaField({
  type: SubmissionReviewRef, nullable: true, args: { submissionId: t.arg.id({ required: true }) },
  resolve: async (query, _root, args, ctx) => {
    const user = requireAuth(ctx);
    const submission = await ctx.db.submission.findUnique({ where: { id: String(args.submissionId) }, include: { issue: { select: { clientId: true, developerId: true } } } });
    if (!submission) return null;
    const isDeveloper = submission.developerId === user.id, isClient = submission.issue.clientId === user.id;
    if (user.role !== "ADMIN" && !isDeveloper && !(isClient && submission.status !== "DRAFT")) throw gqlError("The report is private to task participants", "FORBIDDEN");
    const patchSha256 = (submission.manifest as { attachments?: Array<{ sha256: string }> } | null)?.attachments?.map((file) => file.sha256) ?? [];
    return ctx.db.submissionReview.findFirst({ ...query, where: { submissionId: submission.id, ...(submission.status === "DRAFT" ? {} : { patchSha256: { in: patchSha256 } }) }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  },
}));
