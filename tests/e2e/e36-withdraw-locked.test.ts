import { beforeAll, expect, test } from "bun:test";
import { assertTestDatabase } from "@bloody-roar/database/test-guard";
import { fixture } from "./harness/fixture";
import { fund } from "./harness/funding";
import { gqlAs } from "./harness/gql";
beforeAll(() => assertTestDatabase(process.env.TEST_DATABASE_URL));
const withdraw = (f: Awaited<ReturnType<typeof fixture>>) => gqlAs(f.developer, `mutation($id: ID!) { withdrawApplication(id: $id) { id } }`, { id: f.applicationId });
const expectLocked = async (f: Awaited<ReturnType<typeof fixture>>, start: string) => {
  const status = () => f.prisma.application.findUniqueOrThrow({ where: { id: f.applicationId } }).then((application) => application.status);
  expect(await status()).toBe(start);
  expect((await withdraw(f)).errors?.[0]?.extensions?.code).toBe("APPLICATION_NOT_WITHDRAWABLE");
  expect(await status()).toBe(start);
};
test("E36: a selected developer cannot withdraw while the reservation is pending", async () => {
  const f = await fixture();
  expect((await f.select(f.applicationId)).errors).toBeUndefined();
  await expectLocked(f, "PENDING");
  expect((await f.prisma.fundingReservation.findFirstOrThrow({ where: { issueId: f.issueId } })).status).toBe("AWAITING_FUNDING");
}, 120_000);
test("E36: a selected developer cannot withdraw once the reservation is funded", async () => {
  const f = await fixture();
  await fund(f);
  await expectLocked(f, "ACCEPTED");
}, 120_000);
