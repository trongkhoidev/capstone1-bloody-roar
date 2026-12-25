import ts from "typescript";
import { Glob } from "bun";
import { dirname, join, relative } from "node:path";

const ROOT = join(import.meta.dir, "../../../..");
const OUT = join(import.meta.dir, "..");

const groups = [
  { id: "17a", slug: "web-graphql", title: "Web · GraphQL API layer", config: "apps/web/tsconfig.json", base: "apps/web/src",
    globs: ["apps/web/src/graphql/**/*.ts"] },
  { id: "17b", slug: "web-server", title: "Web · server, route handlers and services", config: "apps/web/tsconfig.json", base: "apps/web",
    globs: ["apps/web/server.ts", "apps/web/src/socket/*.ts", "apps/web/src/app/api/**/route.ts", "apps/web/src/lib/*.ts",
      "apps/web/src/lib/{auth,services,realtime,github,config}/*.ts", "apps/web/src/ai/**/*.ts"] },
  { id: "17c", slug: "web-escrow", title: "Web · escrow, wallet and client state", config: "apps/web/tsconfig.json", base: "apps/web/src/lib",
    globs: ["apps/web/src/lib/{escrow,web3,store}/*.ts"] },
  { id: "17d", slug: "worker", title: "Worker · indexer, effects, reconciler and jobs", config: "apps/worker/tsconfig.json", base: "apps/worker/src",
    globs: ["apps/worker/src/**/*.ts"] },
  { id: "17e", slug: "packages", title: "Shared and database packages", config: "tsconfig.json", base: "packages",
    globs: ["packages/shared/src/**/*.ts", "packages/database/src/*.ts"] },
];

const stereotypes: [RegExp, string][] = [
  [/graphql\/modules\//, "GraphQL module"], [/graphql\//, "GraphQL core"], [/app\/api\//, "route handler"],
  [/server\.ts$|socket\//, "server"], [/lib\/services\//, "service"], [/lib\/store\//, "store"], [/\/ai\//, "AI"],
  [/worker\/src\/jobs\//, "job"], [/worker\/src\/effects\//, "effect handler"], [/worker\/src\/indexer\//, "indexer"],
  [/worker\/src\/reconciler\//, "reconciler"], [/worker\/src\/(runtime|runner)\//, "runtime"], [/database\/src\/seed/, "seed script"],
];

const q = (value: string) => JSON.stringify(value).replace(/\$/g, "\\$");
const files = new Map<string, (typeof groups)[number]>();
for (const group of groups) {
  for (const pattern of group.globs) {
    for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
      if (!/\.test\.ts$|\/test\/|\/generated\/|\.d\.ts$/.test(file)) files.set(join(ROOT, file), group);
    }
  }
}

const short = (text: string, limit = 34) => {
  let out = text.replace(/import\("[^"]+"\)\./g, "").replace(/\s+/g, " ");
  while (out.length > limit && /\{(?!…\})[^{}]*\}/.test(out)) out = out.replace(/\{(?!…\})[^{}]*\}/g, "{…}");
  while (out.length > limit && /<(?!…>)[^<>]*>/.test(out)) out = out.replace(/<(?!…>)[^<>]*>/g, "<…>");
  return out.length > limit ? `${out.slice(0, limit - 1)}…` : out;
};

const units = new Map<string, { group: (typeof groups)[number]; key: string; label: string; members: [string, string][]; classes: { name: string; base?: string; members: [string, string][] }[]; deps: Set<string> }>();
const keyOf = (file: string) => relative(ROOT, file).replace(/\.tsx?$/, "").replace(/[^\w]+/g, "_");

for (const config of new Set(groups.map((group) => group.config))) {
  const path = join(ROOT, config);
  const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(path, ts.sys.readFile).config, ts.sys, dirname(path));
  const roots = [...files].filter(([, group]) => group.config === config).map(([file]) => file);
  const program = ts.createProgram(roots, { ...parsed.options, noEmit: true, incremental: false });
  const checker = program.getTypeChecker();
  for (const file of roots) {
    const group = files.get(file)!;
    const source = program.getSourceFile(file)!;
    const rel = relative(join(ROOT, group.base), file).replace(/\.tsx?$/, "");
    const stereotype = stereotypes.find(([pattern]) => pattern.test(relative(ROOT, file)))?.[1] ?? "module";
    const light = group.slug === "web-graphql";
    const typeText = (node: ts.Node, annotation?: ts.TypeNode) => annotation ? annotation.getText(source) : light ? "inferred" : checker.typeToString(checker.getTypeAtLocation(node));
    const unit = { group, key: keyOf(file), label: `«${stereotype}»\n${rel}`, members: [] as [string, string][], classes: [] as { name: string; base?: string; members: [string, string][] }[], deps: new Set<string>() };
    const signature = (name: string, node: ts.SignatureDeclaration) => {
      const sig = light ? undefined : checker.getSignatureFromDeclaration(node);
      const params = node.parameters.map((p) => `${p.name.getText(source)}${p.questionToken ? "?" : ""}: ${short(typeText(p, p.type), 22)}`);
      const ret = node.type ? node.type.getText(source) : light ? (node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ? "Promise<…>" : "inferred") : sig ? checker.typeToString(sig.getReturnType()) : "void";
      unit.members.push([`+ ${name}(${params.join(", ")})`, short(ret)]);
    };
    const exported = (node: ts.Node) => ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    const addDep = (spec: string) => {
      const resolved = ts.resolveModuleName(spec, file, parsed.options, ts.sys).resolvedModule?.resolvedFileName;
      if (resolved && !resolved.includes("node_modules") && resolved.startsWith(ROOT)) unit.deps.add(resolved);
    };
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.expression.getText(source) === "builder") {
        const method = node.expression.name.text;
        const [first] = node.arguments;
        const kind = { queryField: "Query", mutationField: "Mutation", subscriptionField: "Subscription" }[method];
        if (kind && first && ts.isStringLiteral(first)) unit.members.push([`+ ${first.text}()`, kind]);
        const many = { queryFields: "Query", mutationFields: "Mutation", subscriptionFields: "Subscription" }[method];
        const body = first && ts.isArrowFunction(first) ? first.body : undefined;
        const object = body && ts.isParenthesizedExpression(body) ? body.expression : body;
        if (many && object && ts.isObjectLiteralExpression(object)) {
          for (const prop of object.properties) if (prop.name) unit.members.push([`+ ${prop.name.getText(source)}()`, many]);
        }
        const typeName = first && (ts.isStringLiteral(first) ? first.text : ts.isIdentifier(first) ? first.text : undefined);
        const gqlType = { prismaObject: "GraphQL object", objectRef: "GraphQL object", objectType: "GraphQL object", enumType: "GraphQL enum", inputType: "GraphQL input", interfaceRef: "GraphQL interface", scalarType: "GraphQL scalar" }[method];
        if (gqlType && typeName) unit.members.push([`+ ${typeName}`, gqlType]);
      }
      ts.forEachChild(node, visit);
    };
    for (const statement of source.statements) {
      if ((ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
        addDep(statement.moduleSpecifier.text);
      } else if (ts.isFunctionDeclaration(statement) && exported(statement) && statement.name) {
        signature(statement.name.text, statement);
      } else if (ts.isVariableStatement(statement) && exported(statement)) {
        for (const decl of statement.declarationList.declarations) {
          const init = decl.initializer && ts.isAsExpression(decl.initializer) ? decl.initializer.expression : decl.initializer;
          if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) signature(decl.name.getText(source), init);
          else unit.members.push([`+ ${decl.name.getText(source)}`, short(typeText(decl.name, decl.type))]);
        }
      } else if ((ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement)) && exported(statement)) {
        unit.members.push([`+ ${statement.name.text}`, ts.isInterfaceDeclaration(statement) ? "«interface»" : ts.isEnumDeclaration(statement) ? "«enum»" : "«type»"]);
      } else if (ts.isClassDeclaration(statement) && statement.name) {
        const base = statement.heritageClauses?.find((h) => h.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression.getText(source);
        const members: [string, string][] = [];
        for (const member of statement.members) {
          const hidden = ts.getCombinedModifierFlags(member as ts.Declaration) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected);
          const mark = hidden & ts.ModifierFlags.Private ? "-" : hidden ? "#" : "+";
          if (ts.isConstructorDeclaration(member)) {
            members.push([`+ constructor(${member.parameters.map((p) => `${p.name.getText(source)}: ${short(p.type?.getText(source) ?? "unknown", 22)}`).join(", ")})`, ""]);
            for (const p of member.parameters) if (ts.getModifiers(p)?.length) members.push([`${mark} ${p.name.getText(source)}`, short(p.type?.getText(source) ?? "unknown")]);
          } else if (ts.isMethodDeclaration(member) && member.name) {
            members.push([`${mark} ${member.name.getText(source)}()`, short(member.type?.getText(source) ?? "void")]);
          } else if (ts.isPropertyDeclaration(member) && member.name) {
            members.push([`${mark} ${member.name.getText(source)}`, short(typeText(member, member.type))]);
          }
        }
        unit.classes.push({ name: statement.name.text, base, members });
      } else if (ts.isExportAssignment(statement)) {
        unit.members.push(["+ default", short(typeText(statement.expression))]);
      }
      visit(statement);
    }
    units.set(file, unit);
    console.error(`${((performance.now()) / 1000).toFixed(1)}s ${relative(ROOT, file)}`);
  }
}

const theme = `title: {shape: text; near: top-center; style: {font-size: 22; bold: true; font-color: "#1F4B78"}}`;
const legend = [
  ["d", "dependency (import)", "{style.stroke-dash: 4}"],
  ["i", "inheritance", "{target-arrowhead: {shape: triangle; style.filled: false}}"],
  ["c", "composition (module defines class)", "{target-arrowhead: {shape: diamond; style.filled: true}}"],
].map(([key, text, style]) => `${key}a: "" {style.opacity: 0; width: 1; height: 1}\n${key}b: "" {style.opacity: 0; width: 1; height: 1}\n${key}a -> ${key}b: ${q(text!)} ${style}`);

let total = 0;
for (const group of groups) {
  const own = [...units.values()].filter((unit) => unit.group === group);
  const rel = (unit: (typeof own)[number]) => unit.label.split("\n")[1]!;
  const folderKey = (unit: (typeof own)[number]) => dirname(rel(unit)) === "." ? "" : `dir_${dirname(rel(unit)).replace(/[^\w]+/g, "_")}`;
  const path = (unit: (typeof own)[number], suffix = "") => [folderKey(unit), unit.key + suffix].filter(Boolean).join(".");
  const stubs = new Map<string, string>();
  const imports = new Map<(typeof own)[number], Set<string>>();
  const deps: { from: (typeof own)[number]; to: string; internal: boolean }[] = [];
  const edges = new Set<string>();
  const nodes = new Map<string, string[]>();
  const place = (unit: (typeof own)[number], lines: string[]) => nodes.set(folderKey(unit), [...(nodes.get(folderKey(unit)) ?? []), ...lines]);
  for (const unit of own) {
    for (const cls of unit.classes) {
      place(unit, [`${unit.key}__${cls.name}: ${q(cls.name)} {`, "  shape: class", ...cls.members.map(([k, v]) => `  ${q(k)}: ${q(v)}`), "}"]);
      edges.add(`${path(unit, `__${cls.name}`)} -> ${path(unit)}: {target-arrowhead: {shape: diamond; style.filled: true}}`);
      if (cls.base) {
        const local = own.flatMap((u) => u.classes.map((c) => [c.name, path(u, `__${c.name}`)] as const)).find(([name]) => name === cls.base);
        const target = local?.[1] ?? `ext_${cls.base}`;
        if (!local) stubs.set(target, `${cls.base} «built-in»`);
        edges.add(`${path(unit, `__${cls.name}`)} -> ${target}: {target-arrowhead: {shape: triangle; style.filled: false}}`);
      }
    }
    for (const dep of unit.deps) {
      const target = units.get(dep);
      if (target?.group === group) {
        deps.push({ from: unit, to: path(target), internal: true });
        continue;
      }
      const file = relative(ROOT, dep);
      const owner = target?.group ?? groups.find((g) => g.globs.some((glob) => new Glob(glob).match(file)));
      imports.set(unit, (imports.get(unit) ?? new Set()).add(`${dirname(file)}${owner ? ` · see ${owner.id}` : ""}`));
    }
  }
  const limit = Math.max(4, Math.ceil(own.length * 0.3));
  const count = (values: string[]) => values.reduce((map, value) => map.set(value, (map.get(value) ?? 0) + 1), new Map<string, number>());
  const fanIn = count([...new Set(deps.map((d) => `${path(d.from)}|${d.to}`))].map((pair) => pair.split("|")[1]!));
  const fanOut = count(deps.filter((d) => d.internal).map((d) => path(d.from)));
  for (const d of deps) {
    if ((fanIn.get(d.to) ?? 0) >= limit || (fanOut.get(path(d.from)) ?? 0) >= limit) continue;
    edges.add(`${path(d.from)} -> ${d.to}: {style.stroke-dash: 4}`);
  }
  for (const unit of own) {
    const notes = [(fanIn.get(path(unit)) ?? 0) >= limit && `imported by ${fanIn.get(path(unit))} modules`,
      (fanOut.get(path(unit)) ?? 0) >= limit && `imports ${fanOut.get(path(unit))} modules`].filter(Boolean);
    const label = `${unit.label.split("\n")[0]}\n${rel(unit).split("/").at(-1)}${notes.length ? `\n(${notes.join(" · ")}; lines omitted)` : ""}`;
    place(unit, [`${unit.key}: ${q(label)} {`, "  shape: class", ...unit.members.map(([k, v]) => `  ${q(k)}: ${q(v)}`),
      ...[...(imports.get(unit) ?? [])].sort().map((name) => `  ${q(`«import» ${name.split(" · ")[0]}`)}: ${q(name.split(" · ")[1] ?? "")}`), "}"]);
  }
  const body: string[] = [];
  for (const [folder, lines] of nodes) {
    if (!folder) body.push(...lines);
    else body.push(`${folder}: ${q(`${dirname(rel(own.find((u) => folderKey(u) === folder)!))}/`)} {`, "  shape: package",
      '  style: {fill: "#F7FAFE"; stroke: "#9FB6D0"}', ...lines.map((line) => `  ${line}`), "}");
  }
  for (const [key, label] of stubs) body.push(`${key}: ${q(label)} {shape: class; class: remote}`);
  body.push(...edges);
  total += own.length;
  const name = `${group.id}-code-${group.slug}`;
  const caption = "UML class diagram at code level · each TypeScript module is a class inside its folder package · + exported member · dashed arrow: import inside this diagram · «import» rows: imports from other diagrams · a module imported by 30% or more of this layer is marked as a hub and its lines are omitted";
  const head = ["...@src/theme", `vars.d2-legend: {\n${legend.join("\n")}\n}`, `title: ${q(`Code class diagram ${group.id} · ${group.title}\n${caption}`)}`, theme];
  let best: { score: number; d2: string; svg: string } | undefined;
  for (const direction of ["right", "down"]) {
    const d2 = [head[0], `direction: ${direction}`, ...head.slice(1), ...body].join("\n") + "\n";
    await Bun.write(join(OUT, `${name}.d2`), d2);
    const run = Bun.spawnSync(["d2", "--layout", "elk", join(OUT, `${name}.d2`), join(OUT, `${name}.svg`)], { stderr: "pipe" });
    if (run.exitCode !== 0) throw new Error(`${name}: ${run.stderr.toString()}`);
    const svg = await Bun.file(join(OUT, `${name}.svg`)).text();
    const [, w, h] = svg.match(/viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/)!.map(Number);
    const score = Math.abs(Math.log(w! / h! / 1.414));
    console.error(`${(performance.now() / 1000).toFixed(1)}s ${name} ${direction} ${Math.round(w!)}x${Math.round(h!)}`);
    if (!best || score < best.score) best = { score, d2, svg };
  }
  await Bun.write(join(OUT, `${name}.d2`), best!.d2);
  await Bun.write(join(OUT, `${name}.svg`), best!.svg);
  const [, w, h] = best!.svg.match(/viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/)!.map(Number);
  const zoom = Math.min(1.5, 9000 / Math.max(w!, h!)).toFixed(3);
  Bun.spawnSync(["rsvg-convert", "-z", zoom, "-o", join(OUT, `${name}.png`), join(OUT, `${name}.svg`)]);
  console.log(name, own.length, "modules,", edges.size, "relations");
}
if (total !== files.size) throw new Error(`rendered ${total} of ${files.size} modules`);
