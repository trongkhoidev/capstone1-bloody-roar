import { z } from "zod";

export type SecurityFinding = {
  kind: "sensitive_file" | "secret" | "suspicious_script" | "malware" | "unsafe_archive";
  severity: "MEDIUM" | "HIGH" | "CRITICAL";
  confidence: "MEDIUM" | "HIGH";
  path: string;
  line?: number | undefined;
  rule: string;
  engine: string;
  message: string;
  action: string;
  evidence: string;
};
export type SecurityReport = {
  version: string; contentHash: string; complete: boolean; findings: SecurityFinding[];
  engines: Record<string, string>; scanMs: number; issues: string[];
};
export function securityDecision(findings: Pick<SecurityFinding, "kind" | "confidence">[], complete: boolean) {
  if (findings.some(f => f.kind === "unsafe_archive" || f.kind === "malware" && f.confidence === "HIGH")) return "BLOCKED";
  if (!complete) return "INCOMPLETE";
  return findings.length ? "WARNING" : "PASSED";
}
export function sourceReleased(source: { status: string; securityStatus?: string; securityReport?: unknown; acknowledgement?: string | null; contentHash?: string | null }) {
  if (source.status !== "READY") return false;
  const report = parseSecurityReport(source.securityReport);
  return !!report?.complete && source.contentHash === report.contentHash && securityDecision(report.findings, report.complete) === source.securityStatus && (source.securityStatus === "PASSED" || source.securityStatus === "WARNING" && source.acknowledgement === report.version);
}

export function parseSecurityReport(value: unknown): SecurityReport | null {
  const parsed = z.object({
    version: z.string().regex(/^[a-f0-9]{64}$/), contentHash: z.string().regex(/^[a-f0-9]{64}$/),
    complete: z.boolean(), scanMs: z.number().nonnegative(), engines: z.record(z.string().max(300)), issues: z.array(z.string().max(500)).max(100),
    findings: z.array(z.object({
      kind: z.enum(["sensitive_file", "secret", "suspicious_script", "malware", "unsafe_archive"]),
      severity: z.enum(["MEDIUM", "HIGH", "CRITICAL"]), confidence: z.enum(["MEDIUM", "HIGH"]),
      path: z.string().max(2048), line: z.number().int().positive().optional(), rule: z.string().max(200), engine: z.string().max(100),
      message: z.string().max(500), action: z.string().max(500), evidence: z.literal("[redacted; see rule and location]"),
    })).max(2000),
  }).safeParse(value);
  if (!parsed.success || parsed.data.complete && (parsed.data.issues.length || !parsed.data.engines.gitleaks || !parsed.data.engines.clamav)) return null;
  return parsed.data;
}
