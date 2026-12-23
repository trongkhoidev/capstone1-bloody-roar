import { useUiPreferences } from "@/lib/ui-preferences";

type Viewer = "client" | "developer" | "other";
type Props = { status: string; viewer: Viewer; delivered: boolean; deliveryDeadline?: string | null; reviewDeadline?: string | null; payout: string; refund: string };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function outcomeParts({ status, viewer, delivered, deliveryDeadline, reviewDeadline, payout, refund }: Props): [string, string, string] | null {
  if (status !== "IN_PROGRESS") return null;
  if (delivered && reviewDeadline) {
    if (viewer === "client") return ["If you do nothing, the developer can claim ", payout, ` from ${when(reviewDeadline)}.`];
    if (viewer === "developer") return ["If the client does nothing, you can claim ", payout, ` from ${when(reviewDeadline)}.`];
    return null;
  }
  if (!delivered && deliveryDeadline) {
    if (viewer === "developer") return ["If you deliver nothing, the client can take back ", refund, ` after ${when(deliveryDeadline)}.`];
    if (viewer === "client") return ["If no work arrives, you can take back ", refund, ` after ${when(deliveryDeadline)}.`];
  }
  return null;
}

export const idleOutcome = (props: Props) => outcomeParts(props)?.join("") ?? null;

export function ChatContextBar(props: Props) {
  const { t } = useUiPreferences();
  const { status, delivered, reviewDeadline } = props;
  const outcome = outcomeParts(props);
  const showReview = status === "IN_PROGRESS" && delivered && reviewDeadline;
  if (!showReview && !outcome) return null;
  return (
    <div data-testid="chat-context-bar" className="flex flex-col gap-1 border-b border-[color:var(--line)] bg-[color:var(--surface-2)] px-4 py-2.5 text-xs sm:px-5">
      {showReview && <span>{t("Review ends")}{" "}<b><time dateTime={reviewDeadline} className="mono">{when(reviewDeadline)}</time></b></span>}
      {outcome && <p className="m-0 text-[color:var(--ink-3)]">{outcome[0]}<span className="mono">{outcome[1]}</span>{outcome[2]}</p>}
    </div>
  );
}
