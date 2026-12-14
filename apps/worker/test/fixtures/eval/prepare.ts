import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export async function prepareEvaluationSnapshots(id: string) {
  const root = await mkdtemp(path.join(tmpdir(), "br-eval-fixture-"));
  const fixture = path.join(import.meta.dir, `${id}.tar.gz`);
  const run = (args: string[], cwd: string) => {
    const result = Bun.spawnSync(args, { cwd });
    if (result.exitCode !== 0) throw new Error(`${args[0]} failed: ${result.stderr.toString().slice(-1000)}`);
  };
  try {
    await copyFile(fixture, path.join(root, `${id}.tar.gz`));
    for (const variant of ["correct", "wrong"] as const) {
      const work = path.join(root, variant);
      await mkdir(work);
      run(["tar", "xzf", fixture, "-C", work], root);
      run(["git", "init", "-q"], work);
      run(["git", "apply", path.join(import.meta.dir, `${id}-${variant}.patch`)], work);
      await rm(path.join(work, ".git"), { recursive: true, force: true });
      run(["tar", "czf", path.join(root, `${id}-${variant}.tar.gz`), "-C", work, "."], root);
      await rm(work, { recursive: true, force: true });
    }
    return { root: `${root}/`, cleanup: () => rm(root, { recursive: true, force: true }) };
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}
