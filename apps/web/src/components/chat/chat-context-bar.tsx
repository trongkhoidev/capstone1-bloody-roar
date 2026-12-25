import { useUiPreferences } from "@/lib/ui-preferences";

type Viewer = "client" | "developer" | "other";
type Translate = ReturnType<typeof useUiPreferences>["t"];
type Props = { status: string; viewer: Viewer; delivered: boolean; deliveryDeadline?: string | null; reviewDeadline?: string | null; payout: string; refund: string };

const when = (iso: string, locale?: string) => new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });

const AMOUNT = "{amount}";

function outcomeText({ status, viewer, delivered, deliveryDeadline, reviewDeadline, payout, refund }: Props, t: Translate, locale?: string) {
  if (status !== "IN_PROGRESS") return null;
  if (delivered && reviewDeadline) {
    const date = when(reviewDeadline, locale);
    if (viewer === "client") return { text: t("If you do nothing, the developer can claim {amount} from {date}.", { amount: AMOUNT, date }), amount: payout };
    if (viewer === "developer") return { text: t("If the client does nothing, you can claim {amount} from {date}.", { amount: AMOUNT, date }), amount: payout };
    return null;
  }
  if (!delivered && deliveryDeadline) {
    const date = when(deliveryDeadline, locale);
    if (viewer === "developer") return { text: t("If you deliver nothing, the client can take back {amount} after {date}.", { amount: AMOUNT, date }), amount: refund };
    if (viewer === "client") return { text: t("If no work arrives, you can take back {amount} after {date}.", { amount: AMOUNT, date }), amount: refund };
  }
  return null;
}

export const idleOutcome = (props: Props, t: Translate, locale?: string) => {
  const outcome = outcomeText(props, t, locale);
  return outcome && outcome.text.replace(AMOUNT, () => outcome.amount);
};

export function ChatContextBar(props: Props) {
  const { t, locale } = useUiPreferences();
  const { status, delivered, reviewDeadline } = props;
  const outcome = outcomeText(props, t, locale);
  const showReview = status === "IN_PROGRESS" && delivered && reviewDeadline;
  if (!showReview && !outcome) return null;
  return (
    <div data-testid="chat-context-bar" className="flex flex-col gap-1 border-b border-[color:var(--line)] bg-[color:var(--surface-2)] px-4 py-2.5 text-xs sm:px-5">
      {showReview && <span>{t("Review ends")}{" "}<b><time dateTime={reviewDeadline} className="mono">{when(reviewDeadline, locale)}</time></b></span>}
      {outcome && <p className="m-0 text-[color:var(--ink-3)]">{outcome.text.split(AMOUNT)[0]}<span className="mono">{outcome.amount}</span>{outcome.text.split(AMOUNT)[1]}</p>}
    </div>
  );
}
