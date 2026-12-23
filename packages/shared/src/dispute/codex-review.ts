import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod/v4";
import { auditHash } from "../ai/hash";
import { persistAudit } from "../ai/model-router";

export async function codexReview<T>({ issueId, disputeId, prompt, schema, timeoutMs }: {
  issueId: string;
  disputeId: string;
  prompt: string;
  schema: z.ZodType<T>;
  timeoutMs: number;
}): Promise<T> {
  const started = Date.now();
  const audit = {
    task: "DEBATE" as const, provider: "codex", model: "codex-default", issueId, disputeId,
    inputHash: auditHash(prompt), promptTokens: null, completionTokens: null, cacheHitTokens: null,
  };
  const cwd = await mkdtemp(join(tmpdir(), "dispute-codex-"));
  let failure = "Codex CLI unavailable";
  try {
    const file = join(cwd, "review.json");
    await writeFile(file, JSON.stringify(z.toJSONSchema(schema, { target: "draft-7" })));
    const remaining = timeoutMs - (Date.now() - started);
    if (remaining <= 0) throw new Error("Codex timed out");
    const args = [
      "exec", "--ephemeral", "--skip-git-repo-check", "--ignore-user-config", "--sandbox", "read-only",
      "--disable", "shell_tool", "--disable", "unified_exec", "--disable", "plugins", "--disable", "multi_agent",
      "-c", 'web_search="disabled"', "--output-schema", file, "-",
    ];
    const { HOME, PATH, CODEX_HOME, NODE_ENV } = process.env;
    const text = await new Promise<string>((resolve, reject) => {
      const child = execFile("codex", args, {
        cwd, env: { HOME, PATH, CODEX_HOME, NODE_ENV }, timeout: remaining, killSignal: "SIGKILL", maxBuffer: 1024 * 1024,
      }, (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        if (error.killed) failure = "Codex timed out";
        else if (/not logged in|sign in|unauthorized|401/i.test(stderr)) failure = "Codex login required";
        else if (/quota|usage limit|429/i.test(stderr)) failure = "Codex usage limit reached";
        reject(error);
      });
      child.stdin?.on("error", () => child.kill()).end(prompt);
    });
    failure = "Invalid Codex reviewer response";
    const report = schema.parse(JSON.parse(text));
    failure = "Codex audit unavailable";
    await persistAudit({ ...audit, latencyMs: Date.now() - started, status: "SUCCESS", outputHash: auditHash(text) });
    return report;
  } catch {
    if (Date.now() - started >= timeoutMs) failure = "Codex timed out";
    await persistAudit({ ...audit, latencyMs: Date.now() - started, status: "ERROR", errorMessage: failure }).catch(() => undefined);
    throw new Error(failure);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
