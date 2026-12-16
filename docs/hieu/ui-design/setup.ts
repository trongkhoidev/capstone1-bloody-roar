import { fixture } from "../harness/fixture";
import { fund } from "../harness/funding";
import { submitWork, releaseFunds } from "../harness/work";
import { createEvidence, raiseDispute, waitForPhase } from "../harness/dispute";
import { gqlAs } from "../harness/gql";
import { waitFor } from "../harness/waitFor";

type F = Awaited<ReturnType<typeof fixture>>;
const must = async (p: ReturnType<typeof gqlAs>, what: string) => { const r = await p; if (r.errors?.length) throw new Error(`${what}: ${r.errors[0]!.message}`); return r.data!; };
const rename = (f: F, title: string, description: string, requiredSkills: string[], category = "BUG_FIX") =>
  f.prisma.issue.update({ where: { id: f.issueId }, data: { title, description, requiredSkills, category: category as never } });
const say = async (room: string, lines: Array<[F["client"], string]>) => {
  for (const [user, text] of lines) await must(gqlAs(user, `mutation($id: ID!, $text: String!) { sendMessage(conversationId: $id, content: $text) { id } }`, { id: room, text }), "send");
};

const open = await fixture();
await rename(open, "Fix race condition in WebSocket reconnect handler", "When the network drops for less than two seconds, the client opens a second socket and receives every message twice. Reconnect must reuse the pending socket and replay only missed events.\n\nScope: apps/web/src/socket/client.ts and its tests.", ["TypeScript", "Socket.IO"]);
await gqlAs(open.client, `mutation($id: String!) { generateTestCases(issueId: $id) { id } }`, { id: open.issueId });
const roomA = (await must(gqlAs(open.client, `mutation($id: ID!) { openApplicationChat(applicationId: $id) }`, { id: open.applicationId }), "open chat")).openApplicationChat as string;
await say(roomA, [[open.client, "Hi Bob, how would you test the reconnect path?"], [open.developer, "I would add a Vitest case that drops the socket for 1.5 s and checks that each event arrives once."], [open.client, "Sounds good. Please also cover the replay cursor."]]);
const roomB = (await must(gqlAs(open.client, `mutation($id: ID!) { openApplicationChat(applicationId: $id) }`, { id: open.rivalApplicationId }), "open chat B")).openApplicationChat as string;
await say(roomB, [[open.rival, "I fixed a similar reconnect bug last month and can start today."]]);

const funded = await fixture();
await rename(funded, "Add CSV export to the payout history page", "Clients need to export their payout history as CSV with date, bounty, amount and transaction hash columns.", ["React", "TypeScript"], "FEATURE");
await fund(funded);
const work = (await must(gqlAs(funded.client, `mutation($id: ID!) { workConversation(issueId: $id) }`, { id: funded.issueId }), "work room")).workConversation as string;
await say(work, [[funded.client, "Escrow is funded. Please include the transaction hash column."], [funded.developer, "Will do. I will share a draft with tests tomorrow."]]);

const submitted = await fixture();
await rename(submitted, "Paginate the admin user list with a cursor", "The admin user list loads every user at once. Switch to cursor pagination with 25 rows per page.", ["GraphQL", "Prisma"], "FEATURE");
await fund(submitted);
await submitWork(submitted, "Replaced offset paging with a cursor on (createdAt, id), added a Load more button and two Vitest cases.");

const disputed = await fixture();
await rename(disputed, "Fix wrong fee rounding on small bounties", "Bounties under 1 USDC show a fee of 0.00. Round the 10% fee to 6 decimals and show it in the funding summary.", ["TypeScript"]);
await fund(disputed);
await submitWork(disputed, "Changed the fee display to six decimals.");
const manifest = await createEvidence(disputed, disputed.client, "The delivery only changes the label. The stored fee is still rounded to two decimals, so the acceptance criterion fails.");
await raiseDispute(disputed, disputed.client, manifest.id);
await waitForPhase(disputed, "DISPUTED");

const done = await fixture();
await rename(done, "Fix timezone bug in delivery deadline picker", "The deadline picker stores local midnight instead of UTC, so deadlines shift by up to 14 hours.", ["React", "date-fns"]);
await fund(done);
await submitWork(done, "Store the deadline as UTC end of day and show the local time beside it. Added tests for UTC+7 and UTC-10.");
await releaseFunds(done);
await waitFor(async () => (await done.prisma.issue.findUnique({ where: { id: done.issueId } }))?.status === "COMPLETED");

const elena = await done.prisma.user.findFirstOrThrow({ where: { walletAddress: { equals: done.accounts[9]!.toLowerCase(), mode: "insensitive" } } });
const reuse = await must(gqlAs(elena, `mutation($input: CreateIssueInput!) { createIssue(input: $input) { id } }`, { input: { title: "Deadline picker saves the wrong day in UTC+9", description: "Users in Tokyo report that a deadline set for Friday is saved as Thursday. It looks like the same timezone handling bug.", category: "BUG_FIX", bountyAmount: "100", tokenId: done.token.id, requiredSkills: ["React", "date-fns"] } }), "reuse issue");
const reuseId = (reuse.createIssue as { id: string }).id;
await done.prisma.issueSimilarity.upsert({ where: { issueId_similarIssueId: { issueId: reuseId, similarIssueId: done.issueId } }, create: { issueId: reuseId, similarIssueId: done.issueId, developerId: done.developer.id, score: 0.92 }, update: {} });

const ids = { open: open.issueId, roomA, funded: funded.issueId, submitted: submitted.issueId, disputed: disputed.issueId, done: done.issueId, reuse: reuseId,
  clientId: open.client.id, developerId: open.developer.id,
  accounts: { admin: open.accounts[1], client: open.accounts[2], developer: open.accounts[3], rival: open.accounts[4], outsider: open.accounts[7] } };
await Bun.write(new URL("./ids.json", import.meta.url), JSON.stringify(ids, null, 2));
console.log(ids);
process.exit(0);
