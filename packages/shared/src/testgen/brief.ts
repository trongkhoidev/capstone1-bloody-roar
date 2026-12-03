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
  })).min(1).max(5).refine((examples) => new Set(examples.map(({ id }) => id)).size === examples.length, "Duplicate example IDs"),
  focusFiles: z.array(z.string().min(1)).min(1).max(3),
  logs: z.string().max(4000).optional(),
  outOfScope: z.string().max(1000).optional(),
}).strict();

export type BugBrief = z.infer<typeof BugBrief>;

export function briefHash(brief: BugBrief): string {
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
