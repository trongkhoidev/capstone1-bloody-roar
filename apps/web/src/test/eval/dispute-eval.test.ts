import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@bloody-roar/database";
import { runDisputeAnalysis } from "@bloody-roar/shared/dispute/analyze";

const dir = join(process.cwd(), "src/test/eval/dispute");
const fixtures: Record<string, Fixture> = Object.fromEntries(
  readdirSync(dir).filter((file) => file.endsWith(".json")).map((file) => [file, JSON.parse(readFileSync(join(dir, file), "utf8")) as Fixture]),
);

type Fixture = {
  name: string;
  dispute: { id: string; issue: { id: string; messages: Item[]; submissions: Item[]; testCases: Item[] } };
  mockResponse: { findings: unknown[] } & Record<string, unknown>;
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
    vi.stubEnv("GEMINI_API_KEYS", "fake-google");
    const audit = vi.spyOn(prisma.aILog, "create").mockResolvedValue({} as never);
    const fixture = fixtures[file]!;
    const { issue, id } = fixture.dispute;
    const knownEvidenceIds = new Set([id, issue.id, ...[...issue.messages, ...issue.submissions, ...issue.testCases].map(item => item.id)]);
    const output = { ...fixture.mockResponse, criteria: [], integrityConcerns: [], agreement: [], disagreements: [], questionsForAdmin: [] };
    const report = await runDisputeAnalysis({
      issueId: issue.id, disputeId: id, content: JSON.stringify(fixture.dispute), criterionIds: [], knownEvidenceIds, round: "INITIAL",
    }, {
      models: { flash: "fake-flash", gemini: "fake-gemini", pro: "fake-pro" }, timeoutMs: 5000,
      fetcher: async () => Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] }),
    });
    expect(report.suggestedClientBps).toBeGreaterThanOrEqual(fixture.expect.minClientBps);
    expect(report.suggestedClientBps).toBeLessThanOrEqual(fixture.expect.maxClientBps);
    expect(report.findings).toHaveLength(fixture.expect.validCitations);
    expect(fixture.mockResponse.findings.length - report.findings.length).toBe(fixture.expect.droppedCitations);
    expect(audit).toHaveBeenCalledTimes(3);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ task: "DEBATE", status: "SUCCESS" }) }));
  });
});
