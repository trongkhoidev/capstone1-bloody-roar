export const releasedSourceSecurity = {
  securityStatus: "PASSED" as const,
  contentHash: "b".repeat(64),
  securityReport: {
    version: "a".repeat(64), contentHash: "b".repeat(64), complete: true,
    findings: [], engines: { gitleaks: "fixture", clamav: "fixture" }, issues: [], scanMs: 1,
  },
};
