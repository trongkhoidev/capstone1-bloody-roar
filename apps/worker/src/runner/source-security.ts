import { Prisma, type PrismaClient } from "@bloody-roar/database";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chmod, mkdir } from "node:fs/promises";
import { command } from "./command";
import { securityDecision, parseSecurityReport, type SecurityReport } from "@bloody-roar/shared/source-security";

export const guardImage = process.env.SOURCE_GUARD_IMAGE || "bloodyroar-source-guard:1";
export async function guardContainer(args: string[], cwd: string, timeoutMs = 60_000, image = guardImage, network: "none" | "bridge" = "none") {
  const name = `br-guard-${randomUUID()}`;
  const uid = process.getuid?.(), user = uid ? `${uid}:${process.getgid?.() || 1000}` : "1000:1000";
  try {
    return await command(["docker", "run", "--rm", "--pull=never", "--name", name, `--network=${network}`, "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--memory=1g", "--cpus=2", "--pids-limit=64", "--ulimit", "fsize=268435456:268435456", `--user=${user}`, "--tmpfs", "/tmp:rw,nosuid,noexec,size=64m", ...args.slice(0, args.indexOf("--")), image, ...args.slice(args.indexOf("--") + 1)], cwd, timeoutMs, 2_000_000);
  } finally {
    await command(["docker", "rm", "-f", name], cwd, 10_000).catch(() => undefined);
  }
}
export async function scanSource(root: string, image = guardImage, ownerId?: string): Promise<SecurityReport> {
  const unavailable: SecurityReport = { version: "", contentHash: "", complete: false, findings: [], engines: {}, scanMs: 0, issues: ["Source scanner unavailable, timed out or returned an invalid report. Retry later."] };
  const signatures = path.resolve(process.env.SOURCE_GUARD_SIGNATURES || fileURLToPath(new URL("../../../../.data/clamav", import.meta.url)));
  const daemon = process.env.SOURCE_GUARD_CLAMD_SOCKET_VOLUME;
  const cache = ownerId ? path.join(path.dirname(signatures), "source-scan-cache", createHash("sha256").update(ownerId).digest("hex")) : null;
  if (cache) { await mkdir(cache, { recursive: true }); await chmod(cache, 0o777); }
  const result = await guardContainer(["-v", `${root}:/src:ro`, "-v", `${signatures}:/var/lib/clamav:ro`, ...(cache ? ["-v", `${cache}:/cache`] : []), ...(daemon ? ["--mount", `type=volume,src=${daemon},dst=/run/clamav,readonly,volume-nocopy`, "-e", "SOURCE_GUARD_CLAMD=1"] : []), "--", "/guard/scan.py"], root, 60_000, image).catch(() => null);
  if (!result || result.code || result.timedOut) return unavailable;
  const parsed: unknown = await Promise.resolve().then(() => JSON.parse(result.log) as unknown).catch(() => null);
  return parseSecurityReport(parsed) ?? unavailable;
}
export type SourceSecurityObserver = (report: SecurityReport) => Promise<void>;

export async function assertExecutableSource(root: string, observer?: SourceSecurityObserver, ownerId?: string) {
  const report = await scanSource(root, undefined, ownerId);
  await observer?.(report);
  if (!["PASSED", "WARNING"].includes(securityDecision(report.findings, report.complete)) || report.findings.some(f => f.kind === "suspicious_script")) throw new Error("Source security guard does not permit execution");
  return report;
}

export function observeSourceSecurity(db: Pick<PrismaClient, "sourceSnapshot">, source: { id: string; attempt: number; sha256: string | null; storagePath: string | null; securityReport: unknown }): SourceSecurityObserver {
  const previous = parseSecurityReport(source.securityReport);
  return async report => {
    const decision = securityDecision(report.findings, report.complete);
    const quarantine = decision === "BLOCKED" || decision === "INCOMPLETE" || decision === "WARNING" && report.version !== previous?.version;
    const saved = await db.sourceSnapshot.updateMany({ where: { id: source.id, attempt: source.attempt, sha256: source.sha256, storagePath: source.storagePath, status: "READY" }, data: {
      securityStatus: decision, securityReport: report as unknown as Prisma.InputJsonValue, contentHash: report.contentHash || null,
      ...(decision === "PASSED" || quarantine ? { acknowledgement: null, acknowledgedBy: null, acknowledgedAt: null } : {}),
      ...(quarantine ? { status: "FAILED", framework: null, installCommand: null, context: null, fileTree: Prisma.DbNull, skeleton: Prisma.DbNull, error: "Source security decision changed. Review or replace the source.", errorCode: `SECURITY_${decision}` } : {}),
    } });
    if (!saved.count) throw new Error("Source changed during security checks");
    if (quarantine) throw new Error("Source security decision changed. Review or replace the source.");
  };
}
