"use client";
import { Countdown, useNow, type Deadline } from "./escrow-deadlines";

export type DisputeTimeline = {
  status: string;
  raisedBy: { id: string };
  counterpartyEvidenceHash?: string | null;
  evidenceResponseDeadline?: string | null;
  arbiterTimeoutAt?: string | null;
  challengeDeadline?: string | null;
  noticeDeadline?: string | null;
};

const STAGES = ["Evidence", "Arbiter ruling", "Challenge window", "Final ruling", "Final notice"] as const;
type Stage = (typeof STAGES)[number];

export function DisputeCountdown({ dispute, viewerId, clientId, developerId, isAdmin = false }: {
  dispute: DisputeTimeline;
  viewerId?: string | null | undefined;
  clientId: string;
  developerId?: string | null | undefined;
  isAdmin?: boolean;
}) {
  const now = useNow();
  const open = (until?: string | null) => !!until && Date.parse(until) > now;
  const isParty = viewerId === clientId || viewerId === developerId;
  const responderId = dispute.raisedBy.id === clientId ? developerId : clientId;
  const responder = responderId === clientId ? "client" : "developer";

  if (dispute.status === "RESOLVED") return <p className="text-sm text-[var(--ink-2)]">Dispute resolved.</p>;

  const waitingForEvidence = !dispute.counterpartyEvidenceHash && open(dispute.evidenceResponseDeadline);
  const current: Stage = dispute.status === "PROPOSED" ? "Challenge window"
    : dispute.status === "CHALLENGED" ? "Final ruling"
    : dispute.status === "FINAL_RULING" ? "Final notice"
    : waitingForEvidence ? "Evidence" : "Arbiter ruling";

  const step: Record<Stage, { deadline: string | null | undefined; label: string; expired: string; who: string; whoAfter: string }> = {
    Evidence: {
      deadline: dispute.evidenceResponseDeadline, label: "Evidence closes in", expired: "Evidence window closed",
      who: viewerId === responderId ? "You: submit your counter-evidence." : `Waiting for the ${responder} to submit counter-evidence.`,
      whoAfter: "Waiting for the arbiter to post the initial ruling.",
    },
    "Arbiter ruling": {
      deadline: dispute.arbiterTimeoutAt, label: "Ruling due in", expired: "Ruling deadline passed",
      who: isAdmin ? "You: post the initial ruling." : "Waiting for the arbiter to post the initial ruling.",
      whoAfter: "The arbiter missed the deadline. Either party can claim the timeout split.",
    },
    "Challenge window": {
      deadline: dispute.challengeDeadline, label: "Challenge closes in", expired: "Challenge window closed",
      who: isParty ? "You: accept the ruling, or challenge it before the window closes." : "Waiting for the parties: either can challenge the ruling.",
      whoAfter: "No challenge. Anyone can now finalize the ruling.",
    },
    "Final ruling": {
      deadline: dispute.arbiterTimeoutAt, label: "Final ruling due in", expired: "Ruling deadline passed",
      who: isAdmin ? "You: post the final ruling." : "Waiting for the arbiter to post the final ruling.",
      whoAfter: "The arbiter missed the deadline. Either party can claim the timeout split.",
    },
    "Final notice": {
      deadline: dispute.noticeDeadline, label: "Notice ends in", expired: "Notice period over",
      who: "Waiting for the notice period to end. Then anyone can finalize the payout.",
      whoAfter: "Anyone can now finalize the payout.",
    },
  };

  const path: Stage[] = dispute.status === "CHALLENGED" || dispute.status === "FINAL_RULING" ? [...STAGES] : STAGES.slice(0, 3);
  const index = path.indexOf(current);
  const { deadline, label, expired, who, whoAfter } = step[current];
  const countdown: Deadline | null = deadline ? { until: deadline, label, expired } : null;

  return <div className="flex flex-col gap-2 text-sm">
    <ol className="flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label="Dispute stages">
      {path.map((stage, i) => <li key={stage} aria-current={i === index ? "step" : undefined}
        className={i === index ? "font-semibold text-[var(--ink)]" : i < index ? "text-[var(--ink-3)] line-through" : "text-[var(--ink-3)]"}>{stage}</li>)}
    </ol>
    {countdown && <Countdown {...countdown} now={now} />}
    <p className="text-[var(--ink-2)]">{countdown && !open(countdown.until) ? whoAfter : who}</p>
  </div>;
}
