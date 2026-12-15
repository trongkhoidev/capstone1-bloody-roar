import { createHash } from "node:crypto";
import canonicalize from "canonicalize";
import { z } from "zod";

export const BugBrief = z.object({
  kind: z.literal("BUG"),
  actual: z.string().trim().min(20).max(2000),
  expected: z.string().trim().min(20).max(2000),
  steps: z.array(z.string().trim().min(3).max(500)).min(1).max(10),
  examples: z.array(z.object({
    id: z.string().regex(/^EX-[1-5]$/),
    input: z.string().trim().min(1).max(500),
    expected: z.string().trim().min(1).max(500),
    actual: z.string().trim().min(1).max(500),
    criterion: z.number().int().min(1).max(20).optional(),
  })).min(1).max(5).refine((examples) => new Set(examples.map(({ id }) => id)).size === examples.length, "Duplicate example IDs"),
  focusFiles: z.array(z.string().min(1)).min(1).max(3),
  logs: z.string().max(4000).optional(),
  outOfScope: z.string().max(1000).optional(),
}).strict();

export type BugBrief = z.infer<typeof BugBrief>;

export const CallTarget = z.object({
  file: z.string().min(1).max(500),
  export: z.string().regex(/^[A-Za-z_][A-Za-z_0-9]*$/),
  args: z.array(z.string().min(1).max(500)).max(16),
}).strict();
export type CallTarget = z.infer<typeof CallTarget>;

const identifier = z.string().regex(/^[A-Za-z_][A-Za-z_0-9]*$/);
export const ScenarioTarget = z.object({
  profile: z.literal("ucyield-internal-v1").optional(),
  title: z.string().trim().min(3).max(120),
  imports: z.array(z.object({ file: z.string().min(1).max(500), names: z.array(identifier).min(1).max(8) }).strict()).min(1).max(4),
  body: z.string().min(1).max(2000),
}).strict();
export type ScenarioTarget = z.infer<typeof ScenarioTarget>;
export const ProbeTarget = z.union([CallTarget, ScenarioTarget]);
export type ProbeTarget = z.infer<typeof ProbeTarget>;

export { isScenario, targetLabel, targetFiles, MAX_EXAMPLES } from "./target";
import { MAX_EXAMPLES } from "./target";

export const CaseId = z.string().regex(/^(?:EX-[1-8]|SC-[1-9]\d?)$/);

export const OracleConfirmation = z.object({
  actual: z.string().min(1).max(500), expected: z.string().min(1).max(500), contract: z.string().trim().min(10).max(500),
}).strict();

export const BugBriefV2 = z.object({
  version: z.literal(2),
  kind: z.literal("BUG"),
  description: z.string().trim().min(1).max(4000),
  expectedResult: z.string().trim().min(1).max(2000).optional(),
  examples: z.array(z.object({
    id: z.string().regex(/^EX-[1-8]$/),
    kind: z.enum(["bug", "guard"]),
    call: ProbeTarget,
    probeId: z.string().min(1),
    actualSource: z.literal("probe"),
    actual: z.string().min(1).max(500),
    expected: z.string().min(1).max(500),
    oracleConfirmation: OracleConfirmation.optional(),
    criterion: z.number().int().min(1).max(20).optional(),
  }).strict()).min(1).max(MAX_EXAMPLES).refine(examples => new Set(examples.map(e => e.id)).size === examples.length, "Duplicate example IDs")
    .refine(examples => examples.some(e => e.kind === "bug"), "Include at least one bug example"),
}).strict();
export type BugBriefV2 = z.infer<typeof BugBriefV2>;
export const StoredBugBrief = z.union([BugBrief, BugBriefV2]);
export type StoredBugBrief = z.infer<typeof StoredBugBrief>;

export function briefHash(brief: StoredBugBrief): string {
  return createHash("sha256").update(canonicalize(brief)!).digest("hex");
}

export function sourceFilePaths(fileTree: unknown): string[] {
  return Array.isArray(fileTree) ? fileTree.flatMap((entry: unknown) => (
    entry && typeof entry === "object" && "path" in entry && typeof entry.path === "string" ? [entry.path] : []
  )) : [];
}

export function checkBrief(brief: BugBrief, snapshot: { fileTree: unknown; skeleton: unknown }): { errors: string[]; warnings: string[] } {
  const paths = sourceFilePaths(snapshot.fileTree);
  const files = new Set(paths);
  const errors = brief.focusFiles.filter((file) => !files.has(file)).map((file) => `Source file is not in the snapshot: ${file}`);
  errors.push(...brief.examples.filter(({ expected, actual }) => expected.trim() === actual.trim()).map(({ id }) => `${id} has the same expected and actual result`));
  if (!snapshot.skeleton || typeof snapshot.skeleton !== "object") return { errors, warnings: [] };
  const skeleton = Object.values(snapshot.skeleton).filter((value): value is string => typeof value === "string");
  const names = new Set(brief.examples.flatMap(({ input }) => input.match(/[A-Za-z_]\w*(?=\s*\()/g) ?? []));
  const warnings = [...names].filter((name) => !paths.some((file) => file.includes(name)) && !skeleton.some((code) => code.includes(name)))
    .map((name) => `Could not find \`${name}\` in the source. Check the name?`);
  return { errors, warnings };
}
