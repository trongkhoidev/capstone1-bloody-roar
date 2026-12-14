import { writeFileSync } from "node:fs";

export async function measure(call) {
  let nodes = 0;
  function bounded(value, depth) {
    if (depth > 8 || ++nodes > 128) throw new Error();
    if (value === null || typeof value === "boolean") return;
    if (typeof value === "number" && Number.isFinite(value) && !Object.is(value, -0) && (!Number.isInteger(value) || Number.isSafeInteger(value))) return;
    if (typeof value === "string" && value.length <= 500) return;
    if (typeof value !== "object") throw new Error();
    if (Array.isArray(value)) {
      if (value.length > 128) throw new Error();
      for (let i = 0; i < value.length; i++) bounded(value[i], depth + 1);
    } else {
      if (Object.getPrototypeOf(value) !== Object.prototype) throw new Error();
      for (const [key, item] of Object.entries(value)) {
        if (key.length > 500 || key === "__proto__") throw new Error();
        bounded(item, depth + 1);
      }
    }
  }
  let result;
  try {
    const value = await call();
    try {
      let actual;
      if (typeof value === "bigint") actual = String(value) + "n";
      else {
        bounded(value, 0);
        actual = JSON.stringify(value);
      }
      result = actual.length <= 500 ? { actual } : { error: "VALUE_UNSUPPORTED" };
    } catch { result = { error: "VALUE_UNSUPPORTED" }; }
  } catch { result = { error: "EXCEPTION" }; }
  const nonce = process.env.BR_RUN_NONCE;
  writeFileSync(`/work/.br-probe-${nonce}.json`, JSON.stringify({ nonce, ...result }), { flag: "wx" });
}
