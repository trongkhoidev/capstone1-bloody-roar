import { chromium } from "../../../node_modules/.bun/playwright-core@1.64.1/node_modules/playwright-core/index.mjs";

const schemaPath = Bun.argv[2] ?? "packages/database/prisma/schema.prisma";
const outDir = import.meta.dir;
const src = await Bun.file(schemaPath).text();

const GROUPS = [
  { key: "1-identity", title: "Identity, profile and reputation", fill: "#e8f0fe", models: ["User", "Session", "AuthChallenge", "Attestation", "Review", "Location", "Skill"] },
  { key: "2-marketplace", title: "Marketplace, delivery and sandbox", fill: "#fff4dc", models: ["Issue", "Token", "Application", "IssueComment", "IssueView", "IssueSimilarity", "TestCase", "Submission", "SourceSnapshot", "TestRun"] },
  { key: "3-communication", title: "Conversations, files and notifications", fill: "#e6f6ea", models: ["Conversation", "ConversationParticipant", "Message", "Attachment", "Notification"] },
  { key: "4-escrow", title: "Escrow projection and chain sync", fill: "#f3e8fd", models: ["FundingReservation", "TransactionIntent", "ChainEvent", "ProjectionCheckpoint", "EscrowProjection", "SettlementProposal", "RulingRecord", "ClaimableBalance", "ContractConfig", "ReconciliationFinding"] },
  { key: "5-dispute-audit", title: "Disputes, AI and audit", fill: "#fde8e8", models: ["Dispute", "EvidenceManifest", "RulingDraft", "AILog", "AdminLog", "GithubWebhookDelivery"] },
];

const LOGICAL: [string, string, string, boolean, boolean][] = [
  ["FundingReservation", "issueId", "Issue", false, false],
  ["FundingReservation", "applicationId", "Application", false, false],
  ["FundingReservation", "clientId", "User", false, false],
  ["FundingReservation", "developerId", "User", false, false],
  ["TransactionIntent", "userId", "User", false, false],
  ["TransactionIntent", "issueId", "Issue", true, false],
  ["EscrowProjection", "issueId", "Issue", true, true],
  ["EscrowProjection", "reservationId", "FundingReservation", true, true],
  ["ChainEvent", "escrowIdHash", "EscrowProjection", true, false],
  ["RulingRecord", "escrowIdHash", "EscrowProjection", false, false],
  ["SettlementProposal", "escrowIdHash", "EscrowProjection", false, false],
  ["ReconciliationFinding", "escrowIdHash", "EscrowProjection", true, false],
  ["EvidenceManifest", "disputeId", "Dispute", true, false],
  ["EvidenceManifest", "issueId", "Issue", false, false],
  ["RulingDraft", "issueId", "Issue", false, false],
  ["RulingDraft", "draftedById", "User", false, false],
  ["EvidenceManifest", "submittedById", "User", false, false],
  ["AILog", "issueId", "Issue", true, false],
  ["AILog", "disputeId", "Dispute", true, false],
];

type Field = { name: string; type: string; optional: boolean; list: boolean; attrs: string };
type Model = { name: string; fields: Field[]; pk: Set<string>; uk: Set<string>; fk: Map<string, string> };
type Rel = { child: string; parent: string; field: string; optional: boolean; unique: boolean; logical: boolean };

const enums = new Set([...src.matchAll(/^enum (\w+)/gm)].map((m) => m[1]));
const models = new Map<string, Model>();
for (const [, name, body] of src.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
  const m: Model = { name, fields: [], pk: new Set(), uk: new Set(), fk: new Map() };
  for (const raw of body.split("\n")) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (!line) continue;
    const block = line.match(/^@@(id|unique)\(\[([^\]]+)\]/);
    if (block) {
      const cols = block[2].split(",").map((c) => c.trim());
      if (block[1] === "id") cols.forEach((c) => m.pk.add(c));
      else if (cols.length === 1) m.uk.add(cols[0]);
      continue;
    }
    if (line.startsWith("@@")) continue;
    const f = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/);
    if (!f) continue;
    const [, fname, type, list, opt, attrs] = f;
    m.fields.push({ name: fname, type, optional: !!opt, list: !!list, attrs });
    if (/@id\b/.test(attrs)) m.pk.add(fname);
    if (/@unique\b/.test(attrs)) m.uk.add(fname);
    const rel = attrs.match(/fields:\s*\[([^\]]+)\]/);
    if (rel) rel[1].split(",").forEach((c) => m.fk.set(c.trim(), type));
  }
  models.set(name, m);
}

const rels: Rel[] = [];
for (const m of models.values())
  for (const [col, parent] of m.fk) {
    const f = m.fields.find((x) => x.name === col)!;
    rels.push({ child: m.name, parent, field: col, optional: f.optional, unique: m.uk.has(col), logical: false });
  }
for (const [child, field, parent, optional, unique] of LOGICAL) {
  models.get(child)!.fk.set(field, parent);
  rels.push({ child, parent, field, optional, unique, logical: true });
}

const grouped = GROUPS.flatMap((g) => g.models);
const missing = [...models.keys()].filter((n) => !grouped.includes(n));
if (missing.length || grouped.length !== models.size) throw new Error(`group mismatch: ${missing.join(", ")}`);

const MAX_FIELDS = 12;
const isScalar = (f: Field) => !models.has(f.type);
const keyOf = (m: Model, f: Field) =>
  [m.pk.has(f.name) && "PK", m.fk.has(f.name) && "FK", !m.pk.has(f.name) && m.uk.has(f.name) && "UK"].filter(Boolean).join(", ");

function entity(m: Model, mode: "full" | "keys" | "stub") {
  const scalars = m.fields.filter(isScalar);
  const rank = (f: Field) =>
    m.pk.has(f.name) ? 0 : m.fk.has(f.name) ? 1 : m.uk.has(f.name) ? 2 : enums.has(f.type) ? 3 : /^(createdAt|updatedAt)$/.test(f.name) ? 6 : f.optional ? 5 : 4;
  let picked = scalars.filter((f) => mode === "full" || rank(f) <= (mode === "keys" ? 1 : 0));
  picked = [...picked].sort((a, b) => rank(a) - rank(b) || scalars.indexOf(a) - scalars.indexOf(b));
  const hidden = mode === "full" ? Math.max(0, picked.length - MAX_FIELDS) : 0;
  if (hidden) picked = picked.slice(0, MAX_FIELDS);
  const rows = picked.map((f) => {
    const type = `${f.type}${f.list ? "[]" : ""}`;
    const notes = [m.fk.has(f.name) && `ref ${m.fk.get(f.name)}${rels.find((r) => r.child === m.name && r.field === f.name)?.logical ? " (logical)" : ""}`, f.optional && "nullable"].filter(Boolean).join("; ");
    const k = keyOf(m, f);
    return `    ${type} ${f.name}${k ? ` ${k}` : ""}${notes ? ` "${notes}"` : ""}`;
  });
  if (hidden) rows.push(`    more fields "+${hidden} more, see Appendix A"`);
  return `  ${m.name} {\n${rows.join("\n")}\n  }`;
}

const relLine = (r: Rel) =>
  `  ${r.parent} ${r.optional ? "|o" : "||"}${r.logical ? ".." : "--"}${r.unique ? "o|" : "o{"} ${r.child} : "${r.field}"`;

function diagram(inGroup: string[], mode: "full" | "keys", fills: Map<string, string>) {
  const shown = rels.filter((r) => inGroup.includes(r.child) || inGroup.includes(r.parent));
  const stubs = [...new Set(shown.flatMap((r) => [r.child, r.parent]))].filter((n) => !inGroup.includes(n));
  const lines = ["erDiagram"];
  for (const n of inGroup) lines.push(entity(models.get(n)!, mode));
  for (const n of stubs) lines.push(entity(models.get(n)!, "stub"));
  lines.push(...shown.map(relLine));
  const classes = new Map<string, string[]>();
  for (const n of [...inGroup, ...stubs]) {
    const c = inGroup.includes(n) ? `g${fills.get(n)!.slice(1)}` : "ext";
    classes.set(c, [...(classes.get(c) ?? []), n]);
  }
  for (const [c, names] of classes) {
    const fill = c === "ext" ? "#f2f2f2" : `#${c.slice(1)}`;
    lines.push(`  classDef ${c} fill:${fill},stroke:${c === "ext" ? "#999" : "#455"}`);
    lines.push(`  class ${names.join(",")} ${c}`);
  }
  return lines.join("\n") + "\n";
}

const fillOf = new Map(GROUPS.flatMap((g) => g.models.map((n) => [n, g.fill] as const)));
const outputs = GROUPS.map((g) => ({ file: `erd-${g.key}`, title: `ERD ${g.key[0]}: ${g.title} (${g.models.length} models)`, text: diagram(g.models, "full", fillOf) }));
outputs.push({ file: "erd-0-overview", title: `ERD overview: ${models.size} models, ${rels.length} relationships`, text: diagram(grouped, "keys", fillOf) });
for (const o of outputs) await Bun.write(`${outDir}/${o.file}.mmd`, o.text);

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1600, height: 1000 } });
await page.setContent(`<html><body style="margin:0;background:#fff"><div id="out"></div>
<script type="module">
import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11.12.2/dist/mermaid.esm.min.mjs";
import elk from "https://cdn.jsdelivr.net/npm/@mermaid-js/layout-elk@0.2.0/dist/mermaid-layout-elk.esm.min.mjs";
mermaid.registerLayoutLoaders(elk);
mermaid.initialize({ startOnLoad: false, theme: "neutral", layout: "elk", er: { fontSize: 13 }, themeVariables: { fontFamily: "Arial" } });
window.renderErd = async (id, text) => (await mermaid.render(id, text)).svg;
window.ready = true;
</script></body></html>`);
await page.waitForFunction(() => (window as any).ready, null, { timeout: 60000 });
for (const o of outputs) {
  const svg: string = await page.evaluate(([id, t]) => (window as any).renderErd(id, t), [o.file.replace(/\W/g, "_"), o.text]);
  await Bun.write(`${outDir}/${o.file}.svg`, svg);
  await page.evaluate(([svg, title]) => {
    document.getElementById("out")!.innerHTML = `<div id="cap" style="display:inline-block;padding:24px;background:#fff;font-family:Arial"><div style="font-size:20px;font-weight:bold;margin-bottom:12px">${title}</div>${svg}<div style="font-size:12px;color:#555;margin-top:10px">Crow's foot notation. Solid line = Prisma foreign key. Dashed line = logical key stored as a string, no FK constraint. Grey boxes belong to another group. Source: packages/database/prisma/schema.prisma.</div></div>`;
    const s = document.querySelector("#cap svg") as SVGSVGElement;
    s.style.maxWidth = "none";
    s.setAttribute("width", String(s.viewBox.baseVal.width));
    s.setAttribute("height", String(s.viewBox.baseVal.height));
  }, [svg, o.title]);
  await page.locator("#cap").screenshot({ path: `${outDir}/${o.file}.png` });
  console.log(o.file, "ok");
}
await browser.close();
console.log(`models=${models.size} enums=${enums.size} relationships=${rels.length} (logical=${LOGICAL.length})`);
