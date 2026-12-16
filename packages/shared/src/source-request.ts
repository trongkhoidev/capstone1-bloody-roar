export function normalizeSourceRepo(url: string) {
  return url.trim().replace(/\/+$/, "").replace(/\.git$/i, "");
}

export function validSourceRepo(url: string) {
  const repo = normalizeSourceRepo(url);
  return /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)
    && !repo.split("/").some((part) => part === "." || part === "..");
}

export function validSourceRef(ref: string) {
  if (ref.length > 200 || ref.startsWith("refs/") && !/^refs\/(heads|tags)\//.test(ref)) return false;
  const name = ref.replace(/^refs\/(heads|tags)\//, "");
  return Boolean(name) && name !== "@" && !name.startsWith("-") && !name.endsWith(".")
    && !/[\s\x00-\x1f\x7f~^:?*\[\\]/.test(name) && !name.includes("..") && !name.includes("@{")
    && name.split("/").every((part) => part && !part.startsWith(".") && !part.endsWith(".lock"));
}

export function retryableSource(source: { status: string; attempts: number; errorCode: string | null }) {
  return source.status === "FAILED" && source.attempts < 2
    && (source.errorCode === null || ["TIMEOUT", "WORKER_LOST", "SERVICE", "UNKNOWN", "SECURITY_INCOMPLETE"].includes(source.errorCode));
}
