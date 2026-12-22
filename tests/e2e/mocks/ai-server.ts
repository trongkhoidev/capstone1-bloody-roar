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
      } else if (system.includes("suggestedClientBps")) {
        const { sources, criteria } = JSON.parse(user.split("\n\nReviewer A\n")[0]!) as { sources: Array<{ id: string; type: string; text: string }>; criteria: Array<{ id: string }> };
        const task = sources.find((source) => source.type === "TASK");
        if (!task) return new Response("Missing task source", { status: 400 });
        result = {
          summary: "The available task evidence was reviewed for this dispute.",
          suggestedClientBps: 5000, confidenceScore: 0.5,
          findings: [{ evidenceType: "TASK", evidenceId: task.id, side: "NEUTRAL", kind: "FACT", quote: task.text.slice(0, 40), finding: "The task description states the requested work." }],
          criteria: criteria.map(({ id }) => ({ id, verdict: "unclear", evidenceIds: [task.id], note: "Requires manual verification." })),
          integrityConcerns: [], missingEvidence: [],
          reasoning: "The available evidence supports an advisory assessment and requires a human decision.",
          ...(system.includes("questionsForAdmin") && { agreement: [], disagreements: [], questionsForAdmin: [] }),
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
  globalThis.fetch = Object.assign((input: Parameters<typeof fetch>[0], init?: RequestInit) =>
    originalFetch(String(input) === "https://api.deepseek.com/chat/completions" ? "http://127.0.0.1:4019/chat/completions" : input, init), originalFetch);
}
