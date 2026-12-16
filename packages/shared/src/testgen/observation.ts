import ts from "typescript";
import type { ScenarioTarget } from "./brief";

export function scenarioObservation(scenario: ScenarioTarget): string | null {
  const file = ts.createSourceFile("scenario.ts", `async function scenario() {\n${scenario.body}\n}`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  if ((file as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics.length) return null;
  const root = file.statements[0];
  if (!root || !ts.isFunctionDeclaration(root) || !root.body) return "NO_BEHAVIOR_OBSERVED";
  const imported = new Set(scenario.imports.flatMap((item) => item.names));
  const references = (node: ts.Node) => {
    const names = new Set<string>();
    const visit = (child: ts.Node) => {
      if (ts.isTypeOfExpression(child)) return;
      if (ts.isIdentifier(child) && !(ts.isPropertyAccessExpression(child.parent) && child.parent.name === child) && !(ts.isPropertyAssignment(child.parent) && child.parent.name === child)) names.add(child.text);
      child.forEachChild(visit);
    };
    visit(node);
    return names;
  };
  const bindings = new Map<string, Set<string>>();
  const calls: { name: string; binding?: string; arguments: Set<string>; guarded: boolean }[] = [];
  const returned = new Set<string>();
  const visit = (node: ts.Node, guarded = false) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) bindings.set(node.name.text, references(node.initializer));
    if (ts.isFunctionDeclaration(node) && node.name && node !== root) { bindings.set(node.name.text, references(node)); return; }
    if (ts.isReturnStatement(node) && node.expression) for (const name of references(node.expression)) returned.add(name);
    if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && ts.isIdentifier(node.expression) && imported.has(node.expression.text)) {
      let parent: ts.Node = node;
      while (parent.parent && !ts.isVariableDeclaration(parent) && !ts.isStatement(parent)) parent = parent.parent;
      calls.push({ arguments: new Set((node.arguments ?? []).flatMap((arg) => [...references(arg)])), name: node.expression.text, ...(ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) ? { binding: parent.name.text } : {}), guarded });
    }
    node.forEachChild((child) => visit(child, guarded || ts.isTryStatement(node) && !!node.catchClause));
  };
  visit(root.body);
  for (const call of calls.filter((call) => call.guarded)) for (const name of call.arguments) returned.add(name);
  const used = new Set(returned);
  for (let changed = true; changed;) {
    changed = false;
    for (const name of [...used]) for (const dependency of bindings.get(name) ?? []) if (!used.has(dependency)) { used.add(dependency); changed = true; }
  }
  if (!calls.length && [...used].some((name) => imported.has(name))) return null;
  if (!calls.length || !calls.some((call) => used.has(call.name) || [...call.arguments].some((name) => used.has(name)) || call.guarded)) return "NO_BEHAVIOR_OBSERVED";
  if (calls.some((call) => call.binding && !used.has(call.binding) && !call.guarded)) return "TARGET_RESULT_UNUSED";
  return null;
}
