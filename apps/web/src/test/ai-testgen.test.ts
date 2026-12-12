import { describe, expect, it, vi } from "vitest";
import { schema } from "../graphql/schema";
import { client } from "./helpers/users";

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
  when: "they pay with an expired card",
  then: "the payment is declined and the cart is kept",
  priority: "NORMAL",
  isEdgeCase: false,
});

// Calls a mutation resolver directly; the GraphQL engine instance differs between test and schema modules.
function callGenerate(db: unknown) {
  const field = schema.getMutationType()?.getFields().generateTestCases;
  if (!field?.resolve) throw new Error("no resolver for generateTestCases");
  return field.resolve({} as never, { issueId: "issue-1" }, { db, user: client } as never, {} as never);
}

describe("generateTestCases context (AI-10)", () => {
  it("sends the task's GitHub repository to the model and stores the drafts unapproved", async () => {
    completeAI.mockResolvedValueOnce({
      text: JSON.stringify({ testCases: [draft("Expired card"), draft("Cart kept"), draft("Retry allowed")] }),
    });
    const created: Array<Record<string, unknown>> = [];
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      issue: { findUnique: vi.fn().mockResolvedValue({ clientId: client.id, status: "OPEN" }) },
      fundingReservation: { findFirst: vi.fn().mockResolvedValue(null) },
      testCase: {
        deleteMany: vi.fn((_args: unknown) => Promise.resolve({ count: 0 })),
        createMany: vi.fn((args: { data: Array<Record<string, unknown>> }) => {
          created.push(...args.data);
          return Promise.resolve({ count: args.data.length });
        }),
        findMany: vi.fn((_args: unknown) => Promise.resolve([])),
      },
    };
    const db = {
      sourceSnapshot: { findUnique: vi.fn().mockResolvedValue(null) },
      issue: {
        findUnique: vi.fn((_args: unknown) =>
          Promise.resolve({
            id: "issue-1",
            clientId: "client-1",
            status: "OPEN",
            title: "Checkout",
            description: "Card payments for the checkout flow.\n\n## Acceptance criteria\n- Decline an expired card.\n- Keep the cart after a failed payment.",
            category: "FEATURE",
            requiredSkills: ["TypeScript"],
            githubRepo: repo,
          }),
        ),
      },
      $transaction: vi.fn((run: (client: typeof tx) => unknown) => run(tx)),
    };

    await callGenerate(db);

    const userMessage = completeAI.mock.calls[0]?.[0].messages[1].content as string;
    expect(userMessage).toContain(repo);
    expect(JSON.parse(userMessage).acceptanceCriteria).toEqual(["Decline an expired card.", "Keep the cart after a failed payment."]);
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
      issue: { findUnique: vi.fn().mockResolvedValue({ clientId: client.id, status: "OPEN" }) },
      fundingReservation: { findFirst: vi.fn().mockResolvedValue(null) },
      sourceSnapshot: { findUnique: vi.fn().mockResolvedValue(source) },
      testCase: {
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        create: vi.fn().mockResolvedValue({ id: "case" }),
        update: vi.fn().mockResolvedValue({}),
        createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => { created.push(...data); return { count: data.length }; }),
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const db = {
      issue: { findUnique: async () => ({ id: "issue-1", clientId: client.id, status: "OPEN", title: "Add feature", description: "Add a useful feature to checkout.", category, requiredSkills: [], githubRepo: null }) },
      sourceSnapshot: { findUnique: async () => source },
      $transaction: (run: (client: typeof tx) => unknown) => run(tx),
    };
    await callGenerate(db);
    expect(created).toHaveLength(3);
    expect(created.every((item) => !("testCode" in item) && !("testFilePath" in item) && !("expectBaseFail" in item))).toBe(true);
    expect(tx.testCase.create).not.toHaveBeenCalled();
    expect(queueBaseCheck).not.toHaveBeenCalled();
    expect(completeAI.mock.calls[0]![0].messages[1].content).not.toContain("source-only");
  });
});
