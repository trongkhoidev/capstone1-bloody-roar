import { Prisma, recalcReputation, type Review } from "@bloody-roar/database";
import { z } from "zod";
import { builder } from "../../builder";
import { requireAuth } from "../../context";
import { gqlError, parseOrThrow } from "../../errors";
import { guardMessage } from "../../../ai/guard/service";
import { UserRef } from "../user/user.module";
import { ISSUE_INCLUDE, IssueRef } from "../issue/issue.module";

const ReviewRef = builder.objectRef<Review>("Review").implement({
  fields: (t) => ({
    id: t.id({ resolve: (review) => review.id }),
    issueId: t.id({ resolve: (review) => review.issueId }),
    clientId: t.string({ resolve: (review) => review.clientId }),
    developerId: t.string({ resolve: (review) => review.developerId }),
    rating: t.int({ resolve: (review) => review.rating }),
    comment: t.string({ nullable: true, resolve: (review) => review.comment }),
    createdAt: t.string({ resolve: (review) => review.createdAt.toISOString() }),
    client: t.field({ type: UserRef, nullable: true, resolve: (review, _args, ctx) => ctx.db.user.findUnique({ where: { id: review.clientId } }) }),
    issue: t.field({ type: IssueRef, nullable: true, resolve: (review, _args, ctx) => ctx.db.issue.findFirst({ where: { id: review.issueId, hiddenAt: null }, include: ISSUE_INCLUDE }) }),
  }),
});

// Chỉ client đánh giá developer, mỗi issue một lần. Điểm uy tín được tính lại trong cùng transaction.
builder.mutationField("submitReview", (t) =>
  t.field({
    type: ReviewRef,
    args: {
      issueId: t.arg.id({ required: true }),
      rating: t.arg.int({ required: true }),
      comment: t.arg.string({ required: false }),
    },
    resolve: async (_root, args, ctx) => {
      const user = requireAuth(ctx);
      const input = parseOrThrow(
        z.object({
          rating: z.number().int().min(1).max(5),
          comment: z.string().max(2000).optional(),
        }),
        { rating: args.rating, comment: args.comment ?? undefined },
      );
      const issueId = String(args.issueId);
      const issue = await ctx.db.issue.findUnique({
        where: { id: issueId },
        select: { clientId: true, developerId: true, status: true },
      });
      if (!issue) throw gqlError("Bounty not found", "NOT_FOUND");
      if (issue.clientId !== user.id) throw gqlError("Only the client can leave a review", "FORBIDDEN");
      const developerId = issue.developerId;
      if (issue.status !== "COMPLETED" || !developerId) throw gqlError("You can review only after the bounty is completed", "INVALID_STATE");

      const comment = input.comment?.trim() ? (await guardMessage(input.comment, { issueId })).content : null;
      try {
        return await ctx.db.$transaction(async (tx) => {
          const review = await tx.review.create({
            data: { issueId, clientId: user.id, developerId, rating: input.rating, comment },
          });
          await recalcReputation(tx, developerId);
          return review;
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
          throw gqlError("This bounty already has a review", "CONFLICT");
        throw error;
      }
    },
  }),
);

builder.queryField("reviews", (t) =>
  t.field({
    type: [ReviewRef],
    args: {
      userId: t.arg.id({ required: true }),
      first: t.arg.int({ required: false, defaultValue: 20 }),
      after: t.arg.id({ required: false }),
    },
    resolve: (_root, args, ctx) =>
      ctx.db.review.findMany({
        where: { developerId: String(args.userId) },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: Math.min(Math.max(args.first ?? 20, 1), 100),
        ...(args.after ? { cursor: { id: String(args.after) }, skip: 1 } : {}),
      }),
  }),
);
