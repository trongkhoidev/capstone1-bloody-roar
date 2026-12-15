import { AssertionError } from "node:assert";

const stringify = JSON.stringify;

function canon(value, path) {
  if (value === null) return ["z"];
  const kind = typeof value;
  if (kind === "boolean") return ["b", value];
  if (kind === "number") return ["n", Object.is(value, -0) ? "-0" : String(value)];
  if (kind === "string") return ["s", value];
  if (kind === "bigint") return ["i", String(value)];
  if (kind === "object" && Array.isArray(value)) return ["l", ...Array.from({ length: value.length }, (_, index) => canon(value[index], `${path}[${index}]`))];
  if (kind === "object" && Object.getPrototypeOf(value) === Object.prototype && Reflect.ownKeys(value).every((key) => typeof key === "string")) {
    return ["d", ...Object.keys(value).sort().map((key) => [["s", key], canon(value[key], `${path}.${key}`)])];
  }
  throw new AssertionError({ message: `Unsupported value of type ${kind} at ${path || "result"}`, actual: kind, expected: "plain value", operator: "brExpect" });
}

const show = (value) => typeof value === "bigint" ? `${value}n` : typeof value === "number" ? String(value) : stringify(value);

export function brExpect(actual, expected) {
  const left = stringify(canon(actual, ""));
  const right = stringify(canon(expected, ""));
  if (left !== right) throw new AssertionError({ message: `expected ${show(actual)} to deeply equal ${show(expected)}`, actual: left, expected: right, operator: "brExpect" });
}
