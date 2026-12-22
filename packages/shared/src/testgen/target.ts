import type { ProbeTarget, ScenarioTarget } from "./brief";

export const MAX_EXAMPLES = 8;

export function deniesProviderRequirement(action: string): boolean {
  return /\bno (?:external |additional |live )?(?:setup|provider|http access|network access|service|fixture) (?:is )?(?:needed|required|necessary)\b/i.test(action)
    || /\b(?:does not|do not|doesn't|don't) (?:need|require) (?:an? )?(?:external|live) (?:setup|provider|service|connection)\b/i.test(action);
}

export const isScenario = (target: ProbeTarget): target is ScenarioTarget => "body" in target;
export const targetLabel = (target: ProbeTarget) => isScenario(target) ? target.title : `${target.export}(${target.args.join(", ")})`;
export const targetFiles = (target: ProbeTarget) => isScenario(target) ? target.imports.map((item) => item.file).filter((file) => !/^python(?:-module)?:/.test(file)) : [target.file];
