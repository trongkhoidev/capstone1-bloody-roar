const archives: Record<string, string> = { zip: "application/zip", rar: "application/vnd.rar", "7z": "application/x-7z-compressed", tar: "application/x-tar", gz: "application/gzip" };
export const SOURCE_UPLOAD_LIMIT = 50 * 1024 * 1024;
export function sourceArchive(name: string) { return /\.(zip|rar|7z|tar|tar\.gz|tgz)$/i.test(name); }
export function sourceUploadType(name: string): string | null {
  if (sourceArchive(name)) return archives[name.split(".").pop()!.toLowerCase() === "tgz" ? "gz" : name.split(".").pop()!.toLowerCase()]!;
  return /(?:\.(?:[cm]?[jt]sx?|c|h|cpp|cc|cxx|hpp|hxx|vue|svelte|dart|lua|r|pl|ex|exs|erl|hs|clj|groovy|py|go|rs|java|kt|rb|php|cs|swift|scala|sol|json|ya?ml|toml|ini|cfg|conf|properties|gradle|cmake|tf|tfvars|txt|md|rst|sh|bash|zsh|sql|xml|html|css|scss|csv|lock|pem|key|example|gitignore)|(?:^|\/)(?:Dockerfile|Makefile|CMakeLists.txt|\.dockerignore|\.editorconfig|\.prettierrc|\.eslintrc|requirements\.txt|\.env(?:\.[\w-]+)?|\.npmrc|\.pypirc|\.netrc|id_rsa))$/i.test(name) ? "text/plain" : null;
}
export function validSourceContent(name: string, bytes: Uint8Array) {
  if (!sourceUploadType(name) || !bytes.length || bytes.length > SOURCE_UPLOAD_LIMIT) return false;
  const head = Array.from(bytes.subarray(0, 8)).map(b => String.fromCharCode(b)).join("");
  if (/\.zip$/i.test(name)) return /^PK(?:\x03\x04|\x05\x06|\x07\x08)/.test(head);
  if (/\.rar$/i.test(name)) return head.startsWith("Rar!\x1a\x07");
  if (/\.7z$/i.test(name)) return head.startsWith("7z\xbc\xaf\x27\x1c");
  if (/\.(?:gz|tgz)$/i.test(name)) return head.startsWith("\x1f\x8b");
  if (/\.tar$/i.test(name)) return bytes.length >= 512 && new TextDecoder().decode(bytes.subarray(257, 262)) === "ustar";
  if (bytes.includes(0)) return false;
  return !new TextDecoder("utf-8", { fatal: false }).decode(bytes).includes("\ufffd");
}
export function validateSourceBatch(files: { id: string; fileName: string; fileSize: number }[]) {
  if (!files.length || files.length > 20) throw new Error("Choose up to 20 files; combine more files into ZIP or RAR.");
  if (new Set(files.map(f => f.id)).size !== files.length) throw new Error("Duplicate source attachment");
  if (new Set(files.map(f => f.fileName.normalize("NFC").toLowerCase())).size !== files.length) throw new Error("Duplicate source paths; rename the files.");
  if (files.some(f => !sourceUploadType(f.fileName) || /[\\/:\x00-\x1f]/.test(f.fileName) || f.fileName === "..")) throw new Error("Unsupported source file or path");
  if (files.some(f => f.fileSize <= 0) || files.reduce((sum, f) => sum + f.fileSize, 0) > SOURCE_UPLOAD_LIMIT) throw new Error("Source upload exceeds 50 MiB; compress it and remove node_modules, .venv and build output.");
  if (files.length > 1 && files.some(f => sourceArchive(f.fileName))) throw new Error("Choose one archive or up to 20 individual files.");
}
