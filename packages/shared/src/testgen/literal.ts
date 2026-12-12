type PythonValue = [string, ...unknown[]];

export function pythonLiteral(text: string, typed = false): string | null {
  let i = 0;
  const space = () => { while (/\s/.test(text[i] ?? "")) i++; };
  const eat = (token: string) => { space(); if (!text.startsWith(token, i)) return false; i += token.length; return true; };
  const escapes: Record<string, string> = { "\n": "", "\\": "\\", "'": "'", '"': '"', a: "\x07", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v" };
  const items = (close: string) => {
    const list: PythonValue[] = [];
    let comma = true;
    while (!eat(close)) {
      if (!comma) return null;
      const item = value(); if (!item) return null;
      list.push(item); comma = eat(",");
    }
    return { list, comma };
  };
  const hashable = (item: PythonValue): boolean => item[0] === "t" ? (item.slice(1) as PythonValue[]).every(hashable) : item[0] !== "l" && item[0] !== "d";
  const value = (): PythonValue | null => {
    space();
    const char = text[i];
    if (char === "'" || char === '"') {
      if (text.startsWith(char.repeat(3), i)) return null;
      let out = "";
      for (i++; text[i] !== char; i++) {
        const next = text[i];
        if (next === undefined || next === "\n" || next === "\r") return null;
        if (next !== "\\") { out += next; continue; }
        const escape = text[++i] ?? "", hex = { x: 2, u: 4, U: 8 }[escape];
        if (/^[0-7N]$/.test(escape)) return null;
        if (hex) {
          const digits = text.slice(i + 1, i + 1 + hex);
          if (!new RegExp(`^[0-9a-fA-F]{${hex}}$`).test(digits) || Number.parseInt(digits, 16) > 0x10ffff) return null;
          out += String.fromCodePoint(Number.parseInt(digits, 16)); i += hex;
        } else out += escapes[escape] ?? "\\" + escape;
      }
      i++;
      return ["s", out];
    }
    if (char === "[" || char === "(") {
      i++;
      const parsed = items(char === "[" ? "]" : ")");
      if (!parsed) return null;
      if (char === "(" && parsed.list.length === 1 && !parsed.comma) return parsed.list[0]!;
      return [char === "[" ? "l" : "t", ...parsed.list];
    }
    if (char === "{") {
      i++;
      const entries = new Map<string, [PythonValue, PythonValue]>();
      let comma = true;
      while (!eat("}")) {
        const key = comma ? value() : null;
        if (!key || !hashable(key) || !eat(":")) return null;
        const item = value(); if (!item) return null;
        entries.set(JSON.stringify(key), [key, item]); comma = eat(",");
      }
      return ["d", ...[...entries].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, entry]) => entry)];
    }
    const word = text.slice(i).match(/^(?:True|False|None|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(?![\w.])/i)?.[0];
    if (!word) return null;
    i += word.length;
    if (word === "None") return ["z"];
    if (word === "True" || word === "False") return ["b", word === "True"];
    if (/^[a-z]/i.test(word)) return null;
    const number = Number(word);
    if (!Number.isFinite(number) || /^[+-]?0\d*[1-9]\d*$/.test(word)) return null;
    return [typed && /[.e]/i.test(word) ? "f" : "n", /^[+-]?\d+$/.test(word) ? BigInt(word).toString() : Number.isInteger(number) ? BigInt(number).toString() : String(number)];
  };
  const parsed = value();
  space();
  return parsed && i === text.length ? JSON.stringify(parsed) : null;
}

export function literalShape(text: string, framework: "VITEST" | "PYTEST"): string {
  if (framework === "PYTEST") {
    const parsed = pythonLiteral(text, true);
    const shape = (node: unknown[]): unknown => {
      const [tag, ...values] = node;
      if (tag === "d") return [tag, ...values.map((entry) => { const [key, value] = entry as unknown[][]; return [key, shape(value!)]; })];
      return tag === "l" || tag === "t" ? [tag, ...values.map((value) => shape(value as unknown[]))] : tag;
    };
    return parsed ? JSON.stringify(shape(JSON.parse(parsed))) : "unknown";
  }
  if (/^-?\d+n$/.test(text.trim())) return '"bigint"';
  const shape = (value: unknown): unknown => value === null ? "null" : Array.isArray(value) ? ["array", ...value.map(shape)] : typeof value === "object" ? ["object", ...Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, shape(item)])] : typeof value;
  try { return JSON.stringify(shape(JSON.parse(text))); } catch { return "unknown"; }
}

export function literalType(text: string, framework: "VITEST" | "PYTEST"): string {
  const encoded = literalShape(text, framework);
  if (encoded === "unknown") return encoded;
  const shape: unknown = JSON.parse(encoded);
  const names: Record<string, string> = { s: "string", b: "boolean", z: "null", n: "int", f: "float", l: "list", t: "tuple", d: "dict" };
  const label = (node: unknown): string => typeof node === "string" ? names[node] ?? node : Array.isArray(node) ? `${names[String(node[0])] ?? node[0]}<${node.slice(1).map((item) => Array.isArray(item) && (node[0] === "d" || node[0] === "object") ? `${node[0] === "d" ? names[String((item[0] as unknown[])[0])] ?? "unknown" : "string"}:${label(item[1])}` : label(item)).join(", ")}>` : "unknown";
  return label(shape);
}

export function literalTypesDiffer(actual: string, expected: string, framework: "VITEST" | "PYTEST"): boolean {
  const a = literalShape(actual, framework), b = literalShape(expected, framework);
  if (a === "unknown" || b === "unknown") return true;
  const differs = (left: unknown, right: unknown): boolean => {
    if (!Array.isArray(left) || !Array.isArray(right)) return left !== right;
    if (left[0] !== right[0]) return true;
    if (left[0] === "d" || left[0] === "object") {
      const identity = (key: unknown): string => {
        if (!Array.isArray(key)) return JSON.stringify(key);
        if (key[0] === "b") return `number:${key[1] ? "1" : "0"}`;
        if (key[0] === "n" || key[0] === "f") return `number:${key[1]}`;
        return key[0] === "t" ? JSON.stringify(["t", ...key.slice(1).map(identity)]) : JSON.stringify(key);
      };
      const entries = new Map(right.slice(1).map(([key, value]: [unknown, unknown]) => [identity(key), { key, value }]));
      return left.slice(1).some(([key, value]: [unknown, unknown]) => {
        const other = entries.get(identity(key));
        return !!other && (differs(key, other.key) || differs(value, other.value));
      });
    }
    return left.slice(1, Math.min(left.length, right.length)).some((item, i) => differs(item, right[i + 1]));
  };
  return differs(JSON.parse(a), JSON.parse(b));
}
