const path = require("path");
const pptxgen = require("pptxgenjs");

const OUT = path.join(__dirname, "submit-document", "tram", "15. C1SE25_DefenseSlides_BloodyRoar_ver1.2.pptx");
const APPLY_THEME = process.env.PPTX_APPLY_THEME;

const THEME = {
  name: "Bloody-Roar",
  headFontFace: "Cambria",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "1C1B1F", lt1: "FFFFFF", dk2: "3A2E33", lt2: "F6EEEF",
    accent1: "B3122E", accent2: "D99A2B", accent3: "4A5A73", accent4: "2E7D5B",
    accent5: "7A6F73", accent6: "E8D5D8", hlink: "B3122E", folHlink: "7A6F73",
  },
};
const HEX = THEME.colors;

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE";
pres.title = "Bloody-Roar - Defense Slides (draft v1.1)";
pres.author = "Tram, Nguyen Thi Bao";
pres.company = "Team C1SE.25, International School, Duy Tan University";
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const C = pres.SchemeColor;
const FOOT = "Team C1SE.25 · Bloody-Roar · Defense draft v1.2 (6 Dec 2026)";

pres.defineSlideMaster({
  title: "Dark title",
  background: { color: C.text1 },
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 2.2, w: 11.7, h: 1.4, fontSize: 44, bold: true, color: C.background1, fontFace: THEME.headFontFace, align: "left", valign: "bottom", margin: 0 }, text: "" } },
    { placeholder: { options: { name: "body", type: "body", x: 0.8, y: 3.8, w: 11.7, h: 2.6, fontSize: 18, color: C.accent6, align: "left", valign: "top", margin: 0 }, text: "" } },
  ],
});
pres.defineSlideMaster({
  title: "Title only",
  background: { color: C.background1 },
  margin: [0.5, 0.6, 0.7, 0.6],
  objects: [
    { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.4, w: 12.1, h: 0.9, fontSize: 36, bold: true, color: C.text1, fontFace: THEME.headFontFace, align: "left", valign: "middle", margin: 0 }, text: "" } },
    { text: { text: FOOT, options: { x: 0.6, y: 6.95, w: 9, h: 0.3, fontSize: 10, color: C.accent5, margin: 0 } } },
  ],
  slideNumber: { x: 12.2, y: 6.95, w: 0.5, h: 0.3, fontSize: 10, color: C.accent5, align: "right" },
});

function slide(title, section) {
  const s = pres.addSlide({ masterName: "Title only", sectionTitle: section });
  s.addText(title, { placeholder: "title" });
  return s;
}
function text(s, t, o) { s.addText(t, Object.assign({ isTextBox: true, fontSize: 16, color: C.text1, valign: "top", margin: 0 }, o)); }
function card(s, x, y, w, h, fill) {
  s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.12, fill: { color: fill || C.background2 }, line: { type: "none" } });
}
function dot(s, x, y, label, fill) {
  s.addShape(pres.shapes.OVAL, { x, y, w: 0.6, h: 0.6, fill: { color: fill || C.accent1 }, line: { type: "none" } });
  s.addText(label, { isTextBox: true, x, y, w: 0.6, h: 0.6, fontSize: 16, bold: true, color: C.background1, align: "center", valign: "middle", margin: 0 });
}
function bullets(items, size) {
  return items.map((t, i) => ({ text: t, options: { bullet: true, breakLine: i < items.length - 1, paraSpaceAfter: 8, fontSize: size || 16 } }));
}

pres.addSection({ title: "Opening" });
let s = pres.addSlide({ masterName: "Dark title", sectionTitle: "Opening" });
s.addText("Bloody-Roar", { placeholder: "title" });
s.addText([
  { text: "A decentralized bounty marketplace with escrow payments", options: { fontSize: 24, color: C.background1, breakLine: true } },
  { text: " ", options: { fontSize: 10, breakLine: true } },
  { text: "Team C1SE.25 · Capstone Project 1 · Defense, 15 Dec 2026", options: { breakLine: true } },
  { text: "Mentors: Hoang, Le Kim · Sanh, Tran Kim", options: { breakLine: true } },
  { text: "International School, Duy Tan University" },
], { placeholder: "body" });
s.addNotes("Draft v1.2 by Tram, 6 Dec 2026. Open with the question on the next slide: who pays first?");

s = slide("Five members, one product", "Opening");
const team = [
  ["Khoi", "Nguyen Trong", "Scrum Master, Backend Lead, AI Engineer"],
  ["Kien", "Nguyen Huu Tam", "Smart Contract Engineer"],
  ["Hieu", "Do Van", "Backend Engineer, front-end support"],
  ["Han", "Doan Thi Ngoc", "UI/UX Designer, QA"],
  ["Tram", "Nguyen Thi Bao", "UI/UX Designer, Tester"],
];
team.forEach(([first, last, role], i) => {
  const x = 0.6 + i * 2.46;
  card(s, x, 1.7, 2.2, 3.9);
  s.addShape(pres.shapes.OVAL, { x: x + 0.6, y: 2.0, w: 1.0, h: 1.0, fill: { color: i === 0 ? C.accent1 : C.accent3 }, line: { type: "none" } });
  text(s, first[0], { x: x + 0.6, y: 2.0, w: 1.0, h: 1.0, fontSize: 32, bold: true, color: C.background1, align: "center", valign: "middle", fontFace: THEME.headFontFace });
  text(s, first, { x: x + 0.15, y: 3.2, w: 1.9, h: 0.45, fontSize: 20, bold: true, align: "center" });
  text(s, last, { x: x + 0.15, y: 3.65, w: 1.9, h: 0.35, fontSize: 14, color: C.accent5, align: "center" });
  text(s, role, { x: x + 0.15, y: 4.2, w: 1.9, h: 1.2, fontSize: 14, align: "center" });
});
text(s, "Members also worked outside their main role: Han built backend modules, Kien built the chat inbox, Tram checked the prototype screens against the new business rules (#12, Section 2.1).",
  { x: 0.6, y: 5.9, w: 12.1, h: 0.7, fontSize: 14, color: C.text2 });

pres.addSection({ title: "Product" });
s = slide("Freelance work has a trust problem: who pays first?", "Product");
[["If the client pays first", "The developer may disappear or deliver poor work, and the client loses the money."],
 ["If the client pays at the end", "The client may take the code, cancel the job and pay nothing."]].forEach(([h, b], i) => {
  const x = 0.6 + i * 6.15;
  card(s, x, 1.7, 5.95, 2.6);
  text(s, h, { x: x + 0.35, y: 1.95, w: 5.3, h: 0.5, fontSize: 22, bold: true, color: C.accent1, fontFace: THEME.headFontFace });
  text(s, b, { x: x + 0.35, y: 2.6, w: 5.3, h: 1.5, fontSize: 18 });
});
card(s, 0.6, 4.6, 12.1, 1.9, C.text1);
text(s, "10–20%", { x: 0.95, y: 4.8, w: 3.2, h: 1.0, fontSize: 54, bold: true, color: C.accent2, fontFace: THEME.headFontFace });
text(s, "fee taken by central platforms such as Upwork and Fiverr", { x: 0.95, y: 5.8, w: 3.4, h: 0.6, fontSize: 12, color: C.accent6 });
text(s, "They act as the escrow middleman, decide disputes on their own and show users little of how a decision was made.",
  { x: 4.6, y: 4.95, w: 7.8, h: 1.3, fontSize: 18, color: C.background1, valign: "middle" });

s = slide("Our answer: escrow in a contract, rules in the open", "Product");
const sol = [
  ["1", "Wallet identity", "Sign-in with a wallet (SIWE); Google sign-in through an in-app wallet."],
  ["2", "Escrow contract", "The client deposits USDC into the contract; payout is a separate claim by the developer."],
  ["3", "Chat and evidence per issue", "Private chat, files and submissions stay with the issue they belong to."],
  ["4", "Bounded disputes", "Fixed evidence and challenge windows; an Arbiter Safe can only rule inside them."],
];
sol.forEach(([n, h, b], i) => {
  const x = 0.6 + (i % 2) * 6.15, y = 1.7 + Math.floor(i / 2) * 2.45;
  card(s, x, y, 5.95, 2.2);
  dot(s, x + 0.35, y + 0.35, n);
  text(s, h, { x: x + 1.2, y: y + 0.38, w: 4.5, h: 0.5, fontSize: 20, bold: true });
  text(s, b, { x: x + 1.2, y: y + 0.95, w: 4.5, h: 1.1, fontSize: 16, color: C.text2 });
});
s.addNotes("AI features are advisory only: they never move money (README, #4).");

s = slide("One bounty, from posting to payout", "Product");
const steps = [["Post", "Client posts a bounty with acceptance criteria"], ["Select", "Developers apply; client picks one"],
  ["Fund", "Client deposits bounty + 10% fee into escrow"], ["Submit", "Developer submits work or a GitHub PR"],
  ["Review", "Client reviews within 7 days of the latest submission"], ["Claim", "Developer claims the payout from the contract"]];
steps.forEach(([h, b], i) => {
  const x = 0.6 + i * 2.06;
  card(s, x, 2.0, 1.86, 3.0, i === 2 || i === 5 ? C.accent6 : C.background2);
  dot(s, x + 0.63, 2.25, String(i + 1), i === 2 || i === 5 ? C.accent1 : C.accent3);
  text(s, h, { x: x + 0.1, y: 3.0, w: 1.66, h: 0.45, fontSize: 18, bold: true, align: "center" });
  text(s, b, { x: x + 0.12, y: 3.5, w: 1.62, h: 1.4, fontSize: 14, align: "center", color: C.text2 });
});
text(s, "Other endings (#2, UC-03 to UC-05): missed delivery refunds the client, both sides can settle by agreement, and a dispute goes to the Arbiter Safe.",
  { x: 0.6, y: 5.45, w: 12.1, h: 0.8, fontSize: 16, color: C.text2 });
s.addNotes("Actor names: D-21 uses Guest, User, Admin, Arbiter Safe; diagrams still say Client and Developer (#15 F-07, F-18). Align before the defense.");

pres.addSection({ title: "Design" });
s = slide("Architecture: web, API, worker and contract", "Design");
const boxes = [
  [0.6, 1.8, "Web app", "Next.js 14 · thirdweb wallet · interface for all roles"],
  [4.75, 1.8, "API", "GraphQL Yoga + Pothos · SIWE sessions"],
  [8.9, 1.8, "Database", "PostgreSQL + Prisma · 40 models, 28 enums"],
  [0.6, 4.2, "Worker", "Indexer, notices, test runs in a Docker sandbox"],
  [4.75, 4.2, "Escrow contract", "Solidity 0.8.24 · local Hardhat chain; target Base Sepolia"],
  [8.9, 4.2, "Arbiter Safe", "Rules on disputes inside the contract's time windows"],
];
boxes.forEach(([x, y, h, b], i) => {
  card(s, x, y, 3.85, 1.95, i === 4 ? C.text1 : C.background2);
  text(s, h, { x: x + 0.3, y: y + 0.25, w: 3.25, h: 0.5, fontSize: 20, bold: true, color: i === 4 ? C.accent2 : C.text1 });
  text(s, b, { x: x + 0.3, y: y + 0.8, w: 3.25, h: 1.0, fontSize: 14, color: i === 4 ? C.background1 : C.text2 });
});
[[4.45, 2.78], [8.6, 2.78], [4.45, 5.18], [8.6, 5.18]].forEach(([x, y]) =>
  s.addShape(pres.shapes.LINE, { x, y, w: 0.3, h: 0, line: { color: C.accent5, width: 2, endArrowType: "triangle" } }));
text(s, "The backend prepares a transaction, the user signs it in the wallet, and the interface waits for the chain before reporting success.",
  { x: 0.6, y: 6.35, w: 12.1, h: 0.5, fontSize: 14, color: C.text2 });
s.addNotes("Schema on origin/main eae113a (6 Dec 2026): 40 models, 28 enums, 47 migrations; matches the ERD, #1 and #5. #4 still says 38 / 25 (#15 F-17).");

s = slide("Money rules, checked against the code", "Design");
const stats = [["10%", "Platform fee, paid by the client", "100 USDC bounty → 110 USDC deposit"],
  ["50%", "Reuse price of a listed bounty", "100 → 50 + 5 fee = 55 USDC deposit"],
  ["7 days", "Review window", "From the latest submission (F-05)"]];
stats.forEach(([n, h, b], i) => {
  const x = 0.6 + i * 4.1;
  card(s, x, 1.7, 3.9, 2.7);
  text(s, n, { x: x + 0.3, y: 1.9, w: 3.3, h: 1.0, fontSize: 54, bold: true, color: C.accent1, fontFace: THEME.headFontFace });
  text(s, h, { x: x + 0.3, y: 2.95, w: 3.3, h: 0.45, fontSize: 18, bold: true });
  text(s, b, { x: x + 0.3, y: 3.45, w: 3.3, h: 0.8, fontSize: 14, color: C.text2 });
});
card(s, 0.6, 4.7, 12.1, 1.9, C.text1);
text(s, "Dispute timing", { x: 0.95, y: 4.9, w: 3, h: 0.5, fontSize: 20, bold: true, color: C.accent2 });
[["72 h", "evidence"], ["7 days", "challenge"], ["24 h", "final notice"], ["30 days", "arbiter stall → 50/50"]].forEach(([n, l], i) => {
  const x = 0.95 + i * 2.95;
  text(s, n, { x, y: 5.4, w: 2.7, h: 0.6, fontSize: 28, bold: true, color: C.background1, fontFace: THEME.headFontFace });
  text(s, l, { x, y: 6.0, w: 2.7, h: 0.4, fontSize: 14, color: C.accent6 });
});
s.addNotes("Fee follows decision D-33. Source: #15 Section 4, Shared Figures.");

pres.addSection({ title: "Quality" });
s = slide("Testing: contract, end to end and the interface", "Quality");
const tests = [["44", "contract tests passing", "Hardhat (#1, #5, #9); fuzz 4/4, invariant 3/3 (#14)"],
  ["45", "end-to-end tests passing", "33 files, full money flow on a local chain, 4 Dec 2026"],
  ["296", "manual test cases", "250 Pass, 7 Fail, 2 Blocked, 37 Not Run (#9 v1.2)"],
  ["21", "local AI Guard checks", "20 patterns + 1 seed-phrase check; model optional"]];
tests.forEach(([n, h, b], i) => {
  const x = 0.6 + (i % 2) * 3.1, y = 1.7 + Math.floor(i / 2) * 2.45;
  card(s, x, y, 2.9, 2.25);
  text(s, n, { x: x + 0.3, y: y + 0.2, w: 2.4, h: 0.9, fontSize: 44, bold: true, color: C.accent1, fontFace: THEME.headFontFace });
  text(s, h, { x: x + 0.3, y: y + 1.05, w: 2.4, h: 0.45, fontSize: 16, bold: true });
  text(s, b, { x: x + 0.3, y: y + 1.5, w: 2.4, h: 0.7, fontSize: 12, color: C.text2 });
});
card(s, 7.0, 1.7, 5.7, 4.7, C.background2);
text(s, "Client flow test report (US-103)", { x: 7.35, y: 1.95, w: 5.0, h: 0.5, fontSize: 20, bold: true });
s.addText(bullets([
  "40 client scenarios, from sign-in to payout, on commit f9583a5.",
  "32 Pass; 8 Pass on the automated part with a manual MetaMask or visual check pending.",
  "No product defect found by the automated suites; cited by #9 Test Report v1.2.",
  "US-103 is In Progress until the manual checks are filled in.",
]), { isTextBox: true, x: 7.35, y: 2.6, w: 5.0, h: 3.6, color: C.text1, valign: "top", margin: 0 });
s.addNotes("Contract and manual figures come from #9 v1.2 (build 252a500, retest a73a8a2); e2e from #1 and the US-103 report (4 Dec). Re-run on the agreed reference commit before the defense (#15 F-11).");

pres.addSection({ title: "Process" });
s = slide("Nine sprints tracked on one Jira board", "Process");
const labels = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9"];
const done = [10, 9, 9, 11, 10, 15, 9, 20, 10];
const total = [10, 9, 9, 11, 10, 15, 9, 30, 19];
s.addChart(pres.charts.BAR, [
  { name: "Done", labels, values: done },
  { name: "Open", labels, values: total.map((t, i) => t - done[i]) },
], {
  x: 0.6, y: 1.6, w: 7.6, h: 4.9, barDir: "col", barGrouping: "stacked",
  chartColors: [HEX.accent1, HEX.accent5], showValue: true, dataLabelPosition: "ctr", dataLabelFormatCode: "0;;;",
  dataLabelColor: HEX.lt1, dataLabelFontSize: 11, dataLabelFontFace: "+mn-lt",
  showLegend: true, legendPos: "b", legendFontSize: 12, legendFontFace: "+mn-lt", legendColor: HEX.dk2,
  catAxisLabelColor: HEX.dk2, valAxisLabelColor: HEX.accent5, catAxisLabelFontFace: "+mn-lt", valAxisLabelFontFace: "+mn-lt",
  catAxisLabelFontSize: 12, valAxisLabelFontSize: 11,
  valGridLine: { color: "E6E1E2", size: 0.5 }, catGridLine: { style: "none" },
  showTitle: true, title: "Jira issues per sprint, 6 Dec 2026", titleFontSize: 14, titleColor: HEX.dk1, titleFontFace: "+mn-lt",
});
card(s, 8.6, 1.6, 4.1, 4.9, C.background2);
text(s, "165", { x: 8.9, y: 1.8, w: 3.5, h: 0.9, fontSize: 48, bold: true, color: C.accent1, fontFace: THEME.headFontFace });
text(s, "issues on the board", { x: 8.9, y: 2.7, w: 3.5, h: 0.4, fontSize: 16, bold: true });
s.addText(bullets([
  "Sprints since 18 Aug 2026; Sprint 9 runs 8–15 Dec.",
  "Decisions D-01 to D-33 recorded with their reason (#10).",
  "Sprints 1–6 were entered after the fact; from Sprint 7 the board is updated live.",
], 14), { isTextBox: true, x: 8.9, y: 3.3, w: 3.5, h: 3.0, color: C.text1, valign: "top", margin: 0 });
s.addNotes("Sprint 8 is 20 of 30 Done on 6 Dec and closes 7 Dec; update the chart after the Sprint 8 review. US-37 and US-85 leave Sprint 9 by CR-09 (#1 v2.3; Jira not yet moved, #15 F-25). Source: #12 v3.3 Section 3.");

s = slide("Live demonstration on a local chain", "Process");
const demo = ["Client signs in and posts a bounty", "Developer applies; client selects", "Client funds escrow (110 USDC)",
  "Developer submits work", "Client approves; developer claims", "Optional: open a dispute"];
demo.forEach((t, i) => {
  const x = 0.6 + (i % 3) * 4.1, y = 1.8 + Math.floor(i / 3) * 2.2;
  card(s, x, y, 3.9, 1.9);
  dot(s, x + 0.3, y + 0.3, String(i + 1), i === 5 ? C.accent5 : C.accent1);
  text(s, t, { x: x + 1.1, y: y + 0.3, w: 2.6, h: 1.3, fontSize: 18 });
});
text(s, "Backup: a recorded run of the same steps in case the local chain fails during the defense.",
  { x: 0.6, y: 6.3, w: 12.1, h: 0.5, fontSize: 14, color: C.text2 });
s.addNotes("Demo on the local Hardhat chain as proposed in #10, Q4. Who drives the demo: team to decide.");

pres.addSection({ title: "Closing" });
s = slide("What we learned and what comes next", "Closing");
card(s, 0.6, 1.7, 5.95, 4.9);
text(s, "Lessons", { x: 0.95, y: 1.95, w: 5.3, h: 0.5, fontSize: 22, bold: true, color: C.accent1, fontFace: THEME.headFontFace });
s.addText(bullets([
  "Handle money as exact integers, never floating point.",
  "A shared rule only works when it is written down (decision log).",
  "Small pull requests are reviewed faster and break less.",
  "Move a story to In Progress the day work starts.",
]), { isTextBox: true, x: 0.95, y: 2.6, w: 5.3, h: 3.8, color: C.text1, valign: "top", margin: 0 });
card(s, 6.75, 1.7, 5.95, 4.9, C.text1);
text(s, "Next steps", { x: 7.1, y: 1.95, w: 5.3, h: 0.5, fontSize: 22, bold: true, color: C.accent2, fontFace: THEME.headFontFace });
s.addText(bullets([
  "Run on Base Sepolia, then a main network after a contract audit.",
  "Google sign-in for users without a crypto wallet.",
  "Safer chat files: deep scanning, reports, blocking.",
  "AI review report per delivery that cites the code it checked.",
]), { isTextBox: true, x: 7.1, y: 2.6, w: 5.3, h: 3.8, color: C.background1, valign: "top", margin: 0 });

s = pres.addSlide({ masterName: "Dark title", sectionTitle: "Closing" });
s.addText("Thank you", { placeholder: "title" });
s.addText([
  { text: "Questions and answers", options: { fontSize: 24, color: C.background1, breakLine: true } },
  { text: " ", options: { fontSize: 10, breakLine: true } },
  { text: "github.com/trongkhoidev/capstone1-bloody-roar" },
], { placeholder: "body" });

(async () => {
  await pres.writeFile({ fileName: OUT });
  if (APPLY_THEME) {
    const { applyTheme } = require(APPLY_THEME);
    await applyTheme(OUT, THEME);
  }
  console.log("saved", OUT);
})();
