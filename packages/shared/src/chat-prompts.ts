type Side = { openers: string[]; perCriterion?: (title: string) => string };
type Sides = { client: Side; developer: Side };

const meets = (title: string) => `Does the fix meet "${title}"?`;
const covers = (title: string) => `Can you confirm what "${title}" should cover?`;

const PROMPTS: Record<"APPLICATION" | "ISSUE_WORK", Partial<Record<string, Sides>>> = {
  APPLICATION: {
    OPEN: {
      client: { openers: ["Have you fixed a similar issue before?", "What do you need to reproduce the bug?", "How long do you expect this to take?"] },
      developer: { openers: ["Can you share the steps to reproduce the bug?", "Which version or environment is affected?", "Is there a log or failing test I can look at?"] },
    },
  },
  ISSUE_WORK: {
    AWAITING_FUNDING: {
      client: { openers: ["Is the delivery deadline still realistic for you?", "Anything you need from me before you start?"] },
      developer: { openers: ["When do you plan to fund the escrow?"], perCriterion: covers },
    },
    IN_PROGRESS: {
      client: { openers: ["Were you able to reproduce the bug?", "Is anything blocking you?"], perCriterion: meets },
      developer: { openers: ["I reproduced the bug. What I found:", "I am blocked on:"], perCriterion: covers },
    },
    IN_REVIEW: {
      client: { openers: ["I am reviewing your delivery. A question about:", "How did you test the fix?"], perCriterion: meets },
      developer: { openers: ["Is anything in my delivery unclear?", "Do you need anything else to review it?"] },
    },
  },
};

export function chatPrompts({ kind, status, delivered = false, asClient, criteria }: { kind: "APPLICATION" | "ISSUE_WORK"; status: string; delivered?: boolean; asClient: boolean; criteria: string[] }) {
  const sides = PROMPTS[kind][status === "IN_PROGRESS" && delivered ? "IN_REVIEW" : status];
  if (!sides) return [];
  const { openers, perCriterion } = asClient ? sides.client : sides.developer;
  return perCriterion ? [...openers, ...criteria.slice(0, 3).map(perCriterion)] : openers;
}
