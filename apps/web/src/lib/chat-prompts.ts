const BASE = {
  APPLICATION: {
    client: ["Have you fixed a similar issue before?", "What do you need to reproduce the bug?", "How long do you expect this to take?"],
    developer: ["Can you share the steps to reproduce the bug?", "Which version or environment is affected?", "Is there a log or failing test I can look at?"],
  },
  ISSUE_WORK: {
    client: ["Were you able to reproduce the bug?", "Is anything blocking you?"],
    developer: ["I reproduced the bug. What I found:", "I am blocked on:"],
  },
};

export function chatPrompts({ kind, asClient, criteria }: { kind: "APPLICATION" | "ISSUE_WORK"; asClient: boolean; criteria: string[] }) {
  const base = BASE[kind][asClient ? "client" : "developer"];
  if (kind === "APPLICATION") return base;
  return [...base, ...criteria.slice(0, 3).map((title) => asClient ? `Does the fix meet "${title}"?` : `Can you confirm what "${title}" should cover?`)];
}
