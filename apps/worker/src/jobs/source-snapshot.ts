import { Prisma } from "@bloody-roar/database";
import { scanAndMask } from "@bloody-roar/shared/ai/scanner";
import { sensitiveSourceFile } from "@bloody-roar/shared/source-privacy";
import { createHash, randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { command } from "../runner/command";
import { dependencyCacheDir, extractArchive, prepareDependencies, runnerImage } from "../runner/sandbox";
import { readAttachment } from "../storage";
import type { Job } from "../runtime/scheduler";

export function detectFramework(files: Record<string, string>) {
  if (files["package.json"] && /"vitest"\s*:/.test(files["package.json"])) return { framework: "VITEST" as const, installCommand: "bun install --ignore-scripts" };
  if (files["requirements.txt"] !== undefined) return { framework: "PYTEST" as const, installCommand: "pip install --only-binary=:all: -r requirements.txt pytest" };
  if (files["pyproject.toml"] !== undefined) return { framework: "PYTEST" as const, installCommand: "pip install --only-binary=:all: project.dependencies pytest" };
  throw new Error("Unsupported project: need vitest or pytest");
}
export function sourceContext(files: Record<string, string>, description: string): string {
  const keys = Object.keys(files).filter((key) => !sensitiveSourceFile(key, files[key])).sort(), words = description.toLowerCase().match(/[a-z0-9_]{4,}/g) ?? [];
  const relevant = keys.filter((key) => /(?:^|\/)(package.json|pyproject.toml|requirements.txt)$/.test(key) || words.some((word) => key.toLowerCase().includes(word)));
  let context = keys.slice(0, 400).join("\n").slice(0, 80_000);
  for (const key of relevant) {
    if (context.length >= 80_000) break;
    context += (`\n\n--- ${key} ---\n${files[key]}`).slice(0, 80_000 - context.length);
  }
  return context;
}
const clientErrors: Array<[RegExp, string]> = [
  [/Archive contains a link or special file/, "The archive contains a symlink or special file. Upload regular files only."],
  [/Unsafe archive entry/, "The archive has a path outside the project folder. Remove absolute and ../ paths, then upload again."],
  [/Archive exceeds/, "The archive is too large. It must unpack to at most 200 MB and 20,000 files."],
  [/Archive has duplicate entries/, "The archive lists the same file more than once. Create the archive again."],
  [/^Source checksum mismatch$/, "The uploaded file did not match its checksum. Upload it again."],
  [/^(?:Unsupported project: need vitest or pytest|Invalid GitHub URL|Invalid source ref|Source ref not found|Source upload not found)$/, ""],
];
export function clientSnapshotError(message: string) {
  const match = clientErrors.find(([pattern]) => pattern.test(message));
  return match ? match[1] || message : "Could not process the source. Try uploading it again.";
}
async function textFiles(root: string, relative = "", files: Record<string, string> = {}, collect = true, fileTree: Array<{ path: string; size: number }> = []) {
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const key = path.posix.join(relative, entry.name);
    if (sensitiveSourceFile(key)) { await rm(path.join(root, key), { recursive: true, force: true }); continue; }
    if (entry.isDirectory()) await textFiles(root, key, files, collect && ![".git", "node_modules", "dist", ".venv", "__pycache__"].includes(entry.name), fileTree);
    else if (entry.isFile()) {
      const data = await readFile(path.join(root, key));
      if (sensitiveSourceFile(key, data.toString("utf8"))) { await rm(path.join(root, key)); continue; }
      if (collect) fileTree.push({ path: key, size: data.byteLength });
      if (collect && data.length <= 100_000 && !data.includes(0)) files[key] = data.toString("utf8");
    }
  }
  return { files, fileTree };
}
const skeletonIgnore = "**/.next/**,**/dist/**,**/build/**,**/out/**,**/coverage/**,**/node_modules/**,**/*.min.js,**/*.map,**/*.lock,**/package-lock.json,**/pnpm-lock.yaml,**/*.svg,**/*.png,**/*.jpg,**/__bloodyroar__/**";

async function sourceSkeleton(work: string, temp: string) {
  const out = await mkdtemp(path.join(temp, "pack-"));
  const name = `br-pack-${randomUUID()}`;
  try {
    await chmod(out, 0o777);
    await writeFile(path.join(out, "own.json"), "{}");
    const result = await command(["docker", "run", "--rm", "--name", name, "--network", "none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--memory", "1g", "--cpus", "1", "--pids-limit", "128", "--user", "1000:1000", "--tmpfs", "/tmp:rw,size=64m", "-e", "HOME=/tmp", "-v", `${work}:/src:ro`, "-v", `${out}:/out`, "-w", "/out", runnerImage, "repomix", "/src", "-c", "/out/own.json", "--style", "json", "--compress", "--remove-comments", "--remove-empty-lines", "--no-file-summary", "--no-git-sort-by-changes", "--quiet", "-o", "/out/pack.json", "-i", skeletonIgnore], temp, 60_000);
    if (result.code) return null;
    const pack = path.join(out, "pack.json");
    const stat = await lstat(pack);
    if (!stat.isFile() || stat.size > 2_000_000) return null;
    const { files } = JSON.parse(await readFile(pack, "utf8")) as { files?: Record<string, string> };
    return files && !Array.isArray(files) && JSON.stringify(files).length <= 1_500_000 && Object.values(files).every((file) => typeof file === "string") ? files : null;
  } finally {
    await command(["docker", "rm", "-f", name], temp, 10_000).catch(() => undefined);
  }
}

export const sourceSnapshotJob: Job = {
  name: "source-snapshot", everyMs: 10_000,
  async run({ db, config, now, log }) {
    if (!config.testRunnerEnabled) return;
    const stale = { status: "PROCESSING" as const, updatedAt: { lt: new Date(now().getTime() - 20 * 60_000) } };
    const failed = await db.sourceSnapshot.updateMany({ where: { ...stale, attempts: { gte: 2 } }, data: { status: "FAILED", processingToken: null, error: "worker lost" } });
    const recovered = await db.sourceSnapshot.updateMany({ where: { ...stale, attempts: { lt: 2 } }, data: { status: "PENDING", processingToken: null, attempts: { increment: 1 } } });
    if (failed.count || recovered.count) return;
    const processingToken = randomUUID();
    const snapshot = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM source_snapshots WHERE status = 'PENDING' ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1`;
      if (!rows[0]) return null;
      await tx.sourceSnapshot.update({ where: { id: rows[0].id }, data: { status: "PROCESSING", processingToken } });
      return tx.sourceSnapshot.findUniqueOrThrow({ where: { id: rows[0].id }, include: { issue: { select: { title: true, description: true } } } });
    });
    if (!snapshot) return;
    const currentJob = { id: snapshot.id, status: "PROCESSING" as const, processingToken };
    const temp = await mkdtemp(path.join(tmpdir(), "br-source-")), work = path.join(temp, "work"), archive = path.join(temp, "source.tar.gz");
    const deadline = Date.now() + 120_000;
    const run = async (args: string[], cwd = temp) => { const result = await command(args, cwd, Math.max(1, deadline - Date.now())); if (result.code) throw new Error(result.log || "Source command failed"); return result.log.trim(); };
    try {
      let commitSha: string | null = null;
      await mkdir(work);
      if (snapshot.repoUrl) {
        if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(snapshot.repoUrl) || snapshot.repoUrl.endsWith(".git")) throw new Error("Invalid GitHub URL");
        const ref = snapshot.ref || "HEAD";
        if (ref.startsWith("-") || /[\s\x00]/.test(ref)) throw new Error("Invalid source ref");
        commitSha = (await run(["git", "ls-remote", "--", snapshot.repoUrl, ref])).split(/\s/)[0] ?? null;
        if (!commitSha || !/^[a-f0-9]{40}$/.test(commitSha)) throw new Error("Source ref not found");
        const repo = path.join(temp, "repo");
        await run(["git", "clone", "--filter=blob:none", "--no-checkout", "--", snapshot.repoUrl, repo]);
        commitSha = await run(["git", "rev-parse", `${commitSha}^{commit}`], repo);
        await run(["git", "archive", "--format=tar.gz", `--output=${archive}`, commitSha], repo);
        await extractArchive(archive, work);
      } else {
        const attachment = await db.attachment.findFirst({ where: { id: snapshot.attachmentId ?? "", issueId: snapshot.issueId, purpose: "SOURCE", status: "ATTACHED" } });
        if (!attachment) throw new Error("Source upload not found");
        const bytes = await readAttachment(attachment.fileUrl);
        if (createHash("sha256").update(bytes).digest("hex") !== attachment.sha256) throw new Error("Source checksum mismatch");
        const zip = path.join(temp, "source.zip"); await writeFile(zip, bytes); await extractArchive(zip, work);
      }
      const { files, fileTree } = await textFiles(work), detected = detectFramework(files);
      fileTree.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
      await run(["python3", "-c", "import sys,tarfile; t=tarfile.open(sys.argv[1],'w:gz'); t.add(sys.argv[2],arcname='.'); t.close()", archive, work]);
      // shortcut: snapshots live on one worker's disk; move to shared storage before running multiple workers.
      await mkdir(config.snapshotDir, { recursive: true });
      const bytes = await readFile(archive), storagePath = path.join(config.snapshotDir, `${randomUUID()}.tar.gz`);
      await writeFile(storagePath, bytes);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const skeleton = await sourceSkeleton(work, temp).catch(() => null);
      const saved = await db.sourceSnapshot.updateMany({
        where: currentJob,
        data: { ...detected, fileTree, skeleton: skeleton ?? Prisma.DbNull, commitSha, storagePath, sha256,
          context: sourceContext(files, `${snapshot.issue.title} ${snapshot.issue.description}`), status: "READY", processingToken: null, error: null },
      });
      if (!saved.count) await rm(storagePath, { force: true });
      else void prepareDependencies({ snapshotPath: storagePath, framework: detected.framework, cacheDir: dependencyCacheDir(config.snapshotDir, sha256, detected.framework) }).catch(() => {
        log?.warn({ issueId: snapshot.issueId }, "Snapshot dependency cache preparation failed");
      });
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error);
      log?.warn({ snapshotId: snapshot.id, error: scanAndMask(message).content.slice(0, 4000) }, "Source snapshot failed");
      await db.sourceSnapshot.updateMany({ where: currentJob, data: { status: "FAILED", processingToken: null, error: clientSnapshotError(message) } });
    }
    finally { await rm(temp, { recursive: true, force: true }); }
  },
};

