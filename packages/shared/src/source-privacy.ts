import { scanAndMask } from "./ai/scanner";

const credentialAssignment = /(?:^|[\s{,;(])["']?[\w.\/:-]*?(?:password|passwd|token|secret)(?:_?key)?["']?\s*[:=]\s*(?:"([^"\s]{8,})"|'([^'\s]{8,})'|([^\s"'#;,]{8,})\s*(?:[#;].*)?$)/gim;
const placeholder = /changeme|example|^[x*]{8,}$|^<.*>$|\$\{.*\}|^process\.env\b|^os\.(?:environ|getenv)\b/i;

export function sensitiveSourceFile(key: string, content = ""): boolean {
  const name = key.split("/").pop()!.toLowerCase();
  const code = !name || /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|rb|php|cs|swift|scala|sol)$/.test(name);
  return (name.startsWith(".env") && name !== ".env.example") || /\.(pem|key|p12|pfx|jks|keystore)$/.test(name) || name.startsWith("id_rsa") ||
    /^(?:secrets?|credentials)\./.test(name) || [".npmrc", ".pypirc", ".netrc", "pip.conf", "pip.ini"].includes(name) ||
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(content) ||
    scanAndMask(content).matches.some(rule => !["email", "vietnamese-phone", "us-phone", "credential-assignment"].includes(rule)) ||
    /\b(?:[A-Z0-9_]*PRIVATE_KEY|[A-Z0-9_]*API_KEY|[A-Z0-9_]*SECRET)\b["']?\s*[:=]/im.test(content) ||
    [...content.matchAll(credentialAssignment)].some(([, double, single, bare]) => {
      const value = double ?? single ?? bare!;
      return !placeholder.test(value) && !(bare && code && /^[A-Za-z_$][\w$]*(?:\.[\w$]+)*(?:[([].*|[)\]}:,]+)?$/.test(value));
    });
}

export function sanitizeSourceContext(context: string): string {
  const [listing = "", ...sections] = context.split(/\n\n--- /);
  const safe = sections.filter((section) => {
    const end = section.indexOf(" ---\n");
    return end >= 0 && !sensitiveSourceFile(section.slice(0, end), section.slice(end + 5));
  });
  const excluded = new Set(sections.filter((section) => !safe.includes(section)).map((section) => section.split(" ---\n")[0]));
  return [listing.split("\n").filter((key) => !sensitiveSourceFile(key) && !excluded.has(key)).join("\n"), ...safe.map((section) => `--- ${section}`)].join("\n\n");
}
