import { AlertTriangle, HandCoins, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { graphqlRequest } from "@/lib/graphql-client";

const RELEASE_CRITERIA = `query ReleaseCriteria($issueId: String!) {
  testCases(issueId: $issueId) { id title given when bddThen isApproved }
}`;

type Criterion = { id: string; title: string; given: string; when: string; bddThen: string; isApproved: boolean };
type Criteria = { status: "loading" | "failed" } | { status: "ready"; cases: Criterion[] };

export function ReleaseDialog({ issueId, deliveryHash, developerShare, platformFee, clientTotal, feePercent, tokenSymbol, newVersion, onCancel, onConfirm }: {
  issueId: string;
  deliveryHash: string;
  developerShare: string;
  platformFee: string;
  clientTotal: string;
  feePercent: string;
  tokenSymbol: string;
  newVersion: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [criteria, setCriteria] = useState<Criteria>({ status: "loading" });
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { cancel.current?.focus(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    void graphqlRequest<{ testCases: Criterion[] }>(RELEASE_CRITERIA, { issueId }, controller.signal)
      .then(({ testCases }) => {
        if (!controller.signal.aborted) setCriteria({ status: "ready", cases: testCases.filter((testCase) => testCase.isApproved) });
      })
      .catch(() => { if (!controller.signal.aborted) setCriteria({ status: "failed" }); });
    return () => controller.abort();
  }, [issueId, attempt]);

  const canConfirm = !newVersion && criteria.status === "ready" && criteria.cases.every(({ id }) => checked.has(id));

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60"
      onClick={(event) => { if (event.target === event.currentTarget) onCancel(); }}
      onKeyDown={(event) => { if (event.key === "Escape") onCancel(); }}
    >
      <div className="modal flex max-h-full flex-col" role="dialog" aria-modal="true" aria-labelledby="release-t">
        <div className="mh">
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 id="release-t" style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>Release payment</h2>
            <p style={{ fontSize: 12, color: "var(--ink-3)", margin: "2px 0 0" }}>You are approving this exact delivery. A release cannot be undone.</p>
          </div>
        </div>
        <div className="mb overflow-y-auto">
          <dl className="kv">
            <dt>Delivery</dt><dd className="mono">{`${deliveryHash.slice(0, 10)}…${deliveryHash.slice(-6)}`}</dd>
            <dt>Developer receives</dt><dd className="mono" data-testid="release-developer">{developerShare} {tokenSymbol}</dd>
            <dt>Platform fee ({feePercent})</dt><dd className="mono" data-testid="release-fee">{platformFee} {tokenSymbol}</dd>
            <dt>Paid from your escrow</dt><dd className="mono" data-testid="release-total">{clientTotal} {tokenSymbol}</dd>
          </dl>
          {criteria.status === "loading" && <p role="status" className="mut m-0 text-xs">Loading approved criteria…</p>}
          {criteria.status === "failed" && <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="m-0 text-xs text-[var(--bad)]">Could not load approved criteria.</p>
            <button type="button" className="btn btn-o btn-sm" onClick={() => {
              cancel.current?.focus();
              setCriteria({ status: "loading" });
              setAttempt((current) => current + 1);
            }}>Retry</button>
          </div>}
          {criteria.status === "ready" && (criteria.cases.length === 0
            ? <p role="status" className="mut m-0 text-xs">No approved criteria are on file for this bounty. You can still release payment after reviewing the delivery.</p>
            : <fieldset className="min-w-0">
              <legend className="mb-2 text-sm font-semibold">Confirm each approved criterion</legend>
              <ul className="flex flex-col gap-2">
                {criteria.cases.map(({ id, title, given, when, bddThen }) => <li key={id}>
                  <label className="flex cursor-pointer items-start gap-3 rounded-md border border-[var(--line)] p-2 text-xs text-[var(--ink-2)]">
                    <input type="checkbox" className="mt-0.5 shrink-0 accent-[var(--link)]" checked={checked.has(id)} onChange={(event) => {
                      const isChecked = event.currentTarget.checked;
                      setChecked((current) => {
                        const next = new Set(current);
                        if (isChecked) next.add(id);
                        else next.delete(id);
                        return next;
                      });
                    }} />
                    <span className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
                      {title}
                      <span><strong>Given</strong> {given}</span>
                      <span><strong>When</strong> {when}</span>
                      <span><strong>Then</strong> {bddThen}</span>
                    </span>
                  </label>
                </li>)}
              </ul>
            </fieldset>)}
          {newVersion && <p className="banner bn-warn m-0"><AlertTriangle size={16} aria-hidden="true" /><span>A newer version was submitted. Cancel and review it first.</span></p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-o btn-sm" ref={cancel} onClick={onCancel}><X aria-hidden="true" />Cancel</button>
            <button type="button" className="btn btn-ok btn-sm" disabled={!canConfirm} onClick={onConfirm}><HandCoins aria-hidden="true" />Confirm release</button>
          </div>
        </div>
      </div>
    </div>
  );
}
