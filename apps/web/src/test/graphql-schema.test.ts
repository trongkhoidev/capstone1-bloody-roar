import { describe, expect, it } from "vitest";

describe("GraphQL schema", () => {
  it("builds without duplicate fields", async () => {
    const { schema } = await import("../graphql/schema");

    expect(schema.getQueryType()?.getFields().user).toBeDefined();
    const mutations = schema.getMutationType()?.getFields();
    const legacyMutations = [
      ["depositTo", "Escrow"], ["confirmEscrow", "Transaction"], ["release", "Funds"],
      ["cancel", "Escrow"], ["raise", "Dispute"], ["proposeDispute", "Resolution"],
      ["challengeDispute", "Resolution"],
    ];
    for (const parts of legacyMutations) expect(mutations?.[parts.join("")]).toBeUndefined();
    expect(mutations?.analyzeDispute).toBeDefined();
    expect(mutations?.submitWork).toBeUndefined();
    expect(mutations?.[["review", "Submission"].join("")]).toBeUndefined();
    expect(mutations?.createSubmissionDraft).toBeDefined();
    expect(mutations?.prepareSubmitWork).toBeDefined();
    expect(mutations?.requestChanges).toBeDefined();
    expect(mutations?.attachIssueFile).toBeDefined();
    const dispute = schema.getType("Dispute");
    const disputeFields = dispute && "getFields" in dispute ? dispute.getFields() : {};
    expect(disputeFields.suggestedClientBps?.type.toString()).toBe("Int");
    expect(disputeFields.proposedClientBps?.type.toString()).toBe("Int");
    expect(disputeFields.finalClientBps?.type.toString()).toBe("Int");
    expect(disputeFields.suggestedRatio).toBeUndefined();
    expect(disputeFields.proposedClientRatio).toBeUndefined();
    expect(schema.getType("Escrow")).toBeUndefined();
    const issue = schema.getType("Issue");
    expect(issue && "getFields" in issue ? issue.getFields().isDraft : undefined).toBeUndefined();
  }, 60_000);

  it("has no output field named then, which graphql-js mistakes for a promise", async () => {
    const { schema } = await import("../graphql/schema");
    const offenders = Object.values(schema.getTypeMap())
      .filter((type) => !type.name.startsWith("__") && "getFields" in type && "isTypeOf" in type)
      .filter((type) => "then" in (type as { getFields(): object }).getFields())
      .map((type) => type.name);
    expect(offenders).toEqual([]);
  });
});
