import { z } from "zod";
import { builder } from "../../builder";
import { requireAuth } from "../../context";
import { gqlError, parseOrThrow } from "../../errors";
import { guardMessage } from "../../../ai/guard/service";
import { UserRef } from "../user/user.module";

const ISSUE_COMMENT_INCLUDE = { user: true };

export const IssueCommentRef = builder.prismaObject("IssueComment", {
  include: ISSUE_COMMENT_INCLUDE,
  fields: (t) => ({
    id: t.exposeID("id"),
    body: t.exposeString("body"),
    issueId: t.exposeString("issueId"),
    parentId: t.exposeID("parentId", { nullable: true }),
    createdAt: t.string({ resolve: (comment) => comment.createdAt.toISOString() }),
    user: t.field({ type: UserRef, resolve: (comment) => comment.user }),
  }),
});

builder.queryField("issueComments", (t) =>
  t.prismaField({
    type: [IssueCommentRef],
    args: { issueId: t.arg.string({ required: true }) },
    resolve: async (query, _root, args, ctx) => {
      const issue = await ctx.db.issue.findUnique({
        where: { id: args.issueId },
        select: { clientId: true, isDraft: true },
      });
      if (!issue || (issue.isDraft && ctx.user?.id !== issue.clientId)) return [];
      return ctx.db.issueComment.findMany({
        ...query,
        where: { issueId: args.issueId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        include: ISSUE_COMMENT_INCLUDE,
      });
    },
  }),
);

builder.mutationField("createIssueComment", (t) =>
  t.fieldWithInput({
    type: IssueCommentRef,
    typeOptions: { name: "CreateIssueCommentInput" },
    input: {
      issueId: t.input.id({ required: true }),
      body: t.input.string({ required: true }),
      parentId: t.input.id({ required: false }),
    },
    resolve: async (_root, args, ctx) => {
      const user = requireAuth(ctx);
      if (user.isBanned) throw gqlError("This account cannot comment", "ACCOUNT_SUSPENDED");

      const input = parseOrThrow(z.object({
        issueId: z.string().min(1),
        body: z.string().trim().min(2).max(1200),
        parentId: z.string().min(1).optional(),
      }), {
        issueId: String(args.input.issueId),
        body: args.input.body,
        parentId: args.input.parentId == null ? undefined : String(args.input.parentId),
      });

      const issue = await ctx.db.issue.findUnique({
        where: { id: input.issueId },
        select: { id: true, clientId: true, title: true, isDraft: true, status: true },
      });
      if (!issue || issue.isDraft) throw gqlError("Bounty was not found", "NOT_FOUND");
      if (issue.status === "CANCELLED") throw gqlError("This bounty is closed to comments", "ISSUE_CLOSED");

      const { content } = await guardMessage(input.body, { issueId: issue.id });
      return ctx.db.$transaction(async (tx) => {
        const parent = input.parentId ? await tx.issueComment.findFirst({
          where: { id: input.parentId, issueId: issue.id },
          select: { id: true, parentId: true, userId: true },
        }) : null;
        if (input.parentId && !parent) throw gqlError("Comment was not found on this bounty", "NOT_FOUND");
        if (parent?.parentId) throw gqlError("Reply to the original comment in this thread", "BAD_USER_INPUT");

        const comment = await tx.issueComment.create({
          data: { issueId: issue.id, userId: user.id, body: content, parentId: parent?.id ?? null },
          include: ISSUE_COMMENT_INCLUDE,
        });
        const recipients = new Set([issue.clientId, ...(parent ? [parent.userId] : [])]);
        recipients.delete(user.id);
        const preview = content.replace(/!\[image\]\(\S+?\)/g, "").replace(/\s+/g, " ").trim();
        for (const userId of recipients) {
          await tx.notification.create({
            data: {
              userId,
              actorId: user.id,
              type: "ISSUE_COMMENT_POSTED",
              title: `New ${parent ? "reply" : "comment"} on “${issue.title}”`,
              body: preview.slice(0, 180) || (parent ? "A new reply was posted." : "A new comment was posted."),
              link: `/issues/${issue.id}?discussion=${comment.id}`,
              data: { issueId: issue.id, commentId: comment.id },
            },
          });
        }
        return comment;
      });
    },
  }),
);
