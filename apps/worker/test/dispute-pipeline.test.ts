import { afterAll, beforeAll, expect, test } from "bun:test";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { runDisputeAnalysis } from "@bloody-roar/shared/dispute/analyze";
import { demoTokenBoost } from "@bloody-roar/shared/ai/model-router";

const models = { flash: "fake-flash", pro: "fake-pro", codex: "gpt-6.2-sol" };
const evidence = {
  issueId: "task",
  disputeId: crypto.randomUUID(),
  sources: [{ id: "task", type: "PATCH" as const, label: "Patch", text: "same evidence" }],
  criteria: [{ id: "AC-1", text: "test" }],
  chat: [],
  files: [],
  gaps: [],
  pinned: [],
  pendingResponse: false,
  missingManifest: false,
  rulingHistory: null,
  deliveryDeadline: null,
  round: "INITIAL" as "INITIAL" | "FINAL",
};
const original = { DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY };
beforeAll(() => {
  if (process.env.TEST_DATABASE_URL) assertTestDatabase(process.env.DATABASE_URL);
  process.env.DEEPSEEK_API_KEY = "fake-secret";
});
afterAll(async () => {
  for (const [key, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  if (process.env.TEST_DATABASE_URL) await prisma.aILog.deleteMany({ where: { disputeId: evidence.disputeId } });
});

type Request = { model: string; messages: { role: string; content: string }[]; reasoning_effort?: string };
const answer = (model: string) => ({
  summary: `An independent assessment of the delivery by ${model === models.flash ? "first" : "second"} reader.`,
  suggestedClientBps: 2500,
  confidenceScore: 0.75,
  findings: ["task"].map((evidenceId) => ({
    evidenceType: "PATCH",
    evidenceId,
    side: "NEUTRAL",
    kind: "FACT",
    quote: "same evidence",
    finding: "The task describes the change.",
  })),
  criteria: [{ id: "AC-1", verdict: "met", evidenceIds: ["task"], note: "Done" }],
  integrityConcerns: [],
  missingEvidence: [],
  reasoning: "The delivered changes meet most of the described requirements.",
  agreement: [],
  disagreements: [],
  questionsForAdmin: [],
});

function analyze(
  reply: (model: string) => unknown = answer,
  options: {
    codex?: () => Promise<string>;
    claude?: (system: string, content: string) => Promise<string>;
    round?: "FINAL";
    evidenceOverrides?: Partial<Parameters<typeof runDisputeAnalysis>[0]>;
    retryDelaysMs?: [number, number];
  } = {},
) {
  const requests: Request[] = [];
  const fetcher = async (_url: unknown, init?: RequestInit) => {
    const request = JSON.parse(String(init?.body)) as Request;
    requests.push(request);
    const result = reply(request.model);
    if (result instanceof Response) return result;
    return Response.json({
      choices: [{ message: { content: typeof result === "string" ? result : JSON.stringify(result) } }],
    });
  };
  const result = runDisputeAnalysis(
    { ...evidence, ...options.evidenceOverrides, round: options.round ?? evidence.round },
    {
      models,
      ...(options.claude ? { claude: { model: "claude-opus-5-5", review: options.claude } } : {}),
      codex: {
        model: models.codex,
        review:
          options.codex ??
          (async (system, content) => {
            requests.push({
              model: models.codex,
              messages: [
                { role: "system", content: system },
                { role: "user", content },
              ],
            });
            const output = reply(models.codex);
            if (output instanceof Response) throw new Error("HTTP " + output.status + " " + (await output.text()));
            return typeof output === "string" ? output : JSON.stringify(output);
          }),
      },
      timeoutMs: 5000,
      retryDelaysMs: options.retryDelaysMs ?? [1, 1],
      fetcher: fetcher as typeof fetch,
    },
  );
  return { requests, result };
}

test("reviewers see identical evidence and the judge sees only anonymous, verified reviews", async () => {
  const { result, requests } = analyze((model) => ({
    ...answer(model),
    findings: ["task", "invented"].map((evidenceId) => ({ ...answer(model).findings[0], evidenceId })),
    reasoning: `According to ${model}, the patch implements most of the requested changes.`,
  }));
  const report = await result;
  expect(report).toMatchObject({
    version: 3,
    degraded: false,
    final: { provider: "deepseek", model: models.pro, thinking: "high" },
  });
  expect(
    requests
      .slice(0, 2)
      .map((r) => r.model)
      .sort(),
  ).toEqual([models.flash, models.codex]);
  expect(requests.slice(2).map((r) => r.model)).toEqual([models.pro]);
  expect(requests[0]!.messages[1]).toEqual(requests[1]!.messages[1]);
  expect(requests[0]!.messages[0]).not.toEqual(requests[1]!.messages[0]);
  expect(report.suggestedClientBps).toBeNull();
  expect(requests[2]!.reasoning_effort).toBe("high");
  const judge = JSON.stringify(requests[2]!.messages);
  for (const expected of ["same evidence", "Reviewer A", "Reviewer B", "first reader", "second reader"])
    expect(judge).toContain(expected);
  for (const hidden of [...Object.values(models), "invented"]) expect(judge).not.toContain(hidden);
  expect(report.findings.map((f) => f.evidenceId)).toEqual(["task"]);
  expect(report.reviews[0]!.report?.criteria[0]!.evidenceIds).toEqual(["task"]);
});

test("the judge is told a challenged dispute is the final round and must review the first ruling", async () => {
  const { requests, result } = analyze(answer, { round: "FINAL" });
  await result;
  const prompt = (index: number) => requests[index]!.messages.map((m) => m.content).join("\n");
  expect(prompt(2)).toMatch(/FINAL round[\s\S]*first ruling/);
  expect(prompt(0)).not.toContain("FINAL round");
});

const split =
  (a: number, b: number, judge = 0.9) =>
  (model: string) => ({
    ...answer(model),
    confidenceScore: model === models.pro ? judge : 0.8,
    suggestedClientBps: model === models.flash ? a : model === models.codex ? b : 5000,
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
  const report = await analyze((model) => (model === models.codex ? failure() : split(5000, 5000)(model))).result;
  expect(report).toMatchObject({ confidenceScore: 0.6, splitDecision: true, degraded: true });
});

test("the judge prompt asks for its own confidence, not a reviewer's", async () => {
  const { result, requests } = analyze();
  await result;
  expect(JSON.stringify(requests[2]!.messages)).toMatch(/own confidence[\s\S]*not copy a reviewer/i);
});

const failure = () => new Response("fake-secret", { status: 403 });
test("one failed reviewer yields a degraded report with a masked error", async () => {
  const report = await analyze((model) => (model === models.codex ? failure() : answer(model))).result;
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
  await expect(analyze((model) => (model === models.pro ? failure() : answer(model))).result).rejects.toThrow();
});

test.each([-1, 10001, 1.5])("rejects invalid judge split %d after one retry", async (suggestedClientBps) => {
  const { result, requests } = analyze((model) =>
    model === models.pro ? { ...answer(model), suggestedClientBps } : answer(model),
  );
  await expect(result).rejects.toThrow();
  expect(requests.filter((r) => r.model === models.pro)).toHaveLength(2);
});

test("Pro thinking reserves reasoning space and rejects even parseable truncated output", async () => {
  let first = true;
  const { requests, result } = analyze((model) => {
    if (model === models.pro && first) {
      first = false;
      return Response.json({ choices: [{ finish_reason: "length", message: { content: JSON.stringify(answer(model)) } }] });
    }
    return answer(model);
  });
  await result;
  const judges = requests.filter((r) => r.model === models.pro);
  expect(judges).toHaveLength(2);
  expect(judges[0]).toMatchObject({ max_tokens: demoTokenBoost() ? 49_152 : 16_384, reasoning_effort: "high" });
});

test("retries bad JSON and incomplete or duplicate criterion coverage", async () => {
  let first = true;
  const { result, requests } = analyze((model) => {
    const report = answer(model);
    if (model === models.codex) return { ...report, criteria: [...report.criteria, ...report.criteria] };
    if (first) {
      first = false;
      return "invalid";
    }
    return report;
  });
  expect((await result).degraded).toBe(true);
  expect(requests.filter((r) => r.model === models.flash)).toHaveLength(2);
  expect(requests.filter((r) => r.model === models.codex)).toHaveLength(3);
});

test("a busy reviewer gets one more try before the report degrades", async () => {
  let busy = 1;
  const { result, requests } = analyze((model) =>
    model === models.codex && busy-- > 0
      ? Response.json({ error: { code: 503, message: "high demand" } }, { status: 503 })
      : answer(model),
  );
  expect(await result).toMatchObject({ degraded: false });
  expect(
    requests
      .slice(0, 2)
      .map((r) => r.model)
      .sort(),
  ).toEqual([models.flash, models.codex]);
  expect(requests.slice(2).map((r) => r.model)).toEqual([models.codex, models.pro]);
});

test("a retry preserves the Sol model and anonymous review", async () => {
  let first = true;
  const { result, requests } = analyze((model) => {
    if (model === models.codex && first) {
      first = false;
      return overloaded();
    }
    return answer(model);
  });
  const report = await result;
  expect(report).toMatchObject({ degraded: false });
  expect(
    requests
      .slice(0, 2)
      .map((r) => r.model)
      .sort(),
  ).toEqual([models.flash, models.codex]);
  expect(requests.slice(2).map((r) => r.model)).toEqual([models.codex, models.pro]);
  expect(report.reviews[1]).toMatchObject({ model: models.codex, error: null });
  expect(JSON.stringify(requests[3]!.messages)).not.toContain(models.codex);
});

test.each([
  { busyModel: models.flash, attempts: 2 },
  { busyModel: models.codex, attempts: 3 },
])("$busyModel exhausting its quota degrades the report after $attempts tries", async ({ busyModel, attempts }) => {
  const { result, requests } = analyze((model) =>
    model === busyModel ? Response.json({ error: { code: 429, message: "quota" } }, { status: 429 }) : answer(model),
  );
  expect(await result).toMatchObject({ degraded: true });
  expect(requests.filter((r) => r.model === busyModel)).toHaveLength(attempts);
});

const overloaded = () => new Response("high demand", { status: 503 });

test("reviewer B recovers on the third Sol request", async () => {
  let attempts = 0;
  const { result, requests } = analyze((model) => {
    if (model === models.codex && ++attempts <= 2) return overloaded();
    return answer(model);
  });
  const report = await result;
  expect(report.degraded).toBe(false);
  expect(
    requests
      .slice(0, 2)
      .map((r) => r.model)
      .sort(),
  ).toEqual([models.flash, models.codex]);
  expect(requests.slice(2).map((r) => r.model)).toEqual([models.codex, models.codex, models.pro]);
  expect(report.reviews[1]).toMatchObject({ model: models.codex, error: null });
});

test("three overloaded requests report the Sol model and reason", async () => {
  const { result, requests } = analyze((model) =>
    model === models.flash || model === models.pro ? answer(model) : overloaded(),
  );
  const report = await result;
  expect(report.degraded).toBe(true);
  expect(
    requests
      .slice(0, 2)
      .map((r) => r.model)
      .sort(),
  ).toEqual([models.flash, models.codex]);
  expect(requests.slice(2).map((r) => r.model)).toEqual([models.codex, models.codex, models.pro]);
  expect(report.reviews[1]?.model).toBe(models.codex);
  expect(report.reviews[1]?.error).toContain("high demand");
});

test("reviewer B schema errors identify the field without exposing the response", async () => {
  const { result } = analyze((model) => {
    if (model === models.codex) return { ...answer(model), confidenceScore: "fake-google" };
    return answer(model);
  });
  const review = (await result).reviews[1]!;
  expect(review.error).toContain("confidenceScore");
  expect(review.error).not.toContain("fake-google");
  expect(review.error!.length).toBeLessThanOrEqual(200);
  expect(review.model).toBe(models.codex);
});

test("a retry delay beyond the dispute deadline leaves time for the judge", async () => {
  const { result, requests } = analyze(
    (model) => (model === models.flash || model === models.pro ? answer(model) : overloaded()),
    { retryDelaysMs: [1, 10000] },
  );
  expect((await result).reviews[1]?.model).toBe(models.codex);
  expect(
    requests
      .slice(0, 2)
      .map((r) => r.model)
      .sort(),
  ).toEqual([models.flash, models.codex]);
  expect(requests.slice(2).map((r) => r.model)).toEqual([models.codex, models.pro]);
});

test.each([{ quote: "invented content" }, { side: "CLIENT" }, { evidenceType: "MESSAGE" }])(
  "withholds a split after rejecting an unsupported citation %o",
  async (invalid) => {
    const report = await analyze((model) => ({ ...answer(model), findings: [{ ...answer(model).findings[0], ...invalid }] }))
      .result;
    expect(report.suggestedClientBps).toBeNull();
    expect(report.findings).toEqual([]);
    expect(report.criteria[0]?.verdict).toBe("unclear");
  },
);

test("Codex occupies reviewer B and supplies a validated anonymous review to the judge", async () => {
  const { result, requests } = analyze(answer, {
    codex: async () =>
      JSON.stringify({ ...answer("codex"), summary: "Independent Codex evidence assessment of the submitted patch." }),
  });
  const report = await result;
  expect(report.reviews[1]).toMatchObject({ provider: "codex", model: "gpt-6.2-sol", report: { suggestedClientBps: 2500 } });
  expect(requests.map((r) => r.model)).toEqual([models.flash, models.pro]);
  expect(requests[1]?.messages[1]?.content).toContain("Independent Codex evidence assessment");
});

test("a failed Codex review stays unavailable without substitution", async () => {
  const { result } = analyze(answer, {
    codex: async () => {
      throw new Error("unavailable");
    },
  });
  expect((await result).reviews[1]).toMatchObject({
    provider: "codex",
    model: models.codex,
    error: "unavailable",
    report: null,
  });
});

test("Opus receives three independent reviews and accounts for dissent from Pro", async () => {
  let input = "";
  const { requests, result } = analyze((model) => split(1000, 1000)(model), {
    claude: async (system, content) => {
      input = system + content;
      return JSON.stringify({ ...answer("opus"), confidenceScore: 0.95 });
    },
  });
  const report = await result;
  expect(report.final).toEqual({ provider: "claude", model: "claude-opus-5-5", thinking: "high" });
  expect(report.reviews.map((r) => r.label)).toEqual(["A", "B", "C"]);
  expect(report).toMatchObject({ degraded: false, splitDecision: true, confidenceScore: 0.6 });
  for (const label of ["A", "B", "C"]) expect(input).toContain("Reviewer " + label);
  expect(input).toContain("reviewerC");
  const pro = requests.find((r) => r.model === models.pro)!;
  expect(pro.reasoning_effort).toBe("high");
  expect(pro.messages[1]).toEqual(requests.find((r) => r.model === models.flash)!.messages[1]);
  expect(pro.messages[1]!.content).not.toContain("Reviewer A");
});

test("an unavailable Opus never promotes Pro back to judge", async () => {
  const { requests, result } = analyze(answer, {
    claude: async () => {
      throw new Error("Claude unavailable");
    },
  });
  await expect(result).rejects.toThrow("Claude unavailable");
  expect(requests.filter((r) => r.model === models.pro)).toHaveLength(1);
});

test.each([
  { pendingResponse: true },
  { missingManifest: true },
  { files: [{ id: "f1", side: "CLIENT", name: "receipt.pdf", integrity: "Mismatch", status: "Analyzed" }] },
  { files: [{ id: "f2", side: "DEVELOPER", name: "video.mp4", integrity: "Verified", status: "Manual review" }] },
])("withholds an otherwise unanimous Opus allocation for incomplete evidence %o", async (evidenceOverrides) => {
  const { result } = analyze(answer, { evidenceOverrides, claude: async () => JSON.stringify(answer("opus")) });
  const report = await result;
  expect(report.degraded).toBe(false);
  expect(report.reviews.map((review) => review.report?.suggestedClientBps)).toEqual([null, null, null]);
  expect(report).toMatchObject({
    suggestedClientBps: null,
    recommendationStatus: "INSUFFICIENT_EVIDENCE",
    confidenceScore: 0.4,
  });
});

test("a fabricated quote in the Opus judgment invalidates its split despite three valid reviews", async () => {
  const original = answer("opus");
  const { result } = analyze(answer, {
    claude: async () => JSON.stringify({ ...original, findings: [{ ...original.findings[0], quote: "fabricated quote" }] }),
  });
  const report = await result;
  expect(report.reviews.map((review) => review.report?.suggestedClientBps)).toEqual([2500, 2500, 2500]);
  expect(report.findings).toEqual([]);
  expect(report.suggestedClientBps).toBeNull();
});
