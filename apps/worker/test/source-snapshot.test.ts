import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { detectFramework, sourceContext } from "../src/jobs/source-snapshot";
import { command } from "../src/runner/command";
import { extractArchive } from "../src/runner/sandbox";

test("detects supported frameworks and caps source context", () => {
  expect(detectFramework({ "package.json": '{"devDependencies":{"vitest":"2"}}' }).framework).toBe("VITEST");
  expect(detectFramework({ "requirements.txt": "pytest" }).framework).toBe("PYTEST");
  expect(detectFramework({})).toEqual({ framework: null, installCommand: null });
  expect(sourceContext({ "checkout.ts": "x".repeat(100_000) }, "checkout failure")).toHaveLength(80_000);
});
test("rejects ZIP traversal before extracting any file", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "br-zip-test-"));
  try {
    const zip = path.join(dir, "bad.zip"), destination = path.join(dir, "work"); await mkdir(destination);
    await command(["python3", "-c", 'import zipfile,sys; z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("../escape", "secret"); z.close()', zip], dir);
    await expect(extractArchive(zip, destination)).rejects.toThrow("Unsafe archive");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("materializes an internal archive link and rejects an invalid target with its path", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "br-link-test-"));
  try {
    const archive = path.join(dir, "source.tar.gz"), destination = path.join(dir, "work");
    await mkdir(destination);
    const create = await command(["python3", "-c", `import io,sys,tarfile
with tarfile.open(sys.argv[1], 'w:gz') as tar:
 data=b'[project]\\nname="demo"\\n'
 item=tarfile.TarInfo('project/pyproject.toml'); item.size=len(data); item.mode=0o755; tar.addfile(item,io.BytesIO(data))
 link=tarfile.TarInfo('project/benchmarks/pyproject.toml'); link.type=tarfile.SYMTYPE; link.linkname='../pyproject.toml'; tar.addfile(link)`, archive], dir);
    expect(create.code).toBe(0);
    await extractArchive(archive, destination);
    expect(await Bun.file(path.join(destination, "project/benchmarks/pyproject.toml")).text()).toBe('[project]\nname="demo"\n');
    expect((await stat(path.join(destination, "project/benchmarks/pyproject.toml"))).mode & 0o111).toBe(0o111);
    const bad = path.join(dir, "bad.tar.gz");
    const createBad = await command(["python3", "-c", `import sys,tarfile
with tarfile.open(sys.argv[1], 'w:gz') as tar:
 link=tarfile.TarInfo('project/benchmarks/pyproject.toml'); link.type=tarfile.SYMTYPE; link.linkname='../pyproject.toml\\n'; tar.addfile(link)`, bad], dir);
    expect(createBad.code).toBe(0);
    await expect(extractArchive(bad, destination)).rejects.toThrow(/project\/benchmarks\/pyproject.toml/);
  } finally { await rm(dir, { recursive: true, force: true }); }
}, 30_000);

test("materializes an internal ZIP link as regular file content", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "br-zip-link-"));
  try {
    const archive = path.join(dir, "source.zip"), destination = path.join(dir, "work");
    await mkdir(destination);
    const create = await command(["python3", "-c", `import sys,zipfile
with zipfile.ZipFile(sys.argv[1], 'w') as z:
 z.writestr('project/pyproject.toml', '[project]')
 link=zipfile.ZipInfo('project/benchmarks/pyproject.toml'); link.external_attr=(0o120777<<16); z.writestr(link, '../pyproject.toml')`, archive], dir);
    expect(create.code).toBe(0);
    await extractArchive(archive, destination);
    expect(await Bun.file(path.join(destination, "project/benchmarks/pyproject.toml")).text()).toBe("[project]");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test.each(["../../outside", "../missing.toml", "../other-link.toml"])("rejects an unresolved archive link target %s", async (target) => {
  const dir = await mkdtemp(path.join(tmpdir(), "br-bad-link-"));
  try {
    const archive = path.join(dir, "source.tar.gz"), destination = path.join(dir, "work");
    await mkdir(destination);
    const create = await command(["python3", "-c", `import sys,tarfile
with tarfile.open(sys.argv[1], 'w:gz') as tar:
 for name,link in [('project/benchmarks/pyproject.toml',sys.argv[2]),('project/other-link.toml','benchmarks/pyproject.toml')]:
  item=tarfile.TarInfo(name); item.type=tarfile.SYMTYPE; item.linkname=link; tar.addfile(item)`, archive, target], dir);
    expect(create.code).toBe(0);
    await expect(extractArchive(archive, destination)).rejects.toThrow(/project\/benchmarks\/pyproject.toml/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("rejects actual expanded bytes even when archive headers understate them", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "br-bomb-"));
  try {
    const script = path.resolve(import.meta.dir, "../src/runner/archive.py");
    const result = await command(["python3", "-c", `import io,runpy,sys,zipfile
z=zipfile.ZipFile(sys.argv[1], 'w', compression=zipfile.ZIP_DEFLATED)
z.writestr('zeros', bytes(300 * 1024))
z.close()
original=zipfile.ZipFile.infolist
def understated(self):
 entries=original(self)
 for entry in entries: entry.file_size=1
 return entries
zipfile.ZipFile.infolist=understated
zipfile.ZipFile.open=lambda *args, **kwargs: io.BytesIO(bytes(300 * 1024))
sys.argv=[sys.argv[3],sys.argv[1],sys.argv[2],'204800']
runpy.run_path(sys.argv[0],run_name='__main__')`, path.join(dir, "bomb.zip"), path.join(dir, "work"), script], dir);
    expect(result.code).not.toBe(0);
    expect(result.log).toContain("Archive exceeds");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("source context excludes secret filenames and secret-bearing files", () => {
  const context = sourceContext({ ".env": "PRIVATE_KEY=env-secret", ".env.local": "local-secret", "cert.pem": "pem-secret", "cert.key": "key-secret", "id_rsa.pub": "rsa-secret", "config.ts": 'export const API_KEY = "config-secret";', ".env.example": "HOST=localhost", "safe.ts": "safe-source" }, "config safe cert env rsa");
  for (const secret of ["env-secret", "local-secret", "pem-secret", "key-secret", "rsa-secret", "config-secret", "config.ts", "cert.pem"]) expect(context).not.toContain(secret);
  expect(context).toContain("safe-source");
  expect(context).toContain(".env.example");
});

test("runtime source retains secrets while AI metadata excludes sensitive files", async () => {
  const { createHash, randomUUID } = await import("node:crypto");
  const { readFile, writeFile, readdir } = await import("node:fs/promises");
  const { sourceSnapshotJob } = await import("../src/jobs/source-snapshot");
  const dir = await mkdtemp(path.join(tmpdir(), "br-sanitize-"));
  const upload = path.resolve(import.meta.dir, "../../web/.uploads", randomUUID());
  try {
    await mkdir(upload, { recursive: true });
    const zip = path.join(upload, "source.zip");
    await command(["python3", "-c", `import sys,zipfile
with zipfile.ZipFile(sys.argv[1],'w') as z:
 for name,data in {'requirements.txt':'pytest', '.env':'PRIVATE_KEY=secret', '.env.example':'HOST=localhost', 'cert.pem':bytes(100001), 'binary.dat':b'\\x00API_KEY=hidden', 'config.py':'SECRET=hidden', 'safe.py':'value=42', 'image.bin':bytes([0,1,2]), 'large.txt':b'x'*100001, 'unicode.txt':'xin chào', 'dist/generated.js':'safe artifact', 'node_modules/pkg/index.js':'module.exports=1'}.items(): z.writestr(name,data)
 for i in range(450): z.writestr(f'src/file{i:03}.ts', '// safe')`, zip], dir);
    const { textFiles } = await import("../src/jobs/source-snapshot");
    const extracted = path.join(dir, "extracted"); await mkdir(extracted); await extractArchive(zip, extracted);
    const { files, fileTree } = await textFiles(extracted);
    const ready = { fileTree: fileTree.sort((a, b) => a.path < b.path ? -1 : 1), context: sourceContext(files, "safe source") };
    const tree = ready!.fileTree as Array<{ path: string; size: number }>;
    expect(Array.isArray(tree)).toBe(true);
    expect(tree).toHaveLength(456);
    expect(tree.map((file) => file.path)).toEqual(tree.map((file) => file.path).sort());
    for (const file of tree) {
      expect(file).toEqual({ path: expect.any(String), size: expect.any(Number) });
      expect((await readFile(path.join(extracted, file.path))).byteLength).toBe(file.size);
    }
    expect(tree).toContainEqual({ path: "src/file449.ts", size: 7 });
    expect(tree).toContainEqual({ path: "image.bin", size: 3 });
    expect(tree).toContainEqual({ path: "large.txt", size: 100001 });
    expect(tree).toContainEqual({ path: "unicode.txt", size: Buffer.byteLength("xin chào") });
    for (const excluded of [".env", "cert.pem", "binary.dat", "config.py", "dist/generated.js", "node_modules/pkg/index.js"]) {
      expect(tree.some((file) => file.path === excluded)).toBe(false);
    }
    expect(await readdir(extracted)).toContain(".env");
    expect(await readFile(path.join(extracted, "config.py"), "utf8")).toBe("SECRET=hidden");
    expect(ready!.context).not.toContain("hidden");
  } finally { await rm(dir, { recursive: true, force: true }); await rm(upload, { recursive: true, force: true }); }
}, 120_000);

test("rejects a compressed ZIP containing 300 MB of zeros", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "br-large-zip-"));
  try {
    const zip = path.join(dir, "bomb.zip"), work = path.join(dir, "work"); await mkdir(work);
    expect((await command(["python3", "-c", 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1],"w",compression=zipfile.ZIP_DEFLATED); z.writestr("zeros",bytes(300*1024*1024)); z.close()', zip], dir)).code).toBe(0);
    await expect(extractArchive(zip, work)).rejects.toThrow("Archive exceeds");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test.each([true, false])("does not overwrite a replacement while finishing an old snapshot (valid upload: %s)", async (validUpload) => {
  const { createHash, randomUUID } = await import("node:crypto");
  const { readFile, readdir } = await import("node:fs/promises");
  const { sourceSnapshotJob } = await import("../src/jobs/source-snapshot");
  const dir = await mkdtemp(path.join(tmpdir(), "br-replaced-source-"));
  const upload = path.resolve(import.meta.dir, "../../web/.uploads", randomUUID());
  try {
    await mkdir(upload, { recursive: true });
    const zip = path.join(upload, "source.zip");
    const archive = await command(["python3", "-c", "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1],'w'); z.writestr('requirements.txt','pytest'); z.close()", zip], dir);
    expect(archive.code).toBe(0);
    const snapshot: Record<string, unknown> = {
      id: "snapshot", issueId: "issue", attachmentId: "original", attachments: [], requestedAt: new Date(), status: "PENDING", processingToken: null,
      issue: { title: "Bounty", description: "Source", clientId: "owner" },
    };
    const db = {
      $queryRaw: async () => [{ id: snapshot.id }],
      sourceSnapshot: {
        updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          if (Object.entries(where).some(([key, value]) => snapshot[key] !== value)) return { count: 0 };
          Object.assign(snapshot, data);
          return { count: 1 };
        },
        update: async ({ data }: { data: Record<string, unknown> }) => ({ ...Object.assign(snapshot, data) }),
        findUniqueOrThrow: async () => ({ ...snapshot }),
      },
      attachment: {
        findMany: async () => {
          // A new source replaced the old one and another worker has already claimed it.
          Object.assign(snapshot, { attachmentId: "replacement", status: "PROCESSING", processingToken: "new-job" });
          return validUpload ? [{ id: "original", fileName: "source.zip", fileSize: (await readFile(zip)).length, issueId: "issue", uploaderId: "owner", purpose: "SOURCE", status: "ATTACHED",
            fileUrl: `/api/uploads?key=${path.basename(upload)}/source.zip`,
            sha256: createHash("sha256").update(await readFile(zip)).digest("hex"),
          }] : [];
        },
      },
    };
    Object.assign(db, { $transaction: async (fn: (tx: typeof db) => unknown) => fn(db) });
    await sourceSnapshotJob.run({ db, now: () => new Date(), config: { testRunnerEnabled: true, snapshotDir: dir } } as unknown as import("../src/runtime/scheduler").JobContext);
    expect(snapshot).toMatchObject({ attachmentId: "replacement", status: "PROCESSING", processingToken: "new-job" });
    expect(snapshot.fileTree).toBeUndefined();
    expect(await readdir(dir)).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(upload, { recursive: true, force: true });
  }
}, 120_000);

test.each([
  ["symlink", `i=zipfile.ZipInfo('link'); i.external_attr=(0o120777<<16); z.writestr(i,'/etc/passwd'); z.writestr('requirements.txt','pytest')`, "The archive contains an unsafe link or special file: 'link' -> '/etc/passwd'. Replace it with a regular file."],
  ["github symlink", `i=zipfile.ZipInfo('link'); i.external_attr=(0o120777<<16); z.writestr(i,'/etc/passwd'); z.writestr('requirements.txt','pytest')`, "The archive contains an unsafe link or special file: 'link' -> '/etc/passwd'. Replace it with a regular file."],
  ["parent path", `z.writestr('../escape.txt','x'); z.writestr('requirements.txt','pytest')`, "The archive has a path outside the project folder. Remove absolute and ../ paths, then upload again."],
  ["absolute path", `z.writestr('/tmp/escape.txt','x'); z.writestr('requirements.txt','pytest')`, "The archive has a path outside the project folder. Remove absolute and ../ paths, then upload again."],
  ["case-only duplicate", `z.writestr('billing/Rates.py','A=1'); z.writestr('billing/rates.py','A=2'); z.writestr('requirements.txt','pytest')`, "The archive lists the same file more than once. Create the archive again."],
  ["checksum", `z.writestr('requirements.txt','pytest')`, "The uploaded file did not match its checksum. Upload it again."],
  ["not an archive", "", "The archive could not be inspected or the guard is unavailable. Retry, or replace it with complete readable files."],
])("snapshot error for %s is a short client message and the full error stays in the worker log", async (kind, entries, message) => {
  const { createHash, randomUUID } = await import("node:crypto");
  const { readFile, writeFile } = await import("node:fs/promises");
  const { sourceSnapshotJob } = await import("../src/jobs/source-snapshot");
  const dir = await mkdtemp(path.join(tmpdir(), "br-snapshot-error-"));
  const upload = path.resolve(import.meta.dir, "../../web/.uploads", randomUUID());
  try {
    await mkdir(upload, { recursive: true });
    const zip = path.join(upload, "source.zip");
    if (entries) expect((await command(["python3", "-c", `import sys,zipfile\nz=zipfile.ZipFile(sys.argv[1],'w')\n${entries}\nz.close()`, zip], dir)).code).toBe(0);
    else await writeFile(zip, "not a zip");
    const snapshot = { id: "snapshot", issueId: "issue", attachmentId: "attachment", attachments: [], requestedAt: new Date(), repoUrl: kind === "github symlink" ? "https://github.com/networkx/networkx" : null, ...(kind === "github symlink" ? { storagePath: zip, sha256: createHash("sha256").update(await readFile(zip)).digest("hex") } : {}), issue: { title: "t", description: "d", clientId: "owner" } };
    const failed: Array<Record<string, unknown>> = [], warnings: unknown[] = [];
    const db = {
      $queryRaw: async () => [{ id: snapshot.id }],
      sourceSnapshot: {
        updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => { if ("updatedAt" in where) return { count: 0 }; if (data.status === "FAILED") failed.push(data); return { count: 1 }; },
        update: async () => snapshot, findUniqueOrThrow: async () => snapshot,
      },
      attachment: { findMany: async () => [{ id: "attachment", fileName: "source.zip", fileSize: (await readFile(zip)).length, issueId: "issue", uploaderId: "owner", purpose: "SOURCE", status: "ATTACHED", fileUrl: `/api/uploads?key=${path.basename(upload)}/source.zip`, sha256: kind === "checksum" ? "0".repeat(64) : createHash("sha256").update(await readFile(zip)).digest("hex") }] },
    };
    Object.assign(db, { $transaction: async (fn: (tx: typeof db) => unknown) => fn(db) });
    const snapshotDir = path.join(dir, "snapshots");
    await sourceSnapshotJob.run({ db, now: () => new Date(), log: { warn: (...args: unknown[]) => warnings.push(args) }, config: { testRunnerEnabled: true, snapshotDir } } as unknown as import("../src/runtime/scheduler").JobContext);
    expect(failed).toHaveLength(1);
    expect(failed[0]!.errorCode).toBe(kind === "checksum" ? "ZIP_CHECKSUM" : kind === "not an archive" ? "SECURITY_INCOMPLETE" : "SECURITY_BLOCKED");
    const error = String(failed[0]!.error);
    expect(error).toBe(message);
    for (const leak of ["Traceback", snapshotDir, tmpdir(), "archive.py"]) expect(error).not.toContain(leak);
    if (kind !== "symlink" && kind !== "github symlink") expect(error.replace(" need vitest or pytest", "").replace("../", "")).not.toContain("/");
    if (kind === "symlink" || kind === "github symlink") {
      expect((failed[0]!.securityReport as { findings: Array<{ path: string }>; issues: string[] }).findings[0]!.path).toBe("link");
      expect((failed[0]!.securityReport as { issues: string[] }).issues).toContain("Archive extraction stopped before malware scanning.");
    }
    expect(warnings).toHaveLength(1);
  } finally { await rm(dir, { recursive: true, force: true }); await rm(upload, { recursive: true, force: true }); }
}, 60_000);

test("maps archive size errors without worker details", async () => {
  const { clientSnapshotError } = await import("../src/jobs/source-snapshot");
  expect(clientSnapshotError('Traceback (most recent call last):\n  File "/srv/worker/archive.py"\nValueError: Archive exceeds actual size limit')).toBe("The archive is too large. It must unpack to at most 200 MB and 20,000 files.");
  expect(clientSnapshotError("ValueError: Archive has duplicate entries")).toBe("The archive lists the same file more than once. Create the archive again.");
  expect(clientSnapshotError("Source ref not found")).toBe("Source ref not found");
  expect(clientSnapshotError("fatal: repository '/srv/x' not found")).toBe("Could not process the source. Try uploading it again.");
});

test("resolves exact branch and tag names and pins the selected commit when the branch moves", async () => {
  const { resolveSourceRef } = await import("../src/jobs/source-snapshot");
  const dir = await mkdtemp(path.join(tmpdir(), "br-refs-"));
  const run = async (args: string[]) => {
    const result = await command(args, dir);
    if (result.code) throw new Error(result.log);
    return result.log.trim();
  };
  const git = (...args: string[]) => run(["git", "-c", "user.name=test", "-c", "user.email=fixture@example.com", ...args]);
  try {
    await git("init", "-b", "main");
    await git("commit", "--allow-empty", "-m", "base");
    const base = await git("rev-parse", "HEAD");
    await git("tag", "stable");
    await git("tag", "-a", "release", "-m", "release");
    await git("checkout", "-b", "feature/cart");
    await git("commit", "--allow-empty", "-m", "feature");
    const commit = await git("rev-parse", "HEAD");
    await git("branch", "stable");
    const resolve = (ref: string) => resolveSourceRef(dir, ref, run);
    expect(await resolve("HEAD")).toBe(commit);
    expect(await resolve("feature/cart")).toBe(commit);
    expect(await resolve("release")).toBe(base);
    expect(await resolve("refs/tags/stable")).toBe(base);
    expect(await resolve("refs/heads/stable")).toBe(commit);
    await expect(resolve("stable")).rejects.toThrow("Ambiguous");
    for (const ref of ["cart", "missing"]) await expect(resolve(ref)).rejects.toThrow("not found");
    for (const ref of ["*", "refs/pull/12/head", "-option", "a..b"]) await expect(resolve(ref)).rejects.toThrow("Invalid");
    const pinned = await resolve("feature/cart");
    await git("commit", "--allow-empty", "-m", "move");
    expect(await resolve("feature/cart")).not.toBe(pinned);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
