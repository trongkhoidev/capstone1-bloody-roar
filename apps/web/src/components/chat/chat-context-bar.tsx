import { issueStatus } from "@/lib/issue-status";

type Viewer = "client" | "developer" | "other";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function idleOutcome({ status, viewer, delivered, deliveryDeadline, reviewDeadline, payout, refund }: {
  status: string; viewer: Viewer; delivered: boolean; deliveryDeadline?: string | null; reviewDeadline?: string | null; payout: string; refund: string;
}) {
  if (status !== "IN_PROGRESS") return null;
  if (delivered && reviewDeadline) {
    if (viewer === "client") return `If you do nothing, the developer can claim ${payout} from ${when(reviewDeadline)}.`;
    if (viewer === "developer") return `If the client does nothing, you can claim ${payout} from ${when(reviewDeadline)}.`;
    return null;
  }
  if (!delivered && deliveryDeadline) {
    if (viewer === "developer") return `If you deliver nothing, the client can take back ${refund} after ${when(deliveryDeadline)}.`;
    if (viewer === "client") return `If no work arrives, you can take back ${refund} after ${when(deliveryDeadline)}.`;
  }
  return null;
}

export function ChatContextBar(props: Parameters<typeof idleOutcome>[0]) {
  const { status, delivered, deliveryDeadline, reviewDeadline } = props;
  const info = issueStatus(status);
  const outcome = idleOutcome(props);
  return (
    <div data-testid="chat-context-bar" className="flex flex-col gap-1 border-b border-[hsl(var(--border))] bg-[hsl(var(--background-secondary))] px-4 py-2.5 text-xs sm:px-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className={`badge ${info.badge}`}>{info.label}</span>
        {deliveryDeadline && <span>Delivery due <b><time dateTime={deliveryDeadline}>{when(deliveryDeadline)}</time></b></span>}
        {delivered && reviewDeadline && <span>Review ends <b><time dateTime={reviewDeadline}>{when(reviewDeadline)}</time></b></span>}
      </div>
      {outcome && <p className="m-0 text-[hsl(var(--foreground-muted))]">{outcome}</p>}
    </div>
  );
}
