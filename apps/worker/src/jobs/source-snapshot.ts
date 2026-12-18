import { CONVENTION_FILE } from "@bloody-roar/shared/ai/review";
import { guardContainer, scanSource, observeSourceSecurity } from "../runner/source-security";
import { securityDecision, type SecurityReport } from "@bloody-roar/shared/source-security";
import { sourceArchive, validateSourceBatch, validSourceContent } from "@bloody-roar/shared/source-upload";
import { Prisma } from "@bloody-roar/database";
import { validSourceRef, validSourceRepo } from "@bloody-roar/shared/source-request";
import { sensitiveSourceFile } from "@bloody-roar/shared/source-privacy";
import { isSourceCode } from "@bloody-roar/shared/testgen";
import { createHash, randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { command } from "../runner/command";
import { dependencyCacheDir, extractArchive, prepareDependencies, runnerImage } from "../runner/sandbox";
import { readAttachment } from "../storage";
import type { Job } from "../runtime/scheduler";

export async function sourceProjectRoot(root: string) {
  let current = root;
  for (;;) {
    const entries = await readdir(current, { withFileTypes: true });
    if (entries.some((entry) => entry.isFile() && ["package.json", "pyproject.toml", "requirements.txt"].includes(entry.name))) return current;
    if (!entries.some(entry => entry.isDirectory())) return current;
    if (entries.length !== 1 || !entries[0]!.isDirectory()) return current;
    current = path.join(current, entries[0]!.name);
  }
}

export function detectFramework(files: Record<string, string>) {
  if (files["package.json"] && /"vitest"\s*:/.test(files["package.json"])) return { framework: "VITEST" as const, installCommand: "bun install --ignore-scripts" };
  if (files["requirements.txt"] !== undefined) return { framework: "PYTEST" as const, installCommand: "pip install --only-binary=:all: -r requirements.txt pytest" };
  if (files["pyproject.toml"] !== undefined) return { framework: "PYTEST" as const, installCommand: "pip install --only-binary=:all: project.dependencies pytest" };
  return { framework: null, installCommand: null };
}
export function sourceContext(files: Record<string, string>, description: string): string {
  const keys = Object.keys(files).filter((key) => !sensitiveSourceFile(key, files[key])).sort(), words = description.toLowerCase().match(/[a-z0-9_]{4,}/g) ?? [];
  const conventions = keys.filter((key) => CONVENTION_FILE.test(key));
  const relevant = [...conventions, ...keys.filter((key) => !conventions.includes(key) && (/(?:^|\/)(package.json|pyproject.toml|requirements.txt)$/.test(key) || words.some((word) => key.toLowerCase().includes(word))))];
  let context = keys.slice(0, 400).join("\n").slice(0, 80_000);
  for (const key of relevant) {
    if (context.length >= 80_000) break;
    context += (`\n\n--- ${key} ---\n${files[key]}`).slice(0, 80_000 - context.length);
  }
  return context;
}
const JS_SYMBOL = /^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm;
const JS_EXPORT_LIST = /^export\s*\{([^}]*)\}/gm;
const PY_SYMBOL = /^(?:(?:async\s+)?def\s+|class\s+)([A-Za-z_]\w*)|^([A-Za-z_]\w*)\s*(?::[^=\n]+)?=(?!=)/gm;
export function sourceSymbols(files: Record<string, string>): Record<string, string[]> {
  const perFile = Object.keys(files).filter(isSourceCode).sort().map((file) => {
    const content = files[file]!;
    const found = file.endsWith(".py")
      ? [...content.matchAll(PY_SYMBOL)].map((m) => m[1] ?? m[2]!)
      : [...content.matchAll(JS_SYMBOL)].map((m) => m[1]!).concat([...content.matchAll(JS_EXPORT_LIST)].flatMap((m) => m[1]!.split(",").map((part) => part.trim().split(/\s+as\s+/).at(-1)!)));
    return { file, names: [...new Set(found)].filter((name) => name.length >= 3 && name !== "default" && /^[A-Za-z_$][\w$]*$/.test(name)) };
  });
  const symbols: Record<string, string[]> = Object.create(null);
  let count = 0, size = 0;
  for (let round = 0, more = true; more; round++) {
    more = false;
    for (const { file, names } of perFile) {
      const name = names[round];
      if (!name) continue;
      more = true;
      if (!symbols[name] && count >= 50_000) continue;
      if (size + name.length + file.length > 2_000_000) return { ...symbols };
      size += name.length + file.length + 6;
      if (symbols[name]) symbols[name].push(file);
      else { symbols[name] = [file]; count += 1; }
    }
  }
  return { ...symbols };
}
const clientErrors: Array<[RegExp, string]> = [
  [/^Archive unreadable: multipart/, "Multipart archives are not supported. Upload one complete archive or individual files."],
  [/^Archive unreadable: encrypted/, "Encrypted archives cannot be inspected. Upload an unencrypted archive."],
  [/^Archive unreadable/, "The archive could not be inspected or the guard is unavailable. Retry, or replace it with complete readable files."],
  [/Archive contains a link or special file/, "The archive contains a symlink or special file. Upload regular files only."],
  [/Unsafe archive entry/, "The archive has a path outside the project folder. Remove absolute and ../ paths, then upload again."],
  [/Archive exceeds/, "The archive is too large. It must unpack to at most 200 MB and 20,000 files."],
  [/Archive has duplicate entries/, "The archive lists the same file more than once. Create the archive again."],
  [/^Source checksum mismatch$/, "The uploaded file did not match its checksum. Upload it again."],
  [/^Unsupported project: upload one project root/, "Upload the project root containing package.json, pyproject.toml or requirements.txt. For a monorepo, upload one runnable workspace with its local dependencies."],
  [/^(?:Unsupported project: need vitest or pytest|Invalid GitHub URL|Invalid source ref|Source ref not found|Source upload not found)$/, ""],
];
export function clientSnapshotError(message: string) {
  const linkPrefix = "Archive contains a link or special file: ";
  if (message.startsWith(linkPrefix)) return `The archive contains an unsafe link or special file: ${message.slice(linkPrefix.length, linkPrefix.length + 250)}. Replace it with a regular file.`;
  const match = clientErrors.find(([pattern]) => pattern.test(message));
  return match ? match[1] || message : "Could not process the source. Try uploading it again.";
}
function sourceErrorCode(message: string, github: boolean) {
  if (message === "Source operation timed out" || /TimeoutError|Connection timed out/i.test(message)) return "TIMEOUT";
  if (message === "Invalid GitHub URL") return "INVALID_REPO";
  if (message === "Invalid source ref") return "INVALID_REF";
  if (message === "Source ref not found") return "REF_NOT_FOUND";
  if (message === "Ambiguous branch or tag") return "AMBIGUOUS_REF";
  if (message.startsWith("Unsupported project:")) return "FRAMEWORK";
  if (github && /repository .* not found|could not read Username|requested URL returned error: (403|404)/i.test(message)) return "REPO_UNAVAILABLE";
  if (/Could not resolve host|Connection reset|requested URL returned error: 5\d\d|ECONNRESET/i.test(message)) return "SERVICE";
  if (!github && message === "Source checksum mismatch") return "ZIP_CHECKSUM";
  if (!github && /Archive exceeds/.test(message)) return "ZIP_LIMIT";
  if (!github && /Source upload not found|Archive contains|Unsafe archive entry|Archive has duplicate|tarfile.ReadError|zipfile.BadZipFile/.test(message)) return "ZIP_INVALID";
  return "UNKNOWN";
}

export async function resolveSourceRef(repo: string, ref: string, run: (args: string[]) => Promise<string>) {
  if (!validSourceRef(ref)) throw new Error("Invalid source ref");
  const names = ref === "HEAD" || ref.startsWith("refs/") ? [ref] : [`refs/heads/${ref}`, `refs/tags/${ref}`];
  const peeled = names.filter((name) => name.startsWith("refs/tags/")).map((name) => `${name}^{}`);
  const listing = await run(["git", "ls-remote", "--", repo, ...names, ...peeled]);
  const refs = new Map(listing.split("\n").flatMap((line) => {
    const [sha, name] = line.split("\t");
    return name && sha && /^[a-f0-9]{40}$/.test(sha) ? [[name, sha] as const] : [];
  }));
  const found = names.filter((name) => refs.has(name));
  if (!found.length) throw new Error("Source ref not found");
  if (found.length > 1) throw new Error("Ambiguous branch or tag");
  return refs.get(`${found[0]}^{}`) ?? refs.get(found[0]!)!;
}

export async function textFiles(root: string, relative = "", files: Record<string, string> = {}, collect = true, fileTree: Array<{ path: string; size: number }> = []) {
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const key = path.posix.join(relative, entry.name);
    if (sensitiveSourceFile(key)) continue;
    if (entry.isDirectory()) await textFiles(root, key, files, collect && ![".git", "node_modules", "dist", ".venv", "__pycache__"].includes(entry.name), fileTree);
    else if (entry.isFile()) {
      const data = await readFile(path.join(root, key));
      if (sensitiveSourceFile(key, data.toString("utf8"))) continue;
      if (collect) fileTree.push({ path: key, size: data.byteLength });
      if (collect && data.length <= (isSourceCode(key) ? 1_048_576 : 100_000) && !data.includes(0)) files[key] = data.toString("utf8");
    }
  }
  return { files, fileTree };
}
const skeletonIgnore = "**/.next/**,**/dist/**,**/build/**,**/out/**,**/coverage/**,**/node_modules/**,**/*.min.js,**/*.map,**/*.lock,**/package-lock.json,**/pnpm-lock.yaml,**/*.svg,**/*.png,**/*.jpg,**/__bloodyroar__/**";

export async function sourceSkeleton(work: string, temp: string) {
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
    const stale = { status: "PROCESSING" as const, updatedAt: { lt: new Date(now().getTime() - 20 * 60_000) } };
    const failed = await db.sourceSnapshot.updateMany({ where: { ...stale, attempts: { gte: 2 } }, data: { status: "FAILED", processingToken: null, error: "worker lost", errorCode: "WORKER_LOST" } });
    const recovered = await db.sourceSnapshot.updateMany({ where: { ...stale, attempts: { lt: 2 } }, data: { status: "PENDING", processingToken: null, attempts: { increment: 1 }, attempt: { increment: 1 }, requestedAt: now() } });
    if (failed.count || recovered.count) return;
    const processingToken = randomUUID();
    const snapshot = await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM source_snapshots WHERE status = 'PENDING' ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1`;
      if (!rows[0]) return null;
      await tx.sourceSnapshot.update({ where: { id: rows[0].id }, data: { status: "PROCESSING", processingToken } });
      return tx.sourceSnapshot.findUniqueOrThrow({ where: { id: rows[0].id }, include: { attachments: true, issue: { select: { title: true, description: true, clientId: true } } } });
    });
    if (!snapshot) return;
    const started = now().getTime();
    const timing = { snapshotId: snapshot.id, attempt: snapshot.attempt, source: snapshot.repoUrl ? "github" : "zip", queueMs: started - (snapshot.requestedAt?.getTime() ?? started) };
    const currentJob = { id: snapshot.id, status: "PROCESSING" as const, processingToken };
    const temp = await mkdtemp(path.join(tmpdir(), "br-source-")), work = path.join(temp, "work"), archive = path.join(temp, "source.tar.gz");
    const deadline = Date.now() + 180_000;
    let securityReport: SecurityReport | null = null;
    let commitSha: string | null = null;
    const run = async (args: string[], cwd = temp) => { const result = await command(args, cwd, Math.max(1, deadline - Date.now())); if (result.timedOut) throw new Error("Source operation timed out"); if (result.code) throw new Error(result.log || "Source command failed"); return result.log.trim(); };
    try {
      await chmod(temp, 0o777);
      await mkdir(work);
      if (snapshot.storagePath && snapshot.sha256) {
        commitSha = snapshot.commitSha;
        const bytes = await readFile(snapshot.storagePath);
        if (createHash("sha256").update(bytes).digest("hex") !== snapshot.sha256) throw new Error("Source checksum mismatch");
        await extractArchive(snapshot.storagePath, work);
      } else if (snapshot.repoUrl) {
        if (!validSourceRepo(snapshot.repoUrl)) throw new Error("Invalid GitHub URL");
        commitSha = await resolveSourceRef(snapshot.repoUrl, snapshot.ref || "HEAD", run);
        const fetched = await guardContainer(["--tmpfs", "/repo:rw,nosuid,noexec,size=256m,mode=777", "--ulimit", "fsize=52428800:52428800", "-v", `${temp}:/out`, "--", "/guard/fetch.py", snapshot.repoUrl, commitSha], temp, Math.max(1, deadline - Date.now()), undefined, "bridge");
        if (fetched.timedOut) throw new Error("Source operation timed out");
        if (fetched.code) throw new Error("GitHub source could not be fetched within the source quotas");
        await extractArchive(archive, work);
      } else {
        const uploads = snapshot.attachments.length ? snapshot.attachments : await db.attachment.findMany({ where: { id: snapshot.attachmentId ?? "", issueId: snapshot.issueId, uploaderId: snapshot.issue.clientId, purpose: "SOURCE", status: "ATTACHED" } });
        validateSourceBatch(uploads);
        for (const attachment of uploads) {
          if (attachment.issueId !== snapshot.issueId || attachment.uploaderId !== snapshot.issue.clientId || attachment.purpose !== "SOURCE" || attachment.status !== "ATTACHED") throw new Error("Source upload not found");
          const bytes = await readAttachment(attachment.fileUrl);
          if (bytes.byteLength !== attachment.fileSize || createHash("sha256").update(bytes).digest("hex") !== attachment.sha256) throw new Error("Source checksum mismatch");
          if (!validSourceContent(attachment.fileName, bytes)) throw new Error("Archive unreadable or source guard unavailable");
          if (sourceArchive(attachment.fileName)) {
            const input = path.join(temp, "input"); await writeFile(input, bytes); await extractArchive(input, work);
          } else await writeFile(path.join(work, attachment.fileName), bytes, { flag: "wx", mode: 0o644 });
        }
      }
      const project = await sourceProjectRoot(work);
      securityReport = await scanSource(project, undefined, snapshot.issue.clientId);
      const decision = securityDecision(securityReport.findings, securityReport.complete);
      if (decision === "BLOCKED" || decision === "INCOMPLETE") {
        await db.sourceSnapshot.updateMany({ where: currentJob, data: { status: "FAILED", securityStatus: decision, securityReport: securityReport as unknown as Prisma.InputJsonValue, contentHash: securityReport.contentHash || null, acknowledgement: null, acknowledgedBy: null, acknowledgedAt: null, framework: null, context: null, skeleton: Prisma.DbNull, symbols: Prisma.DbNull, fileTree: Prisma.DbNull, processingToken: null, error: decision === "BLOCKED" ? "Source blocked. Replace the source." : "Security scan incomplete. Retry or provide inspectable source.", errorCode: `SECURITY_${decision}` } });
        return;
      }
      const accepted = decision === "PASSED" || snapshot.acknowledgement === securityReport.version && snapshot.acknowledgedBy === snapshot.issue.clientId;

      const { files, fileTree } = await textFiles(project);
      const excluded = new Set(securityReport.findings.filter(f => f.kind === "secret" || f.kind === "sensitive_file").map(f => f.path));
      for (const file of Object.keys(files)) if (excluded.has(file)) delete files[file];
      const safeTree = fileTree.filter(f => !excluded.has(f.path)).sort((a, b) => a.path.localeCompare(b.path, "en"));
      const scripts = securityReport.findings.some(f => f.kind === "suspicious_script");
      const manifests = accepted && !scripts ? Object.fromEntries(await Promise.all(["package.json", "requirements.txt", "pyproject.toml"].map(async file => [file, await readFile(path.join(project, file), "utf8").catch(() => undefined)]))) : {};
      const detected = accepted && !scripts ? detectFramework(manifests) : { framework: null, installCommand: null };
      fileTree.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
      await run(["python3", "-c", "import sys,tarfile; t=tarfile.open(sys.argv[1],'w:gz'); t.add(sys.argv[2],arcname='.'); t.close()", archive, project]);
      // shortcut: snapshots live on one worker's disk; move to shared storage before running multiple workers.
      await mkdir(config.snapshotDir, { recursive: true });
      const bytes = await readFile(archive), storagePath = path.join(config.snapshotDir, `${randomUUID()}.tar.gz`);
      await writeFile(storagePath, bytes);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const ai = path.join(temp, "ai");
      let skeleton: Record<string, string> | null = null;
      if (accepted) {
        await mkdir(ai);
        for (const [file, content] of Object.entries(files)) {
          await mkdir(path.dirname(path.join(ai, file)), { recursive: true });
          await writeFile(path.join(ai, file), content);
        }
        skeleton = await sourceSkeleton(ai, temp).catch(() => null);
      }
      const saved = await db.sourceSnapshot.updateMany({
        where: currentJob,
        data: { securityStatus: decision, securityReport: securityReport as unknown as Prisma.InputJsonValue, contentHash: securityReport.contentHash, acknowledgement: accepted && decision === "WARNING" ? securityReport.version : null,
          ...detected, fileTree: accepted ? safeTree : Prisma.DbNull, skeleton: skeleton ?? Prisma.DbNull, symbols: accepted ? sourceSymbols(files) : Prisma.DbNull, commitSha, storagePath, sha256,
          context: accepted ? sourceContext(files, `${snapshot.issue.title} ${snapshot.issue.description}`) : null, status: accepted ? "READY" : "FAILED", processingToken: null, error: accepted ? null : "Review the security warnings before sharing source.", errorCode: accepted ? null : "SECURITY_WARNING" },
      });
      if (!saved.count) await rm(storagePath, { force: true });
      else if (accepted) {
        log?.info?.({ ...timing, processingMs: now().getTime() - started, scanMs: securityReport.scanMs, endToEndMs: now().getTime() - snapshot.requestedAt.getTime() }, "Source snapshot ready");
        if (config.testRunnerEnabled && detected.framework) void prepareDependencies({ scanOwner: snapshot.issue.clientId, onSecurityReport: observeSourceSecurity(db, { ...snapshot, storagePath, sha256, securityReport }), snapshotPath: storagePath, framework: detected.framework, cacheDir: dependencyCacheDir(config.snapshotDir, sha256, detected.framework) }).catch(() => {
        log?.warn({ issueId: snapshot.issueId }, "Snapshot dependency cache preparation failed");
        });
      }
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error);
      const unsafe = /Archive exceeds|Archive contains|Unsafe archive entry|Archive has duplicate/.test(message);
      const errorCode = unsafe ? "SECURITY_BLOCKED" : /Archive unreadable|guard unavailable/.test(message) ? "SECURITY_INCOMPLETE" : sourceErrorCode(message, Boolean(snapshot.repoUrl));
      const errorText = snapshot.repoUrl && !unsafe && !clientErrors.some(([pattern]) => pattern.test(message))
        ? "Could not prepare this repository. Check the repository and version." : clientSnapshotError(message);
      const archivePath = message.match(/^Archive contains a link or special file: ['"]([^'"]{1,100})['"]/)?.[1] ?? "[archive]";
      const saved = await db.sourceSnapshot.updateMany({ where: currentJob, data: { status: "FAILED", commitSha, securityStatus: unsafe ? "BLOCKED" : "INCOMPLETE", securityReport: unsafe ? { version: randomUUID(), contentHash: "", complete: false, findings: [{ kind: "unsafe_archive", severity: "CRITICAL", confidence: "HIGH", path: archivePath, rule: "archive-structure", engine: "br-extractor", message: errorText, action: "Replace the link with a regular file or provide a corrected archive.", evidence: "[redacted]" }], engines: { extractor: "br-archive-1" }, issues: ["Archive extraction stopped before malware scanning."], scanMs: 0 } : Prisma.DbNull, acknowledgement: null, acknowledgedBy: null, acknowledgedAt: null, processingToken: null, error: errorText, errorCode } });
      if (saved.count) log?.warn({ ...timing, processingMs: now().getTime() - started, errorCode, reason: message.slice(0, 300) }, "Source snapshot failed");
    }
    finally { await rm(temp, { recursive: true, force: true }); }
  },
};

