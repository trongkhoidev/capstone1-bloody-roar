import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { validTestPath } from "@bloody-roar/shared/test-runner";

const source = `src/quantity.ts

--- src/quantity.ts ---
export type QuantityResult =
  | { ok: true; quantity: number }
  | { ok: false; error: string };

export function parseQuantity(input: string): QuantityResult {
  const value = input.trim();
  if (!/^\\d+$/.test(value)) {
    return { ok: false, error: "Enter a positive whole number" };
  }

  const quantity = Number(value);
  if (!Number.isSafeInteger(quantity)) {
    return { ok: false, error: "Quantity is too large" };
  }

  return { ok: true, quantity };
}`;

async function smoke() {
  const mode = process.argv[2];
  assert(mode === "bdd" || mode === "executable", "Pass bdd or executable");
  const testUrl = process.env.TEST_DATABASE_URL;
  try {
    assertTestDatabase(testUrl);
  } catch {
    assert.fail("TEST_DATABASE_URL must point to a local PostgreSQL database ending in _test");
  }
  process.env.DATABASE_URL = testUrl;
  process.env.DIRECT_URL = testUrl;
  delete process.env.AI_BASE_URL;
  delete process.env.DEBUG_PRISMA;

  const provider = process.env.GROQ_API_KEY ? "groq" : "openai";
  if (provider === "groq") {
    process.env.GROQ_MODEL_TESTGEN = "openai/gpt-oss-20b";
    delete process.env.OPENAI_API_KEY;
  } else {
    assert(process.env.OPENAI_API_KEY, "Bun did not load a Groq or OpenAI API key");
    process.env.OPENAI_MODEL_TESTGEN = "gpt-4.1-nano";
  }

  const { prisma } = await import("@bloody-roar/database");
  const { schema } = await import("../src/graphql/schema");
  const resolve = schema.getMutationType()?.getFields().generateTestCases?.resolve;
  assert(resolve, "generateTestCases resolver is missing");
  const address = () => `0x${randomBytes(20).toString("hex")}`;
  try {
    const { user, token, issue } = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { role: "CLIENT", walletAddress: address() } });
      const token = await tx.token.create({ data: { symbol: "SMK", name: "AI smoke token", address: address(), decimals: 6, chainId: 31337 } });
      const issue = await tx.issue.create({ data: {
        clientId: user.id,
        tokenId: token.id,
        status: "OPEN",
        title: "Reject zero quantity",
        description: "Reject zero in parseQuantity. Preserve valid positive whole numbers.",
        category: "BUG_FIX",
        bountyAmount: 1,
        requiredSkills: [],
        ...(mode === "executable" ? { sourceSnapshot: { create: {
          status: "READY",
          framework: "VITEST",
          sha256: createHash("sha256").update(source).digest("hex"),
          context: source,
        } } } : {}),
      } });
      return { user, token, issue };
    });
    try {
      let generated: unknown;
      try {
        generated = await resolve(null, { issueId: issue.id }, { db: prisma, user }, {} as never);
      } catch (error) {
        const code = (error as { extensions?: { code?: string } } | null)?.extensions?.code;
        console.error("generateTestCases failed", code === "AI_INVALID_RESPONSE" || code === "AI_UNAVAILABLE" ? code : "");
      }
      const audit = await prisma.aILog.findFirst({
        where: { issueId: issue.id, task: "TESTGEN" },
        orderBy: { createdAt: "desc" },
        select: { provider: true, model: true, latencyMs: true, promptTokens: true, completionTokens: true, status: true, errorMessage: true },
      });
      const cases = await prisma.testCase.findMany({ where: { issueId: issue.id } });
      const baseChecks = await prisma.testRun.count({ where: { issueId: issue.id, kind: "BASE_CHECK", status: "QUEUED" } });
      const { errorMessage, ...usage } = audit ?? {};
      const providerError = errorMessage?.match(/^(HTTP \d{3}|request timed out|The provider returned an empty completion)$/)?.[0];
      console.log(JSON.stringify({ mode, cases: cases.length, baseChecks, ...usage, providerError }));
      assert(Array.isArray(generated) && generated.length === cases.length, "Expected generateTestCases to return the stored cases");
      assert(audit?.status === "SUCCESS" && audit.provider === provider, "Expected a successful provider audit");
      assert(cases.length >= 3 && cases.length <= 12, "Expected 3 to 12 cases");
      assert(cases.every((item) => item.source === "AI" && !item.isApproved), "Expected unapproved AI drafts");
      if (mode === "executable") {
        assert(cases.every((item) => item.testFilePath && validTestPath(item.testFilePath)), "Expected valid test paths");
        assert(cases.every((item) => item.testCode?.includes(`[TC:${item.id}]`) && !item.testCode.includes("[TC:{{ID}}]")), "Expected the persisted case ID in each test marker");
        assert(baseChecks === 1, "Expected one queued base check");
      } else {
        assert(cases.every((item) => item.testFilePath === null && item.testCode === null) && baseChecks === 0, "Expected BDD drafts only");
      }
      console.log("PASS", mode);
    } finally {
      await prisma.$transaction([
        prisma.aILog.deleteMany({ where: { issueId: issue.id } }),
        prisma.issue.delete({ where: { id: issue.id } }),
        prisma.token.delete({ where: { id: token.id } }),
        prisma.user.delete({ where: { id: user.id } }),
      ]);
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (process.env.AI_SMOKE === "1") {
  await smoke().catch((error: unknown) => {
    console.error(error instanceof assert.AssertionError ? error.message : "AI test generation smoke failed during setup, database access, or cleanup");
    process.exitCode = 1;
  });
}
