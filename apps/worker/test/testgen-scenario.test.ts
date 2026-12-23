import { expect, test } from "bun:test";
import { preparePythonProbe } from "@bloody-roar/shared/testgen";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { probeCallHash } from "@bloody-roar/database";
import { acceptanceCriteria, callHarness, canonicalScenario, checkCallBrief, generateCallTest, instantiate, listedFiles, rankFocusFiles, BugBriefV2, type ScenarioTarget } from "@bloody-roar/shared/testgen";
import { command } from "../src/runner/command";
import { sourceSymbols } from "../src/jobs/source-snapshot";
import { runInSandbox } from "../src/runner/sandbox";

const tree = ["package.json", "src/account.mjs", "src/errors.mjs", "src/store.mjs"].map((file) => ({ path: file }));
const replay: ScenarioTarget = {
  title: "Rebuild from a version 2 snapshot with duplicate events",
  imports: [{ file: "src/account.mjs", names: ["rebuild"] }, { file: "src/store.mjs", names: ["newStore"] }],
  body: `const ev = (version, id, type, amount) => ({ account: "acc-1", version, id, type, amount });
const store = newStore();
[ev(3, "e3", "withdraw", 250n), ev(1, "e1", "deposit", 1_000n), ev(2, "e2", "deposit", 500n), ev(2, "e2", "deposit", 500n), ev(4, "e4", "deposit", 1n), ev(4, "e4", "deposit", 1n)].forEach(store.append);
store.saveSnapshot({ account: "acc-1", version: 2, balance: 1_500n });
return rebuild(store, "acc-1").balance;`,
};
const gap: ScenarioTarget = {
  title: "Rebuild with version 3 missing",
  imports: [{ file: "src/account.mjs", names: ["rebuild"] }, { file: "src/store.mjs", names: ["newStore"] }],
  body: `const store = newStore();
[1, 2, 4].forEach((version) => store.append({ account: "acc-1", version, id: "e" + version, type: "deposit", amount: 10n }));
try { rebuild(store, "acc-1"); return null; } catch (e) { return e.name; }`,
};

test("accepts a scenario built only from imported names and refuses one that reaches outside", () => {
  expect(canonicalScenario(replay, "VITEST", tree).body).toBe(replay.body);
  const refused = (change: Partial<ScenarioTarget>, framework: "VITEST" | "PYTEST" = "VITEST") => () => canonicalScenario({ ...replay, ...change }, framework, framework === "PYTEST" ? [{ path: "src/account.py" }] : tree);
  for (const body of ["return require('fs').readFileSync('/etc/passwd')", "return process.env.SECRET", "return globalThis.x", "const f = Function('return 1'); return f()", "return 1; }; (function x() {", "rebuild()", "return brScenario()", "return import('node:fs')"]) expect(refused({ body })).toThrow("SCENARIO_BODY");
  expect(refused({ imports: [{ file: "src/ghost.mjs", names: ["ghost"] }] })).toThrow("IMPORT_PATH");
  expect(refused({ imports: [{ file: "src/account.mjs", names: ["rebuild"] }, { file: "src/store.mjs", names: ["rebuild"] }] })).toThrow("SCENARIO_NAMES");
  expect(refused({ imports: [{ file: "src/account.mjs", names: ["measure"] }] })).toThrow("SCENARIO_NAMES");
  for (const body of ["import os\nreturn 1", "return rebuild.__globals__", "return getattr(rebuild, 'x')"]) {
    expect(refused({ imports: [{ file: "src/account.py", names: ["rebuild"] }], body }, "PYTEST")).toThrow("SCENARIO_BODY");
  }
  const sla = [{ file: "src/account.py", names: ["rebuild"] }, { file: "python:datetime", names: ["datetime"] }];
  expect(canonicalScenario({ ...replay, imports: sla, body: "return rebuild(datetime(2026, 1, 1))" }, "PYTEST", [{ path: "src/account.py" }]).imports).toEqual(sla);
  expect(refused({ imports: [sla[0]!, { file: "python:os", names: ["system"] }], body: "return 1" }, "PYTEST")).toThrow("IMPORT_PATH");
  expect(refused({ imports: [{ file: "python:datetime", names: ["datetime"] }], body: "return 1" }, "PYTEST")).toThrow();
  expect(refused({ imports: [replay.imports[0]!, { file: "python:datetime", names: ["datetime"] }] })).toThrow("IMPORT_PATH");
});

test("prepares a recording model with an omitted helper import and an absent optional keyword", () => {
  const file = "app/transcribe.py";
  const input = {
    title: "Record decode settings", imports: [{ file, names: ["decode"] }],
    body: `class Recorder:
    calls = []
    def transcribe(self, audio, **kwargs):
        self.calls.append(kwargs)
        return [], SimpleNamespace(duration=1.0)
model = Recorder()
await decode(model)
return model.calls[0]['max_new_tokens']`,
  };
  const probe = preparePythonProbe(input);
  expect(probe.body).toContain("return model.calls[0].get('max_new_tokens')");
  expect(preparePythonProbe(probe)).toEqual(probe);
  expect(callHarness(probe, "PYTEST", [{ path: file }]).imports).toContain(".SimpleNamespace");
  const other = { ...input, body: "return model.calls[0]['required']" };
  expect(preparePythonProbe(other)).toEqual(other);
});

test("builds an in-memory PCM probe for an injected transcription model", () => {
  const file = "app/integrations/stt/local.py";
  const scenario = {
    title: "One second PCM decode budget",
    imports: [{ file, names: ["LocalWhisperService"] }],
    body: `import struct
from types import SimpleNamespace
class Recorder:
    def transcribe(self, stream, **kwargs):
        self.options = kwargs
        return [], SimpleNamespace(duration=1)
model = Recorder()
pcm = bytes(16000)
header = struct.pack("<4sI4s4sIHHIIHH4sI", b"RIFF", 36 + len(pcm), b"WAVE", b"fmt ", 16, 1, 1, 8000, 16000, 2, 16, b"data", len(pcm))
await LocalWhisperService(model=model).transcribe(header + pcm)
return model.options.get("max_new_tokens")`,
  };
  const probe = canonicalScenario(scenario, "PYTEST", [{ path: file }]);
  expect(callHarness(probe, "PYTEST", [{ path: file }]).imports).toContain('importlib.import_module("struct")');
});

test("moves the standard-library imports of a Python scenario body into imports and still refuses other modules", () => {
  const py = [{ path: "src/account.py" }];
  const base = { title: "Python scenario", imports: [{ file: "src/account.py", names: ["rebuild"] }] };
  const lifted = canonicalScenario({ ...base, body: "from datetime import datetime, date\nimport sqlite3\ndb = sqlite3.connect(':memory:')\nreturn rebuild(datetime(2026, 1, 1))" }, "PYTEST", py);
  expect(lifted.imports).toEqual([...base.imports, { file: "python:datetime", names: ["datetime", "date"] }, { file: "python-module:sqlite3", names: ["sqlite3"] }]);
  expect(lifted.body).toBe("db = sqlite3.connect(':memory:')\nreturn rebuild(datetime(2026, 1, 1))");
  expect(canonicalScenario(lifted, "PYTEST", py)).toEqual(lifted);
  expect(canonicalScenario({ ...base, body: "import io, wave\nimport struct\nreturn rebuild(io.BytesIO())" }, "PYTEST", py).imports.slice(1)).toEqual([{ file: "python-module:io", names: ["io"] }, { file: "python-module:wave", names: ["wave"] }, { file: "python-module:struct", names: ["struct"] }]);
  for (const module of ["copy", "heapq", "bisect", "statistics"]) expect(canonicalScenario({ ...base, body: `import ${module}\nreturn 1` }, "PYTEST", py).imports.at(-1)).toEqual({ file: `python-module:${module}`, names: [module] });
  const refused = (body: string) => () => canonicalScenario({ ...base, body }, "PYTEST", py);
  expect(refused("import types\nreturn 1")).toThrow("SCENARIO_BODY");
  expect(refused("from types import CodeType\nreturn 1")).toThrow("SCENARIO_BODY");
  expect(refused("import os\nreturn 1")).toThrow("SCENARIO_BODY");
  expect(refused("import io, os\nreturn 1")).toThrow("SCENARIO_BODY");
  expect(refused("from os import path\nreturn 1")).toThrow("SCENARIO_BODY");
  expect(refused("def f():\n    import math\n    return math.pi\nreturn f()")).toThrow("SCENARIO_BODY");
  expect(refused("from datetime import datetime\nreturn rebuild(datetime(1, 1, 1))")).not.toThrow();
  expect(refused("class Fake:\n    def __init__(self):\n        self.calls = []\nreturn rebuild(Fake())")).not.toThrow();
  for (const dunder of ["return rebuild.__class__", "return ().__class__.__subclasses__()", "return __import__('os')", "return __builtins__"]) expect(refused(dunder)).toThrow("SCENARIO_BODY");
  expect(canonicalScenario({ ...base, body: "input = 3\nvars = [input]\ncompile = 1\nreturn rebuild(vars)" }, "PYTEST", py).body).toContain("input = 3");
  expect(() => canonicalScenario({ ...replay, body: "import sqlite3\nreturn 1" }, "VITEST", tree)).toThrow("SCENARIO_BODY");
  const python = callHarness({ ...base, body: "import sqlite3\nfrom datetime import datetime\nreturn rebuild(datetime(1, 1, 1))" }, "PYTEST", py);
  expect(python.imports).toContain('br_module_1 = importlib.import_module("sqlite3")\nsqlite3 = br_module_1\n');
  expect(python.imports).toContain('br_module_2 = importlib.import_module("datetime")\ndatetime = br_module_2.datetime');
  const both = callHarness({ ...base, body: "import copy\nimport datetime\nfrom datetime import date\nreturn rebuild(copy.deepcopy(datetime.date(1, 1, 1)))" }, "PYTEST", py);
  expect(both.imports).toContain("copy = br_module_1");
  expect(both.imports).toContain("datetime = br_module_2");
  expect(both.imports).toContain("date = br_module_3.date");
});

test("runs async Python calls with await and still refuses other asyncio use", () => {
  const py = [{ path: "src/account.py" }];
  const base = { title: "Python scenario", imports: [{ file: "src/account.py", names: ["rebuild"] }] };
  const body = "import io\nimport wave\nimport struct\nclass FakeModel:\n    def __init__(self):\n        self.calls = []\nservice = rebuild(FakeModel())\ndata = io.BytesIO()\nimport asyncio\nreturn asyncio.run(service.transcribe(data))";
  const scenario = canonicalScenario({ ...base, body }, "PYTEST", py);
  expect(scenario.body).toContain("return await (service.transcribe(data))");
  expect(scenario.body).not.toContain("asyncio");
  expect(canonicalScenario({ ...base, body: "def f():\n        import asyncio\n        return 1\nreturn rebuild(f())" }, "PYTEST", py).body).not.toContain("asyncio");
  expect(() => canonicalScenario({ ...base, body: "import asyncio\nreturn asyncio.create_subprocess_exec('ls')" }, "PYTEST", py)).toThrow("SCENARIO_BODY");
});

test("refuses a Python scenario written in JavaScript syntax and says why", () => {
  const py = [{ path: "src/account.py" }];
  const refused = (body: string) => () => canonicalScenario({ title: "Python scenario", imports: [{ file: "src/account.py", names: ["rebuild"] }], body }, "PYTEST", py);
  for (const body of ["const db = rebuild(1)\nreturn db", "let total = 0\nreturn total", "var x = 1\nreturn x", "x = rebuild(1);\nreturn x", "try:\n    rebuild(1)\n} catch (e) {\n    return 1"]) expect(refused(body)).toThrow("SCENARIO_SYNTAX");
  expect(refused("a = 1; b = 2\nreturn rebuild(a) + b")).not.toThrow();
  expect(refused("let = 3\nreturn rebuild(let)")).not.toThrow();
  expect(refused("try:\n    return rebuild(1)\nexcept Exception as e:\n    return type(e).__name__")).not.toThrow();
  expect(() => canonicalScenario({ ...replay, body: "const x = rebuild(1);\nreturn x;" }, "VITEST", tree)).not.toThrow();
});

test("builds a harness and a test from a scenario, with the confirmed value only in the assertion", () => {
  const { imports, expression } = callHarness(replay, "VITEST", tree);
  expect(imports).toContain('import { rebuild } from "../src/account.mjs";');
  expect(imports).toContain('import { newStore } from "../src/store.mjs";');
  expect(imports).toContain("async function brScenario() {\n    const ev =");
  expect(expression).toBe("await brScenario()");
  const example = { id: "EX-1", kind: "bug" as const, call: replay, probeId: "p", actualSource: "probe" as const, actual: "2251n", expected: "1251n", criterion: 2 };
  const generated = generateCallTest(BugBriefV2.parse({ version: 2, kind: "BUG", description: "Balance is wrong", examples: [example] }).examples[0]!, "VITEST", tree);
  expect(generated).toMatchObject({ title: "EX-1 Rebuild from a version 2 snapshot with duplicate events", given: "Scenario: Rebuild from a version 2 snapshot with duplicate events", then: "Returns 1251n" });
  expect(instantiate(generated, "obs").code).toContain("brExpect(await brScenario(), 2251n)");
  expect(instantiate(generated, "fin").code).toContain("brExpect(await brScenario(), 1251n)");
  expect(checkCallBrief(BugBriefV2.parse({ version: 2, kind: "BUG", description: "x", examples: [example] }), { fileTree: tree, framework: "VITEST" }).errors).toEqual([]);

  const python = callHarness({ title: "Python scenario", imports: [{ file: "src/sla/core.py", names: ["add", "Clock"] }], body: "clock = Clock()\nif clock:\n    return add(1, 2)\nreturn None" }, "PYTEST", [{ path: "src/sla/core.py" }]);
  expect(python.imports).toContain('br_module_0 = br_load("sla.core", "/work/src/sla/core.py")\nadd = br_module_0.add\nClock = br_module_0.Clock');
  expect(python.imports).toContain("async def br_scenario():\n    clock = Clock()\n    if clock:\n        return add(1, 2)\n    return None");
});

test("keeps the old probe hash for calls and gives each scenario its own", () => {
  expect(probeCallHash({ file: "src/fee.ts", export: "fee", args: ["100"] })).toBe(new Bun.CryptoHasher("sha256").update(JSON.stringify(["src/fee.ts", "fee", ["100"]])).digest("hex"));
  expect(probeCallHash(replay)).not.toBe(probeCallHash({ ...replay, body: replay.body + " " }));
});

test("reads the files the bounty names, then their imports, and skips tests", async () => {
  const files: Record<string, string> = {
    "src/account.mjs": 'import { ConflictError } from "./errors.mjs";\nimport { helper } from "./util/index.js";',
    "src/util/index.ts": "export const helper = 1;",
    "src/errors.mjs": "", "src/aaa.mjs": "", "test/account.test.mjs": "", "src/account.test.mjs": "",
  };
  const paths = Object.keys(files);
  const read = async (file: string) => files[file] ?? "";
  expect(await rankFocusFiles(paths, ["`rebuild` in `src/account.mjs` is wrong"], read)).toEqual(["src/account.mjs", "src/errors.mjs", "src/util/index.ts"]);
  expect(await rankFocusFiles(paths, ["account.mjs drops events"], read, 2)).toEqual(["src/account.mjs", "src/errors.mjs"]);
  expect(await rankFocusFiles(paths, ["nothing named here"], read)).toEqual(["src/account.mjs", "src/util/index.ts", "src/errors.mjs"]);
  const python: Record<string, string> = { "src/sla/core.py": "from .clock import now\nfrom sla.days import holidays\nimport os", "src/sla/clock.py": "", "src/sla/days.py": "", "tests/test_core.py": "" };
  expect(await rankFocusFiles(Object.keys(python), ["core.py adds a minute"], async (file) => python[file] ?? "")).toEqual(["src/sla/core.py", "src/sla/clock.py", "src/sla/days.py"]);
});

test("indexes top-level symbols of source files, skips tests and short names, and keeps the index small", () => {
  expect(sourceSymbols({
    "src/billing/fee.mjs": "import x from './y';\nexport function platformFee(a) {}\nexport const RATE = 1;\nconst hidden = 2;\nexport default async function main() {}\nexport { a, b as bee };\n  function inner() {}\n",
    "src/util.ts": "export class Box {}\nlet counter = 0;\nexport { x as default };\n",
    "src/calc.py": "def add(a, b):\n    return a\nclass Ledger:\n    def method(self): pass\nasync def load(): pass\nLIMIT = 3\nLIMIT2: int = 4\nif x == 1:\n    pass\n",
    "test/fee.test.mjs": "export function testOnly() {}", "src/fee.test.ts": "export function alsoTest() {}", "README.md": "export function doc() {}",
  })).toEqual({
    platformFee: ["src/billing/fee.mjs"], RATE: ["src/billing/fee.mjs"], hidden: ["src/billing/fee.mjs"], main: ["src/billing/fee.mjs"], bee: ["src/billing/fee.mjs"],
    Box: ["src/util.ts"], counter: ["src/util.ts"], add: ["src/calc.py"], Ledger: ["src/calc.py"], load: ["src/calc.py"], LIMIT: ["src/calc.py"], LIMIT2: ["src/calc.py"],
  });
  expect(sourceSymbols({ "src/a.mjs": "export function fee() {}", "src/b.mjs": "export function fee() {}" })).toEqual({ fee: ["src/a.mjs", "src/b.mjs"] });
  const many = Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`src/m${i}.mjs`, Array.from({ length: 100 }, (_, j) => `export function f${i}_${j}() {}`).join("\n")]));
  expect(Object.keys(sourceSymbols(many))).toHaveLength(50_000);
  const late = { ...many, "src/zzz/fee.mjs": "export function platformFee() {}" };
  expect(sourceSymbols(late).platformFee).toEqual(["src/zzz/fee.mjs"]);
});

test("picks the file that defines a function the bounty names, after the files it names by path", async () => {
  const paths = ["src/audit/m00009.mjs", "src/billing/fee.mjs", "src/billing/money.mjs", "src/other/a.mjs", "test/fee.test.mjs"];
  const symbols = { platformFee: ["src/billing/fee.mjs"], round: ["src/billing/money.mjs"], fee: ["src/billing/fee.mjs", "test/fee.test.mjs"], round_half_up: ["src/billing/money.mjs"] };
  const read = async () => "";
  expect(await rankFocusFiles(paths, ["platformFee(199) returns 4 but should be 5"], read, 1)).toEqual(["src/audit/m00009.mjs"]);
  expect(await rankFocusFiles(paths, ["platformFee(199) returns 4 but should be 5"], read, 1, symbols)).toEqual(["src/billing/fee.mjs"]);
  expect(await rankFocusFiles(paths, ["`platformFee` in `src/other/a.mjs` is wrong"], read, 2, symbols)).toEqual(["src/other/a.mjs", "src/billing/fee.mjs"]);
  expect(await rankFocusFiles(paths, ["the `round` helper"], read, 1, symbols)).toEqual(["src/billing/money.mjs"]);
  expect(await rankFocusFiles(paths, ["it should use round_half_up"], read, 1, symbols)).toEqual(["src/billing/money.mjs"]);
  expect(await rankFocusFiles(paths, ["platformFee(199) returns 4"], read, 1, null)).toEqual(["src/audit/m00009.mjs"]);
  expect(await rankFocusFiles(paths, ["somethingElse(1) is wrong"], read, 1, symbols)).toEqual(["src/audit/m00009.mjs"]);
});

test("ranks files by the rarest names the bounty mentions and by how many of them a file defines", async () => {
  const common = Array.from({ length: 100 }, (_, i) => `src/h${String(i).padStart(3, "0")}.mjs`);
  const paths = [...common, "src/billing/fee.mjs", "src/billing/money.mjs", "src/billing/tax.mjs"];
  const read = async () => "";
  const symbols = { round: [...common, "src/billing/money.mjs"], platformFee: ["src/billing/fee.mjs"], handler: common };
  expect(await rankFocusFiles(paths, ["`round` and `handler` are used, platformFee(199) is wrong"], read, 1, symbols)).toEqual(["src/billing/fee.mjs"]);
  const shared = { alpha_one: ["src/billing/fee.mjs", "src/billing/money.mjs"], beta_two: ["src/billing/money.mjs", "src/billing/tax.mjs"], gamma_three: ["src/billing/tax.mjs", "src/billing/money.mjs", "src/billing/fee.mjs"] };
  expect(await rankFocusFiles(paths, ["alpha_one, beta_two and gamma_three"], read, 1, shared)).toEqual(["src/billing/money.mjs"]);
});

test("lists the chosen files and their folders before the rest, at most 200", () => {
  const paths = [...Array.from({ length: 300 }, (_, i) => `a/f${String(i).padStart(3, "0")}.mjs`), "z/x.mjs", "z/y.mjs"];
  const listed = listedFiles(paths, ["z/x.mjs"]);
  expect(listed).toHaveLength(200);
  expect(listed.slice(0, 4)).toEqual(["z/x.mjs", "z/y.mjs", "a/f000.mjs", "a/f001.mjs"]);
  expect(listedFiles(paths.slice(0, 5), [])).toEqual(paths.slice(0, 5));
});

test("reads acceptance criteria under an English or Vietnamese heading and stops at the next heading", () => {
  expect(acceptanceCriteria("Bug.\n\n### Yêu cầu nghiệm thu\n\n- Áp event theo thứ tự.\n* Event trùng áp một lần.\n1. Thiếu version ném `GapError`.\n\n### Cách tái hiện\n\n- not a criterion")).toEqual(["Áp event theo thứ tự.", "Event trùng áp một lần.", "Thiếu version ném `GapError`."]);
  expect(acceptanceCriteria("## Acceptance criteria\n- one\n- two")).toEqual(["one", "two"]);
  expect(acceptanceCriteria("**Acceptance criteria**\n- bold item")).toEqual(["bold item"]);
  expect(acceptanceCriteria("**Acceptance criteria:**\n- inner colon")).toEqual(["inner colon"]);
  expect(acceptanceCriteria("**Acceptance criteria**:\n- outer colon")).toEqual(["outer colon"]);
  expect(acceptanceCriteria("Acceptance criteria:\n- colon item")).toEqual(["colon item"]);
  expect(acceptanceCriteria("**Yêu cầu nghiệm thu**\n- vi item")).toEqual(["vi item"]);
  expect(acceptanceCriteria("Tiêu chí nghiệm thu:\n- vi colon item")).toEqual(["vi colon item"]);
  expect(acceptanceCriteria("This sentence mentions acceptance criteria: but is not a heading.\n- ignored")).toEqual([]);
  expect(acceptanceCriteria("**Acceptance criteria**\n- included\n**Out of scope**\n- excluded")).toEqual(["included"]);
  expect(acceptanceCriteria("Acceptance criteria:\n- included\nOut of scope:\n- excluded")).toEqual(["included"]);
  expect(acceptanceCriteria("## Acceptance criteria\nThe fix is done when:\n- totals match\n- no double charge")).toEqual(["totals match", "no double charge"]);
  expect(acceptanceCriteria("## Acceptance criteria\n**Must**\n- first")).toEqual(["first"]);
  expect(acceptanceCriteria("## Acceptance criteria\n- A\nEdge cases:\n- B\n**Security**\n- C\n## Out of scope\n- D")).toEqual(["A", "B", "C"]);
  expect(acceptanceCriteria("Acceptance criteria:\nTBD with the team.\nSteps to reproduce:\n1. open cart\n2. click pay")).toEqual([]);
  expect(acceptanceCriteria("**Acceptance criteria**\n- a\n  wrapped detail\n- b\n\nNotes\n- unrelated")).toEqual(["a", "b"]);
  expect(acceptanceCriteria("**Acceptance criteria**\nThe fix is done when:\n- totals match\n- no double charge")).toEqual(["totals match", "no double charge"]);
  expect(acceptanceCriteria("**Acceptance criteria**\nTBD\n\nSteps to reproduce\n1. open cart\n2. pay")).toEqual([]);
  expect(acceptanceCriteria("**Acceptance criteria**\n- Login works with\nemail and password\n- Logout works")).toEqual(["Login works with", "Logout works"]);
  expect(acceptanceCriteria("Acceptance criteria:\n- a\nNote: b is optional\n- b")).toEqual(["a", "b"]);
  expect(acceptanceCriteria("Acceptance criteria:\n- a\n\n- b")).toEqual(["a", "b"]);
  expect(acceptanceCriteria("Fix checkout.\n\n## Acceptance criteria\nSee below\n\n## Acceptance criteria\n- Decline expired card")).toEqual(["Decline expired card"]);
  expect(acceptanceCriteria("## Acceptance criteria\n- Login works\n  Example:\n  - user a@b\n- Logout works")).toEqual(["Login works", "user a@b", "Logout works"]);
  expect(acceptanceCriteria("## Requirements\n- Python 3.11\n\n## Acceptance criteria\n- fee(199) is 5")).toEqual(["fee(199) is 5"]);
  expect(acceptanceCriteria("## Requirements\n- Python 3.11")).toEqual([]);
  expect(acceptanceCriteria("No criteria here.\n- a list without a heading")).toEqual([]);
});

test.skipIf(!process.env.DOCKER_TESTS)("measures scenarios on the sample 22 source and turns one into a test that fails only because of the bug", async () => {
  const { measureCall } = await import("../src/jobs/bug-probes");
  const root = await mkdtemp(path.join(tmpdir(), "us46-scenario-"));
  try {
    await cp(path.resolve(import.meta.dir, "fixtures/scenario-22"), root, { recursive: true });
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "src", "package.json"], root)).code).toBe(0);
    const measured = await measureCall({ snapshotPath, framework: "VITEST", fileTree: tree, call: replay });
    expect(measured).toEqual({ actual: expect.stringMatching(/^\d+n$/) });
    expect(measured).not.toEqual({ actual: "1251n" });
    expect(await measureCall({ snapshotPath, framework: "VITEST", fileTree: tree, call: gap })).toEqual({ actual: "null" });
    const broken = await measureCall({ snapshotPath, framework: "VITEST", fileTree: tree, call: { ...replay, body: "return rebuild(missingStore, 'acc-1').balance;" } });
    expect(broken).toEqual({ error: "EXCEPTION: measurement" });
    const syntax = await measureCall({ snapshotPath, framework: "VITEST", fileTree: tree, call: { ...replay, body: "return 1 +;" } });
    expect(syntax.error).toMatch(/^SYNTAX_ERROR: collection:/);

    const actual = (measured as { actual: string }).actual;
    const generated = generateCallTest({ id: "EX-1", kind: "bug", call: replay, probeId: "p", actualSource: "probe", actual, expected: "1251n" }, "VITEST", tree);
    const run = await runInSandbox({ snapshotPath, framework: "VITEST", installCommand: "", files: [instantiate(generated, "obs"), instantiate(generated, "fin")] });
    expect(run.results, run.log).toMatchObject([{ status: "passed" }, { status: "failed", assertion: true }]);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 240_000);

test.skipIf(!process.env.DOCKER_TESTS)("measures a Python scenario that builds datetimes on the sample 23 source", async () => {
  const { measureCall } = await import("../src/jobs/bug-probes");
  const root = await mkdtemp(path.join(tmpdir(), "us46-py-scenario-"));
  try {
    await cp(path.resolve(import.meta.dir, "fixtures/scenario-23"), root, { recursive: true });
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "src", "requirements.txt"], root)).code).toBe(0);
    const fileTree = [{ path: "src/sla.py" }, { path: "requirements.txt" }];
    const call: ScenarioTarget = {
      title: "Ticket opened at 11:59:30 plus one minute",
      imports: [{ file: "src/sla.py", names: ["add_business_minutes"] }, { file: "python:datetime", names: ["datetime", "date"] }],
      body: "due = add_business_minutes(datetime(2026, 12, 8, 11, 59, 30), 1, {date(2026, 12, 7)})\nreturn due.isoformat()",
    };
    const measured = await measureCall({ snapshotPath, framework: "PYTEST", fileTree, call });
    expect(measured).toEqual({ actual: expect.stringMatching(/^'2026-12-08T13:0/) });
    expect(measured).not.toEqual({ actual: "'2026-12-08T13:00:30'" });
    const generated = generateCallTest({ id: "EX-1", kind: "bug", call, probeId: "p", actualSource: "probe", actual: (measured as { actual: string }).actual, expected: "'2026-12-08T13:00:30'" }, "PYTEST", fileTree);
    const run = await runInSandbox({ snapshotPath, framework: "PYTEST", installCommand: "", files: [instantiate(generated, "obs"), instantiate(generated, "fin")] });
    expect(run.results, run.log).toMatchObject([{ status: "passed" }, { status: "failed", assertion: true }]);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test.skipIf(!process.env.DOCKER_TESTS)("measures a Python scenario that imports sqlite3 and datetime inside its body", async () => {
  const { measureCall } = await import("../src/jobs/bug-probes");
  const root = await mkdtemp(path.join(tmpdir(), "us46-py-sqlite-"));
  try {
    await cp(path.resolve(import.meta.dir, "fixtures/scenario-23"), root, { recursive: true });
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "src", "requirements.txt"], root)).code).toBe(0);
    const fileTree = [{ path: "src/sla.py" }, { path: "requirements.txt" }];
    const call: ScenarioTarget = {
      title: "Store the due time in an in-memory table",
      imports: [{ file: "src/sla.py", names: ["add_business_minutes"] }],
      body: "from datetime import date, datetime\nimport sqlite3\ndb = sqlite3.connect(':memory:')\ndb.execute('create table due (at text)')\ndue = add_business_minutes(datetime(2026, 12, 8, 11, 59, 30), 1, {date(2026, 12, 7)})\ndb.execute('insert into due values (?)', (due.isoformat(),))\nreturn db.execute('select at from due').fetchone()[0]",
    };
    expect(await measureCall({ snapshotPath, framework: "PYTEST", fileTree, call })).toEqual({ actual: expect.stringMatching(/^'2026-12-08T13:0/) });
    const modules: ScenarioTarget = { ...call, title: "Copy a datetime before adding a minute", body: "import copy\nimport datetime\nstart = datetime.datetime(2026, 12, 8, 11, 59, 30)\ndue = add_business_minutes(copy.deepcopy(start), 1, {datetime.date(2026, 12, 7)})\nreturn due.isoformat()" };
    expect(await measureCall({ snapshotPath, framework: "PYTEST", fileTree, call: modules })).toEqual({ actual: expect.stringMatching(/^'2026-12-08T13:0/) });
  } finally { await rm(root, { recursive: true, force: true }); }
}, 300_000);

test("gives generated Vitest cases twenty seconds within the sandbox deadline", () => {
  const generated = generateCallTest({ id: "EX-1", call: replay, actual: "1", expected: "2" }, "VITEST", tree);
  expect(generated.testCode).toContain("}, 20_000);");
});

test.skipIf(!process.env.DOCKER_TESTS)("measures a scenario that waits longer than five seconds", async () => {
  const { measureCall } = await import("../src/jobs/bug-probes");
  const root = await mkdtemp(path.join(tmpdir(), "us46-slow-probe-"));
  try {
    await writeFile(path.join(root, "value.mjs"), "export const value = 1;");
    await writeFile(path.join(root, "package.json"), JSON.stringify({ type: "module", devDependencies: { vitest: "2.1.9" } }));
    const snapshotPath = path.join(root, "base.tar.gz");
    expect((await command(["tar", "czf", snapshotPath, "value.mjs", "package.json"], root)).code).toBe(0);
    expect(await measureCall({ snapshotPath, framework: "VITEST", fileTree: [{ path: "value.mjs" }], call: {
      title: "Wait six seconds", imports: [{ file: "value.mjs", names: ["value"] }],
      body: "await new Promise((r) => setTimeout(r, 6000)); return value;",
    } })).toEqual({ actual: "1" });
  } finally { await rm(root, { recursive: true, force: true }); }
}, 180_000);

test("does not accept a typeof hook or a discarded figure as a behavioral observation", () => {
  const hook = { title: "Render hook after 60 seconds", imports: [{ file: "src/account.mjs", names: ["useCommitProgress"] }], body: "return typeof useCommitProgress;" };
  const figure = { title: "Zoom and shake", imports: [{ file: "src/account.mjs", names: ["figure", "duckWidth"] }], body: "const w = duckWidth(100); const x = Math.round(w - 50); const el = figure({zoom: 2}); return {w, x};" };
  expect(() => canonicalScenario(hook, "VITEST", tree)).toThrow("NO_BEHAVIOR_OBSERVED");
  expect(() => canonicalScenario(figure, "VITEST", tree)).toThrow("TARGET_RESULT_UNUSED");
  expect(() => canonicalScenario({ ...figure, body: "const el = figure({zoom: 2}); return {bounds: el.bounds};" }, "VITEST", tree)).not.toThrow();
  expect(() => canonicalScenario(replay, "VITEST", tree)).not.toThrow();
});

test("keeps scalar exports and observed argument mutation, while typeof a call result is not behavior", () => {
  const base = { title: "Observe public state", imports: [{ file: "src/account.mjs", names: ["mutate", "value"] }] };
  expect(() => canonicalScenario({ ...base, body: "return value;" }, "VITEST", tree)).not.toThrow();
  expect(() => canonicalScenario({ ...base, body: "const input = []; mutate(input); return input;" }, "VITEST", tree)).not.toThrow();
  expect(() => canonicalScenario({ ...base, body: "const x = mutate(); return typeof x;" }, "VITEST", tree)).toThrow("NO_BEHAVIOR_OBSERVED");
  expect(() => canonicalScenario({ ...base, body: "return 1 +;" }, "VITEST", tree)).not.toThrow();
});
