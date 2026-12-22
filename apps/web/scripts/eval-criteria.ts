import { readFile } from "node:fs/promises";
import { completeAI } from "../src/ai/model-router";
import { buildCriteriaMessages, draftCriteria, parseAIJson } from "@bloody-roar/shared/testgen";
import bounties from "../src/test/eval/criteria/thin-bounties.json";

const VAGUE = /works? (correctly|properly|fine)|as expected|handled? (correctly|properly)/i;
const promptFile = process.argv[2];
const override = promptFile ? await readFile(promptFile, "utf8") : null;

const rows = await Promise.all(bounties.map(async ({ id, category, title, description, expect }) => {
  const [system, user] = buildCriteriaMessages({ category, task: { title, description, category, requiredSkills: [], githubRepo: null } });
  try {
    const startedAt = Date.now(), broken: string[] = [];
    let calls = 0;
    const { cases, problems } = await draftCriteria(async (extra, timeoutMs) => {
      calls++;
      const reply = await completeAI({ task: "TESTGEN", jsonMode: true, maxTokens: 6000, timeoutMs, messages: [{ role: "system", content: override ?? system!.content }, user!, ...extra] }, { audit: async () => {} });
      try { parseAIJson(reply.text); } catch { broken.push(reply.text); }
      return reply;
    }, { criteria: [], evidence: { client: `${title}\n${description}`, source: "" } });
    const texts = cases.map((item) => [item.title, item.description, item.given, item.when, item.then].join(" ").toLowerCase());
    const labels = Object.entries(expect as Record<string, string>);
    const missed = labels.filter(([, pattern]) => !texts.some((text) => new RegExp(pattern, "i").test(text))).map(([label]) => label);
    return { id, calls, cases: cases.length, found: labels.length - missed.length, labels: labels.length, missed, vague: cases.filter((item) => VAGUE.test(item.then)).length, assumptions: cases.filter((item) => item.draft.basis.kind === "ASSUMPTION").length, ms: Date.now() - startedAt, problems, broken, drafts: cases };
  } catch (error) {
    return { id, error: error instanceof Error ? error.message : String(error) };
  }
}));
const scored = rows.filter((row) => "labels" in row);
const sum = (key: "cases" | "found" | "labels" | "vague" | "assumptions") => scored.reduce((total, row) => total + Number(row[key]), 0);
console.log(JSON.stringify({ summary: { bounties: scored.length, failed: rows.length - scored.length, recall: Number((sum("found") / sum("labels")).toFixed(3)), found: sum("found"), labels: sum("labels"), cases: sum("cases"), vague: sum("vague"), assumptions: sum("assumptions") }, rows }, null, 2));
process.exit(scored.length ? 0 : 1);
