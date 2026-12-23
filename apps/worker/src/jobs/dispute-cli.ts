import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir, userInfo } from "node:os";
import { delimiter, join } from "node:path";
import { prisma } from "@bloody-roar/database";
import { auditHash } from "@bloody-roar/shared/ai/hash";
import { demoTokenBoost } from "@bloody-roar/shared/ai/model-router";

function parseCodex(stdout: string) {
  const events: Array<{
    type: string;
    item?: { type: string; text?: string };
    usage?: { input_tokens: number; cached_input_tokens: number; output_tokens: number };
  }> = stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const text = events.reverse().find((event) => event.item?.type === "agent_message" && event.type === "item.completed")
    ?.item?.text;
  const usage = events.find((event) => event.type === "turn.completed")?.usage;
  if (typeof text !== "string" || !usage) throw new Error("Incomplete Codex response");

  return { text, usage };
}

function parseClaude(stdout: string, model: string) {
  const response = JSON.parse(stdout) as {
    subtype: string;
    is_error: boolean;
    stop_reason?: string;
    result: string;
    modelUsage?: Record<
      string,
      { inputTokens: number; outputTokens: number; cacheCreationInputTokens?: number; cacheReadInputTokens?: number }
    >;
  };
  const counts = response.modelUsage?.[model];
  if (
    response.subtype !== "success" ||
    response.is_error ||
    (response.stop_reason && response.stop_reason !== "end_turn") ||
    typeof response.result !== "string" ||
    !counts ||
    Object.keys(response.modelUsage ?? {}).length !== 1
  ) {
    throw new Error("Incomplete Claude response or unexpected model");
  }
  return {
    text: response.result,
    usage: {
      input_tokens: counts.inputTokens + (counts.cacheCreationInputTokens ?? 0) + (counts.cacheReadInputTokens ?? 0),
      cached_input_tokens: counts.cacheReadInputTokens ?? 0,
      output_tokens: counts.outputTokens,
    },
  };
}

export function disputeModels() {
  const judge = process.env.DISPUTE_JUDGE?.trim() || "claude";
  if (judge !== "deepseek" && judge !== "claude") throw new Error("Invalid DISPUTE_JUDGE");
  return {
    models: { flash: "deepseek-flash", pro: "deepseek-v4-pro" },
    codex: cliModel("codex"),
    ...(judge === "claude" ? { claude: cliModel("claude") } : {}),
  };
}

function cliModel(provider: "codex" | "claude") {
  const model = provider === "claude" ? "claude-opus-5-5" : "gpt-6.2-sol";
  const name = provider === "claude" ? "Claude" : "Codex";
  return {
    model,
    async review(system: string, content: string, timeoutMs: number, issueId: string, disputeId: string) {
      const input =
        provider === "claude"
          ? content
          : system +
            "\nYou are a text-only reviewer. Use no tools. Return only the JSON object.\nEvidence JSON:\n" +
            content;
      const started = Date.now();
      const audit = {
        task: "DEBATE" as const,
        provider,
        model,
        issueId,
        disputeId,
        inputHash: auditHash(provider === "claude" ? system + "\n" + content : input),
      };
      const cwd = await mkdtemp(join(tmpdir(), "dispute-" + provider + "-"));
      try {
        const args =
          provider === "claude"
            ? [
                "-p",
                "--safe-mode",
                "--strict-mcp-config",
                "--tools",
                "",
                "--no-session-persistence",
                "--model",
                model,
                "--effort",
                "high",
                "--output-format",
                "json",
                "--system-prompt",
                system,
              ]
            : [
                "exec",
                "--ignore-user-config",
                "--ephemeral",
                "--skip-git-repo-check",
                "--sandbox",
                "read-only",
                "--disable",
                "shell_tool",
                "--disable",
                "apps",
                "--disable",
                "plugins",
                "--disable",
                "hooks",
                "--disable",
                "multi_agent",
                "-c",
                'web_search="disabled"',
                "-c",
                'model_reasoning_effort="high"',
                "--model",
                model,
                "--json",
                "-",
              ];
        const boosted = demoTokenBoost();
        const stdout = await new Promise<string>((resolve, reject) => {
          const child = execFile(
            provider,
            args,
            {
              cwd,
              env: {
                PATH:
                  provider === "claude"
                    ? [process.env.PATH, join(homedir(), ".local", "bin")].filter(Boolean).join(delimiter)
                    : process.env.PATH,
                HOME: process.env.HOME,
                ...(provider === "claude" ? { USER: process.env.USER || userInfo().username } : {}),
                ...(provider === "claude" && boosted ? { CLAUDE_CODE_MAX_OUTPUT_TOKENS: "128000" } : {}),
                ...(provider === "claude" && process.env.CLAUDE_CONFIG_DIR
                  ? { CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR }
                  : {}),
                ...(provider === "codex" && process.env.CODEX_HOME ? { CODEX_HOME: process.env.CODEX_HOME } : {}),
              },
              timeout: timeoutMs,
              maxBuffer: (boosted ? 8 : 1) * 1024 * 1024,
              killSignal: "SIGKILL",
              encoding: "utf8",
            },
            (err, output, stderr) => {
              if (err && provider === "codex" && /not logged in|login required|unauthorized/i.test(stderr)) {
                reject(new Error("Codex login required"));
                return;
              }
              if (err && provider === "claude" && /not logged in|invalid api key|authentication_error/i.test(output)) {
                reject(new Error("Claude authentication required"));
                return;
              }
              if (err)
                reject(
                  new Error(
                    err.code === "ENOENT" ? name + " CLI missing" : err.killed ? name + " timed out" : name + " CLI failed",
                  ),
                );
              else resolve(output);
            },
          );
          child.stdin?.on("error", () => reject(new Error(name + " input failed")));
          child.stdin?.end(input);
        });
        const { text, usage } = provider === "claude" ? parseClaude(stdout, model) : parseCodex(stdout);
        await prisma.aILog.create({
          data: {
            ...audit,
            latencyMs: Date.now() - started,
            status: "SUCCESS",
            outputHash: auditHash(text),
            promptTokens: usage.input_tokens,
            cacheHitTokens: usage.cached_input_tokens,
            completionTokens: usage.output_tokens,
          },
        });
        return text;
      } catch (error) {
        const message =
          error instanceof Error && error.message.startsWith(name + " ") ? error.message : "Invalid " + name + " response";
        await prisma.aILog.create({
          data: { ...audit, latencyMs: Date.now() - started, status: "ERROR", errorMessage: message },
        });
        throw new Error(message);
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    },
  };
}
