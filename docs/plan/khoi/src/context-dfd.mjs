const dir = new URL("../", import.meta.url).pathname;
const file = "03b-context-dfd";
const W = 1440, H = 1250;
const cx = 650, cy = 580, rx = 160, ry = 118;
const topY = (x) => cy - ry * Math.sqrt(1 - ((x - cx) / rx) ** 2);
const botY = (x) => cy + ry * Math.sqrt(1 - ((x - cx) / rx) ** 2);
const leftX = (y) => cx - rx * Math.sqrt(1 - ((y - cy) / ry) ** 2);
const rightX = (y) => cx + rx * Math.sqrt(1 - ((y - cy) / ry) ** 2);

const boxes = [
  { name: "CLIENT", x: 0, y: 100, w: 160, h: 140 },
  { name: "DEVELOPER", x: 0, y: 900, w: 160, h: 140 },
  { name: "ADMINISTRATOR", x: 1000, y: 250, w: 170, h: 90 },
  { name: "EVM WALLET", sub: "Browser / Thirdweb In-App", x: 1250, y: 530, w: 175, h: 60 },
  { name: "BASE SEPOLIA", sub: "Chain RPC / USDC token", x: 1250, y: 605, w: 175, h: 60 },
  { name: "MULTISIG SAFES", sub: "Arbiter / Owner / Fee (2-of-3)", x: 1250, y: 680, w: 175, h: 60 },
  { name: "GITHUB", sub: "OAuth / Git / Webhooks", x: 1250, y: 760, w: 175, h: 70 },
  { name: "AI PROVIDER", sub: "OpenAI-compatible API", x: 1250, y: 850, w: 175, h: 60 },
  { name: "OBJECT STORAGE", sub: "AWS S3", x: 1250, y: 930, w: 175, h: 60 },
  { name: "ALERT RECEIVER", sub: "Webhook", x: 1250, y: 1010, w: 175, h: 50 },
];

const flows = [];
const add = (label, pts, toSystem) => flows.push({ label, pts: toSystem ? pts : [...pts].reverse() });
const pairs = (list) => list.flatMap(([n, a, b]) => (b ? [[`${n}.1 ${a}`, true], [`${n}.2 ${b}`, false]] : [[`${n} ${a}`, true]]));

const clientRight = pairs([
  [1, "Sign-in Request (SIWE Signature)", "Sign-in Result / Session"],
  [2, "Bounty Posting Request (Brief, Criteria, Budget, Source)", "Posted Bounty & Suggested Test Cases"],
  [3, "Applicant List Request", "Applicants & Developer Profiles"],
  [4, "Developer Selection Request", "Reservation & Funding Intent"],
]);
clientRight.forEach(([label, out], j) => {
  const y = 112 + 16 * j, x = 610 - 10 * j;
  add(label, [[160, y], [x, y], [x, topY(x)]], out);
});
const clientTop = pairs([
  [8, "Workroom Message", "Workroom Messages & Notifications"],
  [9, "Dispute / Settlement Proposal", "Dispute Status & Final Ruling"],
]);
clientTop.forEach(([label, out], i) => {
  const bx = 20 + 35 * i, y = 15 + 15 * i, x = 650 - 10 * i;
  add(label, [[bx, 100], [bx, y], [x, y], [x, topY(x)]], out);
});
const clientBottom = [["5 Escrow Deposit Transaction Hash", true], ...pairs([
  [6, "Submission & Test Result Request", "Submissions & Test Results"],
  [7, "Review Decision / Release or Refund Request", "Escrow & Payment Status"],
])];
clientBottom.forEach(([label, out], k) => {
  const bx = 120 - 25 * k, y = 505 + 14 * k;
  add(label, [[bx, 240], [bx, y], [leftX(y), y]], out);
});

const devTop = pairs([
  [10, "Sign-in Request (SIWE Signature)", "Sign-in Result / Session"],
  [11, "Bounty Search & Filter Request", "Bounty Listings & Details"],
  [12, "Bounty Application / Reuse Proposal", "Application Status & Assignment"],
]);
devTop.forEach(([label, out], m) => {
  const bx = 25 + 22 * m, y = 575 + 14 * m;
  add(label, [[bx, 900], [bx, y], [leftX(y), y]], out);
});
const devRight = pairs([
  [13, "Delivery Submission (PR Link / Patch)", "Submission Feedback"],
  [14, "Test Run Request", "Test Run Results"],
  [15, "Withdrawal / Overdue Payout Request", "Payout Status & Withdrawable Balance"],
]);
devRight.forEach(([label, out], j) => {
  const y = 915 + 15 * j, x = 544 + 10 * j;
  add(label, [[160, y], [x, y], [x, botY(x)]], out);
});
const devBottom = pairs([
  [16, "Workroom Message / Dispute Evidence", "Messages, Notifications & Dispute Status"],
  [17, "Profile & Credential Update", "Public Profile"],
]);
devBottom.forEach(([label, out], i) => {
  const bx = 140 - 30 * i, y = 1055 + 15 * i, x = 610 + 10 * i;
  add(label, [[bx, 1040], [bx, y], [x, y], [x, botY(x)]], out);
});

const adminTop = pairs([[18, "Authentication Request", "Authentication Result"]]);
adminTop.forEach(([label, out], i) => {
  const bx = 1100 - 30 * i, y = 165 + 15 * i, x = 670 + 10 * i;
  add(label, [[bx, 250], [bx, y], [x, y], [x, topY(x)]], out);
});
const adminLeft = pairs([
  [19, "Dispute Case Request", "Case Evidence & AI Analysis"],
  [20, "Ruling Draft", "Safe Transaction Export (JSON)"],
]);
adminLeft.forEach(([label, out], j) => {
  const y = 265 + 15 * j, x = 690 + 10 * j;
  add(label, [[1000, y], [x, y], [x, topY(x)]], out);
});
const adminBottom = pairs([
  [21, "User & Bounty Moderation Request", "Moderation Result"],
  [22, "Operations Status Request", "Indexer & Job Status"],
]);
adminBottom.forEach(([label, out], k) => {
  const bx = 1020 + 25 * k, y = 490 + 15 * k;
  add(label, [[bx, 340], [bx, y], [rightX(y), y]], out);
});

const straight = [
  ["23.1 SIWE Message / Prepared Transaction", false, 552],
  ["23.2 Signature / Signed Transaction", true, 568],
  ["24.1 RPC Query / Log Scan Request", false, 620],
  ["24.2 Escrow Events, Balances & Allowance", true, 636],
];
for (const [label, toSystem, y] of straight) add(label, [[1250, y], [rightX(y), y]], toSystem);
const below = [
  ["25.1 Signed Ruling / Admin Call / Fee Claim", true, 698],
  ["25.2 Platform Fee Transfer", false, 718],
  ["26.1 OAuth / Repository Request", false, 775],
  ["26.2 Account Link & Repository Source", true, 795],
  ["27 Pull Request Webhook Event", true, 815],
  ["28.1 Scope Check / Test Generation / Dispute Context", false, 868],
  ["28.2 Advisory AI Output", true, 888],
  ["29.1 File Upload / Read Request", false, 948],
  ["29.2 Stored File & Signed URL", true, 968],
  ["30 Operations Alert", false, 1035],
];
below.forEach(([label, toSystem, y], i) => {
  const x = 770 - 12 * i;
  add(label, [[1250, y], [x, y], [x, botY(x)]], toSystem);
});

const r = (n) => Math.round(n * 10) / 10;
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const labelAt = (pts) => {
  let best = null;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const len = Math.abs(b[0] - a[0]);
    if (a[1] === b[1] && (!best || len > best.len)) best = { len, x: (a[0] + b[0]) / 2, y: a[1] };
  }
  return best;
};

const svg = [];
const cells = [];
let id = 2;
const font = "Arial, Helvetica, sans-serif";
svg.push(`<rect width="${W}" height="${H}" fill="#fff"/>`);
svg.push(`<defs><marker id="a" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#000"/></marker></defs>`);

svg.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#fff" stroke="#000" stroke-width="1.3"/>`);
svg.push(`<text x="${cx}" y="${cy + 6}" font-family="${font}" font-size="18" font-weight="bold" text-anchor="middle">SYSTEM</text>`);
cells.push(`<mxCell id="${id++}" value="&lt;b&gt;SYSTEM&lt;/b&gt;" style="ellipse;whiteSpace=wrap;html=1;fontSize=18;fontFamily=Arial;strokeColor=#000000;fillColor=#FFFFFF;" vertex="1" parent="1"><mxGeometry x="${cx - rx}" y="${cy - ry}" width="${rx * 2}" height="${ry * 2}" as="geometry"/></mxCell>`);

for (const b of boxes) {
  svg.push(`<rect x="${b.x + 0.5}" y="${b.y + 0.5}" width="${b.w}" height="${b.h}" fill="#fff" stroke="#000" stroke-width="1.3"/>`);
  const my = b.y + b.h / 2;
  svg.push(`<text x="${b.x + b.w / 2}" y="${b.sub ? my - 2 : my + 5}" font-family="${font}" font-size="14" font-weight="bold" text-anchor="middle">${esc(b.name)}</text>`);
  if (b.sub) svg.push(`<text x="${b.x + b.w / 2}" y="${my + 14}" font-family="${font}" font-size="11" text-anchor="middle">${esc(b.sub)}</text>`);
  const value = esc(`<b>${b.name}</b>${b.sub ? `<br><span style="font-size:11px">${b.sub}</span>` : ""}`);
  cells.push(`<mxCell id="${id++}" value="${value}" style="rounded=0;whiteSpace=wrap;html=1;fontSize=14;fontFamily=Arial;strokeColor=#000000;fillColor=#FFFFFF;" vertex="1" parent="1"><mxGeometry x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" as="geometry"/></mxCell>`);
}

for (const f of flows) {
  const pts = f.pts.map(([x, y]) => [r(x), r(y)]);
  svg.push(`<polyline points="${pts.map((p) => p.join(",")).join(" ")}" fill="none" stroke="#000" stroke-width="1" marker-end="url(#a)"/>`);
  const [s, ...rest] = pts;
  const t = rest.pop();
  cells.push(`<mxCell id="${id++}" value="" style="endArrow=block;endFill=1;endSize=5;html=1;rounded=0;strokeColor=#000000;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="${s[0]}" y="${s[1]}" as="sourcePoint"/><mxPoint x="${t[0]}" y="${t[1]}" as="targetPoint"/>${rest.length ? `<Array as="points">${rest.map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`).join("")}</Array>` : ""}</mxGeometry></mxCell>`);
  const l = labelAt(pts);
  svg.push(`<text x="${r(l.x)}" y="${l.y - 3}" font-family="${font}" font-size="11" text-anchor="middle">${esc(f.label)}</text>`);
  cells.push(`<mxCell id="${id++}" value="${esc(f.label)}" style="text;html=1;align=center;verticalAlign=bottom;fontSize=11;fontFamily=Arial;spacing=0;" vertex="1" parent="1"><mxGeometry x="${r(l.x - 170)}" y="${l.y - 16}" width="340" height="14" as="geometry"/></mxCell>`);
}

const lg = { x: 300, y: 1120, w: 640, h: 115 };
svg.push(`<rect x="${lg.x + 0.5}" y="${lg.y + 0.5}" width="${lg.w}" height="${lg.h}" fill="#fff" stroke="#000" stroke-width="1"/>`);
svg.push(`<ellipse cx="${lg.x + 85}" cy="${lg.y + 35}" rx="40" ry="22" fill="#fff" stroke="#000"/>`);
svg.push(`<line x1="${lg.x + 260}" y1="${lg.y + 35}" x2="${lg.x + 360}" y2="${lg.y + 35}" stroke="#000" marker-end="url(#a)"/>`);
svg.push(`<rect x="${lg.x + 500.5}" y="${lg.y + 13.5}" width="80" height="45" fill="#fff" stroke="#000"/>`);
for (const [x, t] of [[85, "System"], [310, "Data flow"], [540, "Actor"]]) svg.push(`<text x="${lg.x + x}" y="${lg.y + 77}" font-family="${font}" font-size="12" text-anchor="middle">${t}</text>`);
const note = "n.1 = request sent by the initiator, n.2 = its response; a single number = one-way flow";
svg.push(`<text x="${lg.x + lg.w / 2}" y="${lg.y + 102}" font-family="${font}" font-size="12" text-anchor="middle">${note}</text>`);
cells.push(`<mxCell id="${id++}" value="" style="rounded=0;whiteSpace=wrap;html=1;strokeColor=#000000;fillColor=#FFFFFF;" vertex="1" parent="1"><mxGeometry x="${lg.x}" y="${lg.y}" width="${lg.w}" height="${lg.h}" as="geometry"/></mxCell>`);
cells.push(`<mxCell id="${id++}" value="" style="ellipse;whiteSpace=wrap;html=1;strokeColor=#000000;fillColor=#FFFFFF;" vertex="1" parent="1"><mxGeometry x="${lg.x + 45}" y="${lg.y + 13}" width="80" height="44" as="geometry"/></mxCell>`);
cells.push(`<mxCell id="${id++}" value="" style="endArrow=block;endFill=1;endSize=5;html=1;rounded=0;strokeColor=#000000;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="${lg.x + 260}" y="${lg.y + 35}" as="sourcePoint"/><mxPoint x="${lg.x + 360}" y="${lg.y + 35}" as="targetPoint"/></mxGeometry></mxCell>`);
cells.push(`<mxCell id="${id++}" value="" style="rounded=0;whiteSpace=wrap;html=1;strokeColor=#000000;fillColor=#FFFFFF;" vertex="1" parent="1"><mxGeometry x="${lg.x + 500}" y="${lg.y + 13}" width="80" height="45" as="geometry"/></mxCell>`);
for (const [x, t] of [[85, "System"], [310, "Data flow"], [540, "Actor"]]) cells.push(`<mxCell id="${id++}" value="${t}" style="text;html=1;align=center;fontSize=12;fontFamily=Arial;" vertex="1" parent="1"><mxGeometry x="${lg.x + x - 50}" y="${lg.y + 64}" width="100" height="18" as="geometry"/></mxCell>`);
cells.push(`<mxCell id="${id++}" value="${note}" style="text;html=1;align=center;fontSize=12;fontFamily=Arial;" vertex="1" parent="1"><mxGeometry x="${lg.x + 10}" y="${lg.y + 89}" width="${lg.w - 20}" height="18" as="geometry"/></mxCell>`);

await Bun.write(`${dir}${file}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${svg.join("")}</svg>\n`);
await Bun.write(`${dir}${file}.drawio`, `<mxfile host="app.diagrams.net"><diagram name="Context Diagram" id="${file}"><mxGraphModel grid="0" page="1" pageScale="1" pageWidth="${W}" pageHeight="${H}"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join("")}</root></mxGraphModel></diagram></mxfile>\n`);
const png = Bun.spawnSync(["rsvg-convert", "-z", "2", "-o", `${dir}${file}.png`, `${dir}${file}.svg`]);
if (png.exitCode !== 0) throw new Error(png.stderr.toString());
