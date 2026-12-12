export type DerivedValue = number | string | boolean | DerivedValue[];

const num = (value: DerivedValue) => {
  if (typeof value !== "number") throw new Error("DERIVATION_TYPE");
  return value;
};
const list = (value: DerivedValue) => {
  if (!Array.isArray(value)) throw new Error("DERIVATION_TYPE");
  return value;
};
const same = (a: DerivedValue, b: DerivedValue) => JSON.stringify(a) === JSON.stringify(b);
const arity = (args: DerivedValue[], count: number) => {
  if (args.length !== count) throw new Error("DERIVATION_ARITY");
  return args;
};

const functions: Record<string, (...args: DerivedValue[]) => DerivedValue> = {
  floor: (...a) => Math.floor(num(arity(a, 1)[0]!)),
  ceil: (...a) => Math.ceil(num(arity(a, 1)[0]!)),
  trunc: (...a) => Math.trunc(num(arity(a, 1)[0]!)),
  abs: (...a) => Math.abs(num(arity(a, 1)[0]!)),
  min: (...a) => Math.min(...a.map(num)),
  max: (...a) => Math.max(...a.map(num)),
  sum: (...a) => list(arity(a, 1)[0]!).reduce<number>((total, item) => total + num(item), 0),
  len: (...a) => list(arity(a, 1)[0]!).length,
  indexOf: (...a) => list(arity(a, 2)[0]!).findIndex((item) => same(item, a[1]!)),
  lastIndexOf: (...a) => list(arity(a, 2)[0]!).map((item) => same(item, a[1]!)).lastIndexOf(true),
  count: (...a) => list(arity(a, 2)[0]!).filter((item) => same(item, a[1]!)).length,
  includes: (...a) => list(arity(a, 2)[0]!).some((item) => same(item, a[1]!)),
  eq: (...a) => same(arity(a, 2)[0]!, a[1]!),
  lt: (...a) => num(arity(a, 2)[0]!) < num(a[1]!),
  lte: (...a) => num(arity(a, 2)[0]!) <= num(a[1]!),
  gt: (...a) => num(arity(a, 2)[0]!) > num(a[1]!),
  gte: (...a) => num(arity(a, 2)[0]!) >= num(a[1]!),
  if: (...a) => {
    const [condition, yes, no] = arity(a, 3);
    if (typeof condition !== "boolean") throw new Error("DERIVATION_TYPE");
    return condition ? yes! : no!;
  },
};

const token = /\s*(?:(\d+(?:\.\d+)?)|("(?:[^"\\]|\\.)*")|\$(\d+)|([A-Za-z_]\w*)|([-+*/%()[\],]))/y;

export function derivationConstants(expression: string): string[] {
  return [...expression.replace(/"(?:[^"\\]|\\.)*"/g, "").replace(/\$\d+/g, "").matchAll(/\d+(?:\.\d+)?/g)].map((match) => match[0]);
}

export function evaluateDerivation(expression: string, args: string[]): DerivedValue {
  if (expression.length > 300) throw new Error("DERIVATION_SIZE");
  const input = args.map((arg) => {
    const parsed: unknown = JSON.parse(arg);
    const ok = (value: unknown): value is DerivedValue => typeof value === "string" || typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))) || (Array.isArray(value) && value.every(ok));
    if (!ok(parsed)) throw new Error("DERIVATION_ARGUMENT");
    return parsed;
  });
  const tokens: { kind: "num" | "str" | "arg" | "id" | "op"; text: string }[] = [];
  token.lastIndex = 0;
  while (token.lastIndex < expression.length) {
    if (/^\s*$/.test(expression.slice(token.lastIndex))) break;
    const match = token.exec(expression);
    if (!match) throw new Error("DERIVATION_SYNTAX");
    const [, n, s, a, id, op] = match;
    tokens.push(n !== undefined ? { kind: "num", text: n } : s !== undefined ? { kind: "str", text: s } : a !== undefined ? { kind: "arg", text: a } : id !== undefined ? { kind: "id", text: id } : { kind: "op", text: op! });
  }
  let position = 0, steps = 0;
  const peek = () => tokens[position];
  const take = (op?: string) => {
    const next = tokens[position];
    if (!next || (op !== undefined && !(next.kind === "op" && next.text === op))) throw new Error("DERIVATION_SYNTAX");
    position++;
    return next;
  };
  const isOp = (...ops: string[]) => peek()?.kind === "op" && ops.includes(peek()!.text);
  const guard = (value: DerivedValue) => {
    if (++steps > 400 || (typeof value === "number" && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))))) throw new Error("DERIVATION_RANGE");
    return value;
  };
  const sum = (): DerivedValue => {
    let value = product();
    while (isOp("+", "-")) {
      const op = take().text, right = product();
      value = guard(op === "+" ? num(value) + num(right) : num(value) - num(right));
    }
    return value;
  };
  const product = (): DerivedValue => {
    let value = unary();
    while (isOp("*", "/", "%")) {
      const op = take().text, right = num(unary()), left = num(value);
      if (op !== "*" && right === 0) throw new Error("DERIVATION_DIVIDE");
      value = guard(op === "*" ? left * right : op === "/" ? left / right : left % right);
    }
    return value;
  };
  const unary = (): DerivedValue => {
    if (isOp("-")) { take(); return guard(-num(unary())); }
    return primary();
  };
  const primary = (): DerivedValue => {
    const next = take();
    if (next.kind === "num") return guard(Number(next.text));
    if (next.kind === "str") return guard(JSON.parse(next.text) as string);
    if (next.kind === "arg") {
      const value = input[Number(next.text) - 1];
      if (value === undefined) throw new Error("DERIVATION_ARGUMENT");
      return guard(value);
    }
    if (next.kind === "id") {
      if (!Object.hasOwn(functions, next.text)) throw new Error("DERIVATION_FUNCTION");
      take("(");
      const values: DerivedValue[] = [];
      while (!isOp(")")) {
        values.push(sum());
        if (isOp(",")) take(",");
        else if (!isOp(")")) throw new Error("DERIVATION_SYNTAX");
      }
      take(")");
      return guard(functions[next.text]!(...values));
    }
    if (next.text === "(") { const value = sum(); take(")"); return value; }
    if (next.text === "[") {
      const values: DerivedValue[] = [];
      while (!isOp("]")) {
        values.push(sum());
        if (isOp(",")) take(",");
        else if (!isOp("]")) throw new Error("DERIVATION_SYNTAX");
      }
      take("]");
      return guard(values);
    }
    throw new Error("DERIVATION_SYNTAX");
  };
  const value = sum();
  if (position !== tokens.length) throw new Error("DERIVATION_SYNTAX");
  return value;
}

export function derivedLiteral(value: DerivedValue, python: boolean): string {
  if (!python) return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "True" : "False";
  return Array.isArray(value) ? `[${value.map((item) => derivedLiteral(item, true)).join(", ")}]` : JSON.stringify(value);
}
