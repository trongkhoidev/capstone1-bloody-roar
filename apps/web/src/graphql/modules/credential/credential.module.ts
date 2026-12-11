import { CredentialKind, CredentialStatus, Prisma } from "@bloody-roar/database";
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

export const withCredentialFile = { attachment: true } satisfies Prisma.CredentialInclude;
type CredentialWithFile = Prisma.CredentialGetPayload<{ include: typeof withCredentialFile }>;
const adminInclude = { ...withCredentialFile, developer: { select: { name: true, walletAddress: true } } } satisfies Prisma.CredentialInclude;

export const CredentialRef = builder.objectRef<CredentialWithFile>("Credential").implement({
  fields: (t) => {
    const ownFile = <T,>(read: (file: NonNullable<CredentialWithFile["attachment"]>) => T) =>
      (credential: CredentialWithFile, _args: unknown, ctx: GraphQLContext) =>
        ctx.user?.id === credential.developerId && credential.attachment ? read(credential.attachment) : null;
    return {
      id: t.exposeID("id"),
      kind: t.field({ type: Kind, resolve: (credential) => credential.kind }),
      status: t.field({ type: Status, resolve: (credential) => credential.status }),
      title: t.exposeString("title"),
      issuer: t.exposeString("issuer"),
      evidenceUrl: t.string({
        nullable: true,
        resolve: (credential, _args, ctx) =>
          ctx.user?.id === credential.developerId ? credential.evidenceUrl : null,
      }),
      rejectReason: t.string({
        nullable: true,
        resolve: (credential, _args, ctx) =>
          ctx.user?.id === credential.developerId || ctx.user?.role === "ADMIN" ? credential.rejectReason : null,
      }),
      fileName: t.string({ nullable: true, resolve: ownFile((file) => file.fileName) }),
      fileSha256: t.string({ nullable: true, resolve: ownFile((file) => file.sha256) }),
      fileUrl: t.string({ nullable: true, resolve: ownFile((file) => file.fileUrl) }),
    };
  },
});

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

const SubmitCredentialPayload = builder.objectRef<{ credential: CredentialWithFile; profileScore: number }>("SubmitCredentialPayload").implement({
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

export const publicCredentialStatuses = [CredentialStatus.SELF_REPORTED, CredentialStatus.VERIFIED];

export async function profileScore(db: Pick<Prisma.TransactionClient, "credential">, developerId: string) {
  const rows = await db.credential.groupBy({ by: ["status"], where: { developerId, status: { in: publicCredentialStatuses } }, _count: true });
  const points = rows.reduce((sum, row) => sum + row._count * (row.status === CredentialStatus.VERIFIED ? 2 : 1), 0);
  return Math.min(points, 10) / 10;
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

function credentialData(args: { kind: CredentialKind; title: string; issuer: string; evidenceUrl?: string | null | undefined }) {
  const input = parseOrThrow(inputSchema, { title: args.title, issuer: args.issuer, evidenceUrl: args.evidenceUrl });
  const url = input.evidenceUrl ? new URL(input.evidenceUrl) : null;
  if (url && (url.username || url.password || url.href.length > 1000)) {
    throw gqlError("Provide a valid HTTPS evidence link", "BAD_USER_INPUT");
  }
  return { ...input, evidenceUrl: url?.href ?? null, kind: args.kind };
}

async function certificateFile(db: Pick<Prisma.TransactionClient, "attachment">, developerId: string, fileId: string | number | null | undefined) {
  if (!fileId) return null;
  const file = await db.attachment.findUnique({ where: { id: String(fileId) } });
  if (!file || file.uploaderId !== developerId || file.purpose !== "CREDENTIAL" || file.status !== "ATTACHED" || !file.sha256) {
    throw gqlError("Upload the certificate file first", "BAD_USER_INPUT");
  }
  return file.id;
}

function credentialWriteError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    const onFile = String(error.meta?.target ?? "").includes("attachmentId");
    throw gqlError(onFile ? "This certificate file is already attached to another credential" : "This evidence link has already been submitted", "CONFLICT");
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
    throw gqlError("Credential not found", "NOT_FOUND");
  }
  throw error;
}

const pageSize = (first?: number | null) => Math.min(Math.max(first ?? 20, 1), 100);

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
        take: pageSize(args.first),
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
    fileId: t.arg.id(),
  };

  return {
    submitCredential: t.field({
      type: SubmitCredentialPayload,
      args: contentArgs,
      resolve: (_root, args, ctx) => {
        const { id } = requireAuth(ctx);
        const data = { ...credentialData(args), developerId: id };
        return writeWithProfileScore(ctx.db, id, async (tx) => {
          const attachmentId = await certificateFile(tx, id, args.fileId);
          return {
            credential: await tx.credential.create({
              data: { ...data, attachmentId, status: attachmentId ? "PENDING" : "SELF_REPORTED" },
              include: withCredentialFile,
            }),
          };
        }).catch(credentialWriteError);
      },
    }),
    updateCredential: t.field({
      type: CredentialRef,
      args: { id: t.arg.id({ required: true }), ...contentArgs },
      resolve: async (_root, args, ctx) => {
        const user = requireAuth(ctx);
        const where = { id: String(args.id), developerId: user.id };
        const current = await ctx.db.credential.findUnique({ where, include: withCredentialFile });
        if (!current) throw gqlError("Credential not found", "NOT_FOUND");

        const data = credentialData(args);
        const newFile = args.fileId && String(args.fileId) !== current.attachmentId
          ? await certificateFile(ctx.db, user.id, args.fileId)
          : null;
        if (!newFile && current.title === data.title && current.issuer === data.issuer
          && current.kind === data.kind && current.evidenceUrl === data.evidenceUrl) return current;

        const toReview = current.status !== "REVOKED" && (Boolean(newFile) || (Boolean(current.attachmentId) && current.status === "VERIFIED"));
        const status = toReview ? "PENDING" : current.status === "VERIFIED" ? "SELF_REPORTED" : current.status;
        const reset = status !== current.status && { reviewedById: null, reviewedAt: null, rejectReason: null };

        return ctx.db.credential.update({
          where,
          data: { ...data, ...(newFile && { attachmentId: newFile }), status, ...reset },
          include: withCredentialFile,
        }).catch(credentialWriteError);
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
            where: { id, status: "PENDING" },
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
              action: args.decision === "VERIFIED" ? "verify_credential" : "reject_credential",
              target: "credential",
              targetId: id,
              details: rejectReason ? { reason: rejectReason } : {},
            },
          });
          const credential = await tx.credential.findUniqueOrThrow({ where: { id }, include: withCredentialFile });
          await tx.notification.create({
            data: {
              userId: credential.developerId,
              actorId: admin.id,
              type: "CREDENTIAL_REVIEWED",
              title: `${rejectReason ? "Credential not verified" : "Credential verified"}: ${credential.title}`,
              body: rejectReason
                ? `Reason: ${rejectReason} Edit the credential and upload a new file to send it back to review.`
                : "An admin checked your certificate. It now counts 0.2 toward your profile score.",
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
