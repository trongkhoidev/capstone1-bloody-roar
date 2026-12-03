import { execFile } from "node:child_process";
import { promisify } from "node:util";

export async function readArchiveFile(archive: string, file: string, limit?: number): Promise<string> {
  const { stdout } = await promisify(execFile)("tar", ["-xzOf", archive, "--", `./${file}`], {
    timeout: 10_000, maxBuffer: limit === undefined ? 4 * 1024 * 1024 : limit * 4, encoding: "utf8",
  }).catch((error: NodeJS.ErrnoException & { stdout?: string }) => {
    if (limit !== undefined && error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" && error.stdout !== undefined) return { stdout: error.stdout };
    throw error;
  });
  return limit === undefined ? stdout : stdout.slice(0, limit);
}
