import { afterAll, beforeAll, expect, test } from "bun:test";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { runDisputeAnalysis } from "@bloody-roar/shared/dispute/analyze";

const models = { flash: "fake-flash", pro: "fake-pro", gemini: "fake-gemini" };
const evidence = {
  issueId: "task", disputeId: crypto.randomUUID(), content: "<evidence>same evidence</evidence>",
  criterionIds: ["AC-1"], knownEvidenceIds: new Set(["task"]), round: "INITIAL" as "INITIAL" | "FINAL",
};
const original = { DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY, GEMINI_API_KEYS: process.env.GEMINI_API_KEYS };
beforeAll(() => {
  if (process.env.TEST_DATABASE_URL) assertTestDatabase(process.env.DATABASE_URL);
  process.env.DEEPSEEK_API_KEY = "fake-secret";
  process.env.GEMINI_API_KEYS = "fake-google";
});
afterAll(async () => {
  for (const [key, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  if (process.env.TEST_DATABASE_URL) await prisma.aILog.deleteMany({ where: { disputeId: evidence.disputeId } });
});

type Request = { model: string; messages: { content: string }[]; reasoning_effort?: string };
const answer = (model: string) => ({
  summary: `An independent assessment of the delivery by ${model === models.flash ? "first" : "second"} reader.`,
  suggestedClientBps: 2500, confidenceScore: 0.75,
  findings: ["task", "invented"].map(evidenceId => ({ evidenceType: "TASK", evidenceId, side: "CLIENT", finding: "The task describes the change." })),
  criteria: [{ id: "AC-1", verdict: "met", evidenceIds: ["task", "invented"], note: "Done" }],
  integrityConcerns: [], missingEvidence: [], reasoning: "The delivered changes meet most of the described requirements.",
  agreement: [], disagreements: [], questionsForAdmin: [],
});

function analyze(
  reply: (model: string) => unknown = answer,
  options: { models?: typeof models & { geminiFallback?: string }; retryDelaysMs?: [number, number] } = {},
) {
  const requests: Request[] = [];
  const fetcher = async (_url: unknown, init?: RequestInit) => {
    const request = JSON.parse(String(init?.body)) as Request;
    requests.push(request);
    const result = reply(request.model);
    if (result instanceof Response) return result;
    return Response.json({ choices: [{ message: { content: typeof result === "string" ? result : JSON.stringify(result) } }] });
  };
  const result = runDisputeAnalysis(evidence, {
    models: options.models ?? models, timeoutMs: 5000,
    retryDelaysMs: options.retryDelaysMs ?? [1, 1], fetcher: fetcher as typeof fetch,
  });
  return { requests, result };
}

test("reviewers see identical evidence and the judge sees only anonymous, verified reviews", async () => {
  const { result, requests } = analyze(model => ({
    ...answer(model), reasoning: `According to ${model}, the patch implements most of the requested changes.`,
  }));
  const report = await result;
  expect(report).toMatchObject({ version: 2, degraded: false, final: { provider: "deepseek", model: models.pro } });
  expect(requests.map(r => r.model)).toEqual([models.flash, models.gemini, models.pro]);
  expect(requests[0]!.messages).toEqual(requests[1]!.messages);
  expect(requests[2]!.reasoning_effort).toBe("high");
  const judge = JSON.stringify(requests[2]!.messages);
  for (const expected of ["same evidence", "Reviewer A", "Reviewer B", "first reader", "second reader"]) expect(judge).toContain(expected);
  for (const hidden of [...Object.values(models), "invented"]) expect(judge).not.toContain(hidden);
  expect(report.findings.map(f => f.evidenceId)).toEqual(["task"]);
  expect(report.reviews[0]!.report?.criteria[0]!.evidenceIds).toEqual(["task"]);
});

test("the judge is told a challenged dispute is the final round and must review the first ruling", async () => {
  const requests: Request[] = [];
  const fetcher = async (_url: unknown, init?: RequestInit) => {
    const request = JSON.parse(String(init?.body)) as Request;
    requests.push(request);
    return Response.json({ choices: [{ message: { content: JSON.stringify(answer(request.model)) } }] });
  };
  await runDisputeAnalysis({ ...evidence, round: "FINAL" }, { models, timeoutMs: 5000, fetcher: fetcher as typeof fetch });
  const prompt = (index: number) => requests[index]!.messages.map(m => m.content).join("\n");
  expect(prompt(2)).toMatch(/FINAL round[\s\S]*first ruling/);
  expect(prompt(0)).not.toContain("FINAL round");
});

const split = (a: number, b: number, judge = 0.9) => (model: string) => ({
  ...answer(model), confidenceScore: model === models.pro ? judge : 0.8,
  suggestedClientBps: model === models.flash ? a : model === models.gemini ? b : 5000,
});

test("reviewers 3000 bps apart cap the judge's confidence at 0.6 and flag a split decision", async () => {
  const report = await analyze(split(7000, 4000)).result;
  expect(report).toMatchObject({ confidenceScore: 0.6, splitDecision: true });
});

test("reviewers 500 bps apart leave the judge's confidence alone", async () => {
  const report = await analyze(split(5000, 4500)).result;
  expect(report).toMatchObject({ confidenceScore: 0.9, splitDecision: false });
});

test("a judge that is already unsure keeps its lower confidence", async () => {
  expect((await analyze(split(7000, 4000, 0.4)).result).confidenceScore).toBe(0.4);
});

test("a missing reviewer caps confidence and flags a split decision", async () => {
  const report = await analyze(model => model === models.gemini ? failure() : split(5000, 5000)(model)).result;
  expect(report).toMatchObject({ confidenceScore: 0.6, splitDecision: true, degraded: true });
});

test("the judge prompt asks for its own confidence, not a reviewer's", async () => {
  const { result, requests } = analyze();
  await result;
  expect(JSON.stringify(requests[2]!.messages)).toMatch(/own confidence[\s\S]*not copy a reviewer/i);
});

const failure = () => new Response("fake-google fake-secret", { status: 403 });
test("one failed reviewer yields a degraded report with a masked error", async () => {
  const report = await analyze(model => model === models.gemini ? failure() : answer(model)).result;
  expect(report.degraded).toBe(true);
  expect(report.reviews[1]?.report).toBeNull();
  expect(report.reviews[1]?.error).toContain("[REDACTED]");
  expect(JSON.stringify(report)).not.toMatch(/fake-google|fake-secret/);
});

test("both reviewers failing skips the judge", async () => {
  const { result, requests } = analyze(failure);
  await expect(result).rejects.toThrow();
  expect(requests).toHaveLength(2);
});

test("judge failure rejects the analysis", async () => {
  await expect(analyze(model => model === models.pro ? failure() : answer(model)).result).rejects.toThrow();
});

test.each([-1, 10001, 1.5])("rejects invalid judge split %d after one retry", async suggestedClientBps => {
  const { result, requests } = analyze(model => model === models.pro ? { ...answer(model), suggestedClientBps } : answer(model));
  await expect(result).rejects.toThrow();
  expect(requests.filter(r => r.model === models.pro)).toHaveLength(2);
});

test("retries bad JSON and incomplete or duplicate criterion coverage", async () => {
  let first = true;
  const { result, requests } = analyze(model => {
    const report = answer(model);
    if (model === models.gemini) return { ...report, criteria: [...report.criteria, ...report.criteria] };
    if (first) { first = false; return "invalid"; }
    return report;
  });
  expect((await result).degraded).toBe(true);
  expect(requests.filter(r => r.model === models.flash)).toHaveLength(2);
  expect(requests.filter(r => r.model === models.gemini)).toHaveLength(3);
});

test("a busy reviewer gets one more try before the report degrades", async () => {
  let busy = 1;
  const { result, requests } = analyze(model => model === models.gemini && busy-- > 0
    ? Response.json({ error: { code: 503, message: "high demand" } }, { status: 503 })
    : answer(model));
  expect(await result).toMatchObject({ degraded: false });
  expect(requests.map(r => r.model)).toEqual([models.flash, models.gemini, models.gemini, models.pro]);
});

const withFallback = { ...models, geminiFallback: "fake-gemini-lite" };

test("an overloaded Gemini model is retried on the fallback model, which the report names", async () => {
  const { result, requests } = analyze(model => model === models.gemini
    ? Response.json([{ error: { code: 503, message: "high demand" } }], { status: 503 })
    : answer(model), { models: withFallback });
  const report = await result;
  expect(report).toMatchObject({ degraded: false });
  expect(requests.map(r => r.model)).toEqual([models.flash, models.gemini, withFallback.geminiFallback, models.pro]);
  expect(report.reviews[1]).toMatchObject({ model: withFallback.geminiFallback, error: null });
  expect(JSON.stringify(requests[3]!.messages)).not.toContain(withFallback.geminiFallback);
});

test.each([
  { busyModel: models.flash, attempts: 2 },
  { busyModel: models.gemini, attempts: 3 },
])("$busyModel exhausting its quota degrades the report after $attempts tries", async ({ busyModel, attempts }) => {
  const { result, requests } = analyze(model => model === busyModel
    ? Response.json({ error: { code: 429, message: "quota" } }, { status: 429 })
    : answer(model));
  expect(await result).toMatchObject({ degraded: true });
  expect(requests.filter(r => r.model === busyModel)).toHaveLength(attempts);
});

const overloaded = () => new Response("high demand", { status: 503 });

test("reviewer B recovers on the second fallback request", async () => {
  let liteAttempts = 0;
  const { result, requests } = analyze(model => {
    if (model === models.gemini || (model === withFallback.geminiFallback && ++liteAttempts === 1)) return overloaded();
    return answer(model);
  }, { models: withFallback });
  const report = await result;
  expect(report.degraded).toBe(false);
  expect(requests.map(r => r.model)).toEqual([models.flash, models.gemini, withFallback.geminiFallback, withFallback.geminiFallback, models.pro]);
  expect(report.reviews[1]).toMatchObject({ model: withFallback.geminiFallback, error: null });
});

test("three overloaded requests report the last Gemini model and reason", async () => {
  const { result, requests } = analyze(model => model === models.flash || model === models.pro ? answer(model) : overloaded(),
    { models: withFallback });
  const report = await result;
  expect(report.degraded).toBe(true);
  expect(requests.map(r => r.model)).toEqual([models.flash, models.gemini, withFallback.geminiFallback, withFallback.geminiFallback, models.pro]);
  expect(report.reviews[1]?.model).toBe(withFallback.geminiFallback);
  expect(report.reviews[1]?.error).toContain("high demand");
});

test("reviewer B schema errors identify the field without exposing the response", async () => {
  const { result } = analyze(model => {
    if (model === models.gemini) return overloaded();
    if (model === withFallback.geminiFallback) return { ...answer(model), confidenceScore: "fake-google" };
    return answer(model);
  }, { models: withFallback });
  const review = (await result).reviews[1]!;
  expect(review.error).toContain("confidenceScore");
  expect(review.error).not.toContain("fake-google");
  expect(review.error!.length).toBeLessThanOrEqual(200);
  expect(review.model).toBe(withFallback.geminiFallback);
});

test("a fallback delay beyond the dispute deadline leaves time for the judge", async () => {
  const { result, requests } = analyze(model => model === models.flash || model === models.pro ? answer(model) : overloaded(),
    { models: withFallback, retryDelaysMs: [1, 10000] });
  expect((await result).reviews[1]?.model).toBe(withFallback.geminiFallback);
  expect(requests.map(r => r.model)).toEqual([models.flash, models.gemini, withFallback.geminiFallback, models.pro]);
});
