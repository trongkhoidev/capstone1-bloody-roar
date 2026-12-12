import { lstat } from "node:fs/promises";
import path from "node:path";
import { readArchiveFile } from "@bloody-roar/shared/source-archive";
export { readArchiveFile } from "@bloody-roar/shared/source-archive";
import { sanitizeSourceContext, sensitiveSourceFile } from "@bloody-roar/shared/source-privacy";
import { importedFiles, sourceExcerpt } from "@bloody-roar/shared/testgen";
import { localUploadPath } from "./storage";

const CONTEXT_LIMIT = 80_000, FOCUS_FILE_LIMIT = 20 * 1024;

/** Returns the snapshot archive when it is a regular file inside the snapshot directory. */
export async function snapshotArchivePath(storagePath: string): Promise<{ path: string; size: number } | null> {
  const repoRoot = path.resolve(localUploadPath("snapshot-root")!.root, "../../..");
  const root = path.resolve(repoRoot, process.env.SNAPSHOT_DIR || ".data/snapshots");
  const file = path.resolve(storagePath);
  if (!file.startsWith(`${root}${path.sep}`)) return null;
  const stat = await lstat(file).catch(() => null);
  return stat?.isFile() ? { path: file, size: stat.size } : null;
}

type SourceFile = { path: string; content: string };

export function buildTestgenContext({ focus, manifest, base, hints = [] }: { focus: SourceFile[]; manifest?: SourceFile | undefined; base: string; hints?: string[] }): string {
  // Each part is sanitized on its own: the sanitizer treats text before the first "--- " as the path listing.
  const section = ({ path: file, content }: SourceFile, limit: number) => content.includes("\0") || sensitiveSourceFile(file, content) ? "" : sanitizeSourceContext(`\n\n--- ${file} ---\n${sourceExcerpt(content, hints, limit)}`).trim();
  const reserved = manifest ? section(manifest, 4096).length : 0;
  const perFile = Math.floor((CONTEXT_LIMIT - reserved - 2) / Math.max(1, focus.length));
  const selected = focus.map(file => section(file, Math.max(0, Math.min(FOCUS_FILE_LIMIT, perFile - file.path.length - 12)))).filter(Boolean);
  const remaining = CONTEXT_LIMIT - selected.join("\n\n").length - (selected.length ? 2 : 0);
  const manifestSection = manifest ? section(manifest, Math.max(0, Math.min(FOCUS_FILE_LIMIT, remaining - manifest.path.length - 9))) : "";
  const parts = [...selected, manifestSection, sanitizeSourceContext(base)].filter(Boolean);
  return parts.join("\n\n").slice(0, CONTEXT_LIMIT);
}

/** Context for testgen with the chosen files first; unreadable files are skipped. */
export async function focusedSourceContext(source: { storagePath: string | null; context: string | null; fileTree: unknown }, focusFiles: string[], hints: string[] = []): Promise<string> {
  const archive = source.storagePath ? await snapshotArchivePath(source.storagePath) : null;
  const read = async (file: string) => archive && tree.has(file) ? { path: file, content: await readArchiveFile(archive.path, file, 1_048_576).catch(() => "") } : null;
  const tree = new Set(((source.fileTree ?? []) as Array<{ path: string }>).map((file) => file.path));
  const manifestPath = ["package.json", "pyproject.toml"].find((file) => tree.has(file) && !focusFiles.includes(file));
  const focus = (await Promise.all(focusFiles.map(read))).filter((file): file is SourceFile => !!file?.content);
  const seen = new Set(focusFiles);
  for (let i = 0; i < focus.length && focus.length < 10; i++) {
    const file = focus[i]!;
    const publicModule = file.path.endsWith(".py") ? `${file.path.split("/")[0]}/__init__.py` : "";
    for (const dependency of [...importedFiles(file.path, file.content, [...tree]), ...(tree.has(publicModule) ? [publicModule] : [])]) {
      if (seen.has(dependency) || focus.length >= 10) continue;
      seen.add(dependency);
      const found = await read(dependency);
      if (found?.content && !sensitiveSourceFile(found.path, found.content)) focus.push({ ...found, content: sourceExcerpt(found.content, hints, 4000) });
    }
  }
  const manifest = manifestPath ? await read(manifestPath) : null;
  return buildTestgenContext({ focus, manifest: manifest?.content ? manifest : undefined, base: source.context ?? "", hints });
}

/** Reads one snapshot file as text, or "" when the archive or file is unavailable. */
export function sourceFileReader(source: { storagePath: string | null; fileTree: unknown }) {
  const archive = source.storagePath ? snapshotArchivePath(source.storagePath) : Promise.resolve(null);
  const paths = new Set(((source.fileTree ?? []) as Array<{ path: string }>).map(f => f.path));
  return async (file: string) => {
    if (!paths.has(file)) return "";
    const found = await archive;
    const content = found ? await readArchiveFile(found.path, file, 1_048_576).catch(() => "") : "";
    return content.includes("\0") || sensitiveSourceFile(file, content) ? "" : content;
  };
}
