import { AILogStatus, prisma } from "@bloody-roar/database";
import { auditHash } from "./hash";
import { scanAndMask } from "./scanner";

export type AIWorkload = "GUARD" | "TESTGEN" | "DEBATE" | "SIMILARITY" | "SUMMARY" | "VISION" | "REVIEW";
export type AIMessage = { role: "system" | "user" | "assistant"; content: string };
export type AIContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

export interface AICompletionInput {
  task: AIWorkload;
  planRepair?: boolean;
  provider?: "deepseek" | "gemini";
  model?: string;
  messages: Array<AIMessage | { role: "user"; content: AIContentPart[] }>;
  issueId?: string;
  disputeId?: string;
  runId?: string;
  jsonMode?: boolean;
  thinking?: "off" | "low" | "high";
  maxTokens?: number;
  timeoutMs?: number;
}

export interface AICompletion {
  text: string;
  finishReason?: string | null;
  model: string;
  provider: string;
  latencyMs: number;
  promptTokens: number | null;
  cacheHitTokens: number | null;
  completionTokens: number | null;
  status: "SUCCESS" | "FALLBACK";
}

interface AIProvider {
  name: string;
  endpoint: string;
  apiKey?: string;
  model: string;
}

interface AIAuditEvent {
  task: AIWorkload;
  model: string;
  provider: string;
  issueId?: string;
  disputeId?: string;
  runId?: string;
  latencyMs: number;
  promptTokens: number | null;
  cacheHitTokens: number | null;
  completionTokens: number | null;
  inputHash: string;
  outputHash?: string;
  status: "SUCCESS" | "FALLBACK" | "ERROR";
  errorMessage?: string;
}

export interface AIRouterDependencies {
  fetcher?: typeof fetch;
  audit?: (event: AIAuditEvent) => Promise<void>;
  beforeRequest?: () => Promise<number>;
  onUsage?: (usage: Pick<AICompletion, "promptTokens" | "completionTokens" | "cacheHitTokens">, requestedTokens: number) => void;
}

class RequestStopped extends Error {
  constructor(readonly reason: unknown) { super("AI request stopped"); }
}

const tokenCount = (value?: number) => Number.isSafeInteger(value) && value! >= 0 ? value! : null;

const GROQ_MODELS: Partial<Record<AIWorkload, string>> = {
  GUARD: "openai/gpt-oss-20b",
  SIMILARITY: "openai/gpt-oss-20b",
  TESTGEN: "openai/gpt-oss-120b",
  DEBATE: "openai/gpt-oss-120b",
  SUMMARY: "openai/gpt-oss-20b",
  REVIEW: "openai/gpt-oss-20b",
};

const OPENAI_MODELS: Record<AIWorkload, string> = {
  GUARD: "gpt-4.1-mini",
  SIMILARITY: "gpt-4.1-mini",
  TESTGEN: "gpt-4.1-mini",
  DEBATE: "gpt-4.1-mini",
  SUMMARY: "gpt-4.1-mini",
  VISION: "gpt-4.1-mini",
  REVIEW: "gpt-4.1",
};


function modelOverride(provider: "AI" | "DEEPSEEK" | "GROQ" | "OPENAI", task: AIWorkload) {
  return process.env[`${provider}_MODEL_${task}`];
}

let geminiStart = 0;
const geminiKeys = () => (process.env.GEMINI_API_KEYS ?? "").split(",").map(key => key.trim()).filter(Boolean);

export function maskAIError(message: string) {
  const keys = [...geminiKeys(), process.env.DEEPSEEK_API_KEY?.trim() ?? ""].sort((a, b) => b.length - a.length);
  for (const key of keys) if (key) message = message.replaceAll(key, "[REDACTED]");
  return scanAndMask(message).content;
}

const deepseekEndpoint = "https://api.deepseek.com/chat/completions";

export class AIRequestTimeout extends Error {}

export function demoTokenBoost(time = Date.now()) {
  return time >= Date.parse("2026-12-18T00:00:00+07:00") && time < Date.parse("2026-12-19T00:00:00+07:00");
}

function buildProviders(task: AIWorkload, pinned?: AICompletionInput["provider"], model?: string, planRepair = false): AIProvider[] {
  if (pinned) {
    if (!model?.trim()) return [];
    if (pinned === "deepseek") {
      const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
      return apiKey ? [{ name: pinned, endpoint: deepseekEndpoint, apiKey, model }] : [];
    }
    const keys = geminiKeys();
    if (!keys.length) return [];
    const start = geminiStart++ % keys.length;
    return [...keys.slice(start), ...keys.slice(0, start)].map(apiKey => ({
      name: pinned, apiKey, model,
      endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    }));
  }

  const providers: AIProvider[] = [];
  const customBaseUrl = process.env.AI_BASE_URL?.trim().replace(/\/+$/, "");
  if (customBaseUrl) {
    providers.push({
      name: "custom",
      endpoint: customBaseUrl.endsWith("/chat/completions") ? customBaseUrl : `${customBaseUrl}/chat/completions`,
      ...(process.env.AI_API_KEY ? { apiKey: process.env.AI_API_KEY } : {}),
      model: modelOverride("AI", task) || (task === "VISION" || task === "REVIEW" ? "" : "openai/gpt-oss-20b"),
    });
  }

  if (process.env.DEEPSEEK_API_KEY) {
    providers.push({
      name: "deepseek",
      endpoint: deepseekEndpoint,
      apiKey: process.env.DEEPSEEK_API_KEY,
      model: (task === "TESTGEN" && planRepair && process.env.DEEPSEEK_MODEL_PLAN_REPAIR?.trim()) || modelOverride("DEEPSEEK", task) || (task === "REVIEW" ? "deepseek-v4-pro" : "deepseek-flash"),
    });
  }

  if (process.env.GROQ_API_KEY) {
    providers.push({
      name: "groq",
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      apiKey: process.env.GROQ_API_KEY,
      model: modelOverride("GROQ", task) || GROQ_MODELS[task] || "",
    });
  }

  if (process.env.OPENAI_API_KEY) {
    providers.push({
      name: "openai",
      endpoint: "https://api.openai.com/v1/chat/completions",
      apiKey: process.env.OPENAI_API_KEY,
      model: modelOverride("OPENAI", task) || OPENAI_MODELS[task],
    });
  }

  const usable = providers.filter((provider) => provider.model);
  return task === "VISION" ? usable.sort((a, b) => Number(a.name === "custom") - Number(b.name === "custom")) : usable;
}

export function isAIConfigured(task: AIWorkload) {
  return buildProviders(task).length > 0;
}

export async function persistAudit(event: AIAuditEvent) {
  await prisma.aILog.create({
    data: {
      task: event.task,
      provider: event.provider,
      model: event.model,
      ...(event.issueId ? { issueId: event.issueId } : {}),
      ...(event.disputeId ? { disputeId: event.disputeId } : {}),
      runId: event.runId ?? null,
      cacheHitTokens: event.cacheHitTokens,
      latencyMs: event.latencyMs,
      ...(event.promptTokens !== null ? { promptTokens: event.promptTokens } : {}),
      ...(event.completionTokens !== null ? { completionTokens: event.completionTokens } : {}),
      inputHash: event.inputHash,
      ...(event.outputHash ? { outputHash: event.outputHash } : {}),
      status: event.status === "SUCCESS" ? AILogStatus.SUCCESS : event.status === "FALLBACK" ? AILogStatus.FALLBACK : AILogStatus.ERROR,
      ...(event.errorMessage ? { errorMessage: event.errorMessage.slice(0, 320) } : {}),
    },
  });
}

function timeoutFor(task: AIWorkload) {
  if (task === "GUARD") return 2500;
  const configured = Number.parseInt(process.env.AI_TIMEOUT_MS || "12000", 10);
  return Number.isFinite(configured) ? Math.min(Math.max(configured, 1000), 60000) : 12000;
}

export async function completeAI(input: AICompletionInput, dependencies: AIRouterDependencies = {}): Promise<AICompletion> {
  const providers = buildProviders(input.task, input.provider, input.model, input.planRepair);
  if (!providers.length && input.provider) throw new Error(`${input.provider} is not configured`);
  if (!providers.length) throw new Error("No AI provider is configured. Set DEEPSEEK_API_KEY, GROQ_API_KEY, OPENAI_API_KEY, or AI_BASE_URL.");

  if (input.task !== "VISION" && input.messages.some((message) => typeof message.content !== "string")) throw new Error("Image content is only sent with the VISION workload");
  const fetcher = dependencies.fetcher ?? fetch;
  const audit = dependencies.audit ?? persistAudit;
  const inputHash = auditHash(input.messages.map((message) => `${message.role}:${typeof message.content === "string" ? message.content : message.content.map((part) => part.type === "text" ? part.text : part.image_url.url).join("\n")}`).join("\n"));
  const errors: string[] = [];
  const baseTokens = input.maxTokens ?? (input.task === "GUARD" ? 300 : 1800);
  const outputTokens = !dependencies.beforeRequest && demoTokenBoost() ? baseTokens * 3 : baseTokens;
  let timedOut = false;
  const deadline = Date.now() + (input.timeoutMs ?? timeoutFor(input.task));

  for (const [index, provider] of providers.entries()) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      timedOut = true;
      break;
    }
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remainingMs);
    try {
      const thinking = input.thinking ?? "off";
      const request = {
        model: provider.model,
        messages: input.messages,
        max_tokens: provider.model.startsWith("gpt-4.1") ? Math.min(32_768, outputTokens) : outputTokens,
        ...(input.jsonMode ? { response_format: { type: "json_object" } } : {}),
        ...(provider.name === "deepseek" ? {
          thinking: { type: thinking === "off" ? "disabled" : "enabled" },
          ...(thinking === "off" ? {} : { reasoning_effort: thinking }),
        } : {}),
      };
      const send = async () => {
        const limit = await dependencies.beforeRequest?.().catch((error) => { throw new RequestStopped(error); });
        if (controller.signal.aborted) throw new DOMException("Request timed out", "AbortError");
        const maxTokens = Math.min(request.max_tokens, limit ?? request.max_tokens);
        const response = await fetcher(provider.endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {}),
          },
          body: JSON.stringify({ ...request, max_tokens: maxTokens }),
          signal: controller.signal,
        });

        if (!response.ok) {
          let detail = "";
          if (provider.name === "deepseek" || provider.name === "gemini") {
            const body = await response.text().catch(() => "");
            detail = maskAIError(body).slice(0, 300);
          }
          throw new Error(`HTTP ${response.status}${detail ? ": " + detail : ""}`);
        }
        const body = await response.json() as {
          model?: string;
          choices?: Array<{ finish_reason?: string | null; message?: { content?: string | null } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_cache_hit_tokens?: number };
        };
        const usage = {
          promptTokens: tokenCount(body.usage?.prompt_tokens),
          completionTokens: tokenCount(body.usage?.completion_tokens),
          cacheHitTokens: tokenCount(body.usage?.prompt_cache_hit_tokens),
        };
        dependencies.onUsage?.(usage, maxTokens);
        return { ...body, usage };
      };
      let body = await send().catch((error: unknown) => {
        const closed = error instanceof Error && ((error as NodeJS.ErrnoException).code === "ECONNRESET" || /socket connection was closed/i.test(error.message));
        if (provider.name === "gemini" || !closed || controller.signal.aborted) throw error;
        return send();
      });
      if (!body.choices?.[0]?.message?.content?.trim() && !controller.signal.aborted) body = await send();
      const text = body.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error("The provider returned an empty completion");

      const latencyMs = Date.now() - startedAt;
      const status = index === 0 ? "SUCCESS" : "FALLBACK";
      const result: AICompletion = {
        text,
        finishReason: body.choices?.[0]?.finish_reason == null ? null : ["stop", "length", "content_filter", "tool_calls", "function_call"].includes(body.choices[0].finish_reason) ? body.choices[0].finish_reason : "unknown",
        model: input.provider ? provider.model : body.model || provider.model,
        provider: provider.name,
        latencyMs,
        ...body.usage,
        status,
      };

      await audit({
        task: input.task,
        model: result.model,
        provider: result.provider,
        ...(input.issueId ? { issueId: input.issueId } : {}),
        ...(input.disputeId ? { disputeId: input.disputeId } : {}),
        ...(input.runId ? { runId: input.runId } : {}),
        latencyMs,
        promptTokens: result.promptTokens,
        cacheHitTokens: result.cacheHitTokens,
        completionTokens: result.completionTokens,
        inputHash,
        outputHash: auditHash(text),
        status: result.finishReason && result.finishReason !== "stop" ? "ERROR" : status,
        ...(result.finishReason && result.finishReason !== "stop" ? { errorMessage: `${result.finishReason === "length" ? "OUTPUT_TRUNCATED" : "OUTPUT_INCOMPLETE"}: finish_reason=${result.finishReason}` } : {}),
      }).catch(() => undefined);

      return result;
    } catch (error) {
      if (error instanceof RequestStopped) throw error.reason;
      const latencyMs = Date.now() - startedAt;
      timedOut = controller.signal.aborted || (error instanceof Error && error.name === "AbortError");
      const message = timedOut ? "request timed out" : error instanceof Error ? maskAIError(error.message) : "request failed";
      errors.push(`${provider.name}: ${message}`);
      await audit({
        task: input.task,
        model: provider.model,
        provider: provider.name,
        ...(input.issueId ? { issueId: input.issueId } : {}),
        ...(input.disputeId ? { disputeId: input.disputeId } : {}),
        ...(input.runId ? { runId: input.runId } : {}),
        latencyMs,
        promptTokens: null,
        cacheHitTokens: null,
        completionTokens: null,
        inputHash,
        status: "ERROR",
        errorMessage: message,
      }).catch(() => undefined);
      if (provider.name === "gemini" && message.startsWith("HTTP 503")) break;
    } finally {
      clearTimeout(timer);
    }
  }

  const failure = `AI providers could not complete this request (${errors.join("; ")}).`;
  throw timedOut ? new AIRequestTimeout(failure) : new Error(failure);
}
