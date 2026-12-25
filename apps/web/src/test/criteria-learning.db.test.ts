// @vitest-environment node
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { CRITERIA_PROMPT_VERSION } from "@bloody-roar/shared/testgen";
import { criteriaHistory } from "../lib/services/criteria-feedback";
import { execute, loadSchema } from "./graphql-execute";

const { completeAI } = vi.hoisted(() => ({ completeAI: vi.fn() }));
vi.mock("../ai/model-router", async (original) => ({ ...await original<object>(), completeAI }));
vi.mock("../lib/rate-limit", async (original) => ({ ...await original<object>(), aiRateLimit: vi.fn() }));

const hex = () => `0x${randomBytes(20).toString("hex")}`;
const UPDATE = `mutation($input: UpdateTestCaseInput!) { updateTestCase(input: $input) { id } }`;
const DELETE = `mutation($id: ID!) { deleteTestCase(id: $id) }`;
const GENERATE = `mutation($id: String!) { generateTestCases(issueId: $id) { id title description given when bddThen priority isEdgeCase validation } }`;
const item = (n: number, over: Record<string, unknown> = {}) => ({ title: `Case number ${n}`, description: "Checks one rule", given: `a starting state ${n}`, when: "the user acts", then: "one result is visible", priority: "NORMAL", isEdgeCase: false, technique: "role", basis: { kind: "ASSUMPTION", note: "Admins only" }, ...over });

type Draft = { id: string; title: string; description: string; given: string; when: string; bddThen: string; priority: string; isEdgeCase: boolean; validation: string };

describe.skipIf(!process.env.TEST_DATABASE_URL)("criteria learning on the test database", () => {
  const users: string[] = [];
  let tokenId = "", owner: Awaited<ReturnType<typeof newUser>>;
  const newUser = async () => {
    const user = await prisma.user.create({ data: { walletAddress: hex(), role: "CLIENT" } });
    users.push(user.id);
    return user;
  };
  const newIssue = (clientId: string, category: "FEATURE" | "DEVOPS" = "FEATURE") => prisma.issue.create({ data: { title: "Role based export", description: "Export the report as CSV", category, clientId, tokenId, bountyAmount: 1 } });
  const run = (query: string, variables: Record<string, unknown>) => execute(query, { user: owner, db: prisma }, variables);
  const generate = async (cases: unknown[]) => {
    const issue = await newIssue(owner.id);
    completeAI.mockResolvedValueOnce({ text: JSON.stringify({ testCases: cases }), finishReason: "stop" });
    const result = await run(GENERATE, { id: issue.id });
    expect(result.errors).toBeUndefined();
    return { issue, cases: result.data!.generateTestCases as Draft[] };
  };
  const reply = (cases: unknown[]) => ({ text: JSON.stringify({ testCases: cases }), finishReason: "stop" });
  const form = ({ id, title, description, given, when, bddThen, priority, isEdgeCase }: Draft) => ({ id, title, description, given, when, then: bddThen, priority, isEdgeCase });
  const outcomes = async () => (await prisma.criteriaFeedback.findMany({ where: { clientId: owner.id } })).map((row) => row.outcome);
  const twoCriteria = (...criteria: string[]) => prisma.issue.create({ data: { title: "Export report", description: `Export it.\n\n## Acceptance criteria\n${criteria.map((text) => `- ${text}`).join("\n")}`, category: "FEATURE", clientId: owner.id, tokenId, bountyAmount: 1 } });
  const approvedFirst = async () => {
    const issue = await twoCriteria("Admin can export", "Others get an error");
    completeAI.mockResolvedValueOnce(reply([item(1, { description: "AC 1: admin exports" }), item(2, { description: "AC 2: others are refused" })]));
    const [first] = (await run(GENERATE, { id: issue.id })).data!.generateTestCases as Draft[];
    expect((await run(UPDATE, { input: { id: first!.id, isApproved: true } })).errors).toBeUndefined();
    completeAI.mockReset();
    return { issue, first: first! };
  };

  beforeAll(async () => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    await loadSchema();
    tokenId = (await prisma.token.create({ data: { name: "Learn", symbol: "LRN", address: hex(), decimals: 6, chainId: 31337 } })).id;
  }, 60_000);
  beforeEach(async () => { completeAI.mockReset(); owner = await newUser(); });
  afterAll(async () => {
    await prisma.issue.deleteMany({ where: { clientId: { in: users } } });
    await prisma.token.deleteMany({ where: { id: tokenId } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  });

  it("records approve, edit and delete once per AI draft and stores no case text", async () => {
    const { cases } = await generate([item(1), item(2), item(3), item(4)]);
    expect(JSON.parse(cases[0]!.validation)).toMatchObject({ draft: { technique: "role", basis: { kind: "ASSUMPTION", note: "Admins only" } } });
    for (const input of [{ id: cases[0]!.id, isApproved: true }, { id: cases[1]!.id, then: "a different result" }, { id: cases[1]!.id, isApproved: true }, { id: cases[3]!.id, title: cases[3]!.title }]) {
      expect((await run(UPDATE, { input })).errors).toBeUndefined();
    }
    expect((await run(DELETE, { id: cases[2]!.id })).errors).toBeUndefined();
    const rows = await prisma.criteriaFeedback.findMany({ where: { clientId: owner.id } });
    expect(Object.fromEntries(rows.map((row) => [row.testCaseId, row.outcome]))).toEqual({ [cases[0]!.id]: "KEPT", [cases[1]!.id]: "EDITED", [cases[2]!.id]: "DROPPED" });
    expect(rows.every((row) => row.category === "FEATURE" && row.technique === "role")).toBe(true);
    expect(JSON.stringify(rows)).not.toContain("starting state");
  });

  it("ignores manual criteria", async () => {
    const issue = await newIssue(owner.id);
    const manual = await prisma.testCase.create({ data: { issueId: issue.id, title: "Manual one", description: "Manual text", given: "given", when: "when", then: "then", source: "MANUAL" } });
    expect((await run(DELETE, { id: manual.id })).errors).toBeUndefined();
    expect(await prisma.criteriaFeedback.count({ where: { clientId: owner.id } })).toBe(0);
  });

  it("prefers the client's own history and needs five clients before using everyone's", async () => {
    const category = "DEVOPS" as const;
    const add = (clientId: string, technique: string, outcome: string, count: number) => prisma.criteriaFeedback.createMany({ data: Array.from({ length: count }, () => ({ clientId, category, technique, outcome, testCaseId: hex(), promptVersion: "test" })) });
    const technique = `rollback-${hex()}`, rare = `rare-${hex()}`;
    const others = await Promise.all(Array.from({ length: 5 }, newUser));
    await Promise.all(others.map((user) => add(user.id, technique, "KEPT", 4)));
    await add(others[0]!.id, rare, "DROPPED", 30);
    const find = async (name: string) => (await criteriaHistory(prisma, owner.id, category)).find((row) => row.technique === name);
    expect(await find(technique)).toEqual({ technique, kept: 20, edited: 0, dropped: 0 });
    expect(await find(rare)).toBeUndefined();
    await add(owner.id, technique, "DROPPED", 5);
    expect(await find(technique)).toEqual({ technique, kept: 0, edited: 0, dropped: 5 });
  });

  it("asks once more only for what is missing and keeps the first cases", async () => {
    const issue = await prisma.issue.create({ data: { title: "Export report", description: "Export it.\n\n## Acceptance criteria\n- Admin can export\n- Others get an error", category: "FEATURE", clientId: owner.id, tokenId, bountyAmount: 1 } });
    completeAI.mockResolvedValueOnce({ text: JSON.stringify({ testCases: [item(1, { description: "AC 1: admin exports" })] }) })
      .mockResolvedValueOnce({ text: JSON.stringify({ testCases: [item(2, { description: "AC 2: others are refused" })] }) });
    const result = await run(GENERATE, { id: issue.id });
    expect((result.data!.generateTestCases as unknown[]).length).toBe(2);
    expect(completeAI).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(completeAI.mock.calls[1]![0].messages)).toContain("AC 2 has no case");
  });

  it("keeps a draft the client edited while the AI was working", async () => {
    const issue = await newIssue(owner.id);
    const [edited, stale] = await Promise.all(["Edited draft", "Stale draft"].map((title) => prisma.testCase.create({ data: { issueId: issue.id, title, description: "Existing text", given: "given", when: "when", then: "then", source: "AI" } })));
    completeAI.mockImplementationOnce(async () => {
      await prisma.testCase.update({ where: { id: edited!.id }, data: { then: "client wording" } });
      return { text: JSON.stringify({ testCases: [item(1)] }) };
    });
    expect((await run(GENERATE, { id: issue.id })).errors).toBeUndefined();
    const left = await prisma.testCase.findMany({ where: { issueId: issue.id } });
    expect(left.map((row) => row.id)).toContain(edited!.id);
    expect(left.map((row) => row.id)).not.toContain(stale!.id);
  });

  it("keeps the assumption when the edit form is saved without a change", async () => {
    const { cases: [draft] } = await generate([item(1)]);
    expect((await run(UPDATE, { input: form(draft!) })).errors).toBeUndefined();
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: draft!.id } })).validation).toMatchObject({ draft: { basis: { kind: "ASSUMPTION", note: "Admins only" } } });
    expect((await run(UPDATE, { input: { id: draft!.id, isApproved: true } })).errors).toBeUndefined();
    expect(await outcomes()).toEqual(["KEPT"]);
  });

  it("keeps the assumption while given, when and then are the same, and drops it once they change", async () => {
    const { cases: [draft] } = await generate([item(1)]);
    const validation = async () => (await prisma.testCase.findUniqueOrThrow({ where: { id: draft!.id } })).validation;
    expect((await run(UPDATE, { input: { ...form(draft!), title: "A clearer title", priority: "LOW" } })).errors).toBeUndefined();
    expect(await validation()).toMatchObject({ draft: { basis: { kind: "ASSUMPTION" } } });
    expect((await run(UPDATE, { input: { id: draft!.id, isApproved: true } })).errors).toBeUndefined();
    expect(await outcomes()).toEqual(["EDITED"]);
    expect((await run(UPDATE, { input: { id: draft!.id, then: "the client's own result" } })).errors).toBeUndefined();
    expect(JSON.stringify(await validation())).not.toContain("ASSUMPTION");
  });

  it("leaves an approved case and the terms alone when the form is saved without a change", async () => {
    const { issue, cases: [draft] } = await generate([item(1)]);
    await run(UPDATE, { input: { id: draft!.id, isApproved: true } });
    const terms = async () => (await prisma.issue.findUniqueOrThrow({ where: { id: issue.id } })).termsVersion;
    const before = await terms();
    expect((await run(UPDATE, { input: form(draft!) })).errors).toBeUndefined();
    expect((await prisma.testCase.findUniqueOrThrow({ where: { id: draft!.id } })).isApproved).toBe(true);
    expect(await terms()).toBe(before);
  });

  it.each(["approved as written", "approved after an edit"])("does not ask again for a criterion whose case was %s", async (how) => {
    const { issue, first } = await approvedFirst();
    if (how === "approved after an edit") await run(UPDATE, { input: { id: first.id, then: "the client's own result", isApproved: true } });
    completeAI.mockResolvedValueOnce(reply([item(3, { description: "AC 2: others are refused by role" })]));
    const again = await run(GENERATE, { id: issue.id });
    expect(again.errors).toBeUndefined();
    expect(completeAI).toHaveBeenCalledTimes(1);
    expect(completeAI.mock.calls[0]![0].messages[0].content).toContain("Already covered by existingCases: AC 1.");
    expect((again.data!.generateTestCases as Draft[]).map((row) => row.title).sort()).toEqual(["Case number 1", "Case number 3"]);
  });

  it("asks again when the criterion behind an approved case was replaced", async () => {
    const { issue } = await approvedFirst();
    await prisma.issue.update({ where: { id: issue.id }, data: { description: "Export it.\n\n## Acceptance criteria\n- Export as PDF\n- Others get an error" } });
    completeAI.mockResolvedValue(reply([item(3, { description: "AC 2: others are refused by role" })]));
    expect((await run(GENERATE, { id: issue.id })).errors?.[0]?.message).toBe("The AI skipped acceptance criteria 1. Try again.");
  });

  it("keeps the current drafts when the AI has nothing to add", async () => {
    const { issue, cases } = await generate([item(1), item(2)]);
    await run(UPDATE, { input: { id: cases[0]!.id, isApproved: true } });
    for (const answer of [reply([]), reply([item(1)])]) {
      completeAI.mockReset();
      completeAI.mockResolvedValueOnce(answer);
      expect((await run(GENERATE, { id: issue.id })).errors?.[0]?.extensions?.code).toBe("NOTHING_TO_ADD");
      expect(completeAI).toHaveBeenCalledTimes(1);
      expect(await prisma.testCase.count({ where: { issueId: issue.id } })).toBe(2);
    }
  });

  it("saves one set of drafts when two generations run at once", async () => {
    const issue = await newIssue(owner.id);
    let waiting = 0, release = () => {};
    const both = new Promise<void>((resolve) => { release = resolve; });
    completeAI.mockImplementation(async () => {
      const n = ++waiting * 10;
      if (waiting === 2) release();
      await both;
      return reply([item(n), item(n + 1), item(n + 2)]);
    });
    const results = await Promise.all([run(GENERATE, { id: issue.id }), run(GENERATE, { id: issue.id })]);
    expect(results.flatMap((result) => result.errors?.map((error) => error.extensions?.code) ?? [])).toEqual(["CONFLICT"]);
    expect(await prisma.testCase.count({ where: { issueId: issue.id } })).toBe(3);
  });

  it("records the prompt version that wrote the draft, not the current one", async () => {
    const { cases: [fresh, old] } = await generate([item(1), item(2)]);
    expect(JSON.parse(fresh!.validation).draft.promptVersion).toBe(CRITERIA_PROMPT_VERSION);
    await prisma.testCase.update({ where: { id: old!.id }, data: { validation: { version: 1, draft: { technique: "role", basis: { kind: "CLIENT" }, promptVersion: "criteria-old" } } } });
    for (const { id } of [fresh!, old!]) await run(UPDATE, { input: { id, isApproved: true } });
    const rows = await prisma.criteriaFeedback.findMany({ where: { clientId: owner.id } });
    expect(Object.fromEntries(rows.map((row) => [row.testCaseId, row.promptVersion]))).toEqual({ [fresh!.id]: CRITERIA_PROMPT_VERSION, [old!.id]: "criteria-old" });
  });
});
