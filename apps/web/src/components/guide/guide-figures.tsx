import type { CSSProperties, ReactNode } from "react";
import { ArrowDown, ArrowRight, Check, MessageSquare, PackageCheck, Paperclip, ScanSearch, Send, Sparkles, TriangleAlert, UserCheck, UserX } from "lucide-react";

const frame: CSSProperties = { background: "var(--bg)", border: "1px solid var(--line)", borderRadius: 10, padding: 20, overflowX: "auto" };
const fake: CSSProperties = { display: "flex", alignItems: "center", color: "var(--ink-3)", fontSize: 13 };
const small: CSSProperties = { margin: 0, fontSize: 12.5, color: "var(--ink-2)", lineHeight: 1.5 };
const tick: CSSProperties = { flex: "none", width: 16, height: 16, borderRadius: 4, background: "var(--ink)", color: "var(--surface)", display: "grid", placeItems: "center" };

function Figure({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <figure aria-label={caption} className="g-fig" style={{ margin: "20px 0", display: "flex", flexDirection: "column", gap: 8 }}>
      <div aria-hidden="true" style={{ ...frame, cursor: "default", userSelect: "none" }}>
        <div style={{ marginBottom: 14 }}><span className="badge b-mut">Illustration · not clickable</span></div>
        {children}
      </div>
      <figcaption style={{ fontSize: 12.5, color: "var(--ink-3)" }}>{caption}</figcaption>
    </figure>
  );
}

function Pin({ n }: { n: number }) {
  return <span className="mono" style={{ flex: "none", width: 20, height: 20, borderRadius: 999, background: "var(--brand)", color: "var(--surface)", display: "inline-grid", placeItems: "center", fontSize: 11, fontWeight: 700 }}>{n}</span>;
}

function Spot({ n, style, children }: { n: number; style?: CSSProperties; children: ReactNode }) {
  return <div className="g-spot" data-pin={n} style={style}>{children}</div>;
}

function Field({ label, value, pin, tall }: { label: string; value: string; pin?: number; tall?: boolean }) {
  const body = (
    <div className="field" style={{ flex: 1, minWidth: 150 }}>
      <span className="flab" style={{ display: "flex", alignItems: "center", gap: 6 }}>{pin && <Pin n={pin} />}{label}</span>
      <div className="inp" style={{ ...fake, height: tall ? 64 : 38, alignItems: tall ? "flex-start" : "center", paddingTop: tall ? 8 : undefined, whiteSpace: "pre-line" }}>{value}</div>
    </div>
  );
  return pin ? <Spot n={pin} style={{ flex: 1, minWidth: 150, display: "flex" }}>{body}</Spot> : body;
}

function Node({ title, who, tone }: { title: string; who: string; tone: string }) {
  return (
    <div style={{ flex: "none", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", minWidth: 112 }}>
      <span className={`badge ${tone}`}>{who}</span>
      <div style={{ fontWeight: 600, fontSize: 13, marginTop: 6, color: "var(--ink)" }}>{title}</div>
    </div>
  );
}

function Stepper({ labels, on }: { labels: string[]; on: number }) {
  return (
    <ol className="stepper g-stepper">
      {labels.map((label, index) => <li key={label} className={index < on ? "done" : index === on ? "on" : ""}><span className="n mono">{index + 1}</span>{label}</li>)}
    </ol>
  );
}

const arrow = <ArrowRight style={{ flex: "none", width: 16, color: "var(--ink-3)" }} />;

export function LifecycleFigure() {
  const steps = [
    ["Write a draft", "Client", "b-info"],
    ["Set up checks", "Client · AI helps", "b-info"],
    ["Publish", "Client · free", "b-info"],
    ["Apply", "Developer", "b-mut"],
    ["Select & fund", "Client · 24 h", "b-info"],
    ["Build & submit PR", "Developer", "b-mut"],
    ["Review", "Client · 7 days", "b-info"],
    ["Paid", "Contract", "b-open"],
  ] as const;
  return (
    <Figure caption="Figure 1. A bounty from draft to payout. Each box shows who acts and the time limit, if any.">
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {steps.map(([title, who, tone], index) => (
          <div key={title} style={{ display: "contents" }}>
            {index > 0 && arrow}
            <Node title={title} who={who} tone={tone} />
          </div>
        ))}
      </div>
    </Figure>
  );
}

export function PostFormFigure() {
  return (
    <Figure caption="Figure 2. Step 1 of Post a bounty: Describe. Each blue number points to a field explained in the list below.">
      <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 560 }}>
        <Stepper labels={["Describe", "Source and criteria", "Review and publish"]} on={0} />
        <div className="form" style={{ gap: 12 }}>
          <b style={{ fontSize: 14 }}>Basics</b>
          <Field pin={1} label="Title" value="Fix the reading band in calculateBand()" />
          <Spot n={2} style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Field label="Category" value="Bug fix" />
            <div className="field" style={{ flex: 1, minWidth: 150 }}>
              <span className="flab" style={{ display: "flex", alignItems: "center", gap: 6 }}><Pin n={2} />Difficulty</span>
              <div className="seg seg-difficulty"><button type="button" tabIndex={-1}>Easy</button><button type="button" tabIndex={-1} className="on">Medium</button><button type="button" tabIndex={-1}>Hard</button><button type="button" tabIndex={-1}>Expert</button></div>
            </div>
          </Spot>
          <Field pin={3} label="Required skills" value="TypeScript · Vitest" />
        </div>
        <div className="form" style={{ gap: 12 }}>
          <b style={{ fontSize: 14 }}>Scope</b>
          <Field pin={4} label="Description" value={"## Problem\ncalculateBand(6, 40, \"reading\") returns 3.5; the band table says 3."} tall />
          <Field pin={5} label="Acceptance criteria" value={"Reading: 6–7 correct answers give band 3\nAll existing tests still pass"} tall />
        </div>
        <div className="form" style={{ gap: 12 }}>
          <b style={{ fontSize: 14 }}>Budget &amp; deadlines</b>
          <Spot n={6} style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Field label="Bounty amount" value="100" />
            <Field label="Reward token" value="USDC · USD Coin" />
          </Spot>
          <Spot n={7} style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Field label="Estimated duration" value="3 days" />
            <Field label="Application deadline" value="2026-12-20" />
          </Spot>
          <Field pin={8} label="GitHub repository" value="https://github.com/org/repository" />
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <span className="btn btn-o"><ScanSearch />Check my scope</span>
          <span className="btn btn-p">Continue<ArrowRight /></span>
        </div>
      </div>
    </Figure>
  );
}

export function SourceChecksFigure() {
  const example = (title: string, now: string, should: string) => (
    <div style={{ display: "flex", gap: 10, padding: "10px 0", borderTop: "1px solid var(--line)" }}>
      <span style={{ ...tick, marginTop: 2 }}><Check size={12} /></span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 13 }}>{title}</div>
        <div className="mono" style={{ fontSize: 12, color: "var(--ink-2)" }}>
          {now === should ? <>returns {now} · keep it this way</> : <>now <span style={{ color: "var(--bad)" }}>{now}</span> → should be <span style={{ color: "var(--ok)" }}>{should}</span></>}
        </div>
      </div>
      <span style={{ marginLeft: "auto", fontSize: 12.5, color: "var(--link)" }}>Edit</span>
    </div>
  );
  const test = (title: string, tag: string) => (
    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "10px 12px", borderTop: "1px solid var(--line)" }}>
      <span style={tick}><Check size={12} /></span>
      <b style={{ fontSize: 13 }}>{title}</b>
      <span className="badge b-mut">{tag}</span>
    </div>
  );
  return (
    <Figure caption="Figure 3. The Automated checks panel of a bug fix. Each blue number matches a step in the list below.">
      <div className="card" style={{ minWidth: 560 }}>
        <div className="card-h"><h2>Automated checks</h2><span style={{ marginLeft: "auto", fontSize: 12, color: "var(--ink-3)" }}>Runs on every submission before you pay.</span></div>
        <div className="card-b">
          <Stepper labels={["Source", "Confirm", "Approve"]} on={1} />
          <Spot n={1}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderRadius: 8, background: "var(--ok-bg)", color: "var(--ok)", fontSize: 13 }}>
              <Pin n={1} /><Check size={16} /><span><b>Source is ready</b> · vitest · <span className="mono">42</span> files</span><span style={{ marginLeft: "auto", textDecoration: "underline" }}>Replace</span>
            </div>
          </Spot>
          <Spot n={2} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <Pin n={2} /><span className="btn btn-p"><Sparkles />Generate tests</span>
            <span style={{ fontSize: 12.5, color: "var(--ink-3)" }}>About 1 minute. AI reads your bounty and runs your code; you only confirm the list.</span>
          </Spot>
          <Spot n={3} style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}><Pin n={3} /><b style={{ fontSize: 13 }}>AI will write a test for each of these</b></div>
            <p style={{ ...small, margin: "4px 0 6px" }}>Untick anything that is wrong, or edit the value.</p>
            {example("calculateBand(6, 40, \"reading\")", "3.5", "3")}
            {example("calculateBand(30, 40, \"reading\")", "7", "7")}
            <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: 8 }}><span className="btn btn-p btn-sm">Write tests</span></div>
          </Spot>
          <Spot n={4} style={{ border: "1px solid var(--line)", borderRadius: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px" }}><Pin n={4} /><b style={{ fontSize: 13 }}>2 tests are ready for your review</b></div>
            {test("Reading band for 6 correct answers", "Reproduces the bug")}
            {test("Reading band for 30 correct answers", "Protects working code")}
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 12px", borderTop: "1px solid var(--line)" }}>
              <span className="btn btn-p btn-sm">Approve 2 tests</span>
              <span style={{ fontSize: 12.5, color: "var(--ink-3)" }}>Developers see approved tests before they apply.</span>
            </div>
          </Spot>
        </div>
      </div>
    </Figure>
  );
}

export function ApplicantsFigure() {
  return (
    <Figure caption="Figure 4. Review Applicants, in the sidebar of your bounty page. Each blue number matches a step in the list below.">
      <div className="card" style={{ maxWidth: 340, margin: "0 auto" }}>
        <div className="card-h"><h2>Review Applicants</h2><span className="badge b-open" style={{ marginLeft: "auto" }}>2 pending</span></div>
        <div className="card-b">
          <Field pin={1} label="Delivery deadline" value="2026-12-30" />
          <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 12, border: "1px solid var(--line)", borderRadius: 10, background: "var(--surface-2)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span className="mono" style={{ width: 32, height: 32, borderRadius: 999, background: "var(--sunk)", display: "grid", placeItems: "center", fontSize: 12, fontWeight: 600 }}>DV</span>
              <div><b style={{ fontSize: 13 }}>dev.example</b><div className="mono" style={{ fontSize: 12, color: "var(--ink-3)" }}>128 rep</div></div>
            </div>
            <p style={{ ...small, padding: "8px 10px", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8 }}>I can fix the band table and add tests in 2 days.</p>
            <Spot n={2}><span className="btn btn-p btn-sm" style={{ width: "100%", justifyContent: "center" }}><Pin n={2} /><UserCheck />Select developer</span></Spot>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <span className="btn btn-o btn-sm" style={{ justifyContent: "center" }}><MessageSquare />Message</span>
              <span className="btn btn-o btn-sm" style={{ justifyContent: "center", color: "var(--bad)", borderColor: "var(--bad)" }}><UserX />Reject</span>
            </div>
          </div>
        </div>
      </div>
    </Figure>
  );
}

export function EscrowFigure() {
  const money: CSSProperties = { background: "var(--gold-bg)", border: "1px solid var(--gold-line)", color: "var(--gold)", borderRadius: 8, padding: "10px 14px", fontWeight: 600, fontSize: 13, textAlign: "center" };
  return (
    <Figure caption="Figure 5. Funding a 100 USDC bounty. The client locks 110 USDC; on release the developer gets the full 100.">
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
        <div style={money}>Client wallet<div className="mono" style={{ fontSize: 18 }}>110 USDC</div></div>
        {arrow}
        <div style={{ ...money, background: "var(--surface)", color: "var(--ink)", borderColor: "var(--line-2)" }}>Escrow contract<div className="mono" style={{ fontSize: 12, color: "var(--ink-3)" }}>locked until release, refund or ruling</div></div>
        {arrow}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={money}>Developer <span className="mono">100 USDC</span></div>
          <div style={{ ...money, background: "var(--sunk)", color: "var(--ink-2)", borderColor: "var(--line)" }}>Platform fee <span className="mono">10 USDC</span></div>
        </div>
      </div>
    </Figure>
  );
}

export function ReviewFigure() {
  const branch = (badge: string, tone: string, title: string, body: string) => (
    <div style={{ flex: "1 0 150px", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, padding: 12 }}>
      <span className={`badge ${tone}`}>{badge}</span>
      <div style={{ fontWeight: 600, fontSize: 13, marginTop: 6 }}>{title}</div>
      <p style={{ ...small, marginTop: 4 }}>{body}</p>
    </div>
  );
  return (
    <Figure caption="Figure 6. What can happen after a delivery is submitted.">
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, minWidth: 620 }}>
        <Node title="Delivery v1 submitted" who="Developer" tone="b-mut" />
        <ArrowDown style={{ width: 16, color: "var(--ink-3)" }} />
        <div style={{ display: "flex", gap: 10, width: "100%" }}>
          {branch("Client", "b-open", "Release", "Escrow pays out. The developer withdraws under Wallet & claims.")}
          {branch("Client", "b-prog", "Request changes", "Notes go to the developer, who submits v2. The 7-day window restarts.")}
          {branch("Either side", "b-bad", "Raise dispute", "72 h for evidence, then an arbiter rules.")}
          {branch("No answer", "b-mut", "Silence for 7 days", "The developer can Claim review timeout and get paid.")}
        </div>
      </div>
    </Figure>
  );
}

export function SubmitFigure() {
  return (
    <Figure caption="Figure 7. The Submit your delivery card in the Delivery & Submissions tab. The bar at the top tracks your progress (green: done, dark: current step). Each blue number matches a step in the list below.">
      <div className="card" style={{ minWidth: 560 }}>
        <div className="card-h"><h2>Submit your delivery</h2><span className="badge b-prog" style={{ marginLeft: "auto" }}>Awaiting submission</span></div>
        <div className="card-b">
          <Stepper labels={["Upload patch", "Run tests", "Prepare", "Sign"]} on={2} />
          <Spot n={1} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Field label="Summary of changes" value={"Fixed the reading band table in calculateBand().\nRun `bun test` to verify."} tall />
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <Field label="Pull request URL" value="https://github.com/org/repo/pull/123" />
              <Field label="Commit SHA (optional)" value="9fceb02" />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13, color: "var(--ink-2)" }}>
              <Pin n={1} /><Paperclip size={15} /><span className="mono">fix-band.patch</span><span style={{ color: "var(--ink-3)" }}>· 1 file(s) attached</span>
              <span className="btn btn-o btn-sm" style={{ marginLeft: "auto" }}>Save draft to run tests</span>
            </div>
          </Spot>
          <Spot n={2} style={{ border: "1px solid var(--line)", borderRadius: 6, padding: 10, display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <Pin n={2} /><span className="badge b-open">All checks passed</span><span style={{ color: "var(--ink-2)" }}>Automated checks · <span className="mono">2 / 2</span></span>
          </Spot>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Spot n={3}><span className="btn btn-o"><Pin n={3} /><PackageCheck />Prepare submission</span></Spot>
            <Spot n={4}><span className="btn btn-p"><Pin n={4} /><Send />Submit for review</span></Spot>
          </div>
          <p className="banner bn-warn" style={{ margin: 0 }}><TriangleAlert size={16} /><span>You cannot change this delivery after you sign.</span></p>
        </div>
      </div>
    </Figure>
  );
}
