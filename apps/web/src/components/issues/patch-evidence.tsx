import { useEffect, useId, useRef, useState } from "react";
import type { ReviewOutput } from "@bloody-roar/shared/ai/review";

type Evidence = ReviewOutput["criteria"][number]["evidence"][number];
type Snippet = { line: number; text: string }[];
const CONTEXT_LINES = 2;
const GIT_ESCAPES: Record<string, string> = { '"': '"', "\\": "\\", a: "\x07", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" };

function newFilePath(header: string) {
  const path = header.slice(4).split("\t", 1)[0]!;
  const decoded = path.startsWith('"') && path.endsWith('"')
    ? path.slice(1, -1).replace(/(?:\\[0-3][0-7]{2})+|\\(["\\abfnrtv])/g, (match, escape?: string) =>
        escape ? GIT_ESCAPES[escape]! : new TextDecoder().decode(Uint8Array.from(match.slice(1).split("\\"), (byte) => parseInt(byte, 8))))
    : path;
  return decoded === "/dev/null" ? null : decoded.replace(/^b\//, "");
}

function patchSnippet(patch: string, file: string, line: number): Snippet | null {
  let path: string | null = null;
  let hunk: { oldRemaining: number; newRemaining: number; next: number; matches: boolean; snippet: Snippet } | null = null;
  const lines = patch.split(/\r?\n/);

  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index]!;
    if (hunk) {
      if (raw === "\\ No newline at end of file") continue;
      const prefix = raw === "" ? " " : raw[0];
      if (prefix === " " || prefix === "+" || prefix === "-") {
        if (prefix !== "+") hunk.oldRemaining--;
        if (prefix !== "-") {
          const next = hunk.next++;
          hunk.newRemaining--;
          if (hunk.matches && Math.abs(next - line) <= CONTEXT_LINES) hunk.snippet.push({ line: next, text: raw.slice(1) });
        }
        if (hunk.oldRemaining < 0 || hunk.newRemaining < 0) hunk = null;
        else if (hunk.oldRemaining === 0 && hunk.newRemaining === 0) {
          if (hunk.matches) return hunk.snippet;
          hunk = null;
        }
        continue;
      }
      hunk = null;
    }

    if (raw.startsWith("diff --git ")) path = null;
    if (raw.startsWith("--- ") && lines[index + 1]?.startsWith("+++ ")) {
      path = newFilePath(lines[++index]!);
      continue;
    }
    if (!path) continue;

    const header = raw.match(/^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: |$)/);
    if (!header) continue;
    const next = Number(header[2]);
    const newRemaining = Number(header[3] ?? 1);
    hunk = { oldRemaining: Number(header[1] ?? 1), newRemaining, next, matches: path === file && line >= next && line < next + newRemaining, snippet: [] };
  }

  return null;
}

export function PatchEvidence({ item, patchUrl }: { item: Evidence; patchUrl: string | null }) {
  const [preview, setPreview] = useState<"loading" | "failed" | "missing" | Snippet | null>(null);
  const request = useRef<AbortController | null>(null);
  const previewId = useId();
  const location = item.line ? `${item.file}:${item.line}` : item.file;

  useEffect(() => () => request.current?.abort(), []);

  const toggle = () => {
    request.current?.abort();
    if (preview) { setPreview(null); return; }
    if (!patchUrl || !item.line) { setPreview("missing"); return; }

    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    const { file, line } = item;
    setPreview("loading");
    void fetch(patchUrl, { credentials: "same-origin", cache: "no-store", signal })
      .then((response) => {
        if (!response.ok) throw new Error("Patch download failed");
        return response.text();
      })
      .then((patch) => { if (!signal.aborted) setPreview(patchSnippet(patch, file, line) ?? "missing"); })
      .catch(() => { if (!signal.aborted) setPreview("failed"); });
  };

  return <li>
    <button type="button" className="mono cursor-pointer break-all text-left text-[var(--link)] underline" aria-expanded={preview !== null} aria-controls={previewId} onClick={toggle}>{location}</button>{" "}
    <span>{item.note}</span>
    <div id={previewId}>
      {typeof preview === "string" && <p role="status" className="mt-1 text-[var(--ink-3)]">{preview === "loading"
        ? "Loading patch evidence…"
        : preview === "failed" ? "Could not load the submitted patch."
          : !patchUrl ? "No submitted patch is available for this evidence."
            : !item.line ? "This evidence has no line number."
              : "Could not locate this line in the submitted patch."}</p>}
      {Array.isArray(preview) && <pre aria-label={`Patch evidence for ${location}`} className="mono mt-1 max-w-full overflow-x-auto rounded border border-[var(--line)] bg-[var(--surface-2)] py-1"><code>
        {preview.map(({ line, text }) => line === item.line
          ? <mark key={line} className="block min-w-max bg-[var(--sunk)] px-2 font-semibold text-[var(--ink)]"><span className="mr-3 select-none">{line}</span>{text}</mark>
          : <span key={line} className="block min-w-max px-2"><span className="mr-3 select-none text-[var(--ink-3)]">{line}</span>{text}</span>)}
      </code></pre>}
    </div>
  </li>;
}
