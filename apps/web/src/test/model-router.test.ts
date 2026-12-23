import { afterEach, describe, expect, it, vi } from "vitest";
import { completeAI, isAIConfigured, type AIRouterDependencies, type AIWorkload } from "../ai/model-router";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("hosted model router", () => {
  it.each([
    ["GUARD", 300], ["TESTGEN", 4096], ["DEBATE", 16384],
    ["REVIEW", 3000], ["SUMMARY", 600], ["SIMILARITY", 800], ["VISION", 700],
  ] as const)("temporarily increases %s output for the demo day in Vietnam", async (task, maxTokens) => {
    vi.stubEnv("AI_BASE_URL", "");
    vi.stubEnv("DEEPSEEK_API_KEY", "fixture");
    vi.useFakeTimers();
    const limits: number[] = [];
    for (const day of [17, 18, 19]) {
      vi.setSystemTime(new Date(`2026-12-${day}T12:00:00+07:00`));
      await completeAI({ task, maxTokens, messages: [{ role: "user", content: "test" }] }, {
        fetcher: async (_, init) => {
          limits.push(JSON.parse(String(init?.body)).max_tokens);
          return Response.json({ choices: [{ message: { content: "ok" } }] });
        },
        audit: async () => undefined,
      });
    }
    expect(limits).toEqual([maxTokens, 3 * maxTokens, maxTokens]);
  });
  it.each(["content_filter", "tool_calls", "unrecognized"])("retains and audits incomplete text output (%s)", async reason => {
    vi.stubEnv("AI_BASE_URL", "http://localhost:4019/v1");
    const events: unknown[] = [];
    const result = await completeAI({ task: "TESTGEN", messages: [{ role: "user", content: "Generate" }] }, {
      fetcher: async () => Response.json({ choices: [{ finish_reason: reason, message: { content: '{"cases":[]}' } }] }),
      audit: async event => { events.push(event); },
    });
    expect(result.finishReason).toBe(reason === "unrecognized" ? "unknown" : reason);
    expect(events[0]).toMatchObject({ status: "ERROR", errorMessage: expect.stringContaining("OUTPUT_INCOMPLETE") });
  });
  it("retains output exhaustion metadata and audits it without storing the response", async () => {
    vi.stubEnv("AI_BASE_URL", "http://localhost:4019/v1");
    const events: unknown[] = [];
    const result = await completeAI({ task: "TESTGEN", messages: [{ role: "user", content: "Generate" }] }, {
      fetcher: async () => Response.json({ choices: [{ finish_reason: "length", message: { content: '{"cases":[' } }], usage: { completion_tokens: 30 } }),
      audit: async event => { events.push(event); },
    });
    expect(result).toMatchObject({ finishReason: "length", text: '{"cases":[' });
    expect(events[0]).toMatchObject({ status: "ERROR", errorMessage: "OUTPUT_TRUNCATED: finish_reason=length" });
    expect(JSON.stringify(events)).not.toContain('"cases"');
  });
  it("uses the preferred provider, records hashes only, and returns usage metadata", async () => {
    vi.stubEnv("AI_BASE_URL", "");
    vi.stubEnv("GROQ_API_KEY", "groq-test-key");
    vi.stubEnv("OPENAI_API_KEY", "openai-test-key");
    const auditEvents: Array<{ status: string; inputHash: string; outputHash?: string }> = [];
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      model: "openai/gpt-oss-20b",
      choices: [{ message: { content: "{\"sensitiveValues\":[]}" } }],
      usage: { prompt_tokens: 14, completion_tokens: 3 },
    }), { status: 200, headers: { "Content-Type": "application/json" } }));

    const result = await completeAI({
      task: "GUARD",
      messages: [{ role: "user", content: "Please review this chat text." }],
      jsonMode: true,
    }, {
      fetcher: fetcher as typeof fetch,
      audit: async (event) => { auditEvents.push(event); },
    });

    expect(result.provider).toBe("groq");
    expect(result.model).toBe("openai/gpt-oss-20b");
    expect(result.promptTokens).toBe(14);
    expect(result.completionTokens).toBe(3);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(auditEvents[0]?.status).toBe("SUCCESS");
    expect(auditEvents[0]?.inputHash).toMatch(/^[a-f0-9]{64}$/);
    expect(auditEvents[0]?.outputHash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(auditEvents)).not.toContain("Please review this chat text.");
  });

  it("falls back to OpenAI when Groq is unavailable", async () => {
    vi.stubEnv("AI_BASE_URL", "");
    vi.stubEnv("GROQ_API_KEY", "groq-test-key");
    vi.stubEnv("OPENAI_API_KEY", "openai-test-key");
    const auditEvents: Array<{ status: string; provider: string }> = [];
    const fetcher = vi.fn()
      .mockRejectedValueOnce(new Error("network unavailable"))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{ message: { content: "ok" } }],
        usage: { prompt_tokens: 4, completion_tokens: 1 },
      }), { status: 200, headers: { "Content-Type": "application/json" } }));

    const result = await completeAI({ task: "TESTGEN", messages: [{ role: "user", content: "Generate checks" }] }, {
      fetcher: fetcher as typeof fetch,
      audit: async (event) => { auditEvents.push(event); },
    });

    expect(result.provider).toBe("openai");
    expect(result.status).toBe("FALLBACK");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(auditEvents.map((event) => `${event.provider}:${event.status}`)).toEqual(["groq:ERROR", "openai:FALLBACK"]);
  });

  it("stops at the shared deadline when the first provider hangs, without trying the next one", async () => {
    vi.stubEnv("AI_BASE_URL", "");
    vi.stubEnv("GROQ_API_KEY", "groq-test-key");
    vi.stubEnv("OPENAI_API_KEY", "openai-test-key");
    const fetcher = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    }));

    await expect(completeAI({
      task: "GUARD",
      messages: [{ role: "user", content: "check" }],
      timeoutMs: 50,
    }, {
      fetcher: fetcher as typeof fetch,
      audit: async () => undefined,
    })).rejects.toThrow("groq: request timed out");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("supports a self-hosted OpenAI-compatible endpoint without an API key", async () => {
    vi.stubEnv("AI_BASE_URL", "http://127.0.0.1:11434/v1/");
    vi.stubEnv("AI_API_KEY", "");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("AI_MODEL_GUARD", "local-guard");
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: "local" } }] }), { status: 200 }));

    const result = await completeAI({ task: "GUARD", messages: [{ role: "user", content: "check" }] }, {
      fetcher: fetcher as typeof fetch,
      audit: async () => undefined,
    });

    expect(fetcher.mock.calls[0]?.[0]).toBe("http://127.0.0.1:11434/v1/chat/completions");
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body)).model).toBe("local-guard");
    expect(result.provider).toBe("custom");
  });

  it.each([
    ["GROQ", "openai/gpt-oss-120b", "openai/gpt-oss-20b"],
    ["OPENAI", "gpt-4.1-mini", "gpt-4.1"],
  ] as const)("uses distinct %s defaults for test generation and review", async (provider, testgen, review) => {
    for (const key of ["AI_BASE_URL", "DEEPSEEK_API_KEY", "GROQ_API_KEY", "OPENAI_API_KEY", `${provider}_MODEL_TESTGEN`, `${provider}_MODEL_REVIEW`]) vi.stubEnv(key, "");
    vi.stubEnv(`${provider}_API_KEY`, "test-key");
    const fetcher = vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json({ choices: [{ message: { content: "{}" } }] }));
    for (const task of ["TESTGEN", "REVIEW"] as const) {
      await completeAI({ task, messages: [] }, { fetcher: fetcher as typeof fetch, audit: async () => undefined });
    }
    expect(fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).model)).toEqual([testgen, review]);
  });

  it("fails clearly when no provider is configured", async () => {
    vi.stubEnv("AI_BASE_URL", "");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("OPENAI_API_KEY", "");

    await expect(completeAI({ task: "GUARD", messages: [] }, { audit: async () => undefined }))
      .rejects.toThrow("No AI provider is configured");
  });
});

describe("DeepSeek provider", () => {
  const input = {
    task: "TESTGEN" as const,
    runId: "run-test",
    messages: [{ role: "assistant" as const, content: "previous reply" }],
  };
  const reply = (content: string) => new Response(JSON.stringify({
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 42, prompt_cache_hit_tokens: 20, completion_tokens: 8 },
  }));

  it("prefers DeepSeek, preserves assistant messages and records cached tokens", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "deepseek-test-key");
    vi.stubEnv("GROQ_API_KEY", "groq-test-key");
    const fetcher = vi.fn().mockResolvedValue(reply("ok"));
    const audit = vi.fn<NonNullable<AIRouterDependencies["audit"]>>().mockResolvedValue(undefined);
    const result = await completeAI(input, { fetcher, audit });

    expect(fetcher.mock.calls[0]?.[0]).toBe("https://api.deepseek.com/chat/completions");
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toMatchObject({
      model: "deepseek-flash", messages: input.messages, thinking: { type: "disabled" },
    });
    expect(result.cacheHitTokens).toBe(20);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ runId: "run-test", cacheHitTokens: 20 }));
  });

  it("retries blank content once on the same provider", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "deepseek-test-key");
    vi.stubEnv("DEEPSEEK_MODEL_TESTGEN", "deepseek-override");
    const fetcher = vi.fn().mockResolvedValueOnce(reply("  ")).mockResolvedValueOnce(reply("ok"));
    const result = await completeAI({ ...input, thinking: "low" }, { fetcher, audit: async () => undefined });

    expect(result.status).toBe("SUCCESS");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1]?.[0]).toBe(fetcher.mock.calls[0]?.[0]);
    expect(fetcher.mock.calls[1]?.[1].body).toBe(fetcher.mock.calls[0]?.[1].body);
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1].body))).toMatchObject({
      model: "deepseek-override", reasoning_effort: "low", thinking: { type: "enabled" },
    });
  });

  it("retries a closed socket once on the same provider", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", "deepseek-test-key");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("AI_BASE_URL", "");
    const closed = () => Object.assign(new Error("The socket connection was closed unexpectedly."), { code: "ECONNRESET" });
    const fetcher = vi.fn().mockRejectedValueOnce(closed()).mockResolvedValueOnce(reply("ok"));
    const result = await completeAI(input, { fetcher, audit: async () => undefined });
    expect(result).toMatchObject({ text: "ok", status: "SUCCESS" });
    expect(fetcher).toHaveBeenCalledTimes(2);

    const failing = vi.fn().mockRejectedValue(closed());
    await expect(completeAI(input, { fetcher: failing, audit: async () => undefined })).rejects.toThrow("socket connection was closed");
    expect(failing).toHaveBeenCalledTimes(2);

    const refused = vi.fn().mockRejectedValue(new Error("HTTP 400"));
    await expect(completeAI(input, { fetcher: refused, audit: async () => undefined })).rejects.toThrow("HTTP 400");
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it("redacts a DeepSeek HTTP error and omits thinking fields from Groq and OpenAI", async () => {
    const secret = "sk-" + "f".repeat(48);
    vi.stubEnv("DEEPSEEK_API_KEY", "deepseek-test-key");
    vi.stubEnv("GROQ_API_KEY", "groq-test-key");
    vi.stubEnv("OPENAI_API_KEY", "openai-test-key");
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(`Invalid credential ${secret} ${"x".repeat(320)} END`, { status: 401 }))
      .mockResolvedValueOnce(new Response("", { status: 429 }))
      .mockResolvedValueOnce(reply("ok"));
    const audit = vi.fn<NonNullable<AIRouterDependencies["audit"]>>().mockResolvedValue(undefined);
    await completeAI({ ...input, thinking: "high" }, { fetcher, audit });

    const message = audit.mock.calls[0]?.[0].errorMessage;
    expect(message).toContain("HTTP 401: Invalid credential");
    expect(message).not.toContain(secret);
    expect(message).not.toContain("END");
    for (const call of fetcher.mock.calls.slice(1)) {
      const body = JSON.parse(String(call[1].body));
      expect(body).not.toHaveProperty("thinking");
      expect(body).not.toHaveProperty("reasoning_effort");
    }
  });
});

describe("review workload", () => {
  const textTasks = ["GUARD", "TESTGEN", "DEBATE", "SIMILARITY", "SUMMARY"] as const;
  const modelFor = async (task: AIWorkload) => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] })));
    const result = await completeAI({ task, messages: [{ role: "user", content: "x" }] }, { fetcher, audit: async () => undefined });
    return `${result.provider}:${JSON.parse(String(fetcher.mock.calls[0]![1].body)).model}`;
  };
  const deepseekOnly = () => {
    for (const name of ["AI_BASE_URL", "GROQ_API_KEY", "OPENAI_API_KEY", "DEEPSEEK_MODEL_REVIEW", ...textTasks.map((task) => `DEEPSEEK_MODEL_${task}`)]) vi.stubEnv(name, "");
    vi.stubEnv("DEEPSEEK_API_KEY", "deepseek-test-key");
  };

  it("routes REVIEW to deepseek-v4-pro and keeps every other DeepSeek task on deepseek-flash", async () => {
    deepseekOnly();
    expect(isAIConfigured("REVIEW")).toBe(true);
    expect(await modelFor("REVIEW")).toBe("deepseek:deepseek-v4-pro");
    for (const task of textTasks) expect(await modelFor(task)).toBe("deepseek:deepseek-flash");
  });

  it("lets DEEPSEEK_MODEL_REVIEW override the REVIEW default", async () => {
    deepseekOnly();
    vi.stubEnv("DEEPSEEK_MODEL_REVIEW", "deepseek-review-override");
    expect(await modelFor("REVIEW")).toBe("deepseek:deepseek-review-override");
  });

  it("keeps Groq and OpenAI REVIEW models when DeepSeek is not set", async () => {
    for (const name of ["AI_BASE_URL", "DEEPSEEK_API_KEY", "GROQ_MODEL_REVIEW", "OPENAI_MODEL_REVIEW"]) vi.stubEnv(name, "");
    vi.stubEnv("GROQ_API_KEY", "g");
    vi.stubEnv("OPENAI_API_KEY", "o");
    expect(await modelFor("REVIEW")).toBe("groq:openai/gpt-oss-20b");
    vi.stubEnv("GROQ_API_KEY", "");
    expect(await modelFor("REVIEW")).toBe("openai:gpt-4.1");
  });
});

describe("pinned dispute providers", () => {
  const input = { task: "DEBATE", provider: "gemini", model: "fake-gemini", thinking: "high" } as const;
  const reply = () => Response.json({ choices: [{ message: { content: "ok" } }] });

  it("never falls back to another provider and keeps Gemini out of the default chain", async () => {
    vi.stubEnv("AI_BASE_URL", "http://localhost:4019");
    vi.stubEnv("GEMINI_API_KEYS", "fake-google");
    vi.stubEnv("DEEPSEEK_API_KEY", "fake-deepseek");
    const audit = vi.fn(async () => undefined);
    const fetcher = vi.fn().mockRejectedValue(new Error("offline"));
    await expect(completeAI({ ...input, messages: [], provider: "deepseek", model: "fake-flash" }, { fetcher, audit })).rejects.toThrow("offline");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]![0]).toBe("https://api.deepseek.com/chat/completions");
    vi.stubEnv("AI_BASE_URL", "");
    for (const key of ["DEEPSEEK_API_KEY", "OPENAI_API_KEY", "GROQ_API_KEY"]) vi.stubEnv(key, "");
    expect(isAIConfigured("DEBATE")).toBe(false);
  });

  it("rotates Gemini keys and tries the next key on 429", async () => {
    vi.stubEnv("GEMINI_API_KEYS", " fake-one, ,fake-two, fake-three,fake-four,fake-five ");
    const fetcher = vi.fn().mockResolvedValueOnce(new Response("", { status: 429 })).mockImplementation(reply);
    const audit = vi.fn(async () => undefined);
    for (let i = 0; i < 2; i++) {
      expect((await completeAI({ ...input, messages: [] }, { fetcher, audit })).provider).toBe("gemini");
    }
    const keys = fetcher.mock.calls.map(([url, init]) => {
      expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
      const body = JSON.parse(init.body);
      expect(body.model).toBe(input.model);
      expect(body).not.toHaveProperty("thinking");
      expect(body).not.toHaveProperty("reasoning_effort");
      expect(init.headers.Authorization).toMatch(/^Bearer fake-(one|two|three|four|five)$/);
      return init.headers.Authorization;
    });
    expect(keys).toHaveLength(3);
    expect(keys[0]).not.toBe(keys[1]);
    expect(keys[1]).toBe(keys[2]);
  });

  it("stops on a Gemini 503 instead of trying every key on the same overloaded model", async () => {
    vi.stubEnv("GEMINI_API_KEYS", "fake-first, fake-second, fake-third");
    const fetcher = vi.fn().mockResolvedValue(Response.json([{ error: { code: 503, message: "This model is currently experiencing high demand." } }], { status: 503 }));
    await expect(completeAI({ ...input, messages: [] }, { fetcher, audit: async () => undefined })).rejects.toThrow("HTTP 503");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("moves to the next Gemini key on a closed connection", async () => {
    vi.stubEnv("GEMINI_API_KEYS", "fake-first, fake-second");
    const fetcher = vi.fn().mockRejectedValueOnce(new Error("The socket connection was closed")).mockImplementation(reply);
    await completeAI({ ...input, messages: [] }, { fetcher, audit: async () => undefined });
    expect(fetcher.mock.calls[0]![1].headers.Authorization).not.toBe(fetcher.mock.calls[1]![1].headers.Authorization);
  });

  it("masks every key in HTTP and network errors and audits", async () => {
    vi.stubEnv("GEMINI_API_KEYS", "fake-first,fake-second");
    vi.stubEnv("DEEPSEEK_API_KEY", "fake-deep");
    const message = "fake-first fake-second fake-deep";
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(message, { status: 401 })).mockRejectedValue(new Error(message));
    const audit = vi.fn(async () => undefined);
    const error = await completeAI({ ...input, messages: [] }, { fetcher, audit }).catch(String);
    expect(error).toContain("[REDACTED]");
    expect(audit).toHaveBeenCalledTimes(2);
    expect(JSON.stringify([error, audit.mock.calls])).not.toMatch(/fake-(first|second|deep)/);
  });
});

describe("vision workload", () => {
  const image = { role: "user" as const, content: [{ type: "text" as const, text: "Describe the screenshot" }, { type: "image_url" as const, image_url: { url: "data:image/png;base64,iVBORw0KGgo=" } }] };
  const ok = () => new Response(JSON.stringify({ choices: [{ message: { content: "A table of tickets" } }] }));
  const keys = (env: Record<string, string>) => {
    for (const name of ["AI_BASE_URL", "AI_MODEL_VISION", "DEEPSEEK_API_KEY", "DEEPSEEK_MODEL_VISION", "GROQ_API_KEY", "GROQ_MODEL_VISION", "OPENAI_API_KEY", "OPENAI_MODEL_VISION"]) vi.stubEnv(name, env[name] ?? "");
  };

  it("sends base64 image parts to DeepSeek first and skips endpoints without a vision model", async () => {
    keys({ AI_BASE_URL: "http://localhost:11434/v1", AI_MODEL_VISION: "llava", DEEPSEEK_API_KEY: "d", GROQ_API_KEY: "g", OPENAI_API_KEY: "o" });
    const fetcher = vi.fn().mockResolvedValue(ok());
    const audit = vi.fn<NonNullable<AIRouterDependencies["audit"]>>().mockResolvedValue(undefined);
    const result = await completeAI({ task: "VISION", messages: [image] }, { fetcher, audit });
    expect(result.provider).toBe("deepseek");
    expect(fetcher).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetcher.mock.calls[0]![1].body));
    expect(body.model).toBe("deepseek-flash");
    expect(body.messages[0].content[1]).toEqual(image.content[1]);
    expect(audit.mock.calls[0]![0].inputHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("falls back to OpenAI for vision and honours a DeepSeek vision model override", async () => {
    keys({ DEEPSEEK_API_KEY: "d", DEEPSEEK_MODEL_VISION: "deepseek-v4-pro", GROQ_API_KEY: "g", OPENAI_API_KEY: "o" });
    const fetcher = vi.fn().mockResolvedValueOnce(new Response("", { status: 500 })).mockResolvedValueOnce(ok());
    const result = await completeAI({ task: "VISION", messages: [image] }, { fetcher, audit: async () => undefined });
    expect(JSON.parse(String(fetcher.mock.calls[0]![1].body)).model).toBe("deepseek-v4-pro");
    expect(fetcher.mock.calls[1]![0]).toBe("https://api.openai.com/v1/chat/completions");
    expect(JSON.parse(String(fetcher.mock.calls[1]![1].body)).model).toBe("gpt-4.1-mini");
    expect(result.provider).toBe("openai");
  });

  it("uses Groq or a custom endpoint only when a vision model is set", async () => {
    keys({ GROQ_API_KEY: "g", GROQ_MODEL_VISION: "meta-llama/llama-4-scout-17b-16e-instruct" });
    const fetcher = vi.fn().mockResolvedValue(ok());
    expect((await completeAI({ task: "VISION", messages: [image] }, { fetcher, audit: async () => undefined })).provider).toBe("groq");
    keys({ AI_BASE_URL: "http://localhost:11434/v1", GROQ_API_KEY: "g" });
    expect(isAIConfigured("VISION")).toBe(false);
    expect(isAIConfigured("TESTGEN")).toBe(true);
  });

  it("refuses image parts outside the vision workload", async () => {
    keys({ OPENAI_API_KEY: "o" });
    const fetcher = vi.fn().mockResolvedValue(ok());
    await expect(completeAI({ task: "TESTGEN", messages: [image] }, { fetcher, audit: async () => undefined })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
