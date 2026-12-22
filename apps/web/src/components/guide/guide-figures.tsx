"use client";

import type { CSSProperties, ReactNode } from "react";
import { ArrowDown, ArrowRight, Bold, Code, GitBranch, ImagePlus, Italic, PackageCheck, Send } from "lucide-react";
import { useUiPreferences } from "@/lib/ui-preferences";

const frame: CSSProperties = { background: "var(--bg)", border: "1px solid var(--line)", borderRadius: 10, padding: 20, overflowX: "auto" };
const fake: CSSProperties = { display: "flex", alignItems: "center", color: "var(--ink-3)", fontSize: 13 };

function Figure({ caption, children }: { caption: string; children: ReactNode }) {
  const { t } = useUiPreferences();
  return (
    <figure aria-label={caption} style={{ margin: "20px 0", display: "flex", flexDirection: "column", gap: 8 }}>
      <div aria-hidden="true" style={{ ...frame, cursor: "default", userSelect: "none" }}>
        <div style={{ marginBottom: 14 }}><span className="badge b-mut">{t("Illustration · not clickable")}</span></div>
        {children}
      </div>
      <figcaption style={{ fontSize: 12.5, color: "var(--ink-3)" }}>{caption}</figcaption>
    </figure>
  );
}

function Pin({ n }: { n: number }) {
  return <span className="mono" style={{ flex: "none", width: 20, height: 20, borderRadius: 999, background: "var(--brand)", color: "var(--surface)", display: "inline-grid", placeItems: "center", fontSize: 12, fontWeight: 700 }}>{n}</span>;
}

function Field({ label, value, pin, tall }: { label: string; value: string; pin?: number; tall?: boolean }) {
  const { t } = useUiPreferences();
  return (
    <div className="field" style={{ flex: 1, minWidth: 160 }}>
      <span className="flab" style={{ display: "flex", alignItems: "center", gap: 6 }}>{pin && <Pin n={pin} />}{label}</span>
      <div className="inp" style={{ ...fake, height: tall ? 76 : 38, alignItems: tall ? "flex-start" : "center", paddingTop: tall ? 8 : undefined, whiteSpace: "pre-line" }}>{t(value)}</div>
    </div>
  );
}

function Node({ title, who, tone }: { title: string; who: string; tone: string }) {
  return (
    <div style={{ flex: "none", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, padding: "10px 12px", minWidth: 118 }}>
      <span className={`badge ${tone}`}>{who}</span>
      <div style={{ fontWeight: 600, fontSize: 13, marginTop: 6, color: "var(--ink)" }}>{title}</div>
    </div>
  );
}

const arrow = <ArrowRight style={{ flex: "none", width: 16, color: "var(--ink-3)" }} />;

export function LifecycleFigure() {
  const { t } = useUiPreferences();
  const steps = [
    ["Post bounty", "Client", "b-info"],
    ["Apply", "Developer", "b-mut"],
    ["Select developer", "Client", "b-info"],
    ["Fund escrow", "Client · 24 h", "b-info"],
    ["Build & submit PR", "Developer", "b-mut"],
    ["Review", "Client · 7 days", "b-info"],
    ["Paid", "Contract", "b-open"],
  ] as const;
  return (
    <Figure caption={t("Figure 1. A bounty from post to payout. Each box shows who acts and the time limit, if any.")}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {steps.map(([title, who, tone], index) => (
          <div key={title} style={{ display: "contents" }}>
            {index > 0 && arrow}
            <Node title={t(title)} who={t(who)} tone={tone} />
          </div>
        ))}
      </div>
    </Figure>
  );
}

export function PostFormFigure() {
  const { t } = useUiPreferences();
  return (
    <Figure caption={t("Figure 2. The three steps of the Post a bounty form. Each blue number points to a field explained in the list below.")}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 560 }}>
        <div className="form" style={{ gap: 12 }}>
          <b style={{ fontSize: 14 }}>{t("Step {current} of {total}: {name}", { current: 1, total: 3, name: t("Basics") })}</b>
          <Field pin={1} label={t("Title")} value="Fix reentrancy in StakingVault.withdraw()" />
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Field pin={2} label={t("Category")} value="Smart contract" />
            <Field pin={3} label={t("Required skills")} value="Solidity · Foundry" />
          </div>
        </div>
        <div className="form" style={{ gap: 12 }}>
          <b style={{ fontSize: 14 }}>{t("Step {current} of {total}: {name}", { current: 2, total: 3, name: t("Scope & criteria") })}</b>
          <div className="field">
            <span className="flab" style={{ display: "flex", alignItems: "center", gap: 6 }}><Pin n={4} />{t("Description")}</span>
            <div style={{ border: "1px solid var(--line-2)", borderRadius: 6, overflow: "hidden" }}>
              <div style={{ display: "flex", gap: 10, padding: "6px 10px", borderBottom: "1px solid var(--line)", background: "var(--surface-2)", color: "var(--ink-3)" }}>
                <Bold size={14} /><Italic size={14} /><Code size={14} />
              </div>
              <pre className="mono" style={{ margin: 0, padding: 10, fontSize: 12, color: "var(--ink-2)", background: "var(--surface)", whiteSpace: "pre-wrap" }}>{"## Problem\nwithdraw() sends ETH before updating the balance.\n\n## Acceptance criteria\n- A reentrant call reverts\n- All tests on main still pass"}</pre>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--ink-2)" }}><Pin n={5} /><ImagePlus size={16} />{t("Screenshots: paste into the box or choose files. The first image is the cover.")}</div>
          <Field pin={6} label={t("GitHub repository")} value="https://github.com/org/repository" />
        </div>
        <div className="form" style={{ gap: 12 }}>
          <b style={{ fontSize: 14 }}>{t("Step {current} of {total}: {name}", { current: 3, total: 3, name: t("Budget & deadlines") })}</b>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Field pin={7} label={t("Bounty amount")} value="100  USDC" />
            <Field pin={8} label={t("Estimated duration")} value="3 days" />
            <Field pin={9} label={t("Application deadline")} value="2026-12-20" />
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end" }}><span className="btn btn-p"><Send />{t("Publish bounty")}</span></div>
      </div>
    </Figure>
  );
}

export function SourceChecksFigure() {
  const { t } = useUiPreferences();
  const boxes = [
    ["Source code", "Public GitHub repo + branch, or a ZIP upload.", <GitBranch key="i" size={16} />],
    ["Bug brief", "Current vs expected behaviour, steps to reproduce, a source file.", null],
    ["Acceptance criteria", "AI drafts tests from the brief. You edit each one.", null],
    ["Base check", "Runs each test on the current code. Approve unlocks once it passes.", null],
  ] as const;
  return (
    <Figure caption={t("Figure 3. Optional setup on the bounty page after publishing: Manage source & checks. Approved tests then gate every submission.")}>
      <div style={{ display: "flex", alignItems: "stretch", gap: 8 }}>
        {boxes.map(([title, body, icon], index) => (
          <div key={title} style={{ display: "contents" }}>
            {index > 0 && <div style={{ display: "grid", placeItems: "center" }}>{arrow}</div>}
            <div style={{ flex: "1 0 150px", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, padding: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, fontSize: 13 }}><Pin n={index + 1} />{t(title)}{icon}</div>
              <p style={{ margin: "6px 0 0", fontSize: 12.5, color: "var(--ink-2)", lineHeight: 1.5 }}>{t(body)}</p>
            </div>
          </div>
        ))}
      </div>
    </Figure>
  );
}

export function EscrowFigure() {
  const { t } = useUiPreferences();
  const money: CSSProperties = { background: "var(--gold-bg)", border: "1px solid var(--gold-line)", color: "var(--gold)", borderRadius: 8, padding: "10px 14px", fontWeight: 600, fontSize: 13, textAlign: "center" };
  return (
    <Figure caption={t("Figure 4. Funding a 100 USDC bounty. The client locks 110 USDC; on release the developer gets the full 100.")}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
        <div style={money}>{t("Client wallet")}<div className="mono" style={{ fontSize: 18 }}>110 USDC</div></div>
        {arrow}
        <div style={{ ...money, background: "var(--surface)", color: "var(--ink)", borderColor: "var(--line-2)" }}>{t("Escrow contract")}<div className="mono" style={{ fontSize: 12, color: "var(--ink-3)" }}>{t("locked until release, refund or ruling")}</div></div>
        {arrow}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={money}>{t("Developer")}{" "}<span className="mono">100 USDC</span></div>
          <div style={{ ...money, background: "var(--sunk)", color: "var(--ink-2)", borderColor: "var(--line)" }}>{t("Platform fee")}{" "}<span className="mono">10 USDC</span></div>
        </div>
      </div>
    </Figure>
  );
}

export function SubmitFigure() {
  const { t } = useUiPreferences();
  return (
    <Figure caption={t("Figure 5. The Submit your delivery card in the Delivery & Submissions tab. The bar at the top tracks your progress (green: done, dark: current step). Each blue number shows where that step happens.")}>
      <div className="card" style={{ minWidth: 560 }}>
        <div className="card-h"><h2>{t("Submit your delivery")}</h2><span className="badge b-prog" style={{ marginLeft: "auto" }}>{t("Awaiting submission")}</span></div>
        <div className="card-b">
          <ol className="stepper">
            <li className="done"><span className="n mono">1</span>{t("Upload patch")}</li>
            <li className="done"><span className="n mono">2</span>{t("Run tests")}</li>
            <li className="on"><span className="n mono">3</span>{t("Prepare")}</li>
            <li><span className="n mono">4</span>{t("Sign")}</li>
          </ol>
          <Field pin={1} label={t("Summary of changes")} value={"Added a reentrancy guard to withdraw().\nRun `forge test` to verify."} tall />
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Field label={t("Pull request URL")} value="https://github.com/org/repo/pull/123" />
            <Field label={t("Commit SHA (optional)")} value="9fceb02" />
          </div>
          <div style={{ border: "1px solid var(--line)", borderRadius: 6, padding: 10, display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <Pin n={2} /><span className="badge b-open">{t("All checks passed")}</span><span style={{ color: "var(--ink-2)" }}>{t("Automated checks · 3 / 3")}</span>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <Pin n={3} /><span className="btn btn-o"><PackageCheck />{t("Prepare submission")}</span>
            <Pin n={4} /><span className="btn btn-p"><Send />{t("Submit for review")}</span>
          </div>
          <span className="badge b-open">{t("Submission ready")}</span>
        </div>
      </div>
    </Figure>
  );
}

export function ReviewFigure() {
  const { t } = useUiPreferences();
  const branch = (badge: string, tone: string, title: string, body: string) => (
    <div style={{ flex: "1 0 170px", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, padding: 12 }}>
      <span className={`badge ${tone}`}>{t(badge)}</span>
      <div style={{ fontWeight: 600, fontSize: 13, marginTop: 6 }}>{t(title)}</div>
      <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "var(--ink-2)", lineHeight: 1.5 }}>{t(body)}</p>
    </div>
  );
  return (
    <Figure caption={t("Figure 6. What can happen after a delivery is submitted.")}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, minWidth: 560 }}>
        <Node title={t("Delivery v1 submitted")} who={t("Developer")} tone="b-mut" />
        <ArrowDown style={{ width: 16, color: "var(--ink-3)" }} />
        <div style={{ display: "flex", gap: 10, width: "100%" }}>
          {branch("Client", "b-open", "Release", "Escrow pays out. The developer withdraws on the Wallet page.")}
          {branch("Client", "b-prog", "Request changes", "Notes go to the developer, who submits v2. The 7-day window restarts.")}
          {branch("Either side", "b-bad", "Open a dispute", "72 h for evidence, then an arbiter rules.")}
          {branch("No answer", "b-mut", "Silence for 7 days", "The developer can Claim review timeout and get paid.")}
        </div>
      </div>
    </Figure>
  );
}
