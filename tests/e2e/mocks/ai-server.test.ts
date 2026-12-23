import { afterAll, expect, test } from "bun:test";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { runDisputeAnalysis } from "@bloody-roar/shared/dispute/analyze";
import { disputeModels } from "../../../apps/worker/src/jobs/dispute-cli";
import { startAiMock } from "./ai-server";

const mock = startAiMock();
afterAll(() => mock.server.stop(true));

async function complete(system: string, user = "") {
  const response = await fetch("http://127.0.0.1:4019/chat/completions", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  expect(response.status).toBe(200);
  const body = await response.json() as { choices: Array<{ message: { content: string } }> };
  return JSON.parse(body.choices[0]!.message.content);
}

test("mock responds to each supported AI workload and counts requests", async () => {
  expect((await complete("sensitiveValues")).sensitiveValues).toEqual([]);
  expect((await complete("testCases")).testCases).toHaveLength(3);
  const report = await complete("suggestedClientBps", JSON.stringify({ sources: [{ id: "issue-1", type: "TASK", text: "Fix the fee" }], criteria: [] }));
  expect(report.findings[0].evidenceId).toBe("issue-1");
  expect(mock.calls).toBe(3);
});

test("model router uses the mock without contacting other providers", async () => {
  process.env.AI_BASE_URL = "http://127.0.0.1:4019";
  process.env.AI_API_KEY = "";
  process.env.GROQ_API_KEY = "";
  process.env.OPENAI_API_KEY = "";
  const { completeAI } = await import("../../../apps/web/src/ai/model-router");
  const result = await completeAI({
    task: "GUARD", jsonMode: true,
    messages: [{ role: "system", content: "sensitiveValues" }, { role: "user", content: "test" }],
  }, { audit: async () => undefined });
  expect(JSON.parse(result.text)).toEqual({ sensitiveValues: [] });
  expect(result.provider).toBe("custom");
  expect(mock.calls).toBe(4);
});

test.skipIf(!process.env.TEST_DATABASE_URL)("the fake Codex and Claude CLIs give the dispute analysis three reviews and a judgment", async () => {
  assertTestDatabase(process.env.DATABASE_URL);
  const saved = { PATH: process.env.PATH, DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY, DISPUTE_JUDGE: process.env.DISPUTE_JUDGE };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign((_input: Parameters<typeof fetch>[0], init?: RequestInit) => originalFetch("http://127.0.0.1:4019/chat/completions", init), originalFetch);
  Object.assign(process.env, { PATH: `${import.meta.dir}/bin:${saved.PATH}`, DEEPSEEK_API_KEY: "fake-deepseek", DISPUTE_JUDGE: "claude" });
  try {
    const report = await runDisputeAnalysis({
      issueId: "task", disputeId: "dispute", sources: [{ id: "task", type: "TASK", label: "Task", text: "Fix the fee rounding" }],
      criteria: [{ id: "AC-1", text: "Fees round up" }], chat: [], files: [], gaps: [], pinned: [], pendingResponse: false,
      missingManifest: false, rulingHistory: null, deliveryDeadline: null, round: "INITIAL",
    }, { ...disputeModels(), timeoutMs: 30_000 });
    expect(report).toMatchObject({ version: 3, degraded: false, criteria: [{ id: "AC-1" }] });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}, 60_000);
