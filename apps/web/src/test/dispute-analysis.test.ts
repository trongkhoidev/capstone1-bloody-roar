import { describe, expect, it, vi } from "vitest";
import { schema } from "../graphql/schema";

function callAnalysis(count = 1, found = true) {
  const dispute = { id: "dispute-1", status: "OPEN", aiStatus: "QUEUED" };
  const db = { dispute: {
    findUnique: vi.fn().mockResolvedValue(found ? dispute : null),
    updateMany: vi.fn().mockResolvedValue({ count }),
    findUniqueOrThrow: vi.fn().mockResolvedValue(dispute),
  } };
  const field = schema.getMutationType()?.getFields().analyzeDispute;
  if (!field?.resolve) throw new Error("analyzeDispute resolver missing");
  const user = { id: "admin-1", role: "ADMIN" };
  return { db, result: field.resolve({} as never, { issueId: "issue-1" }, { db, user } as never, {} as never) };
}

describe("advisory dispute analysis", () => {
  it("queues a dispute with one conditional write", async () => {
    const { db, result } = callAnalysis();
    await expect(result).resolves.toMatchObject({ id: "dispute-1", aiStatus: "QUEUED" });
    expect(db.dispute.updateMany).toHaveBeenCalledTimes(1);
    expect(db.dispute.updateMany.mock.calls[0]![0].data).toEqual({ aiStatus: "QUEUED" });
  });

  it("reports a concurrent claim", async () => {
    await expect(callAnalysis(0).result).rejects.toMatchObject({ extensions: { code: "DISPUTE_ALREADY_CHANGING" } });
  });

  it("rejects missing disputes", async () => {
    await expect(callAnalysis(0, false).result).rejects.toMatchObject({ extensions: { code: "NOT_FOUND" } });
  });
});
