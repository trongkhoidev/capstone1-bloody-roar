import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "../graphql/schema";
import { client } from "./helpers/users";

const { completeAI, aiRateLimit } = vi.hoisted(() => ({ completeAI: vi.fn(), aiRateLimit: vi.fn() }));
vi.mock("../ai/model-router", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("../ai/model-router")),
  completeAI,
}));
vi.mock("../lib/rate-limit", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("../lib/rate-limit")),
  aiRateLimit,
}));

const secret = ["sk-", "abcdefghijklmnopqrstuvwxyz012345"].join("");
const db = {
  issue: { findUnique: async () => ({ id: "issue-1", clientId: client.id, status: "OPEN", title: "Cart", description: "Cart totals", category: "FEATURE", requiredSkills: [] }) },
  sourceSnapshot: { findUnique: async () => null },
  testCase: { findMany: async () => [] },
  attachment: { findMany: async () => [] },
  $queryRaw: async () => [],
};

function callGenerate(args: Record<string, unknown>) {
  const field = schema.getMutationType()?.getFields().generateTestCases;
  if (!field?.resolve) throw new Error("no resolver for generateTestCases");
  return field.resolve({} as never, { issueId: "issue-1", ...args }, { db, user: client } as never, {} as never);
}

beforeEach(() => { completeAI.mockReset(); aiRateLimit.mockReset(); });

describe("generateTestCases hint (US-44)", () => {
  it("rejects a 501-character hint before using AI quota", async () => {
    await expect(callGenerate({ hint: "x".repeat(501) })).rejects.toMatchObject({ extensions: { code: "BAD_USER_INPUT" } });
    expect(completeAI).not.toHaveBeenCalled();
    expect(aiRateLimit).not.toHaveBeenCalled();
  });

  it("sends a masked hint to the model", async () => {
    completeAI.mockRejectedValueOnce(new Error("stop after inspecting prompt"));
    await expect(callGenerate({ hint: `  check totals, key=${secret}  ` })).rejects.toThrow();
    const prompt = completeAI.mock.calls[0]![0].messages[1].content as string;
    expect(prompt).not.toContain(secret);
    expect(JSON.parse(prompt)).toMatchObject({ clientHint: expect.stringContaining("check totals") });
    expect(aiRateLimit).toHaveBeenCalledOnce();
  });

  it("keeps the prompt unchanged without a hint", async () => {
    completeAI.mockRejectedValueOnce(new Error("stop after inspecting prompt"));
    await expect(callGenerate({})).rejects.toThrow();
    expect(Object.keys(JSON.parse(completeAI.mock.calls[0]![0].messages[1].content as string))).toEqual(["title", "description", "category", "requiredSkills"]);
  });
});
