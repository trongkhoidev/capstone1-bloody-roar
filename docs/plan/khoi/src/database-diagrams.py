from collections import defaultdict
from pathlib import Path
import json
import math
import re
import subprocess

ROOT = Path(__file__).resolve().parents[4]
OUT = Path(__file__).resolve().parent.parent
PRISMA = ROOT / "packages/database"
sql = subprocess.check_output(
    [PRISMA / "node_modules/.bin/prisma", "migrate", "diff", "--from-empty",
     "--to-schema-datamodel", "prisma/schema.prisma", "--script"],
    cwd=PRISMA, text=True,
)
tables = dict(re.findall(r'CREATE TABLE "(\w+)" \(\n(.*?)\n\);', sql, re.S))
keys = lambda columns: tuple(re.findall(r'"(\w+)"', columns))
columns = {
    table: dict(re.findall(r'^    "(\w+)" ([^\n]+?)(?:,)?$', body, re.M))
    for table, body in tables.items()
}
primary = {
    table: keys(re.search(r'PRIMARY KEY \(([^)]+)\)', body)[1])
    for table, body in tables.items()
}
unique = defaultdict(set)
for table, cols in re.findall(r'CREATE UNIQUE INDEX "[^"]+" ON "(\w+)"\(([^)]+)\);', sql):
    unique[table].add(keys(cols))
foreign = [
    (table, keys(src), parent, keys(ref))
    for table, src, parent, ref in re.findall(
        r'ALTER TABLE "(\w+)" ADD CONSTRAINT "[^"]+" FOREIGN KEY \(([^)]+)\) REFERENCES "(\w+)"\(([^)]+)\)', sql
    )
]
assert len(foreign) == sql.count(" FOREIGN KEY ")
assert all(set(src) <= columns[t].keys() and set(ref) <= columns[p].keys() for t, src, p, ref in foreign)

groups = [
    ("identity", "Identity and reference data", "users sessions auth_challenges tokens locations skills attestations notifications"),
    ("marketplace", "Marketplace and delivery", "issues applications issue_similarities issue_comments issue_views submissions reviews test_cases source_snapshots test_gen_runs test_runs"),
    ("collaboration", "Collaboration and disputes", "conversations conversation_participants messages attachments disputes evidence_manifests ruling_drafts"),
    ("escrow", "Escrow and chain projection", "funding_reservations transaction_intents chain_events projection_checkpoints escrow_projections ruling_records settlement_proposals claimable_balances contract_configs reconciliation_findings"),
    ("operations", "Audit and integrations", "ai_logs admin_logs github_webhook_deliveries"),
]
scope = [name for _, _, names in groups for name in names.split()]
assert len(scope) == len(tables) and set(scope) == set(tables)
section = {name: i for i, (_, _, names) in enumerate(groups, 1) for name in names.split()}

q = lambda value: json.dumps(value, ensure_ascii=False)


def emit(name, heading, caption, body, legend=()):
    source = OUT / f"{name}.d2"
    head = ["...@src/theme",
            f"title: {q(heading + chr(10) + caption)} {{shape: text; near: top-center; style: {{font-size: 22; bold: true; font-color: \"#1F4B78\"}}}}"]
    if legend:
        head.append("vars.d2-legend: {\n" + "\n".join(legend) + "\n}")
    best = None
    for direction in ("right", "down"):
        source.write_text("\n".join(head[:1] + [f"direction: {direction}"] + head[1:] + body) + "\n")
        svg = source.with_suffix(".svg")
        subprocess.run(["d2", "--layout", "elk", source, svg], check=True, capture_output=True)
        w, h = map(float, re.search(r'viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"', svg.read_text()).groups())
        score = abs(math.log(w / h / 1.414))
        if best is None or score < best[0]:
            best = (score, source.read_text(), svg.read_text())
    source.write_text(best[1])
    source.with_suffix(".svg").write_text(best[2])
    subprocess.run(["rsvg-convert", "-z", "2", "-o", source.with_suffix(".png"), source.with_suffix(".svg")], check=True)


def isolate(body, linked, label):
    blocks, current = [], []
    for line in body:
        current.append(line)
        if line == "}" or line.endswith("}") and not line.startswith(" ") and line.count("{") == line.count("}"):
            blocks.append(current)
            current = []
    assert not current
    loose = sorted((block for block in blocks if block[0].split(":")[0] not in linked), key=len)
    if len(loose) < 2:
        return body
    kept = [line for block in blocks if block not in loose for line in block]
    return kept + [f"loose: {q(label)} {{", f"  grid-columns: {min(4, len(loose))}", "  grid-gap: 40",
                   '  style: {fill: "#F7FAFE"; stroke: "#9FB6D0"; stroke-dash: 3}',
                   *("  " + line for block in loose for line in block), "}"]


def legend_line(key, text, style):
    return f'{key}a: "" {{style.opacity: 0; width: 1; height: 1}}\n{key}b: "" {{style.opacity: 0; width: 1; height: 1}}\n{key}a -> {key}b: {q(text)} {style}'


entities = {
    "users": "User", "tokens": "Token", "issues": "Bounty", "applications": "Application",
    "issue_similarities": "Similarity match", "submissions": "Submission", "test_cases": "Acceptance criterion",
    "source_snapshots": "Source snapshot", "test_gen_runs": "Test generation run", "test_runs": "Test run",
    "conversations": "Conversation", "conversation_participants": "Participant", "messages": "Message",
    "attachments": "Attachment", "disputes": "Dispute", "escrow_projections": "Escrow projection",
    "funding_reservations": "Funding reservation",
}
relationships = [
    ("users", "issues", "posts", "clientId"), ("tokens", "issues", "denominates", "tokenId"),
    ("issues", "applications", "receives", "issueId"), ("issues", "issue_similarities", "has match", "issueId"),
    ("issues", "issue_similarities", "matched prior bounty", "similarIssueId"),
    ("issues", "submissions", "receives delivery", "issueId"), ("issues", "test_cases", "defines", "issueId"),
    ("issues", "source_snapshots", "captures", "issueId"), ("issues", "test_gen_runs", "drafts tests in", "issueId"),
    ("submissions", "test_runs", "tests", "submissionId"),
    ("issues", "test_runs", "requests", "issueId"), ("issues", "conversations", "hosts", "issueId"),
    ("conversations", "conversation_participants", "includes", "conversationId"),
    ("users", "conversation_participants", "joins as", "userId"), ("conversations", "messages", "contains", "conversationId"),
    ("messages", "attachments", "carries", "messageId"), ("issues", "disputes", "may lead to", "issueId"),
]
keyed = defaultdict(list)
for table in entities:
    flagged = {c: [n for yes, n in [(c in primary[table], "primary_key"),
                                    (any(t == table and c in src for t, src, _, _ in foreign), "foreign_key"),
                                    ((c,) in unique[table], "unique")] if yes] for c in columns[table]}
    keyed[table] = [(c, f) for c, f in flagged.items() if f]
logical = [("funding_reservations", "issueId", "reserves funding"), ("escrow_projections", "issueId", "tracks on-chain state")]
for table, col, _ in logical:
    assert col in columns[table] and not any(t == table and p == "issues" for t, _, p, _ in foreign)
    keyed[table].append((col, []))
body = []
for table, name in entities.items():
    body += [f"{table}: {q(name + ' (' + table + ')')} {{", "  shape: sql_table",
             *(f"  {q(c)}: {q(re.sub(r' DEFAULT .*| NOT NULL', '', columns[table][c]).replace(chr(34), ''))}"
               + (f" {{constraint: [{'; '.join(f)}]}}" if f else "") for c, f in keyed[table]), "}"]
for parent, child, verb, col in relationships:
    assert any((t, src, p) == (child, (col,), parent) for t, src, p, _ in foreign)
    required = "NOT NULL" in columns[child][col]
    one = (col,) == primary[child] or (col,) in unique[child]
    body.append(f"{child}.{q(col)} -> {parent}.id: {q(verb)} {{source-arrowhead.shape: {'cf-one' if one else 'cf-many'}; "
                f"target-arrowhead.shape: {'cf-one-required' if required else 'cf-one'}}}")
body += [f"{table}.{q(col)} -> issues.id: {q(text)} {{style.stroke-dash: 4; target-arrowhead.shape: none}}" for table, col, text in logical]
emit("10-business-erd", "Bloody-Roar entity relationship diagram",
     "Core entities with their keys · crow's foot notation · each line joins a foreign key to the key it references · dashed: logical link without a foreign key",
     body, legend=[
         legend_line("m", "exactly one", "{target-arrowhead.shape: cf-one-required}"),
         legend_line("o", "zero or one", "{target-arrowhead.shape: cf-one}"),
         legend_line("n", "zero or many", "{target-arrowhead.shape: cf-many}"),
         legend_line("d", "logical link, no FK", "{style.stroke-dash: 4; target-arrowhead.shape: none}"),
     ])

for i, (slug, heading, names) in enumerate(groups, 1):
    visible = names.split()
    parents = defaultdict(set)
    for child, src, parent, ref in foreign:
        if child in visible and parent not in visible:
            parents[parent].update(ref)
    fks = defaultdict(set)
    for t, src, _, _ in foreign:
        fks[t].update(src)
    body = []
    for table in visible + sorted(parents):
        remote = table not in visible
        rows = []
        for col in sorted(parents[table]) if remote else columns[table]:
            typ = re.sub(r" DEFAULT .*", "", columns[table][col]).replace('"', "")
            typ = typ.replace(" NOT NULL", "") if "NOT NULL" in typ else typ + " NULL"
            flags = [name for yes, name in [(col in primary[table], "primary_key"), (col in fks[table], "foreign_key"),
                                             ((col,) in unique[table], "unique")] if yes]
            rows.append(f"  {q(col)}: {q(typ)}" + (f" {{constraint: [{'; '.join(flags)}]}}" if flags else ""))
        label = f"{table} · see {section[table]}/5" if remote else table
        body += [f"{table}: {q(label)} {{", "  shape: sql_table", *(["  class: remote_table"] if remote else []), *rows, "}"]
    body = isolate(body, {t for c, _, p, _ in foreign if c in visible for t in (c, p)}, "Tables without foreign keys")
    for child, src, parent, ref in foreign:
        if child in visible:
            one = src == primary[child] or src in unique[child]
            required = all("NOT NULL" in columns[child][c] for c in src)
            for a, b in zip(src, ref, strict=True):
                body.append(f"{child}.{q(a)} -> {parent}.{q(b)}: {{source-arrowhead.shape: {'cf-one' if one else 'cf-many'}; "
                            f"target-arrowhead.shape: {'cf-one-required' if required else 'cf-one'}}}")
    emit(f"11{chr(96 + i)}-table-{slug}", f"Table relationship diagram {i}/5 · {heading}",
         "Each line runs from the foreign key column to the referenced key · grey dashed tables live in another diagram", body,
         legend=[legend_line("m", "many (FK side)", "{target-arrowhead.shape: cf-many}"),
                 legend_line("o", "one, optional", "{target-arrowhead.shape: cf-one}"),
                 legend_line("r", "one, required", "{target-arrowhead.shape: cf-one-required}")])

schema = (PRISMA / "prisma/schema.prisma").read_text()
blocks = re.findall(r'^(model|enum) (\w+) \{\n(.*?)\n\}', schema, re.M | re.S)
enums = {name: re.findall(r'^[ \t]+(\w+)', body, re.M) for kind, name, body in blocks if kind == "enum"}
models = {
    name: (re.search(r'@@map\("(\w+)"\)', body)[1], re.findall(r'^[ \t]+(\w+)[ \t]+(\w+)(\[\])?(\?)?([^\n]*)', body, re.M))
    for kind, name, body in blocks if kind == "model"
}
model_of = {table: name for name, (table, _) in models.items()}
assert set(model_of) == set(tables)
relation_name = lambda rest: (re.search(r'@relation\(\s*(?:name:\s*)?"(\w+)"', rest) or [None, None])[1]
links = []
for name, (_, fields) in models.items():
    for field, typ, _, optional, rest in fields:
        if typ in models and "fields:" in rest:
            back = [f for f in models[typ][1] if f[1] == name and "fields:" not in f[4]
                    and relation_name(f[4]) == relation_name(rest)]
            assert len(back) == 1, (name, field)
            links.append((typ, "0..1" if optional else "1", name, "*" if back[0][2] else "0..1",
                          field, "onDelete: Cascade" in rest))
assert len(links) == len(foreign)

for i, (slug, heading, names) in enumerate(groups, 1):
    visible = [model_of[table] for table in names.split()]
    shown = [link for link in links if link[2] in visible]
    stubs = sorted({link[k] for link in shown for k in (0, 2)} - set(visible))
    used = sorted({typ for name in visible for _, typ, *_ in models[name][1] if typ in enums})
    body = []
    for name in visible:
        body += [f"{name}: {{", "  shape: class"]
        body += [f"  {q('- ' + field)}: {q(typ + ('[]' if many else '') + ('?' if optional else ''))}"
                 for field, typ, many, optional, _ in models[name][1] if typ not in models]
        body.append("}")
    body += [f"{name}: {q(f'{name} · see {section[models[name][0]]}/5')} {{shape: class; class: remote}}" for name in stubs]
    body = isolate(body, {link[k] for link in shown for k in (0, 2)}, "Classes without associations")
    body += ["Enumerations: {", "  grid-columns: 4", "  style: {fill: \"#F7FAFE\"; stroke: \"#9FB6D0\"}"]
    for name in sorted(used, key=lambda name: len(enums[name])):
        body += [f"  {name}: {q(chr(171) + 'enumeration' + chr(187) + chr(10) + name)} {{", "    shape: class",
                 *(f"    {q(value)}" for value in enums[name]), "  }"]
    body.append("}")
    for whole, one, part, many, field, cascade in shown:
        head = "{shape: diamond; style.filled: true; label: %s}" % q(one) if cascade else "{label: %s}" % q(one)
        body.append(f"{part} {'->' if cascade else '--'} {whole}: {q(field)} {{source-arrowhead.label: {q(many)}; target-arrowhead: {head}}}")
    emit(f"16{chr(96 + i)}-class-{slug}", f"Class diagram {i}/5 · {heading}",
         "UML domain model from schema.prisma · - private attribute · ? optional · [] list · grey dashed classes live in another diagram",
         body, legend=[
             legend_line("c", "composition (cascade delete)", "{target-arrowhead: {shape: diamond; style.filled: true}}"),
             legend_line("a", "association", "{target-arrowhead.shape: none}"),
         ])

for old in [*OUT.glob("1[01]*.dot"), *OUT.glob("16*.puml")]:
    old.unlink()
