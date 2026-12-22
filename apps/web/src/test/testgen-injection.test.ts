import { describe, expect, it } from "vitest";
import { buildCriteriaMessages } from "@bloody-roar/shared/testgen";

const buildTestgenMessages = (task: Record<string, unknown>) => buildCriteriaMessages({ task, category: "FEATURE" });

const task = { title: "Range check", description: "inRange must accept both ends" };

describe("buildTestgenMessages", () => {
  it("sends the task as JSON", () => {
    expect(buildTestgenMessages(task)[1]!.content).toBe(JSON.stringify(task));
  });

  it("requires coverage of each supplied acceptance criterion", () => {
    const criteria = ["Refund a cancelled order", "Reject a second refund"];
    const [system, user] = buildTestgenMessages({ ...task, acceptanceCriteria: criteria });
    expect(system!.content).toContain("Every listed acceptance criterion must be covered by at least one case");
    expect(system!.content).toContain("description starts with AC <n>:");
    expect(system!.content).toContain("cover related criteria together and name every covered AC number");
    expect(user!.content).toContain(criteria[0]);
    expect(user!.content).toContain(criteria[1]);
    const [withoutCriteria] = buildTestgenMessages(task);
    expect(withoutCriteria!.content).not.toContain("AC <n>:");
    expect(buildTestgenMessages({ ...task, acceptanceCriteria: [] })[0]?.content).toBe(withoutCriteria!.content);
  });
});
