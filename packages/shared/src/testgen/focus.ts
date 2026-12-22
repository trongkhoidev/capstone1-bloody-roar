const CODE = /\.(?:[cm]?[jt]sx?|py)$/;
const SKIP = /(?:^|\/)(?:__tests__|tests?|node_modules|dist|build)\/|\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test_[^/]*\.py$|(?:^|\/)[^/]*_test\.py$/;

export const isSourceCode = (path: string) => CODE.test(path) && !SKIP.test(path);

const CONTRACT = /\.(?:sol|vy|rs|move|cairo)$/i;
const CATEGORY_SOURCE: Record<string, RegExp> = { SMART_CONTRACT: CONTRACT, AUDIT: CONTRACT, DEVOPS: /(?:^|\/)(?:Dockerfile[^/]*|Makefile|[^/]+\.(?:ya?ml|tf|sh))$/i, DOCUMENTATION: /\.(?:mdx?|rst)$/i };
const APP_SOURCE = /\.(?:[cm]?[jt]sx?|py|sol|rs|go|rb|php|java|kt|cs|swift|dart|vue|svelte|sql)$/i;

export function categorySource(category: string, paths: string[]) {
  const files = paths.filter((path) => !SKIP.test(path) && !/\.t\.sol$|(?:^|\/)pnpm-lock\.yaml$/.test(path));
  const own = files.filter((path) => CATEGORY_SOURCE[category]?.test(path));
  return own.length ? own : files.filter((path) => APP_SOURCE.test(path));
}

export function sourceExcerpt(content: string, hints: string[], limit = 20_480) {
  if (content.length <= limit || !hints.length) return content.slice(0, limit);
  const names = mentionedSymbols(hints.join("\n"));
  if (!names.size) return content.slice(0, limit);
  const lines = content.split("\n");
  const matches = lines.flatMap((line, i) => (line.match(/[A-Za-z_$][\w$]*/g) ?? []).some(name => names.has(name)) ? [i] : []);
  if (!matches.length) return content.slice(0, limit);
  matches.sort((a, b) => Number(/^(?:export\s+)?(?:(?:async\s+)?(?:def|function|class)|(?:const|let|var))\s/.test(lines[b]!)) - Number(/^(?:export\s+)?(?:(?:async\s+)?(?:def|function|class)|(?:const|let|var))\s/.test(lines[a]!)));
  const selected = new Set<number>();
  let size = 0;
  const add = (i: number) => { if (!selected.has(i) && size + lines[i]!.length + 1 <= limit) { selected.add(i); size += lines[i]!.length + 1; } };
  for (let i = 0; i < Math.min(30, lines.length); i++) add(i);
  for (const hit of matches) for (let i = Math.max(0, hit - 12); i < Math.min(lines.length, hit + 65); i++) add(i);
  return [...selected].sort((a, b) => a - b).map(i => lines[i]).join("\n").slice(0, limit);
}

const JS_EXT = ["ts", "tsx", "js", "jsx", "mjs", "cjs", "mts", "cts"];

function resolveJs(from: string, specifier: string, paths: Set<string>): string | null {
  if (!specifier.startsWith(".")) return null;
  const parts = from.split("/").slice(0, -1);
  for (const piece of specifier.split("/")) {
    if (piece === "..") parts.pop();
    else if (piece !== ".") parts.push(piece);
  }
  const base = parts.join("/");
  const stripped = base.replace(/\.[cm]?js$/, "");
  return [base, ...JS_EXT.map((ext) => `${stripped}.${ext}`), ...JS_EXT.map((ext) => `${base}/index.${ext}`)].find((path) => paths.has(path)) ?? null;
}

function resolvePy(from: string, specifier: string, paths: Set<string>): string | null {
  const dots = specifier.match(/^\.*/)![0].length;
  const rest = specifier.slice(dots).replaceAll(".", "/");
  const bases = dots
    ? [[...from.split("/").slice(0, -dots), ...(rest ? [rest] : [])].join("/")]
    : [rest, `src/${rest}`];
  return bases.flatMap((base) => [`${base}.py`, `${base}/__init__.py`]).find((path) => paths.has(path)) ?? null;
}

export function importedFiles(file: string, content: string, allPaths: string[]): string[] {
  const paths = new Set(allPaths);
  const found = file.endsWith(".py")
    ? [...content.matchAll(/^\s*from\s+([.\w]+)\s+import\b|^\s*import\s+([\w.]+)/gm)].map((m) => resolvePy(file, m[1] ?? m[2] ?? "", paths))
    : [...content.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']+)["']/g)].map((m) => resolveJs(file, m[1]!, paths));
  return [...new Set(found.filter((path): path is string => !!path && path !== file))];
}

const mentionedSymbols = (text: string) => new Set([
  ...[...text.matchAll(/`([A-Za-z_$][\w$]*)(?=[`(])/g)].map((m) => m[1]!),
  ...[...text.matchAll(/\b([A-Za-z_$][\w$]*)\(/g)].map((m) => m[1]!),
  ...(text.match(/\b(?:[a-z]+[A-Z]\w*|[A-Z][a-z0-9]+[A-Z]\w*|[A-Za-z0-9]+_\w+)\b/g) ?? []).filter((name) => name.length >= 4),
]);

export function listedFiles(paths: string[], chosen: string[], max = 200): string[] {
  const dir = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
  const near = new Set(chosen.map(dir));
  return [...new Set([...chosen, ...paths.filter((path) => near.has(dir(path))), ...paths])].slice(0, max);
}

export async function rankFocusFiles(paths: string[], hints: string[], read: (file: string) => Promise<string>, limit = 3, symbols?: Record<string, string[]> | null, code = paths.filter(isSourceCode)): Promise<string[]> {
  const text = hints.join("\n");
  const mentioned = code.filter((path) => text.includes(path))
    .concat(code.filter((path) => {
      const base = path.split("/").at(-1)!;
      return base.length >= 4 && new RegExp(`(^|[^\\w./-])${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w])`).test(text);
    }));
  const named = code.filter((path) => {
    const stem = path.split("/").at(-1)!.replace(/\.[^.]+$/, "");
    return stem.length >= 4 && new RegExp(`\\b${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text);
  });
  const weight = new Map<string, number>();
  if (symbols) {
    const known = new Set(code);
    for (const name of mentionedSymbols(text)) {
      const files = Object.hasOwn(symbols, name) ? symbols[name]!.filter((path) => known.has(path)) : [];
      files.forEach((path) => weight.set(path, (weight.get(path) ?? 0) + 1 / files.length));
    }
  }
  const defining = [...weight.keys()].sort((a, b) => weight.get(b)! - weight.get(a)!);
  const chosen: string[] = [];
  const add = (path: string) => { if (chosen.length < limit && !chosen.includes(path)) chosen.push(path); };
  [...mentioned, ...defining, ...named].forEach(add);
  for (let i = 0; i < chosen.length && chosen.length < limit; i++) {
    const file = chosen[i]!;
    importedFiles(file, await read(file).catch(() => ""), code).forEach(add);
  }
  code.forEach(add);
  return chosen;
}

const HEADING = /^(?:#{1,6}\s*(?:yêu cầu nghiệm thu|tiêu chí nghiệm thu|acceptance criteria)\b.*|\*\*(?:yêu cầu nghiệm thu|tiêu chí nghiệm thu|acceptance criteria):?\*\*:?\s*|(?:yêu cầu nghiệm thu|tiêu chí nghiệm thu|acceptance criteria):\s*)$/gim;

export function acceptanceCriteria(description: string): string[] {
  for (const heading of description.matchAll(HEADING)) {
    const items: string[] = [];
    let lead = 0, gap = false;
    for (const line of description.slice(heading.index + heading[0].length).split("\n")) {
      const item = /^\s*(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line);
      if (item) {
        items.push(item[1]!.trim().slice(0, 300));
        gap = false;
        continue;
      }
      if (/^#{1,6}\s/.test(line)) break;
      if (heading[0].startsWith("#")) continue;
      if (!line.trim()) { gap = true; continue; }
      if (items.length ? gap || /^(?:\*\*[^*]+\*\*|[^\s:][^:\n]{0,79}:)\s*$/.test(line) : lead++) break;
    }
    if (items.length) return items.slice(0, 20);
  }
  return [];
}
