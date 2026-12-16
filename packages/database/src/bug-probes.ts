import { createHash } from "node:crypto";
import type { Prisma, TestFramework } from "@prisma/client";

export const probeVersion = "runner3-call-v2";
type Coordinates = { id: string; attempt: number; sha256: string | null; framework: TestFramework | null };
type Target = { file: string; export: string; args: string[] } | { title: string; imports: { file: string; names: string[] }[]; body: string };

export function probeCallHash(call: Target) {
  const key = "body" in call ? ["scenario", call.title, call.imports, call.body] : [call.file, call.export, call.args];
  return createHash("sha256").update(JSON.stringify(key)).digest("hex");
}

export function probeScope(issueId: string, ownerId: string, source: Coordinates) {
  if (!source.sha256 || !source.framework) throw new Error("Source is incomplete");
  return { issueId, ownerId, snapshotId: source.id, sourceAttempt: source.attempt, sourceSha256: source.sha256, framework: source.framework, version: probeVersion };
}

export async function validBugProbes(tx: Prisma.TransactionClient, issueId: string, ownerId: string, source: Coordinates, examples: { probeId: string; call: Target; actual: string }[]) {
  const rows = await tx.bugProbe.findMany({ where: { ...probeScope(issueId, ownerId, source), status: "DONE", id: { in: examples.map(e => e.probeId) } } });
  return examples.every(e => rows.some(row => row.id === e.probeId && row.actual === e.actual && row.callHash === probeCallHash(e.call)));
}
