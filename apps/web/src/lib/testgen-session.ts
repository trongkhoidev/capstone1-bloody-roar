import { randomUUID } from "node:crypto";

// shortcut: per process, like rate-limit.ts; a restart or a second instance charges the next step to the AI quota, move to a shared store before scaling out.
type Session = { userId: string; issueId: string; expiresAt: number; used: Record<Step, number> };
type Step = "round" | "probe" | "draft";

const LIMITS: Record<Step, number> = { round: 3, probe: 4, draft: 1 };
const TTL_MS = 30 * 60_000;
const sessions = new Map<string, Session>();

export function openTestgenSession(userId: string, issueId: string): string {
  const now = Date.now();
  for (const [id, session] of sessions) if (session.expiresAt <= now) sessions.delete(id);
  const id = randomUUID();
  sessions.set(id, { userId, issueId, expiresAt: now + TTL_MS, used: { round: 0, probe: 0, draft: 0 } });
  return id;
}

export function spendTestgenSession(id: string | null | undefined, userId: string, issueId: string, step: Step): boolean {
  const session = id ? sessions.get(id) : undefined;
  if (!session || session.userId !== userId || session.issueId !== issueId || session.expiresAt <= Date.now() || session.used[step] >= LIMITS[step]) return false;
  session.used[step] += 1;
  return true;
}

export function testgenSessionRounds(id: string | null | undefined): number {
  return (id && sessions.get(id)?.used.round) || 0;
}
