// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { Prisma, prisma, probeCallHash, probeScope } from "@bloody-roar/database";
import { execute, loadSchema } from "./graphql-execute";
import { releasedSourceSecurity } from "./helpers/source-security";

const { completeAI } = vi.hoisted(() => ({ completeAI: vi.fn() }));
vi.mock("../ai/model-router", async () => ({ ...(await vi.importActual<Record<string, unknown>>("../ai/model-router")), completeAI }));
vi.mock("../lib/source-archive", async () => ({ ...(await vi.importActual<Record<string, unknown>>("../lib/source-archive")), focusedSourceContext: async (_s: unknown, files: string[]) => `files: ${files.join(", ")}` }));

const address = () => `0x${randomBytes(20).toString("hex")}`;
const reply = (body: unknown) => completeAI.mockResolvedValueOnce({ text: JSON.stringify(body), model: "mock", provider: "mock", latencyMs: 1, promptTokens: null, completionTokens: null, cacheHitTokens: null, status: "SUCCESS" });
const ANALYZE = "mutation($i:String!,$e:String!,$a:String,$t:String,$s:String,$c:Int){analyzeBugForTests(issueId:$i,expectedResult:$e,answers:$a,attempts:$t,session:$s,criterion:$c)}";
const DRAFT = "mutation($i:String!,$e:String!,$a:String,$s:String){draftBugBrief(issueId:$i,expectedResult:$e,answers:$a,session:$s)}";
const ENQUEUE = "mutation($i:String!,$c:String!,$s:String){enqueueBugProbes(issueId:$i,calls:$c,session:$s){id status}}";
const CONFIRM = "mutation($i:String!,$e:String!){confirmBugBriefV2(issueId:$i,description:\"Balance is wrong after a snapshot\",examples:$e){errors briefHash}}";
const tree = ["package.json", "src/account.mjs", "src/errors.mjs", "src/store.mjs", "src/util/a.mjs", "src/util/b.mjs", "test/account.test.mjs"].map((path) => ({ path, size: 10 }));
const description = "Accounts are rebuilt from the latest snapshot plus later events (`rebuild` in `src/account.mjs`).\n\n### Acceptance criteria\n\n- Apply only events after the snapshot version, in order.\n- A duplicate event is applied once.\n- A missing version throws `GapError`.";
const scenario = { title: "Rebuild after a duplicate event", imports: [{ file: "src/account.mjs", names: ["rebuild"] }, { file: "src/store.mjs", names: ["newStore"] }], body: "const store = newStore();\nstore.saveSnapshot({ account: \"a\", version: 2, balance: 1500n });\nreturn rebuild(store, \"a\").balance;" };

describe.skipIf(!process.env.TEST_DATABASE_URL)("clarifying questions, scenarios and drafts on the test database", () => {
  let owner: Awaited<ReturnType<typeof prisma.user.create>>, tokenId = "", issueId = "";
  const run = (query: string, vars: Record<string, unknown>, user = owner) => execute(query, { user, db: prisma }, { i: issueId, ...vars });
  const analyze = async (vars: Record<string, unknown> = {}, user = owner) => {
    const result = await run(ANALYZE, { e: "The balance should be 1251n", ...vars }, user);
    expect(result.errors).toBeUndefined();
    return JSON.parse(String(result.data?.analyzeBugForTests));
  };
  const prompt = (i = -1) => JSON.stringify(completeAI.mock.calls.at(i)![0].messages);

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    owner = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    tokenId = (await prisma.token.create({ data: { name: "Clarify", symbol: "CLR", address: address(), decimals: 6, chainId: 31337 } })).id;
    issueId = (await prisma.issue.create({ data: { title: "Balance wrong after a snapshot", description, category: "BUG_FIX", clientId: owner.id, tokenId, bountyAmount: "100", requiredSkills: ["JavaScript"] } })).id;
    await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId, status: "READY", framework: "VITEST", sha256: "b".repeat(64), storagePath: "fixture.zip", fileTree: tree, skeleton: {} } });
  }, 60_000);
  afterEach(() => { completeAI.mockReset(); });
  afterAll(async () => {
    await prisma.issue.deleteMany({ where: { id: issueId } });
    await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: owner.id } });
    await prisma.$disconnect();
  }, 60_000);

  it("reads the files the bounty names first, sends the acceptance criteria and keeps a valid scenario", async () => {
    reply({ calls: [
      { ...scenario, expected: "1251n", quote: "1251n", criterion: 2 },
      { ...scenario, title: "Reads a file", body: "return require(\"fs\").readFileSync(\"/etc/passwd\", \"utf8\");" },
      { ...scenario, title: "Ghost import", imports: [{ file: "src/ghost.mjs", names: ["ghost"] }] },
      { ...scenario, title: "Out of range criterion", criterion: 9 },
    ] });
    const result = await analyze();
    expect(result.files).toEqual(["src/account.mjs", "src/errors.mjs", "src/store.mjs"]);
    expect(result.criteria).toEqual(["Apply only events after the snapshot version, in order.", "A duplicate event is applied once.", "A missing version throws `GapError`."]);
    expect(result.calls).toEqual([
      { ...scenario, expected: "1251n", quote: "1251n", criterion: 2 },
      { ...scenario, title: "Out of range criterion" },
    ]);
    expect(result.session).toEqual(expect.any(String));
    const sent = prompt();
    expect(sent).toContain("files: src/account.mjs, src/errors.mjs, src/store.mjs");
    expect(sent).toContain("2. A duplicate event is applied once.");
    expect(sent).toContain("If you cannot propose a probe because information is missing");
    expect(sent).toContain("Pass each argument in the type the function reads: if the code parses, splits or matches the input as text, pass a quoted string.");
  });

  it("keeps probes the model wraps as {call} or {scenario} and gives the analysis a longer timeout", async () => {
    reply({ calls: [
      { call: { file: "src/account.mjs", export: "rebuild", args: ["1"] }, criterion: 1 },
      { scenario, expected: "1251n", quote: "1251n" },
    ] });
    const result = await analyze();
    expect(result.calls).toEqual([
      { file: "src/account.mjs", export: "rebuild", args: ["1"], criterion: 1 },
      { ...scenario, expected: "1251n", quote: "1251n" },
    ]);
    expect(completeAI.mock.calls.at(-1)![0].timeoutMs).toBeGreaterThanOrEqual(30_000);
  });

  it("finds the file that defines a function the bounty names and lists it first, and ignores a missing or broken index", async () => {
    const files = ["package.json", "src/audit/m00009.mjs", "src/billing/fee.mjs", "src/billing/money.mjs", "src/other/a.mjs"].map((path) => ({ path, size: 10 }));
    const client = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    const big = await prisma.issue.create({ data: { title: "Platform fee rounds down", description: "platformFee(199) returns 4 but should return 5", category: "BUG_FIX", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: ["JavaScript"] } });
    const snapshot = await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId: big.id, status: "READY", framework: "VITEST", sha256: "c".repeat(64), storagePath: "fixture.zip", fileTree: files, skeleton: {}, symbols: { platformFee: ["src/billing/fee.mjs"], round: ["src/billing/money.mjs"] } } });
    try {
      const run = async () => {
        reply({ calls: [] });
        const result = await execute(ANALYZE, { user: client, db: prisma }, { i: big.id, e: "It should round half up" });
        expect(result.errors).toBeUndefined();
        return JSON.parse(String(result.data?.analyzeBugForTests));
      };
      const found = await run();
      expect(found.files[0]).toBe("src/billing/fee.mjs");
      const sent = JSON.parse(completeAI.mock.calls.at(-1)![0].messages[1].content).files;
      expect(sent.slice(0, found.files.length)).toEqual(found.files);
      expect(sent).toHaveLength(5);
      await prisma.sourceSnapshot.update({ where: { id: snapshot.id }, data: { symbols: Prisma.DbNull } });
      expect((await run()).files[0]).toBe("src/audit/m00009.mjs");
      await prisma.sourceSnapshot.update({ where: { id: snapshot.id }, data: { symbols: ["platformFee", 7] } });
      expect((await run()).files[0]).toBe("src/audit/m00009.mjs");
    } finally {
      await prisma.issue.delete({ where: { id: big.id } });
      await prisma.user.delete({ where: { id: client.id } });
    }
  });

  it("shows Python examples to a pytest project and sends a JavaScript-style scenario back with the reason", async () => {
    const client = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    const py = await prisma.issue.create({ data: { title: "Due time is wrong", description: "add_minutes returns the wrong time", category: "BUG_FIX", clientId: client.id, tokenId, bountyAmount: "100", requiredSkills: ["Python"] } });
    await prisma.sourceSnapshot.create({ data: { ...releasedSourceSecurity, issueId: py.id, status: "READY", framework: "PYTEST", sha256: "d".repeat(64), storagePath: "fixture.zip", fileTree: [{ path: "requirements.txt", size: 10 }, { path: "src/sla.py", size: 10 }], skeleton: {} } });
    const python = { title: "Add a minute", imports: [{ file: "src/sla.py", names: ["add_minutes"] }] };
    try {
      reply({ calls: [{ ...python, body: "const due = add_minutes(1);\nreturn due;" }] });
      reply({ calls: [{ ...python, body: "due = add_minutes(1)\nreturn due" }] });
      const result = JSON.parse(String((await execute(ANALYZE, { user: client, db: prisma }, { i: py.id, e: "It should return 2" })).data?.analyzeBugForTests));
      expect(result.calls).toEqual([{ ...python, body: "due = add_minutes(1)\nreturn due" }]);
      expect(completeAI).toHaveBeenCalledTimes(2);
      expect(prompt(0)).toContain("type(e).__name__");
      expect(prompt(0)).not.toContain("catch (e)");
      expect(prompt(1)).toContain("not valid Python");
      completeAI.mockReset();
      reply({ calls: [] });
      await execute(ANALYZE, { user: owner, db: prisma }, { i: issueId, e: "The balance should be 1251n" });
      expect(prompt()).toContain("catch (e) { return e.name }");
      expect(prompt()).not.toContain("type(e).__name__");
    } finally {
      await prisma.issue.delete({ where: { id: py.id } });
      await prisma.user.delete({ where: { id: client.id } });
    }
  });

  it("keeps a probe that carries a field the schema does not know", async () => {
    reply({ calls: [{ file: "src/account.mjs", export: "rebuild", args: ["1"], note: "checks the duplicate" }, { ...scenario, note: "x" }] });
    const result = await analyze();
    expect(result.calls).toEqual([{ file: "src/account.mjs", export: "rebuild", args: ["1"] }, scenario]);
  });

  it("asks the model once more with the reason when every probe is rejected, without charging the quota again", async () => {
    const client = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    await prisma.issue.update({ where: { id: issueId }, data: { clientId: client.id } });
    try {
      reply({ calls: [{ file: "src/account.mjs", export: "rebuild", args: ["2027-02-01T00:00:00.000Z"] }] });
      reply({ calls: [{ file: "src/account.mjs", export: "rebuild", args: ["\"2027-02-01T00:00:00.000Z\""] }] });
      const result = await analyze({}, client);
      expect(result.calls).toEqual([{ file: "src/account.mjs", export: "rebuild", args: ["\"2027-02-01T00:00:00.000Z\""] }]);
      expect(result.reason).toBeUndefined();
      expect(completeAI).toHaveBeenCalledTimes(2);
      const initial = JSON.parse(completeAI.mock.calls[0]![0].messages[1].content);
      const retry = JSON.parse(completeAI.mock.calls[1]![0].messages[1].content);
      expect(initial.attempts).toEqual([]);
      expect(JSON.stringify(retry.attempts)).toContain("not a source literal");
      expect(JSON.stringify(retry.attempts)).toContain("rebuild(2027-02-01T00:00:00.000Z)");
      expect(completeAI.mock.calls[1]![0].timeoutMs).toBe(30_000);
      completeAI.mockResolvedValue({ text: JSON.stringify({ calls: [], questions: [{ text: "Which account is wrong?" }] }) });
      for (let i = 0; i < 9; i += 1) expect((await run(ANALYZE, { e: "again" }, client)).errors).toBeUndefined();
      expect((await run(ANALYZE, { e: "again" }, client)).errors?.[0]?.extensions?.code).toBe("RATE_LIMITED");
    } finally {
      await prisma.issue.update({ where: { id: issueId }, data: { clientId: owner.id } });
      await prisma.user.delete({ where: { id: client.id } });
    }
  });

  it("returns PROBES_REJECTED with the reasons when the second answer is rejected too, and does not retry a partial rejection", async () => {
    const bad = { file: "src/ghost.mjs", export: "rebuild", args: ["1"] };
    reply({ calls: [bad, { ...scenario, body: "return process.env.SECRET;" }] });
    reply({ calls: [bad] });
    const result = await analyze();
    expect(completeAI).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ reason: "PROBES_REJECTED", calls: [] });
    expect(result.failures).toEqual([{ label: "rebuild(1)", error: expect.stringContaining("snapshot") }, expect.objectContaining({ label: expect.any(String) })]);
    completeAI.mockReset();
    reply({ calls: [bad, { file: "src/account.mjs", export: "rebuild", args: ["1"] }] });
    expect((await analyze()).calls).toHaveLength(1);
    expect(completeAI).toHaveBeenCalledTimes(1);
  });

  it("returns at most three masked questions only when there is nothing to run", async () => {
    reply({ calls: [], questions: [
      { text: "Which version does the snapshot hold?", options: ["1", "2"] },
      { text: "Mail ops@example.com about the balance?" },
      { text: "What is the balance before event 3?" },
      { text: "A fourth question that is never shown?" },
      { text: "no" },
    ] });
    const result = await analyze();
    expect(result.reason).toBe("NEEDS_INFO");
    expect(result.questions).toHaveLength(3);
    expect(result.questions[0]).toEqual({ id: "Q1", text: "Which version does the snapshot hold?", options: ["1", "2"] });
    expect(result.questions[1].text).not.toContain("ops@example.com");
    reply({ calls: [scenario], questions: [{ text: "Which version does the snapshot hold?" }] });
    expect((await analyze()).questions).toBeUndefined();
  });

  it("sends the owner's answers, accepts a quote from them and stops asking after two rounds", async () => {
    reply({ calls: [], questions: [{ text: "What is the balance after the rebuild?" }] });
    const first = await analyze();
    const answers = JSON.stringify([{ question: "What is the balance after the rebuild?", answer: "It must be 1251n after events 3 and 4" }]);
    reply({ calls: [], questions: [{ text: "Which account?" }] });
    const second = await analyze({ s: first.session, a: answers });
    expect(second.session).toBe(first.session);
    expect(prompt()).toContain("It must be 1251n after events 3 and 4");
    expect(second.questions).toHaveLength(1);
    reply({ calls: [{ ...scenario, expected: "1251n", quote: "must be 1251n" }], questions: [{ text: "Which account?" }] });
    const third = await analyze({ s: first.session, a: answers });
    expect(prompt()).toContain("Do not ask questions.");
    expect(third.calls).toEqual([{ ...scenario, expected: "1251n", quote: "must be 1251n" }]);
    reply({ calls: [], questions: [{ text: "Which account?" }], reason: "NEEDS_SETUP" });
    expect(await analyze({ s: first.session, a: answers })).toMatchObject({ reason: "NEEDS_SETUP", calls: [] });
    expect((await run(ANALYZE, { e: "x", a: "not json" })).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
  });

  it("does not charge the AI quota for follow-up rounds, probes or the draft of the same session", async () => {
    const client = await prisma.user.create({ data: { walletAddress: address(), role: "CLIENT" } });
    await prisma.issue.update({ where: { id: issueId }, data: { clientId: client.id } });
    try {
      completeAI.mockResolvedValue({ text: JSON.stringify({ calls: [], questions: [{ text: "Which account is wrong?" }] }) });
      let session = "";
      for (let i = 0; i < 10; i += 1) session = (await analyze({}, client)).session;
      expect((await run(ANALYZE, { e: "again" }, client)).errors?.[0]?.extensions?.code).toBe("RATE_LIMITED");
      for (let i = 0; i < 3; i += 1) expect((await run(ANALYZE, { e: "again", s: session }, client)).errors).toBeUndefined();
      expect((await run(ANALYZE, { e: "again", s: session }, client)).errors?.[0]?.extensions?.code).toBe("RATE_LIMITED");
      completeAI.mockResolvedValue({ text: JSON.stringify({ actual: "The balance includes event 2 twice after a rebuild.", expected: "Only events 3 and 4 are applied, so the balance is 1251n.", steps: ["Save a snapshot at version 2"], examples: [{ input: "rebuild after duplicate event 2", expected: "1251n" }], focusFiles: ["src/account.mjs"] }) });
      expect((await run(DRAFT, { e: "again", s: session }, client)).errors).toBeUndefined();
      expect((await run(DRAFT, { e: "again", s: session }, client)).errors?.[0]?.extensions?.code).toBe("RATE_LIMITED");
      const probe = await run(ENQUEUE, { c: JSON.stringify([scenario]), s: session }, client);
      expect(probe.errors).toBeUndefined();
      expect(await prisma.bugProbe.findFirst({ where: { issueId, callHash: probeCallHash(scenario) } })).toMatchObject({ status: "QUEUED", call: scenario });
    } finally {
      await prisma.issue.update({ where: { id: issueId }, data: { clientId: owner.id } });
      await prisma.bugProbe.deleteMany({ where: { issueId } });
      await prisma.user.delete({ where: { id: client.id } });
    }
  });

  it("refuses a scenario probe that reaches outside the imported names", async () => {
    const bad = { ...scenario, body: "return process.env.SECRET;" };
    expect((await run(ENQUEUE, { c: JSON.stringify([bad]) })).errors?.[0]?.message).toContain("This scenario cannot run");
    const escape = { ...scenario, body: "return 1; } ; (async function brX() {" };
    expect((await run(ENQUEUE, { c: JSON.stringify([escape]) })).errors?.[0]?.extensions?.code).toBe("BAD_USER_INPUT");
  });

  it("drafts a brief from the owner's words without current results and only with snapshot files", async () => {
    reply({ actual: "The balance includes event 2 twice after a rebuild.", expected: "Only events 3 and 4 apply. Mail ops@example.com", steps: ["Save a snapshot at version 2", "Rebuild the account"],
      examples: [{ input: "rebuild after duplicate event 2", expected: "1251n", criterion: 2 }, { input: "missing version 3", expected: "GapError", criterion: 7 }], focusFiles: ["src/account.mjs", "src/ghost.mjs"] });
    const result = await run(DRAFT, { e: "The balance should be 1251n", a: JSON.stringify([{ question: "Which version?", answer: "2" }]) });
    expect(result.errors).toBeUndefined();
    const draft = JSON.parse(String(result.data?.draftBugBrief));
    expect(draft.expected).not.toContain("ops@example.com");
    expect(draft.examples).toEqual([
      { id: "EX-1", input: "rebuild after duplicate event 2", expected: "1251n", actual: "", criterion: 2 },
      { id: "EX-2", input: "missing version 3", expected: "GapError", actual: "" },
    ]);
    expect(draft.focusFiles).toEqual(["src/account.mjs"]);
    expect(draft.files).toEqual(["src/account.mjs", "src/errors.mjs", "src/store.mjs"]);
    expect(prompt()).toContain("Which version?");
  });

  it("stores a confirmed scenario example with its acceptance criterion", async () => {
    const source = await prisma.sourceSnapshot.findUniqueOrThrow({ where: { issueId } });
    const probe = await prisma.bugProbe.create({ data: { ...probeScope(issueId, owner.id, source), call: scenario, callHash: probeCallHash(scenario), status: "DONE", actual: "2251n" } });
    const saved = await run(CONFIRM, { e: JSON.stringify([{ id: "EX-1", kind: "bug", call: scenario, probeId: probe.id, expected: "1251n", criterion: 2 }]) });
    expect(saved.errors).toBeUndefined();
    expect(saved.data?.confirmBugBriefV2).toMatchObject({ errors: [], briefHash: expect.any(String) });
    expect((await prisma.issue.findUniqueOrThrow({ where: { id: issueId } })).brief).toMatchObject({ examples: [{ call: scenario, actual: "2251n", expected: "1251n", criterion: 2 }] });
  });
});
