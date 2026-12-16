import { CredentialKind, CredentialStatus, Prisma, type Attachment, type Credential } from "@bloody-roar/database";
import { z } from "zod";
import { builder } from "../../builder";
import { requireAdmin, requireAuth, type GraphQLContext } from "../../context";
import { gqlError, parseOrThrow } from "../../errors";

const Kind = builder.enumType(CredentialKind, { name: "CredentialKind" });
const Status = builder.enumType(CredentialStatus, { name: "CredentialStatus" });
const ReviewDecision = builder.enumType("CredentialReviewDecision", { values: ["VERIFIED", "REJECTED"] as const });
const inputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  issuer: z.string().trim().min(1).max(120),
  evidenceUrl: z.string().trim().max(1000).url().regex(/^https:\/\/[^/\\\s]+(?:[/?#][^\\\s]*)?$/i, "Provide a valid HTTPS evidence link").nullish(),
});

const EvidenceFile = builder.objectRef<Attachment>("CredentialEvidenceFile").implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    fileName: t.exposeString("fileName"),
    fileUrl: t.exposeString("fileUrl"),
    fileSize: t.exposeInt("fileSize"),
    sha256: t.string({ resolve: (file) => file.sha256 ?? "" }),
  }),
});

const evidenceVisible = (credential: Credential, ctx: GraphQLContext) =>
  (credential.evidencePublic && publicCredentialStatuses.includes(credential.status)) || ctx.user?.id === credential.developerId;

export const CredentialRef = builder.objectRef<Credential>("Credential").implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    kind: t.field({ type: Kind, resolve: (credential) => credential.kind }),
    status: t.field({ type: Status, resolve: (credential) => credential.status }),
    title: t.exposeString("title"),
    issuer: t.exposeString("issuer"),
    evidenceUrl: t.string({
      nullable: true,
      resolve: (credential, _args, ctx) => evidenceVisible(credential, ctx) ? credential.evidenceUrl : null,
    }),
    evidenceFile: t.field({
      type: EvidenceFile,
      nullable: true,
      resolve: (credential, _args, ctx) => credential.attachmentId && evidenceVisible(credential, ctx)
        ? ctx.db.attachment.findUnique({ where: { id: credential.attachmentId } })
        : null,
    }),
    rejectReason: t.string({
      nullable: true,
      resolve: (credential, _args, ctx) =>
        ctx.user?.id === credential.developerId || ctx.user?.role === "ADMIN" ? credential.rejectReason : null,
    }),
  }),
});

const adminInclude = { attachment: true, developer: { select: { name: true, walletAddress: true } } } satisfies Prisma.CredentialInclude;

const AdminCredentialRef = builder.objectRef<Prisma.CredentialGetPayload<{ include: typeof adminInclude }>>("AdminCredential").implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    kind: t.field({ type: Kind, resolve: (credential) => credential.kind }),
    status: t.field({ type: Status, resolve: (credential) => credential.status }),
    title: t.exposeString("title"),
    issuer: t.exposeString("issuer"),
    evidenceUrl: t.exposeString("evidenceUrl", { nullable: true }),
    createdAt: t.string({ resolve: (credential) => credential.createdAt.toISOString() }),
    developerId: t.exposeID("developerId"),
    developerName: t.string({ nullable: true, resolve: (credential) => credential.developer.name }),
    developerAddress: t.string({ resolve: (credential) => credential.developer.walletAddress }),
    fileName: t.string({ nullable: true, resolve: (credential) => credential.attachment?.fileName ?? null }),
    fileMime: t.string({ nullable: true, resolve: (credential) => credential.attachment?.fileMime ?? null }),
    fileSha256: t.string({ nullable: true, resolve: (credential) => credential.attachment?.sha256 ?? null }),
    fileUrl: t.string({ nullable: true, resolve: (credential) => credential.attachment?.fileUrl ?? null }),
  }),
});

const SubmitCredentialPayload = builder.objectRef<{ credential: Credential; profileScore: number }>("SubmitCredentialPayload").implement({
  fields: (t) => ({
    credential: t.field({ type: CredentialRef, resolve: (payload) => payload.credential }),
    profileScore: t.exposeFloat("profileScore"),
  }),
});

const DeleteCredentialPayload = builder.objectRef<{ id: string; profileScore: number }>("DeleteCredentialPayload").implement({
  fields: (t) => ({
    id: t.exposeID("id"),
    profileScore: t.exposeFloat("profileScore"),
  }),
});

export const publicCredentialStatuses: CredentialStatus[] = [CredentialStatus.SELF_REPORTED, CredentialStatus.VERIFIED];

export async function profileScore(db: Pick<Prisma.TransactionClient, "credential">, developerId: string) {
  const count = await db.credential.count({ where: { developerId, status: { in: publicCredentialStatuses } } });
  return Math.min(count, 10) / 10;
}

function writeWithProfileScore<T extends object>(
  db: GraphQLContext["db"],
  developerId: string,
  write: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${developerId} FOR NO KEY UPDATE`;
    const result = await write(tx);
    return { ...result, profileScore: await profileScore(tx, developerId) };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

async function credentialData(
  db: GraphQLContext["db"],
  developerId: string,
  args: { kind: CredentialKind; title: string; issuer: string; evidenceUrl?: string | null | undefined; attachmentId?: string | null | undefined },
) {
  const { attachmentId: rawAttachmentId, ...fields } = args;
  const input = parseOrThrow(inputSchema, fields);
  const url = input.evidenceUrl ? new URL(input.evidenceUrl) : null;
  if (url && (url.username || url.password || url.href.length > 1000)) {
    throw gqlError("Provide a valid HTTPS evidence link", "BAD_USER_INPUT");
  }
  const attachmentId = rawAttachmentId || null;
  if (attachmentId) {
    const file = await db.attachment.findUnique({ where: { id: attachmentId } });
    if (file?.uploaderId !== developerId || file.purpose !== "CREDENTIAL" || file.status !== "ATTACHED") {
      throw gqlError("Upload the evidence file again", "BAD_USER_INPUT");
    }
  }
  return { ...input, evidenceUrl: url?.href ?? null, attachmentId, kind: args.kind, evidencePublic: true };
}

function credentialWriteError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    const file = String(error.meta?.target).includes("attachmentId");
    throw gqlError(file ? "This evidence file is already attached to a credential" : "This evidence link has already been submitted", "CONFLICT");
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
    throw gqlError("Credential not found", "NOT_FOUND");
  }
  throw error;
}

builder.queryField("adminCredentials", (t) =>
  t.field({
    type: [AdminCredentialRef],
    args: {
      status: t.arg({ type: Status, required: false }),
      first: t.arg.int({ required: false }),
      after: t.arg.id({ required: false }),
    },
    resolve: (_root, args, ctx) => {
      requireAdmin(ctx);
      return ctx.db.credential.findMany({
        where: { status: args.status ?? CredentialStatus.PENDING },
        include: adminInclude,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: Math.min(Math.max(args.first ?? 20, 1), 100),
        ...(args.after ? { cursor: { id: String(args.after) }, skip: 1 } : {}),
      });
    },
  }),
);

builder.mutationFields((t) => {
  const contentArgs = {
    kind: t.arg({ type: Kind, required: true }),
    title: t.arg.string({ required: true }),
    issuer: t.arg.string({ required: true }),
    evidenceUrl: t.arg.string(),
    attachmentId: t.arg.id(),
  };

  return {
    submitCredential: t.field({
      type: SubmitCredentialPayload,
      args: contentArgs,
      resolve: async (_root, args, ctx) => {
        const { id } = requireAuth(ctx);
        const data = { ...(await credentialData(ctx.db, id, args)), developerId: id };
        return writeWithProfileScore(ctx.db, id, async (tx) => ({
          credential: await tx.credential.create({ data: { ...data, status: data.attachmentId ? "PENDING" : "SELF_REPORTED" } }),
        })).catch(credentialWriteError);
      },
    }),
    updateCredential: t.field({
      type: CredentialRef,
      args: { id: t.arg.id({ required: true }), ...contentArgs },
      resolve: async (_root, args, ctx) => {
        const user = requireAuth(ctx);
        const where = { id: String(args.id), developerId: user.id };
        const current = await ctx.db.credential.findUnique({ where });
        if (!current) throw gqlError("Credential not found", "NOT_FOUND");

        const data = await credentialData(ctx.db, user.id, args);
        if (current.title === data.title && current.issuer === data.issuer && current.kind === data.kind
          && current.evidenceUrl === data.evidenceUrl && current.attachmentId === data.attachmentId) return current;

        const newFile = Boolean(data.attachmentId) && data.attachmentId !== current.attachmentId;
        const toReview = current.status !== "REVOKED" && (newFile || (Boolean(data.attachmentId) && current.status === "VERIFIED"));
        const backToSelfReported = current.status === "VERIFIED" || (current.status === "PENDING" && !data.attachmentId);
        const status = toReview ? CredentialStatus.PENDING : backToSelfReported ? CredentialStatus.SELF_REPORTED : current.status;
        const reset = status !== current.status && { reviewedById: null, reviewedAt: null, rejectReason: null };
        const evidencePublic = current.evidencePublic || current.evidenceUrl !== data.evidenceUrl || current.attachmentId !== data.attachmentId;

        return ctx.db.credential.update({ where, data: { ...data, evidencePublic, status, ...reset } }).catch(credentialWriteError);
      },
    }),
    deleteCredential: t.field({
      type: DeleteCredentialPayload,
      args: { id: t.arg.id({ required: true }) },
      resolve: (_root, args, ctx) => {
        const user = requireAuth(ctx);
        const id = String(args.id);
        return writeWithProfileScore(ctx.db, user.id, async (tx) => {
          const { count } = await tx.credential.deleteMany({ where: { id, developerId: user.id } });
          if (!count) throw gqlError("Credential not found", "NOT_FOUND");
          return { id };
        });
      },
    }),
    reviewCredential: t.field({
      type: CredentialRef,
      args: {
        id: t.arg.id({ required: true }),
        decision: t.arg({ type: ReviewDecision, required: true }),
        reason: t.arg.string(),
      },
      resolve: (_root, args, ctx) => {
        const admin = requireAdmin(ctx);
        const id = String(args.id);
        const rejectReason = args.decision === "REJECTED"
          ? parseOrThrow(z.object({ reason: z.string().trim().min(3).max(500) }), { reason: args.reason }).reason
          : null;
        return ctx.db.$transaction(async (tx) => {
          const { count } = await tx.credential.updateMany({
            where: { id, status: CredentialStatus.PENDING },
            data: { status: args.decision, rejectReason, reviewedById: admin.id, reviewedAt: new Date() },
          });
          if (!count) {
            const exists = await tx.credential.findUnique({ where: { id }, select: { id: true } });
            throw exists
              ? gqlError("This credential is no longer waiting for review", "CONFLICT")
              : gqlError("Credential not found", "NOT_FOUND");
          }
          await tx.adminLog.create({
            data: {
              adminId: admin.id,
              action: rejectReason ? "reject_credential" : "verify_credential",
              target: "credential",
              targetId: id,
              details: rejectReason ? { reason: rejectReason } : {},
            },
          });
          const credential = await tx.credential.findUniqueOrThrow({ where: { id } });
          await tx.notification.create({
            data: {
              userId: credential.developerId,
              actorId: admin.id,
              type: "CREDENTIAL_REVIEWED",
              title: `${rejectReason ? "Credential not verified" : "Credential verified"}: ${credential.title}`,
              body: rejectReason
                ? `Reason: ${rejectReason} Edit the credential and upload a new file to send it back to review.`
                : "An admin checked your certificate. It now shows as verified on your profile.",
              link: "/profile#credentials",
              data: { credentialId: id },
            },
          });
          return credential;
        });
      },
    }),
  };
});
