export function startAiMock() {
  let calls = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 4019,
    async fetch(request) {
      if (request.method !== "POST" || new URL(request.url).pathname !== "/chat/completions") {
        return new Response("Not found", { status: 404 });
      }
      const body = await request.json() as { messages?: Array<{ role: string; content: string }> };
      const system = body.messages?.find((message) => message.role === "system")?.content ?? "";
      const user = body.messages?.find((message) => message.role === "user")?.content ?? "";
      let result: object;
      if (system.includes("sensitiveValues")) {
        result = { sensitiveValues: [] };
      } else if (system.includes("testCases")) {
        result = { testCases: ["success", "validation", "edge case"].map((name) => ({
          title: `Verify ${name}`, description: `Verify the ${name} behavior of the task.`,
          given: "the task is ready", when: `the user exercises ${name}`,
          then: "the expected result is returned", priority: "NORMAL", isEdgeCase: name === "edge case",
        })) };
      } else if (system.includes("same problem as newIssue")) {
        result = { matches: [] };
      } else if (system.includes("quality entry for each area")) {
        const criteria: { id: string }[] = JSON.parse(user.match(/<criteria>([\s\S]*?)<\/criteria>/)?.[1] ?? "[]");
        result = {
          summary: "The submitted patch passes the locked checks.",
          criteria: criteria.map(({ id }) => ({ id, verdict: "met", evidence: [] })),
          quality: ["conventions", "scope", "review", "security", "tests"].map(area => ({
            area, verdict: "good", note: "No concerns in this test fixture.", evidence: [],
          })),
          risks: [],
        };
      } else if (system.includes("suggestedClientBps")) {
        let evidence: { task?: { id?: string }; criteria?: { id: string }[] };
        try { evidence = JSON.parse(user.match(/<evidence>([\s\S]*?)<\/evidence>/)?.[1] ?? user); } catch { return new Response("Invalid evidence", { status: 400 }); }
        if (!evidence.task?.id) return new Response("Missing task id", { status: 400 });
        result = {
          summary: "The available task evidence was reviewed for this dispute.",
          suggestedClientBps: 5000, confidenceScore: 0.5,
          ...(system.includes("questionsForAdmin")
            ? { agreement: [], disagreements: [], questionsForAdmin: [] }
            : {
                criteria: (evidence.criteria ?? []).map(({ id }) => ({
                  id, verdict: "unclear", evidenceIds: [evidence.task!.id], note: "Requires manual verification.",
                })),
                integrityConcerns: [],
              }),
          findings: [{ evidenceType: "TASK", evidenceId: evidence.task.id, side: "NEUTRAL", finding: "The task description states the requested work." }],
          missingEvidence: [], reasoning: "The available evidence supports an advisory assessment and requires a human decision.",
        };
      } else {
        return new Response("Unknown AI request", { status: 400 });
      }
      calls++;
      return Response.json({ model: "local-mock", choices: [{ message: { content: JSON.stringify(result) } }], usage: { prompt_tokens: 0, completion_tokens: 0 } });
    },
  });
  return { server, get calls() { return calls; } };
}

if (import.meta.main) startAiMock();

if (process.env.E2E_MOCK_DISPUTE_AI === "true") {
  const originalFetch = globalThis.fetch;
  const endpoints = new Set([
    "https://api.deepseek.com/chat/completions",
    "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  ]);
  globalThis.fetch = Object.assign((input: Parameters<typeof fetch>[0], init?: RequestInit) =>
    originalFetch(endpoints.has(String(input)) ? "http://127.0.0.1:4019/chat/completions" : input, init), originalFetch);
}
