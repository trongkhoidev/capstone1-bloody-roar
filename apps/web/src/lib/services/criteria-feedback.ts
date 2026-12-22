import type { IssueCategory, Prisma, PrismaClient } from "@bloody-roar/database";
import { type CriteriaDraft, type CriteriaHistory } from "@bloody-roar/shared/testgen";

const OWN_MIN = 5, SHARED_MIN = 20, SHARED_CLIENTS = 5;

export async function recordCriteriaFeedback(tx: Prisma.TransactionClient, test: { id: string; issueId: string; source: string | null; validation: unknown }, outcome: "KEPT" | "EDITED" | "DROPPED") {
  const draft = (test.validation as { draft?: CriteriaDraft } | null)?.draft;
  if (test.source !== "AI" || !draft) return;
  const issue = await tx.issue.findUniqueOrThrow({ where: { id: test.issueId }, select: { clientId: true, category: true } });
  await tx.criteriaFeedback.upsert({
    where: { testCaseId: test.id },
    create: { testCaseId: test.id, clientId: issue.clientId, category: issue.category, technique: draft.technique, outcome, promptVersion: draft.promptVersion ?? "unknown" },
    update: outcome === "KEPT" ? {} : { outcome },
  });
}

export async function criteriaHistory(db: Pick<PrismaClient, "$queryRaw">, clientId: string, category: IssueCategory): Promise<CriteriaHistory[]> {
  const rows = await db.$queryRaw<(CriteriaHistory & { own: boolean; clients: number })[]>`
    SELECT technique, "clientId" = ${clientId} AS own, count(DISTINCT "clientId")::int AS clients,
      count(*) FILTER (WHERE outcome = 'KEPT')::int AS kept,
      count(*) FILTER (WHERE outcome = 'EDITED')::int AS edited,
      count(*) FILTER (WHERE outcome = 'DROPPED')::int AS dropped
    FROM criteria_feedback WHERE category = ${category}::"IssueCategory"
    GROUP BY technique, own ORDER BY technique`;
  const total = (row: CriteriaHistory) => row.kept + row.edited + row.dropped;
  const own = rows.filter((row) => row.own && total(row) >= OWN_MIN);
  const shared = rows.filter((row) => !row.own && total(row) >= SHARED_MIN && row.clients >= SHARED_CLIENTS && !own.some((item) => item.technique === row.technique));
  return [...own, ...shared].map(({ technique, kept, edited, dropped }) => ({ technique, kept, edited, dropped }));
}
