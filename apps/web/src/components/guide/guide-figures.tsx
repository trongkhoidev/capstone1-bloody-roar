import type { CSSProperties, ReactNode } from "react";
import { ArrowDown, ArrowRight, Check, MessageSquare, PackageCheck, Paperclip, ScanSearch, Send, Sparkles, UserCheck, UserX } from "lucide-react";
import { useUiPreferences } from "@/lib/ui-preferences";

const fake: CSSProperties = { display: "flex", alignItems: "center", color: "var(--ink-3)", fontSize: 13 };
const small: CSSProperties = { margin: 0, fontSize: 12.5, color: "var(--ink-2)", lineHeight: 1.5 };
const tick: CSSProperties = { flex: "none", width: 16, height: 16, borderRadius: 4, background: "var(--ink)", color: "var(--surface)", display: "grid", placeItems: "center" };

function Figure({ caption, screen, children }: { caption: string; screen: string; children: ReactNode }) {
  const { t } = useUiPreferences();
  return (
    <figure aria-label={caption} className="g-fig">
      <div aria-hidden="true" className="g-win">
        <div className="g-win-bar"><i /><i /><i /><span>{screen}</span><em>{t("Illustration")}</em></div>
        <div className="g-win-body">{children}</div>
      </div>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

function Spot({ n, style, children }: { n: number; style?: CSSProperties; children: ReactNode }) {
  return <div className="g-spot" data-pin={n} style={style}><span className="g-pin mono">{n}</span>{children}</div>;
}

function Field({ label, value, pin, tall }: { label: string; value: string; pin?: number; tall?: boolean }) {
  const { t } = useUiPreferences();
  const body = (
    <div className="field" style={{ flex: 1, minWidth: 150 }}>
      <span className="flab">{label}</span>
      <div className="inp" style={{ ...fake, height: tall ? 52 : 32, alignItems: tall ? "flex-start" : "center", paddingTop: tall ? 8 : undefined, whiteSpace: tall ? "pre-line" : "nowrap", overflow: "hidden" }}><span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{t(value)}</span></div>
    </div>
  );
  return pin ? <Spot n={pin} style={{ flex: 1, minWidth: 150, display: "flex" }}>{body}</Spot> : body;
}

function Node({ title, who, tone }: { title: string; who: string; tone: string }) {
  const { t } = useUiPreferences();
  return (
    <div style={{ flex: "none", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", minWidth: 112 }}>
      <span className={`badge ${tone}`}>{t(who)}</span>
      <div style={{ fontWeight: 600, fontSize: 13, marginTop: 6, color: "var(--ink)" }}>{t(title)}</div>
    </div>
  );
}

function Stepper({ labels, on }: { labels: string[]; on: number }) {
  const { t } = useUiPreferences();
  return (
    <ol className="stepper g-stepper">
      {labels.map((label, index) => <li key={label} className={index < on ? "done" : index === on ? "on" : ""}><span className="n mono">{index + 1}</span>{t(label)}</li>)}
    </ol>
  );
}

const arrow = <ArrowRight style={{ flex: "none", width: 16, color: "var(--ink-3)" }} />;

export function LifecycleFigure() {
  const { t } = useUiPreferences();
  const steps = [
    ["Write a draft", "Client", ""],
    ["Set up checks", "Client", "AI helps"],
    ["Publish", "Client", "free"],
    ["Apply", "Developer", ""],
    ["Select & fund", "Client", "24 h"],
    ["Build & submit PR", "Developer", ""],
    ["Review", "Client", "7 days"],
    ["Paid", "Contract", ""],
  ] as const;
  return (
    <Figure screen={t("Bounty lifecycle")} caption={t("Figure 1. A bounty from draft to payout.")}>
      <ol className="g-flow">
        {steps.map(([title, who, limit], index) => (
          <li key={title} data-who={who}>
            <span className="g-flow-top"><span className="mono">{index + 1}</span><span className="g-who">{t(who)}</span>{limit && <span className="g-limit mono">{t(limit)}</span>}</span>
            <b>{t(title)}</b>
          </li>
        ))}
      </ol>
    </Figure>
  );
}

export function PostFormFigure() {
  const { t } = useUiPreferences();
  return (
    <Figure screen={t("Post a bounty · Describe")} caption={t("Figure 2. Post a bounty, step 1: Describe.")}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
        <Stepper labels={["Describe", "Source and criteria", "Review and publish"]} on={0} />
        <div className="form" style={{ gap: 12 }}>
          <b style={{ fontSize: 14 }}>{t("Basics")}</b>
          <Field pin={1} label={t("Title")} value="Fix the reading band in calculateBand()" />
          <Spot n={2} style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Field label={t("Category")} value="Bug fix" />
            <div className="field" style={{ flex: 1, minWidth: 150 }}>
              <span className="flab">{t("Difficulty")}</span>
              <div className="seg seg-difficulty"><button type="button" tabIndex={-1}>{t("Easy")}</button><button type="button" tabIndex={-1} className="on">{t("Medium")}</button><button type="button" tabIndex={-1}>{t("Hard")}</button><button type="button" tabIndex={-1}>{t("Expert")}</button></div>
            </div>
          </Spot>
          <Field pin={3} label={t("Required skills")} value="TypeScript · Vitest" />
        </div>
        <div className="form" style={{ gap: 12 }}>
          <b style={{ fontSize: 14 }}>{t("Scope")}</b>
          <Field pin={4} label={t("Description")} value={"## Problem\ncalculateBand(6, 40, \"reading\") returns 3.5; the band table says 3."} tall />
          <Field pin={5} label={t("Acceptance criteria")} value={"Reading: 6–7 correct answers give band 3\nAll existing tests still pass"} tall />
        </div>
        <div className="form" style={{ gap: 12 }}>
          <b style={{ fontSize: 14 }}>{t("Budget & deadlines")}</b>
          <Spot n={6} style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Field label={t("Bounty amount")} value="100" />
            <Field label={t("Reward token")} value="USDC · USD Coin" />
          </Spot>
          <Spot n={7} style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Field label={t("Estimated duration")} value="3 days" />
            <Field label={t("Application deadline")} value="2026-12-20" />
          </Spot>
          <Field pin={8} label={t("GitHub repository")} value="https://github.com/org/repository" />
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <span className="btn btn-o"><ScanSearch />{t("Check my scope")}</span>
          <span className="btn btn-p">{t("Continue")}<ArrowRight /></span>
        </div>
      </div>
    </Figure>
  );
}

export function SourceChecksFigure() {
  const { t } = useUiPreferences();
  const example = (title: string, now: string, should: string) => (
    <div style={{ display: "flex", gap: 10, padding: "10px 0", borderTop: "1px solid var(--line)" }}>
      <span style={{ ...tick, marginTop: 2 }}><Check size={12} /></span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 13 }}>{t(title)}</div>
        <div className="mono" style={{ fontSize: 12, color: "var(--ink-2)" }}>
          {now === should ? t("returns {value} · keep it this way", { value: now }) : <>{t("now")}{" "}<span style={{ color: "var(--bad)" }}>{now}</span>{" "}{t("→ should be")}{" "}<span style={{ color: "var(--ok)" }}>{should}</span></>}
        </div>
      </div>
      <span style={{ marginLeft: "auto", fontSize: 12.5, color: "var(--link)" }}>{t("Edit")}</span>
    </div>
  );
  const test = (title: string, tag: string) => (
    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "10px 12px", borderTop: "1px solid var(--line)" }}>
      <span style={tick}><Check size={12} /></span>
      <b style={{ fontSize: 13 }}>{t(title)}</b>
      <span className="badge b-mut">{t(tag)}</span>
    </div>
  );
  return (
    <Figure screen={t("Bounty · Automated checks")} caption={t("Figure 3. Automated checks on a bug fix.")}>
      <div className="card" style={{ minWidth: 0 }}>
        <div className="card-h"><h2>{t("Automated checks")}</h2><span style={{ marginLeft: "auto", fontSize: 12, color: "var(--ink-3)" }}>{t("Runs on every submission before you pay.")}</span></div>
        <div className="card-b">
          <Stepper labels={["Source", "Confirm", "Approve"]} on={1} />
          <Spot n={1}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderRadius: 8, background: "var(--ok-bg)", color: "var(--ok)", fontSize: 13 }}>
              <Check size={16} /><span><b>{t("Source is ready")}</b>{" "}{t("· vitest ·")}{" "}<span className="mono">42</span>{" "}{t("files")}</span><span style={{ marginLeft: "auto", textDecoration: "underline" }}>{t("Replace")}</span>
            </div>
          </Spot>
          <Spot n={2} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span className="btn btn-p"><Sparkles />{t("Generate tests")}</span>
            <span style={{ fontSize: 12.5, color: "var(--ink-3)" }}>{t("About 1 minute. AI reads your bounty and runs your code; you only confirm the list.")}</span>
          </Spot>
          <Spot n={3} style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}><b style={{ fontSize: 13 }}>{t("AI will write a test for each of these")}</b></div>
            <p style={{ ...small, margin: "4px 0 6px" }}>{t("Untick anything that is wrong, or edit the value.")}</p>
            {example("calculateBand(6, 40, \"reading\")", "3.5", "3")}
            {example("calculateBand(30, 40, \"reading\")", "7", "7")}
            <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: 8 }}><span className="btn btn-p btn-sm">{t("Write tests")}</span></div>
          </Spot>
          <Spot n={4} style={{ border: "1px solid var(--line)", borderRadius: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px" }}><b style={{ fontSize: 13 }}>{t("2 tests are ready for your review")}</b></div>
            {test("Reading band for 6 correct answers", "Reproduces the bug")}
            {test("Reading band for 30 correct answers", "Protects working code")}
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 12px", borderTop: "1px solid var(--line)" }}>
              <span className="btn btn-p btn-sm">{t("Approve 2 tests")}</span>
              <span style={{ fontSize: 12.5, color: "var(--ink-3)" }}>{t("Developers see approved tests before they apply.")}</span>
            </div>
          </Spot>
        </div>
      </div>
    </Figure>
  );
}

export function ApplicantsFigure() {
  const { t } = useUiPreferences();
  return (
    <Figure screen={t("Bounty · sidebar")} caption={t("Figure 4. Review Applicants, in the bounty sidebar.")}>
      <div className="card" style={{ maxWidth: 340, margin: "0 auto" }}>
        <div className="card-h"><h2>{t("Review Applicants")}</h2><span className="badge b-open" style={{ marginLeft: "auto" }}>{t("2 pending")}</span></div>
        <div className="card-b">
          <Field pin={1} label={t("Delivery deadline")} value="2026-12-30" />
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 12, border: "1px solid var(--line)", borderRadius: 10, background: "var(--surface-2)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span className="mono" style={{ width: 32, height: 32, borderRadius: 999, background: "var(--sunk)", display: "grid", placeItems: "center", fontSize: 12, fontWeight: 600 }}>{t("DV")}</span>
              <div><b style={{ fontSize: 13 }}>{t("dev.example")}</b><div className="mono" style={{ fontSize: 12, color: "var(--ink-3)" }}>{t("128 rep")}</div></div>
            </div>
            <p style={{ ...small, padding: "8px 10px", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8 }}>{t("I can fix the band table and add tests in 2 days.")}</p>
            <Spot n={2}><span className="btn btn-p btn-sm" style={{ width: "100%", justifyContent: "center" }}><UserCheck />{t("Select developer")}</span></Spot>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <span className="btn btn-o btn-sm" style={{ justifyContent: "center" }}><MessageSquare />{t("Message")}</span>
              <span className="btn btn-o btn-sm" style={{ justifyContent: "center", color: "var(--bad)", borderColor: "var(--bad)" }}><UserX />{t("Reject")}</span>
            </div>
          </div>
        </div>
      </div>
    </Figure>
  );
}

export function EscrowFigure() {
  const { t } = useUiPreferences();
  const money: CSSProperties = { background: "var(--gold-bg)", border: "1px solid var(--gold-line)", color: "var(--gold)", borderRadius: 8, padding: "10px 14px", fontWeight: 600, fontSize: 13, textAlign: "center" };
  return (
    <Figure screen={t("Escrow contract")} caption={t("Figure 5. A 100 USDC bounty: the client locks 110, the developer gets 100.")}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
        <div style={money}>{t("Client wallet")}<div className="mono" style={{ fontSize: 18 }}>{t("110 USDC")}</div></div>
        {arrow}
        <div style={{ ...money, background: "var(--surface)", color: "var(--ink)", borderColor: "var(--line-2)" }}>{t("Escrow contract")}<div className="mono" style={{ fontSize: 12, color: "var(--ink-3)" }}>{t("locked until release, refund or ruling")}</div></div>
        {arrow}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={money}>{t("Developer")}{" "}<span className="mono">{t("100 USDC")}</span></div>
          <div style={{ ...money, background: "var(--sunk)", color: "var(--ink-2)", borderColor: "var(--line)" }}>{t("Platform fee")}{" "}<span className="mono">{t("10 USDC")}</span></div>
        </div>
      </div>
    </Figure>
  );
}

export function ReviewFigure() {
  const { t } = useUiPreferences();
  const branch = (badge: string, tone: string, title: string, body: string) => (
    <div style={{ flex: "1 0 150px", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, padding: 12 }}>
      <span className={`badge ${tone}`}>{t(badge)}</span>
      <div style={{ fontWeight: 600, fontSize: 13, marginTop: 6 }}>{t(title)}</div>
      <p style={{ ...small, marginTop: 4 }}>{t(body)}</p>
    </div>
  );
  return (
    <Figure screen={t("After a delivery")} caption={t("Figure 6. The four ways a delivery can end.")}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, minWidth: 0 }}>
        <Node title={t("Delivery v1 submitted")} who="Developer" tone="b-mut" />
        <ArrowDown style={{ width: 16, color: "var(--ink-3)" }} />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, width: "100%" }}>
          {branch("Client", "b-open", "Release", "Escrow pays out. The developer withdraws in Wallet.")}
          {branch("Client", "b-prog", "Request changes", "Notes go to the developer, who submits v2. The 7-day window restarts.")}
          {branch("Either side", "b-bad", "Raise dispute", "72 h for evidence, then an arbiter rules.")}
          {branch("No answer", "b-mut", "Silence for 7 days", "The developer can Claim review timeout and get paid.")}
        </div>
      </div>
    </Figure>
  );
}

export function SubmitFigure() {
  const { t } = useUiPreferences();
  return (
    <Figure screen={t("Bounty · Delivery & Submissions")} caption={t("Figure 7. Submit your delivery, in the Delivery & Submissions tab.")}>
      <div className="card" style={{ minWidth: 0 }}>
        <div className="card-h"><h2>{t("Submit your delivery")}</h2><span className="badge b-prog" style={{ marginLeft: "auto" }}>{t("Awaiting submission")}</span></div>
        <div className="card-b">
          <Stepper labels={["Upload patch", "Run tests", "Prepare", "Sign"]} on={2} />
          <Spot n={1} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Field label={t("Summary of changes")} value={"Fixed the reading band table in calculateBand().\nRun `bun test` to verify."} tall />
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <Field label={t("Pull request URL")} value="https://github.com/org/repo/pull/123" />
              <Field label={t("Commit SHA (optional)")} value="9fceb02" />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13, color: "var(--ink-2)" }}>
              <Paperclip size={15} /><span className="mono">{t("fix-band.patch")}</span><span style={{ color: "var(--ink-3)" }}>{t("attached")}</span>
              <span className="btn btn-o btn-sm" style={{ marginLeft: "auto" }}>{t("Save draft to run tests")}</span>
            </div>
          </Spot>
          <Spot n={2} style={{ border: "1px solid var(--line)", borderRadius: 6, padding: 10, display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <span className="badge b-open">{t("All checks passed")}</span><span style={{ color: "var(--ink-2)" }}>{t("Automated checks · 2 of 2")}</span>
          </Spot>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Spot n={3}><span className="btn btn-o"><PackageCheck />{t("Prepare submission")}</span></Spot>
            <Spot n={4}><span className="btn btn-p"><Send />{t("Submit for review")}</span></Spot>
          </div>
          <span className="badge b-open">{t("Submission ready")}</span>
        </div>
      </div>
    </Figure>
  );
}
