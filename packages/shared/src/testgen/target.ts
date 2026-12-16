import type { ProbeTarget, ScenarioTarget } from "./brief";

export const MAX_EXAMPLES = 8;

export const isScenario = (target: ProbeTarget): target is ScenarioTarget => "body" in target;
export const targetLabel = (target: ProbeTarget) => isScenario(target) ? target.title : `${target.export}(${target.args.join(", ")})`;
export const targetFiles = (target: ProbeTarget) => isScenario(target) ? target.imports.map((item) => item.file).filter((file) => !/^python(?:-module)?:/.test(file)) : [target.file];
