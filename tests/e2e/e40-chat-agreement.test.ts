import { beforeAll, expect, test } from "bun:test";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { createEvidence, raiseDispute } from "./harness/dispute";
import { fixture } from "./harness/fixture";
import { fund, walletOf } from "./harness/funding";
import { gqlAs } from "./harness/gql";
import { ack, connectSocket } from "./harness/socket";
import { login } from "./harness/wallet";
import { submitWork } from "./harness/work";

beforeAll(() => assertTestDatabase(process.env.TEST_DATABASE_URL));

test("E40: client and developer pin a chat agreement, and the admin sees it on the dispute", async () => {
  const f = await fixture();
  await fund(f);
  const developer = await connectSocket((await login(walletOf(f, f.developer))).cookie);
  try {
    expect(await ack(developer, "task:join", f.issueId)).toBeUndefined();
    expect(await ack(developer, "message:send", { issueId: f.issueId, content: "Agreed: the CSV export drops the legacy column", type: "TEXT" })).toBeUndefined();
  } finally {
    developer.close();
  }
  const { id } = await f.prisma.message.findFirstOrThrow({ where: { issueId: f.issueId, content: "Agreed: the CSV export drops the legacy column" } });

  expect((await gqlAs(f.developer, `mutation($id: ID!) { proposeAgreement(messageId: $id) { id } }`, { id })).errors).toBeUndefined();
  expect((await gqlAs(f.developer, `mutation($id: ID!) { confirmAgreement(messageId: $id) { id } }`, { id })).errors?.[0]?.extensions?.code).toBe("FORBIDDEN");
  expect((await gqlAs(f.client, `mutation($id: ID!) { confirmAgreement(messageId: $id) { id } }`, { id })).errors).toBeUndefined();

  await submitWork(f, "Export without the legacy column");
  await raiseDispute(f, f.client, (await createEvidence(f, f.client, "The export is missing a column.")).id);
  expect((await gqlAs(f.client, `mutation($id: ID!) { proposeAgreement(messageId: $id) { id } }`, { id })).errors?.[0]?.extensions?.code).toBe("INVALID_STATE");

  const result = await gqlAs(f.admin, `query { adminDisputes { issueId agreements { messageId proposedBy confirmedBy } } }`);
  const dispute = (result.data?.adminDisputes as Array<{ issueId: string; agreements: unknown[] }>).find((d) => d.issueId === f.issueId);
  expect(dispute?.agreements).toEqual([{ messageId: id, proposedBy: "Developer", confirmedBy: "Client" }]);
}, 180_000);
