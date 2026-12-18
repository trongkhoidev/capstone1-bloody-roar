import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@bloody-roar/database";
import { runDisputeAnalysis } from "@bloody-roar/shared/dispute/analyze";

const dir = join(process.cwd(), "src/test/eval/dispute");
const fixtures: Record<string, Fixture> = Object.fromEntries(
  readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => [file, JSON.parse(readFileSync(join(dir, file), "utf8")) as Fixture]),
);

type Fixture = {
  name: string;
  dispute: { id: string; issue: { id: string; messages: Item[]; submissions: Item[]; testCases: Item[] } };
  mockResponse: { findings: { evidenceId: string }[] } & Record<string, unknown>;
  expect: { minClientBps: number; maxClientBps: number; validCitations: number; droppedCitations: number };
};

type Item = { id: string };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(Object.keys(fixtures).sort())("dispute eval %s", (file) => {
  it("parses the report, keeps only supplied citations, and audits each model", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "fake-deep");
    const audit = vi.spyOn(prisma.aILog, "create").mockResolvedValue({} as never);
    const fixture = fixtures[file]!;
    const { issue, id } = fixture.dispute;
    const sources = [
      ...issue.messages.map((row) => ({ ...row, type: "MESSAGE" as const })),
      ...issue.submissions.map((row) => ({ ...row, type: "SUBMISSION" as const })),
      ...issue.testCases.map((row) => ({ ...row, type: "TEST_CASE" as const })),
    ].map((row) => ({ id: row.id, type: row.type, label: row.type, text: JSON.stringify(row) }));
    const findings = fixture.mockResponse.findings.map((f) => ({
      ...f,
      kind: "CLAIM",
      side: "NEUTRAL",
      quote: sources.find((s) => s.id === f.evidenceId)?.text.slice(0, 40) ?? "unknown",
    }));
    const output = {
      ...fixture.mockResponse,
      findings,
      criteria: [],
      integrityConcerns: [],
      agreement: [],
      disagreements: [],
      questionsForAdmin: [],
    };
    const report = await runDisputeAnalysis(
      {
        issueId: issue.id,
        disputeId: id,
        sources,
        criteria: [],
        round: "INITIAL",
        chat: [],
        files: [],
        gaps: [],
        pinned: [],
        pendingResponse: false,
        missingManifest: false,
        rulingHistory: null,
        deliveryDeadline: null,
      },
      {
        models: { flash: "fake-flash", pro: "fake-pro" },
        codex: { model: "gpt-6.2-sol", review: async () => JSON.stringify(output) },
        timeoutMs: 5000,
        fetcher: async () => Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] }),
      },
    );
    const corroboration = {
      id: "verified",
      type: "TEST_RUN" as const,
      label: "Latest run",
      text: "Confirmed current patch test outcome",
    };
    const supported = {
      ...output,
      findings: [
        ...findings.filter((f) => sources.some((s) => s.id === f.evidenceId)),
        {
          evidenceType: "TEST_RUN",
          evidenceId: "verified",
          side: "NEUTRAL",
          kind: "FACT",
          quote: corroboration.text,
          finding: "The current run confirms this outcome.",
        },
      ],
      criteria: [{ id: "AC", verdict: "partially_met", note: "Verified run", evidenceIds: ["verified"] }],
    };
    expect(report.suggestedClientBps).toBeNull();
    expect(report.findings).toHaveLength(fixture.expect.validCitations);
    expect(fixture.mockResponse.findings.length - report.findings.length).toBe(fixture.expect.droppedCitations);
    expect(report.reviews[1]?.report).toBeTruthy();
    expect(audit).toHaveBeenCalledTimes(2);
    const verified = await runDisputeAnalysis(
      {
        issueId: issue.id,
        disputeId: id,
        sources: [...sources, corroboration],
        criteria: [{ id: "AC", text: "Export CSV" }],
        round: "INITIAL",
        chat: [],
        files: [],
        gaps: [],
        pinned: [],
        pendingResponse: false,
        missingManifest: false,
        rulingHistory: null,
        deliveryDeadline: null,
      },
      {
        models: { flash: "fake-flash", pro: "fake-pro" },
        codex: { model: "gpt-6.2-sol", review: async () => JSON.stringify(supported) },
        timeoutMs: 5000,
        fetcher: async () => Response.json({ choices: [{ message: { content: JSON.stringify(supported) } }] }),
      },
    );
    expect(verified.suggestedClientBps).toBeGreaterThanOrEqual(fixture.expect.minClientBps);
    expect(verified.suggestedClientBps).toBeLessThanOrEqual(fixture.expect.maxClientBps);
    expect(verified.reviews[1]?.report).toBeTruthy();
    expect(audit).toHaveBeenCalledTimes(4);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ task: "DEBATE", status: "SUCCESS" }) }),
    );
  });
});
