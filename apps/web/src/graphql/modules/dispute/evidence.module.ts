import { officialEvidence } from "@bloody-roar/shared/dispute/evidence";
import { createHash } from "node:crypto";
import { type Prisma, type EscrowProjection } from "@bloody-roar/database";
import { canonicalJson, computeEvidenceManifestHash, type EvidenceManifest } from "@bloody-roar/shared/escrow";
import { builder } from "../../builder";
import { requireAdmin, requireAuth, type GraphQLContext } from "../../context";
import { gqlError } from "../../errors";
import { guardMessage } from "../../../ai/guard/service";
import { readChainTime } from "../../../lib/escrow/chain-time";
import { createPreparedCall, escrowTarget } from "../../../lib/escrow/prepare";
import { getDownloadUrl, putObject } from "../../../lib/storage";
import { PreparedCallRef } from "../escrow/release.module";

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
const EvidenceRef = builder.prismaObject("EvidenceManifest", { fields: (t) => ({
  id: t.exposeID("id"), manifestHash: t.exposeString("manifestHash"), storageKey: t.exposeString("storageKey"), side: t.exposeString("side"),
}) });
const ChatRangeInput = builder.inputType("EvidenceChatRangeInput", { fields: (t) => ({
  fromMessageId: t.id({ required: true }), toMessageId: t.id({ required: true }),
}) });

async function partyProjection(ctx: GraphQLContext, issueId: string) {
  const user = requireAuth(ctx);
  const projection = await ctx.db.escrowProjection.findUnique({ where: { issueId } });
  if (!projection?.escrowKey) throw gqlError("This bounty has no escrow yet", "NOT_FOUND");
  const target = escrowTarget();
  if (projection.chainId !== target.chainId || projection.contractAddress.toLowerCase() !== target.contractAddress.toLowerCase())
    throw gqlError("Escrow does not match the configured contract", "ESCROW_CHAIN_MISMATCH");
  const wallet = user.walletAddress.toLowerCase();
  const side = wallet === projection.client.toLowerCase() ? "CLIENT" : wallet === projection.developer.toLowerCase() ? "DEVELOPER" : null;
  if (!side) throw gqlError("Only the parties can submit evidence", "FORBIDDEN");
  return { user, projection: { ...projection, escrowKey: projection.escrowKey }, wallet, side } as const;
}

async function assertEvidenceWindow(projection: EscrowProjection, wallet: string): Promise<void> {
  if (projection.phase === "FUNDED") return;
  if (projection.phase !== "DISPUTED") throw gqlError("This dispute is not accepting evidence", "INVALID_PHASE");
  if (!projection.disputeRaisedBy || projection.disputeRaisedBy.toLowerCase() === wallet)
    throw gqlError("Only the other party can add evidence now", "FORBIDDEN");
  if (projection.counterpartyEvidenceHash || !projection.disputeRaisedAt)
    throw gqlError("Evidence was already submitted or the evidence window is missing", "INVALID_PHASE");
  if (await readChainTime(projection.chainId) >= new Date(projection.disputeRaisedAt.getTime() + 72 * 3_600_000))
    throw gqlError("The evidence window has closed", "DEADLINE_PASSED");
}

builder.mutationField("createEvidenceManifest", (t) => t.field({
  type: EvidenceRef,
  args: { issueId: t.arg.id({ required: true }), statement: t.arg.string({ required: true }), attachmentIds: t.arg.idList(), chatRange: t.arg({ type: ChatRangeInput }) },
  resolve: async (_root, args, ctx) => {
    const { user, projection, wallet, side } = await partyProjection(ctx, String(args.issueId));
    await assertEvidenceWindow(projection, wallet);
    if (args.statement.length < 10 || args.statement.length > 5000) throw gqlError("Evidence must be 10–5000 characters", "BAD_USER_INPUT");
    const ids = args.attachmentIds?.map(String) ?? [];
    if (ids.length > 10 || new Set(ids).size !== ids.length) throw gqlError("Invalid evidence file", "INVALID_ATTACHMENT");
    const files = await ctx.db.attachment.findMany({ where: { id: { in: ids }, issueId: projection.issueId!, uploaderId: user.id, purpose: "EVIDENCE", status: "ATTACHED" } });
    if (files.length !== ids.length || files.some((file) => !file.sha256 || !/^[a-fA-F0-9]{64}$/.test(file.sha256)))
      throw gqlError("Invalid evidence file", "INVALID_ATTACHMENT");
    let chatRange: EvidenceManifest["chatRange"] = null;
    if (args.chatRange) {
      const fromMessageId = String(args.chatRange.fromMessageId), toMessageId = String(args.chatRange.toMessageId);
      const issue = await ctx.db.issue.findUniqueOrThrow({ where: { id: projection.issueId! }, select: { clientId: true, developerId: true, assignedAt: true } });
      if (!issue.developerId) throw gqlError("No current developer", "BAD_USER_INPUT");
      const scope = {
        issueId: projection.issueId!, isDeleted: false, senderId: { in: [issue.clientId, issue.developerId] },
        conversation: { kind: "ISSUE_WORK" as const, participants: { some: { userId: issue.developerId, role: "DEVELOPER" as const } } },
        ...(issue.assignedAt ? { createdAt: { gte: issue.assignedAt } } : {}),
      };
      const [from, to] = await Promise.all([ctx.db.message.findFirst({ where: { id: fromMessageId, ...scope } }), ctx.db.message.findFirst({ where: { id: toMessageId, ...scope } })]);
      if (!from || !to || from.conversationId !== to.conversationId || from.createdAt > to.createdAt) throw gqlError("Invalid chat range", "BAD_USER_INPUT");
      const messages = await ctx.db.message.findMany({ where: { ...scope, conversationId: from.conversationId, type: { in: ["TEXT", "FILE"] }, createdAt: { gte: from.createdAt, lte: to.createdAt } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, senderId: true, content: true, createdAt: true } });
      const first = messages.findIndex(m => m.id === from.id);
      const last = messages.findIndex(m => m.id === to.id);
      if (first < 0 || last < first) throw gqlError("Invalid chat range", "BAD_USER_INPUT");
      const transcript = messages.slice(first, last + 1).map(({ id, senderId, content, createdAt }) => ({ id, senderId, content, createdAt: createdAt.toISOString() }));
      chatRange = { fromMessageId, toMessageId, transcriptSha256: sha256(canonicalJson(transcript)) };
    }
    const text = (await guardMessage(args.statement, { issueId: projection.issueId! })).content;
    const byId = new Map(files.map((file) => [file.id, file]));
    const manifest: EvidenceManifest = { escrowId: projection.escrowKey, side, statement: { text, sha256: sha256(text) },
      files: ids.map((id) => { const file = byId.get(id)!; return { key: file.fileUrl, sha256: file.sha256!, mime: file.fileMime, size: file.fileSize, name: file.fileName }; }), chatRange };
    const manifestHash = computeEvidenceManifestHash(manifest);
    const existing = await ctx.db.evidenceManifest.findUnique({ where: { manifestHash } });
    if (existing) return existing;
    const storageKey = `manifests/${projection.issueId}/${manifestHash}.json`;
    await putObject(storageKey, Buffer.from(canonicalJson(manifest), "utf8"), "application/json");
    return ctx.db.evidenceManifest.upsert({ where: { manifestHash }, update: {}, create: { issueId: projection.issueId!, side, submittedById: user.id, manifest: manifest as unknown as Prisma.InputJsonValue, manifestHash, storageKey } });
  },
}));

for (const [field, method] of [["prepareRaiseDispute", "raiseDispute"], ["prepareSubmitCounterpartyEvidence", "submitCounterpartyEvidence"]] as const) {
  builder.mutationField(field, (t) => t.field({
    type: PreparedCallRef, args: { issueId: t.arg.id({ required: true }), manifestId: t.arg.id({ required: true }) },
    resolve: async (_root, args, ctx) => {
      const { user, projection, wallet, side } = await partyProjection(ctx, String(args.issueId));
      if (method === "raiseDispute") {
        if (projection.phase !== "FUNDED") throw gqlError("Escrow is not in a disputable state", "INVALID_PHASE");
        if (!projection.deliveryHash) throw gqlError("A dispute can be opened only after a Submission is on-chain", "NO_DELIVERY");
        if (await readChainTime(projection.chainId) >= projection.reviewDeadline) throw gqlError("The review window has closed", "REVIEW_WINDOW_CLOSED");
      }
      if (method === "submitCounterpartyEvidence") {
        if (projection.phase !== "DISPUTED") throw gqlError("This dispute is not accepting evidence", "INVALID_PHASE");
        await assertEvidenceWindow(projection, wallet);
      }
      const manifest = await ctx.db.evidenceManifest.findUnique({ where: { id: String(args.manifestId) } });
      if (!manifest || manifest.issueId !== projection.issueId || manifest.submittedById !== user.id || manifest.side !== side)
        throw gqlError("Evidence does not belong to the sender or this bounty", "FORBIDDEN");
      return createPreparedCall(ctx.db, { userId: user.id, issueId: projection.issueId, escrowKey: projection.escrowKey, method, args: { escrowId: projection.escrowKey, evidenceManifestHash: manifest.manifestHash } });
    },
  }));
}


type EvidenceFile = EvidenceManifest["files"][number] & { downloadUrl: string };
const EvidenceFileRef = builder.objectRef<EvidenceFile>("EvidenceFile").implement({ fields: (t) => ({
  key: t.exposeString("key"), sha256: t.exposeString("sha256"), mime: t.exposeString("mime"), size: t.exposeInt("size"), name: t.exposeString("name"), downloadUrl: t.exposeString("downloadUrl"),
}) });
const EvidenceViewRef = builder.objectRef<{ id: string; side: string; manifestHash: string; statement: string; submittedById: string; files: EvidenceFile[] }>("EvidenceView").implement({ fields: (t) => ({
  id: t.exposeID("id"), side: t.exposeString("side"), manifestHash: t.exposeString("manifestHash"), statement: t.exposeString("statement"), submittedById: t.exposeString("submittedById"),
  files: t.field({ type: [EvidenceFileRef], resolve: (view) => view.files }),
}) });

builder.queryField("evidenceFiles", (t) => t.field({
  type: [EvidenceViewRef], args: { issueId: t.arg.id({ required: true }) },
  resolve: async (_root, args, ctx) => {
    const admin = requireAdmin(ctx), issueId = String(args.issueId);
    const dispute = await ctx.db.dispute.findUnique({ where: { issueId } });
    if (!dispute) throw gqlError("Dispute not found", "NOT_FOUND");
    const manifests = await officialEvidence(ctx.db, dispute);
    const views = await Promise.all(manifests.map(async (row) => {
      const manifest = row.manifest as unknown as EvidenceManifest;
      const files = await Promise.all((manifest.files ?? []).map(async (file) => {
        const parsed = new URL(file.key, "http://localhost");
        const key = parsed.pathname === "/api/uploads" ? parsed.searchParams.get("key") : file.key;
        if (!key) throw new Error("Evidence file has no storage key");
        return { ...file, downloadUrl: await getDownloadUrl(key, 120) };
      }));
      return { id: row.id, statement: manifest.statement.text, side: row.side, manifestHash: row.manifestHash, submittedById: row.submittedById, files };
    }));
    await ctx.db.adminLog.create({ data: { adminId: admin.id, action: "view_evidence", target: "issue", targetId: issueId } });
    return views;
  },
}));
