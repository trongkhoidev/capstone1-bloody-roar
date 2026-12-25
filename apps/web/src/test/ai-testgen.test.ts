import { afterAll, describe, expect, it, vi } from "vitest";
import { schema } from "../graphql/schema";
import { client } from "./helpers/users";
import { randomUUID } from "node:crypto";
import { prisma } from "@bloody-roar/database";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { releasedSourceSecurity } from "./helpers/source-security";

const { completeAI, queueBaseCheck } = vi.hoisted(() => ({ completeAI: vi.fn(), queueBaseCheck: vi.fn() }));
vi.mock("../ai/model-router", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("../ai/model-router")),
  completeAI,
}));
vi.mock("../lib/test-runs", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("../lib/test-runs")),
  queueBaseCheck,
}));

const repo = "https://github.com/acme/checkout";
const draft = (title: string) => ({
  title,
  description: "A checkout attempt with an expired card is declined.",
  given: "a signed-in client with a cart",
  when: `they pay with an expired card (${title})`,
  then: "the payment is declined and the cart is kept",
  priority: "NORMAL",
  isEdgeCase: false,
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("generateTestCases concurrent changes", () => {
  afterAll(() => prisma.$disconnect());
  it.each(["terms", "ready"])("preserves earlier drafts when %s changes during AI generation", async (change) => {
    assertTestDatabase(process.env.TEST_DATABASE_URL);
    completeAI.mockReset();
    const wallet = randomUUID();
    const owner = await prisma.user.create({ data: { walletAddress: wallet, role: "CLIENT" } });
    const token = await prisma.token.create({ data: { name: "Concurrent drafts", symbol: "CD", address: wallet, decimals: 6, chainId: 31337 } });
    const issue = await prisma.issue.create({ data: { title: "Concurrent AI drafts", description: "Keep existing checkout tests", category: "BUG_FIX", clientId: owner.id, tokenId: token.id, bountyAmount: 1 } });
    try {
      await prisma.sourceSnapshot.create({ data: { issueId: issue.id, status: "PENDING" } });
      await prisma.testCase.create({ data: { ...draft("Existing draft"), priority: "NORMAL", issueId: issue.id, source: "AI", isApproved: false } });
      const before = await prisma.testCase.findMany({ where: { issueId: issue.id } });
      completeAI.mockImplementationOnce(async () => {
        if (change === "terms") await prisma.issue.update({ where: { id: issue.id }, data: { termsVersion: { increment: 1 } } });
        else await prisma.sourceSnapshot.update({ where: { issueId: issue.id }, data: { ...releasedSourceSecurity, status: "READY", framework: "VITEST" } });
        return { text: JSON.stringify({ testCases: [draft("New draft one"), draft("New draft two"), draft("New draft three")] }) };
      });
      const resolve = schema.getMutationType()!.getFields().generateTestCases!.resolve!;
      await expect(resolve({}, { issueId: issue.id }, { db: prisma, user: owner } as never, {} as never)).rejects.toMatchObject({ extensions: { code: change === "terms" ? "CONFLICT" : "BUG_BRIEF_REQUIRED" } });
      expect(await prisma.testCase.findMany({ where: { issueId: issue.id } })).toEqual(before);
    } finally {
      await prisma.issue.delete({ where: { id: issue.id } });
      await prisma.token.delete({ where: { id: token.id } });
      await prisma.user.delete({ where: { id: owner.id } });
      completeAI.mockReset();
    }
  });
});

// Calls a mutation resolver directly; the GraphQL engine instance differs between test and schema modules.
function callGenerate(db: unknown, user = client, args: Record<string, unknown> = {}) {
  const field = schema.getMutationType()?.getFields().generateTestCases;
  if (!field?.resolve) throw new Error("no resolver for generateTestCases");
  return field.resolve({} as never, { issueId: "issue-1", ...args }, { db, user } as never, {} as never);
}

describe("generateTestCases context (AI-10)", () => {
  it.each([
    ["AC 1", "AC 3", 2],
    ["AC 1, AC 2", "AC 3", null],
    ["AC 1, 2", "AC 3", null],
    ["AC 1 and 2", "AC3", null],
    ["AC 1-3", "AC 3", null],
    ["AC 1-2", "AC 1", 3],
    ["AC 1-999999", "AC 3", null],
    ["AC 1 & 2", "AC 3", null],
    ["AC 1–3", "AC 3", null],
    ["AC 1 to 3", "AC 3", null],
  ] as const)("requires complete coverage for %s and %s", async (first, second, missing) => {
    const owner = { ...client, id: randomUUID() };
    completeAI.mockReset();
    completeAI.mockResolvedValueOnce({
      text: JSON.stringify({ testCases: [
        { ...draft("Expired card"), description: `${first}: Decline the card and keep the cart.` },
        { ...draft("Retry allowed"), description: `${second}: Allow another payment attempt.` },
        { ...draft("Retry declined"), description: `${second.toLowerCase()}: Decline another expired card.` },
      ] }),
    });
    const created: Array<Record<string, unknown>> = [];
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      issue: { findUnique: vi.fn().mockResolvedValue({ clientId: owner.id, status: "OPEN" }), findUniqueOrThrow: vi.fn().mockResolvedValue({ termsVersion: 1 }) },
      fundingReservation: { findFirst: vi.fn().mockResolvedValue(null) },
      sourceSnapshot: { findUnique: vi.fn().mockResolvedValue(null) },
      testCase: {
        count: vi.fn().mockResolvedValue(0),
        deleteMany: vi.fn((_args: unknown) => Promise.resolve({ count: 0 })),
        createMany: vi.fn((args: { data: Array<Record<string, unknown>> }) => {
          created.push(...args.data);
          return Promise.resolve({ count: args.data.length });
        }),
        findMany: vi.fn((_args: unknown) => Promise.resolve([])),
      },
    };
    const db = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      testCase: { findMany: vi.fn().mockResolvedValue([]) },
      attachment: { findMany: vi.fn().mockResolvedValue([]) },
      sourceSnapshot: { findUnique: vi.fn().mockResolvedValue(null) },
      issue: {
        findUnique: vi.fn((_args: unknown) =>
          Promise.resolve({
            id: "issue-1",
            termsVersion: 1,
            clientId: owner.id,
            status: "OPEN",
            title: "Checkout",
            description: "Card payments for the checkout flow.\n\n## Acceptance criteria\n- Decline an expired card.\n- Keep the cart after a failed payment.\n- Allow another payment attempt.",
            category: "FEATURE",
            requiredSkills: ["TypeScript"],
            githubRepo: repo,
          }),
        ),
      },
      $transaction: vi.fn((run: (client: typeof tx) => unknown) => run(tx)),
    };

    if (missing) {
      await expect(callGenerate(db, owner)).rejects.toMatchObject({ extensions: { code: "AI_INVALID_RESPONSE" }, message: `The AI skipped acceptance criteria ${missing}. Try again.` });
      expect(tx.testCase.deleteMany).not.toHaveBeenCalled();
      expect(created).toEqual([]);
      return;
    }
    await callGenerate(db, owner);

    const userMessage = completeAI.mock.calls[0]?.[0].messages[1].content as string;
    expect(userMessage).toContain(repo);
    expect(JSON.parse(userMessage).acceptanceCriteria).toEqual(["Decline an expired card.", "Keep the cart after a failed payment.", "Allow another payment attempt."]);
    expect(created).toHaveLength(3);
    expect(created.every((row) => row.source === "AI" && row.isApproved === false)).toBe(true);
  });

  it.each([
    ["a FEATURE with a detected framework", "FEATURE", "VITEST"],
    ["a BUG_FIX without a detected framework", "BUG_FIX", null],
  ])("stores text drafts for %s and sends no source", async (_name, category, framework) => {
    completeAI.mockClear();
    queueBaseCheck.mockClear();
    completeAI.mockResolvedValueOnce({ text: JSON.stringify({ testCases: ["Case one", "Case two", "Case three"].map((title) => ({ ...draft(title), testCode: "test()", testFilePath: "__bloodyroar__/feature.test.ts" })) }) });
    const created: Array<Record<string, unknown>> = [];
    const source = { status: "READY", securityStatus: "PASSED", contentHash: "b".repeat(64), securityReport: { version: "a".repeat(64), contentHash: "b".repeat(64), complete: true, findings: [], engines: { gitleaks: "fixture", clamav: "fixture" }, issues: [], scanMs: 1 }, framework, context: "src/feature.ts\n\n--- src/feature.ts ---\nexport const marker = 'source-only';", sha256: "hash" };
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      issue: { findUnique: vi.fn().mockResolvedValue({ clientId: client.id, status: "OPEN" }), findUniqueOrThrow: vi.fn().mockResolvedValue({ termsVersion: 1 }) },
      fundingReservation: { findFirst: vi.fn().mockResolvedValue(null) },
      sourceSnapshot: { findUnique: vi.fn().mockResolvedValue(source) },
      testCase: {
        count: vi.fn().mockResolvedValue(0),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        create: vi.fn().mockResolvedValue({ id: "case" }),
        update: vi.fn().mockResolvedValue({}),
        createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => { created.push(...data); return { count: data.length }; }),
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const db = {
      issue: { findUnique: async () => ({ id: "issue-1", termsVersion: 1, clientId: client.id, status: "OPEN", title: "Add feature", description: "Add a useful feature to checkout.", category, requiredSkills: [], githubRepo: null }) },
      sourceSnapshot: { findUnique: async () => source },
      testCase: { findMany: async () => [] },
      attachment: { findMany: async () => [] },
      $queryRaw: async () => [],
      $transaction: (run: (client: typeof tx) => unknown) => run(tx),
    };
    await callGenerate(db);
    expect(created).toHaveLength(3);
    expect(created.every((item) => !("testCode" in item) && !("testFilePath" in item) && !("expectBaseFail" in item))).toBe(true);
    expect(tx.testCase.create).not.toHaveBeenCalled();
    expect(queueBaseCheck).not.toHaveBeenCalled();
    expect(completeAI.mock.calls[0]![0].messages[1].content).not.toContain("source-only");
    completeAI.mockResolvedValueOnce({ text: JSON.stringify({ testCases: [draft("Case one")] }) });
    await callGenerate(db, client, { useSource: true });
    expect(completeAI.mock.calls[1]![0].messages[1].content).toContain("source-only");
  });
});
