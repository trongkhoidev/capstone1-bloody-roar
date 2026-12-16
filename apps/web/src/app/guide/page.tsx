import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { Compass, Info, Plus, Settings, TriangleAlert } from "lucide-react";
import { getServerUser } from "@/lib/server-session";
import { GuideNav } from "@/components/guide/guide-nav";
import { EscrowFigure, LifecycleFigure, PostFormFigure, ReviewFigure, SourceChecksFigure, SubmitFigure } from "@/components/guide/guide-figures";

export const metadata: Metadata = {
  title: "Guide",
  description: "How Bloody-Roar works for clients and developers, from first sign-in to payout and disputes.",
};

const RULES = [
  ["24 h", "For the client to fund after selecting a developer. Otherwise the bounty reopens."],
  ["7 days", "Review window after the latest submission. Resubmitting starts a fresh window; silence lets the developer claim."],
  ["72 h", "For the other side to add evidence once a dispute opens. No ruling before it closes."],
  ["10%", "Platform fee, paid by the client on top of the bounty: a 100 USDC bounty costs 110. The developer gets the full bounty. A full refund returns the fee too."],
];

const FAQ = [
  ["Does publishing a bounty cost anything?", "No. Publishing is free and needs no signature. You only sign and pay when you fund the developer you selected."],
  ["Do I have to set up source & checks?", "No, it is optional. Without it the client reviews the pull request by hand. With approved tests, every delivery must pass them before the developer can submit."],
  ["Can I edit a delivery after submitting?", "No. A signed delivery is fixed on-chain by its hash. If the client asks for changes, submit a new version (v2, v3, …)."],
  ["Where is my money after the client accepts?", "It moves to your claimable balance. Open Wallet & claims and press Withdraw funds to send it to your wallet."],
  ["Is the AI the final judge?", "No. AI drafts criteria and tests and can summarise a dispute, but it is advisory. The client approves tests, and an arbiter rules disputes."],
];

function Section({ id, eyebrow, title, children }: { id: string; eyebrow?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} style={{ scrollMarginTop: 76, paddingTop: 36, borderTop: "1px solid var(--line)", marginTop: 36 }}>
      {eyebrow && <p className="lab" style={{ color: "var(--brand)" }}>{eyebrow}</p>}
      <h2 className="h1" style={{ fontSize: 24, marginTop: 4 }}>{title}</h2>
      <div className="guide-prose" style={{ color: "var(--ink-2)", fontSize: 14.5, lineHeight: 1.75, marginTop: 10, display: "flex", flexDirection: "column", gap: 12 }}>{children}</div>
    </section>
  );
}

function Steps({ items }: { items: [string, ReactNode][] }) {
  return (
    <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
      {items.map(([head, body], index) => (
        <li key={head} style={{ display: "flex", gap: 12 }}>
          <span className="mono" style={{ flex: "none", width: 24, height: 24, borderRadius: 999, background: "var(--sunk)", display: "grid", placeItems: "center", fontWeight: 600, fontSize: 12, color: "var(--ink)", marginTop: 2 }}>{index + 1}</span>
          <div><b style={{ color: "var(--ink)" }}>{head}</b><div>{body}</div></div>
        </li>
      ))}
    </ol>
  );
}

function Note({ warn, children }: { warn?: boolean; children: ReactNode }) {
  const Icon = warn ? TriangleAlert : Info;
  return <div className={`banner ${warn ? "bn-warn" : "bn-info"}`}><Icon aria-hidden="true" size={16} style={{ marginTop: 2 }} /><div><b>{warn ? "Heads up:" : "Note:"}</b> {children}</div></div>;
}

const ui = (text: string) => <b style={{ color: "var(--ink)" }}>{text}</b>;

export default async function GuidePage() {
  const user = await getServerUser();
  return (
    <div className="mx-auto flex max-w-6xl gap-10 px-4 py-10 sm:px-6 lg:px-8">
      <aside className="hidden lg:block" style={{ flex: "0 0 200px" }}>
        <GuideNav />
      </aside>

      <main style={{ flex: 1, minWidth: 0, maxWidth: 780 }}>
        <header id="overview" style={{ scrollMarginTop: 76 }}>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--brand)]">Guide</p>
          <h1 className="display" style={{ fontSize: 36, marginTop: 6 }}>How Bloody-Roar works</h1>
          <p className="lead">
            Clients post GitHub issues with a USDC reward. Developers apply and deliver a pull request. An escrow contract holds the money, so neither side, nor the platform, can take it back unilaterally.
          </p>
          <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
            <Link href="/marketplace" className="btn btn-p"><Compass aria-hidden="true" />Browse bounties</Link>
            {user?.role !== "ADMIN" && <Link href="/issues/create" className="btn btn-o"><Plus aria-hidden="true" />Post a bounty</Link>}
            <Link href="/profile" className="btn btn-o"><Settings aria-hidden="true" />Set up profile</Link>
          </div>
          <LifecycleFigure />
        </header>

        <Section id="account" eyebrow="Start here" title="Account & roles">
          <p>Your wallet is your account. Press {ui("Connect wallet")} in the top bar and sign the message; no transaction, no gas. Then open {ui("Profile")} to add a name, avatar, skills and links (GitHub, LinkedIn, portfolio).</p>
          <p>One account can do both: post bounties as a client and solve other people&apos;s bounties as a developer. What you can do on a bounty depends on your part in it: its owner selects, funds and reviews; the selected developer submits and gets paid. You cannot apply to your own bounty. The {ui("Client")} or {ui("Developer")} label in profile settings only changes how your profile is shown, not your permissions. Keep your skills current: bounties that match them notify you.</p>
          <Note>Funding and payouts use test USDC on Base Sepolia. Make sure your wallet is on that network before you sign.</Note>
        </Section>

        <Section id="post-a-bounty" eyebrow="When you post" title="Posting a bounty">
          <p>Open {ui("Post a bounty")} from the top bar. The form is a single page: scroll down through its three sections (Basics, Scope &amp; Criteria, Budget &amp; Deadlines) and press {ui("Publish bounty")} at the bottom. The step bar at the top of the form is only an outline; you do not click through it. The numbers below match Figure 2.</p>
          <PostFormFigure />
          <Steps items={[
            ["Title", "One line that names the bug or feature and where it lives, e.g. the function or page."],
            ["Category", "Bug fix, feature, smart contract, security audit, and so on. Developers filter by it."],
            ["Required skills", "Up to 10. Developers with these skills get notified."],
            ["Description", <>Markdown. Use two headings: {ui("## Problem")} (what happens now, how to reproduce) and {ui("## Acceptance criteria")} (a checklist you can verify: a test passes, a screen renders). This list is what the delivery is judged against in a dispute.</>],
            ["Screenshots", "Paste straight into the description box or choose files (images, 5 MB each). The first image becomes the cover in the marketplace."],
            ["Bounty amount", "What the developer receives, between 0.5 and 100,000 USDC. You pay 10% on top when funding."],
            ["Estimated duration", "How long you expect the work to take. It sets expectations, not a contract deadline."],
            ["Application deadline", "The last day developers can apply."],
            ["GitHub repository", "The full URL of the repo the developer works on. It also pre-fills the source for automated checks."],
          ]} />
          <Note>Publishing is free and needs no signature. By publishing you agree that the developer keeps a non-exclusive licence to reuse their fix.</Note>
        </Section>

        <Section id="source-checks" title="Source & checks (optional)">
          <p>After publishing you land on the bounty page. As the owner you see {ui("Manage source & checks")}. Use it if you want deliveries tested automatically before they reach you.</p>
          <SourceChecksFigure />
          <Steps items={[
            ["Prepare the source", <>Choose a public GitHub repository and branch, then {ui("Prepare from GitHub")}. Or upload the code as a ZIP.</>],
            ["Write the bug brief", <>Fill in current behaviour, expected behaviour and steps to reproduce, and pick the source file involved. A concrete example (what you call, what you get, what you expect) matters most. Stuck? {ui("Help me fill this in")} asks you a few questions.</>],
            ["Generate criteria", <>{ui("Generate with AI")} drafts acceptance criteria with test code. Read each one, edit it, or add your own with {ui("+ Add a criterion")}.</>],
            ["Run the base check", <>Each test with code runs on the current code by itself; after editing a test press {ui("Run base check again")}. A test for the bug must fail on its assertion, and a test for behaviour that already works must pass.</>],
            ["Approve the criteria", <>{ui("Approve")} unlocks only after a test passes the base check. Only approved criteria run on deliveries.</>],
          ]} />
          <Note warn>Preparing a new source resets approval of the automated tests. Without source code, AI drafts criteria in words only and nothing runs on submissions.</Note>
        </Section>

        <Section id="select-fund" title="Select a developer and fund the escrow">
          <p>Applications appear on the bounty page. Open a developer&apos;s profile to see skills, reputation and past work, or press {ui("Message")} to ask questions first. Then press {ui("Select developer")}; your wallet opens right away to fund the escrow.</p>
          <p>Sign in your wallet: first the funding terms, then an approval for USDC, then the deposit. If you close the wallet, you have {ui("24 hours")} to press {ui("Fund escrow")} and finish. The bounty moves to {ui("In progress")} and the developer can start.</p>
          <EscrowFigure />
        </Section>

        <Section id="review" title="Review a delivery">
          <p>When the developer submits, you get a notification and the delivery shows up in the {ui("Delivery & Submissions")} tab with the PR link, summary, files and test results. Check it against your acceptance criteria, then choose:</p>
          <ReviewFigure />
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            <li>{ui("Release")}, then {ui("Confirm release")}: the contract pays the developer. Afterwards leave a rating.</li>
            <li>{ui("Request changes")}: write what is missing. The developer submits a new version, which restarts the 7-day window.</li>
            <li>{ui("Open a dispute")}: only if you cannot agree. See <a href="#disputes" style={{ color: "var(--link)" }}>Disputes</a>.</li>
          </ul>
          <Note warn>If you do nothing for 7 days after the latest submission, the developer can claim the payment.</Note>
        </Section>

        <Section id="find-apply" eyebrow="When you solve" title="Find and apply">
          <Steps items={[
            ["Find a bounty", <>Search the {ui("Marketplace")} by keyword, category or skill. Open a bounty to read the scope, acceptance criteria and discussion.</>],
            ["Ask before applying", "Unclear scope is the main cause of disputes. Ask in the discussion first; the client's answer is part of the record."],
            ["Apply", <>Write a short message on how you will solve it and how long it takes, then press {ui("Apply to this task")}. Track it in the Dashboard under {ui("Applications")}.</>],
            ["Wait for funding", "When the client selects you, they have 24 hours to fund. Start coding only after the bounty shows In progress; before that no money is locked."],
          ]} />
        </Section>

        <Section id="submit-work" title="Submit your code">
          <p>You work in the client&apos;s repository as usual: fork it, push a branch and open a pull request on GitHub. Bloody-Roar does not host code; you submit a reference to it. On the bounty page open the {ui("Delivery & Submissions")} tab and fill in {ui("Submit your delivery")}.</p>
          <SubmitFigure />
          <p>Do the steps in order. The bar at the top of the card updates by itself as you go, and each button unlocks only after the step before it is done: {ui("Prepare submission")} needs a delivery (and passing tests, if the bounty has them), {ui("Submit for review")} needs a prepared submission.</p>
          <Steps items={[
            ["Upload patch", <>Write a {ui("Summary of changes")} (what changed and how to verify it), paste the {ui("Pull request URL")}, and optionally the {ui("Commit SHA")}. Files up to 50 MB are optional, except when the bounty has approved tests: then a .patch or .diff file is required, because the tests run on that file and not on the PR link. Press {ui("Save draft to run tests")} after attaching it.</>],
            ["Run tests", <>Only when the client approved automated tests. The checks run on your draft; you need {ui("All checks passed")} to continue. Open {ui("View test log")} if something fails, fix it, save the draft again and rerun. Without tests this step is skipped.</>],
            ["Prepare", <>{ui("Prepare submission")} freezes the delivery and computes its hash. If you edit any field afterwards, prepare again.</>],
            ["Sign", <>{ui("Submit for review")} opens your wallet. Signing records the delivery hash on-chain and starts the client&apos;s 7-day review window.</>],
          ]} />
          <Note warn>You cannot change a delivery after you sign. If the client requests changes, submit a new version; each one shows as Delivery v1, v2, … in the list.</Note>
          <Note>A prepared submission expires after a while. If signing fails with “expired”, just press Prepare submission again.</Note>
        </Section>

        <Section id="get-paid" title="Get paid">
          <p>When the client accepts, the escrow moves the full bounty to your claimable balance. Open {ui("Wallet & claims")} in the sidebar and press {ui("Withdraw funds")} to send it to your wallet.</p>
          <p>If the client stays silent for 7 days after your latest submission, a {ui("Claim review timeout")} button appears on the bounty. Press it to get paid without their answer.</p>
        </Section>

        <Section id="rules" eyebrow="Reference" title="Escrow rules, fixed in the contract">
          <p>Every number below is a constant in BloodyRoarEscrow.sol. Nobody can change them for a funded bounty.</p>
          <div className="rules">
            {RULES.map(([value, text]) => (
              <div className="rule" key={value}><div className="v mono">{value}</div><p>{text}</p></div>
            ))}
          </div>
        </Section>

        <Section id="disputes" title="If something goes wrong">
          <p>Before a dispute, try {ui("Propose settlement")}: offer a split of the escrow. If the other side accepts, the contract pays it out at once.</p>
          <Steps items={[
            ["Open a dispute", "Either side, from the bounty page, with evidence attached (screenshots, logs, links)."],
            ["Evidence window", "The other side has 72 hours to submit counter-evidence. No ruling happens before it closes."],
            ["Ruling", "An arbiter compares the delivery with the acceptance criteria and the discussion, then rules. The ruling can be challenged once before it is finalized."],
            ["Payout", "The contract pays out the result. If the arbiter does not rule in time, either side can split the escrow."],
          ]} />
        </Section>

        <Section id="faq" title="FAQ">
          {FAQ.map(([question, answer]) => (
            <details key={question} className="card" style={{ padding: "12px 16px" }}>
              <summary style={{ cursor: "pointer", fontWeight: 600, color: "var(--ink)" }}>{question}</summary>
              <p style={{ margin: "8px 0 0" }}>{answer}</p>
            </details>
          ))}
        </Section>
      </main>
    </div>
  );
}
