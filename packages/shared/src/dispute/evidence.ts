import { createHash } from "node:crypto";
import { isUtf8 } from "node:buffer";
import type { Dispute, PrismaClient } from "@bloody-roar/database";
import { z } from "zod";
import { scanAndMask } from "../ai/scanner";
import { canonicalJson, computeEvidenceManifestHash, computeDeliveryHash, type DeliveryManifest } from "../escrow/hashing";
import { submissionPatch, testBundleSha256 } from "../test-runner";
import { acceptanceCriteria } from "../testgen/focus";

const sha = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const mask = (text: string) => scanAndMask(text).content;
const manifestSchema = z.object({
  escrowId: z.string(),
  side: z.enum(["CLIENT", "DEVELOPER"]),
  statement: z.object({ text: z.string(), sha256: z.string() }),
  files: z
    .array(z.object({ key: z.string(), name: z.string(), size: z.number(), mime: z.string(), sha256: z.string() }))
    .max(10),
  chatRange: z.object({ fromMessageId: z.string(), toMessageId: z.string(), transcriptSha256: z.string() }).nullable(),
});

export async function officialEvidence(
  db: Pick<PrismaClient, "evidenceManifest" | "issue" | "escrowProjection">,
  dispute: Pick<Dispute, "id" | "issueId" | "raisedById" | "evidenceManifestHash" | "counterpartyEvidenceHash">,
) {
  const { issueId } = dispute;
  const [parties, escrow, rows] = await Promise.all([
    db.issue.findUniqueOrThrow({ where: { id: issueId }, select: { clientId: true, developerId: true } }),
    db.escrowProjection.findUnique({ where: { issueId }, select: { escrowKey: true } }),
    db.evidenceManifest.findMany({
      where: { issueId, disputeId: dispute.id, onChainEventId: { not: null } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  return rows.flatMap((row) => {
    const parsed = manifestSchema.safeParse(row.manifest);
    if (!parsed.success) return [];
    const manifest = parsed.data;
    const owner = manifest.side === "CLIENT" ? parties.clientId : parties.developerId;
    const hash = owner === dispute.raisedById ? dispute.evidenceManifestHash : dispute.counterpartyEvidenceHash;
    if (
      !owner ||
      owner !== row.submittedById ||
      manifest.side !== row.side ||
      manifest.escrowId !== escrow?.escrowKey ||
      sha(manifest.statement.text) !== manifest.statement.sha256 ||
      hash?.toLowerCase() !== row.manifestHash.toLowerCase() ||
      computeEvidenceManifestHash(manifest).toLowerCase() !== hash.toLowerCase()
    )
      return [];
    return [{ ...row, manifest }];
  });
}

export type Source = {
  id: string;
  type: "TASK" | "DISPUTE" | "MESSAGE" | "SUBMISSION" | "TEST_CASE" | "TEST_RUN" | "EVIDENCE" | "FILE" | "PATCH" | "ESCROW";
  label: string;
  text: string;
  at?: string;
  side?: "CLIENT" | "DEVELOPER";
  url?: string;
  patchSha256?: string;
  submissionId?: string;
};
export type ExtractMedia = (
  bytes: Uint8Array,
  mime: string,
  name: string,
  issueId: string,
  disputeId: string,
) => Promise<string>;
export async function collectDisputeEvidence(
  db: PrismaClient,
  disputeId: string,
  read: (url: string) => Promise<Uint8Array>,
  extract?: ExtractMedia,
) {
  const dispute = await db.dispute.findUniqueOrThrow({
    where: { id: disputeId },
    include: {
      issue: {
        select: {
          id: true,
          title: true,
          description: true,
          clientId: true,
          developerId: true,
          assignedAt: true,
          deliveryDeadline: true,
          category: true,
          testCases: { where: { isApproved: true }, orderBy: { id: "asc" } },
        },
      },
    },
  });
  const { issue, issueId } = dispute;
  const { clientId, developerId, assignedAt } = issue;
  const [manifests, escrow, messages, submissions, draft] = await Promise.all([
    officialEvidence(db, dispute),
    db.escrowProjection.findUnique({ where: { issueId } }),
    developerId
      ? db.message.findMany({
          where: {
            issueId,
            isDeleted: false,
            type: { in: ["TEXT", "FILE"] },
            senderId: { in: [clientId, developerId] },
            conversation: { kind: "ISSUE_WORK", participants: { some: { userId: developerId, role: "DEVELOPER" } } },
            ...(assignedAt ? { createdAt: { gte: assignedAt } } : {}),
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            senderId: true,
            createdAt: true,
            content: true,
            type: true,
            editedAt: true,
            afterDispute: true,
          },
        })
      : [],
    developerId
      ? db.submission.findMany({
          where: {
            issueId,
            developerId,
            status: { notIn: ["DRAFT", "PENDING_CHAIN"] },
            OR: [{ status: { not: "SUPERSEDED" } }, { onChainEventId: { not: null } }],
          },
          orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
          include: {
            testRuns: {
              select: {
                id: true,
                status: true,
                patchSha256: true,
                bundleSha256: true,
                results: true,
                log: true,
                createdAt: true,
              },
              where: { kind: "SUBMISSION" },
              orderBy: { createdAt: "desc" },
              take: 1,
            },
          },
        })
      : [],
    dispute.challengedAt && dispute.initialDecisionHash
      ? db.rulingDraft.findUnique({ where: { decisionHash: dispute.initialDecisionHash }, select: { rationale: true } })
      : null,
  ]);
  const sources: Source[] = [];
  const gaps: string[] = [];
  const add = (source: Source) => sources.push({ ...source, label: mask(source.label), text: mask(source.text) });
  add({ id: issueId, type: "TASK", label: issue.title, text: issue.description });
  const raiser = dispute.raisedById === clientId ? "CLIENT" : "DEVELOPER";
  const raised = (dispute.raisedAt ?? dispute.createdAt).toISOString();
  add({
    id: disputeId,
    type: "DISPUTE",
    label: "Dispute opened",
    at: raised,
    side: raiser,
    text: dispute.evidenceManifestHash ? "See the opening statement" : dispute.reason,
  });
  if (escrow)
    add({
      id: escrow.id,
      type: "ESCROW",
      label: "Escrow funded",
      at: escrow.depositedAt.toISOString(),
      text: JSON.stringify({
        deliveryDeadline: escrow.deliveryDeadline,
        reviewDeadline: escrow.reviewDeadline,
        deliveryHash: escrow.deliveryHash,
        phase: escrow.phase,
        externalDelivery: escrow.externalDelivery,
      }),
    });
  const chat: Source[] = messages.map((m) => ({
    id: m.id,
    type: "MESSAGE",
    label: m.type === "FILE" ? "Attachment shared (content not inspected)" : m.editedAt ? "Edited message" : "Message",
    side: m.senderId === clientId ? "CLIENT" : "DEVELOPER",
    text: m.type === "FILE" ? "[Attachment shared]" : mask(m.content),
    at: m.createdAt.toISOString(),
  }));
  const files: { id: string; name: string; side: string; status: string; integrity: string }[] = [];
  const pendingResponse =
    !dispute.counterpartyEvidenceHash && !!dispute.evidenceResponseDeadline && dispute.evidenceResponseDeadline > new Date();
  if (pendingResponse) gaps.push("Awaiting counterparty response");
  const missingManifest =
    manifests.length !== [dispute.evidenceManifestHash, dispute.counterpartyEvidenceHash].filter(Boolean).length;
  if (missingManifest) gaps.push("An on-chain statement is missing or failed integrity checks");
  let remaining = 200 * 1024;
  const pinned = new Set<string>();
  for (const { id, manifest, createdAt } of manifests) {
    const { side, statement, chatRange } = manifest;
    add({
      id,
      type: "EVIDENCE",
      label: side === raiser ? "Opening statement" : "Counterparty statement",
      side,
      text: statement.text,
      at: createdAt.toISOString(),
    });
    if (chatRange) {
      const first = messages.findIndex((m) => m.id === chatRange.fromMessageId);
      const last = messages.findIndex((m) => m.id === chatRange.toMessageId);
      const transcript = messages
        .slice(first, last + 1)
        .map(({ id, senderId, content, createdAt }) => ({ id, senderId, content, createdAt: createdAt.toISOString() }));
      if (first < 0 || last < first || sha(canonicalJson(transcript)) !== chatRange.transcriptSha256)
        gaps.push(side + " chat selection could not be verified");
      else transcript.forEach((m) => pinned.add(m.id));
    }
    for (const [index, file] of manifest.files.entries()) {
      const item = { id: id + "-" + index, name: mask(file.name), side, status: "Manual review", integrity: "Unchecked" };
      files.push(item);
      if (file.size > 10 * 1024 * 1024 || remaining <= 0) {
        item.status = "Size limit";
        continue;
      }
      const url =
        new URL(file.key, "http://localhost").pathname === "/api/uploads"
          ? file.key
          : "/api/uploads?key=" + encodeURIComponent(file.key);
      const bytes = await read(url).catch(() => null);
      if (!bytes) {
        item.status = "Unavailable";
        continue;
      }
      if (bytes.length !== file.size || sha(bytes) !== file.sha256.toLowerCase()) {
        item.integrity = "Mismatch";
        continue;
      }
      item.integrity = "Verified";
      const textFile = file.mime.startsWith("text/") || /\.(log|md|json|txt|csv|diff|patch|ts|js|py)$/i.test(file.name);
      if (textFile && bytes.length > 50 * 1024) {
        item.status = "Size limit";
        continue;
      }
      const text = textFile
        ? isUtf8(bytes) && !bytes.includes(0)
          ? Buffer.from(bytes).toString("utf8")
          : ""
        : await extract?.(bytes, file.mime, file.name, issueId, disputeId).catch(() => "");
      if (!text?.trim()) continue;
      const safe = Buffer.from(mask(text));
      const limited = safe.subarray(0, Math.min(remaining, 50 * 1024));
      item.status = file.mime === "video/mp4" || limited.length < safe.length ? "Partial" : "Analyzed";
      remaining -= limited.length;
      add({
        id: item.id,
        type: "FILE",
        label: file.name,
        side,
        text: limited.toString("utf8"),
        at: createdAt.toISOString(),
      });
    }
  }
  for (const message of chat) if (pinned.has(message.id)) message.label = "Cited · " + message.label;
  for (const f of files) if (f.status !== "Analyzed") gaps.push(f.name + " · " + f.status + " · " + f.integrity);
  const criteria = acceptanceCriteria(issue.description).map((text, i) => ({ id: "AC-" + (i + 1), text }));
  for (const test of issue.testCases) {
    const text = [test.title, test.description, test.given, test.when, test.then, test.priority].join(" · ");
    add({ type: "TEST_CASE", id: test.id, label: test.title, text });
    if (!criteria.some((c) => c.id === test.criterionRef)) criteria.push({ id: test.id, text });
  }
  const current = submissions.find(
    (s) =>
      s.status !== "SUPERSEDED" &&
      (!escrow?.deliveryHash || escrow.deliveryHash.toLowerCase() === s.deliveryHash?.toLowerCase()),
  );
  for (const s of submissions) {
    const url = s.pullRequestUrl && /^https:\/\/github\.com\//i.test(s.pullRequestUrl) ? s.pullRequestUrl : undefined;
    add({
      id: s.id,
      type: "SUBMISSION",
      label: s === current ? "Current submission" : "Previous submission",
      at: s.submittedAt.toISOString(),
      side: "DEVELOPER",
      ...(url ? { url } : {}),
      text: JSON.stringify({
        description: s.description,
        status: s.status,
        commit: s.commitSha,
        reviewNotes: s.reviewNotes,
        deliveryHash: s.deliveryHash,
      }),
    });
  }
  if (!current) gaps.push("No matching current submission");
  if (current) {
    const manifest = current.manifest as DeliveryManifest | null;
    const valid =
      manifest &&
      Array.isArray(manifest.attachments) &&
      manifest.issueId === issueId &&
      manifest.submissionId === current.id &&
      manifest.descriptionSha256 === sha(current.description ?? "") &&
      (manifest.commitSha ?? "") === (current.commitSha ?? "") &&
      (manifest.prUrl ?? "") === (current.pullRequestUrl ?? "") &&
      computeDeliveryHash(manifest).toLowerCase() === current.deliveryHash?.toLowerCase();
    const patch = valid ? await submissionPatch(db, current) : null;
    const bytes = patch ? await read(patch.fileUrl).catch(() => null) : null;
    const verified = bytes && patch && sha(bytes) === patch.sha256 && isUtf8(bytes);
    if (verified) {
      add({
        id: current.id + "-patch",
        type: "PATCH",
        patchSha256: patch.sha256!,
        submissionId: current.id,
        label: "Verified patch",
        text: mask(Buffer.from(bytes).toString("utf8")).slice(0, 60000),
      });
      if (bytes.length > 60000) gaps.push("Patch may be truncated");
    } else gaps.push("Patch unavailable or unverified");
    const run = current.testRuns[0];
    if (
      run &&
      ["PASSED", "FAILED"].includes(run.status) &&
      verified &&
      run.patchSha256 === patch.sha256 &&
      run.bundleSha256 === testBundleSha256(issue.testCases.filter((t) => t.testCode !== null))
    ) {
      add({
        id: run.id,
        type: "TEST_RUN",
        patchSha256: run.patchSha256!,
        submissionId: current.id,
        label: "Submission tests · " + run.status,
        at: run.createdAt.toISOString(),
        text: JSON.stringify({
          submissionId: current.id,
          status: run.status,
          results: run.results,
          log: run.log?.slice(-2000),
        }).slice(0, 16000),
      });
    } else gaps.push("No verified test result for this patch and approved test bundle");
  }
  const rulingHistory = dispute.challengedAt
    ? {
        decisionHash: dispute.initialDecisionHash,
        proposedClientBps: dispute.proposedClientBps,
        proposedAt: dispute.proposedAt,
        rationale: mask(draft?.rationale ?? ""),
        challengedAt: dispute.challengedAt,
        challenger: dispute.challengedById === clientId ? "CLIENT" : "DEVELOPER",
      }
    : null;
  return {
    issueId,
    disputeId,
    sources,
    chat,
    files,
    gaps,
    criteria: criteria.map((c) => ({ ...c, text: mask(c.text) })),
    pinned: [...pinned],
    rulingHistory,
    pendingResponse,
    missingManifest,
    deliveryDeadline: escrow?.deliveryDeadline ?? issue.deliveryDeadline,
    round: rulingHistory ? "FINAL" : "INITIAL",
  };
}
