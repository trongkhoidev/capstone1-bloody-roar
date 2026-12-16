import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, ChevronDown, Code2, Compass, FileText, Info, Megaphone, MousePointerClick, Plus, Settings, TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { getServerUser } from "@/lib/server-session";
import { GuideChips, GuideNav, GuideSpotlight } from "@/components/guide/guide-nav";
import { ApplicantsFigure, EscrowFigure, LifecycleFigure, PostFormFigure, ReviewFigure, SourceChecksFigure, SubmitFigure } from "@/components/guide/guide-figures";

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
  ["Do I have to set up automated tests?", "No, tests are optional. But every bounty needs at least one approved criterion before you can select a developer. Without tests, you review each delivery by hand against your criteria."],
  ["Can I save a bounty and finish it later?", "Yes. Continue in step 1 saves a private draft, and the form remembers it in this browser. Nobody else sees it until you press Publish bounty. Start a new bounty discards it."],
  ["How many bounties can I post?", "Up to 5 a day per account."],
  ["Can I edit a delivery after submitting?", "No. A signed delivery is fixed on-chain by its hash. If the client asks for changes, submit a new version (v2, v3, …)."],
  ["Where is my money after the client accepts?", "It moves to your claimable balance. Open Wallet & claims and press Withdraw funds to send it to your wallet."],
  ["Is the AI the final judge?", "No. AI drafts criteria and tests, writes an acceptance report and can summarise a dispute, but it is advisory. The client approves tests, and an arbiter rules disputes."],
];

const AUDIENCE: Record<string, [string, LucideIcon]> = {
  start: ["Start here", BookOpen],
  client: ["For clients", Megaphone],
  developer: ["For developers", Code2],
  reference: ["Reference", FileText],
};

function Section({ id, audience, title, children }: { id: string; audience: keyof typeof AUDIENCE; title: string; children: ReactNode }) {
  const [label, Icon] = AUDIENCE[audience]!;
  return (
    <section id={id} className="g-sec">
      <p className="g-eyebrow" data-audience={audience}><Icon aria-hidden="true" />{label}</p>
      <h2 className="h1">{title}</h2>
      <div className="g-body">{children}</div>
    </section>
  );
}

function Steps({ items, pinned }: { items: [string, ReactNode][]; pinned?: boolean }) {
  return (
    <ol className="g-steps">
      {items.map(([head, body], index) => (
        <li key={head} className={pinned ? "g-step" : undefined} data-step={pinned ? index + 1 : undefined}>
          <span className="mono g-step-n">{index + 1}</span>
          <div><b>{head}</b><div>{body}</div></div>
        </li>
      ))}
    </ol>
  );
}

function Walk({ figure, items }: { figure: ReactNode; items: [string, ReactNode][] }) {
  return (
    <div className="g-walk">
      <div className="g-walk-fig">{figure}</div>
      <div className="g-walk-steps">
        <p className="g-hint"><MousePointerClick aria-hidden="true" />Point at a step to find it in the figure.</p>
        <Steps pinned items={items} />
      </div>
    </div>
  );
}

function Note({ warn, children }: { warn?: boolean; children: ReactNode }) {
  const Icon = warn ? TriangleAlert : Info;
  return <div className={`banner ${warn ? "bn-warn" : "bn-info"}`}><Icon aria-hidden="true" size={16} style={{ marginTop: 2 }} /><div><b>{warn ? "Heads up:" : "Note:"}</b> {children}</div></div>;
}

const PATHS: [keyof typeof AUDIENCE, string, [string, string][]][] = [
  ["client", "I want to post a bounty", [["#post-a-bounty", "Write and publish a bounty"], ["#source-checks", "Set up criteria and checks"], ["#select-fund", "Select and fund"], ["#review", "Review a delivery"]]],
  ["developer", "I want to solve bounties", [["#find-apply", "Find and apply"], ["#submit-work", "Submit your code"], ["#get-paid", "Get paid"]]],
];

const ui = (text: string) => <b style={{ color: "var(--ink)" }}>{text}</b>;

export default async function GuidePage() {
  const user = await getServerUser();
  return (
    <div className="g-page">
      <aside className="hidden lg:block" style={{ flex: "0 0 200px" }}>
        <GuideNav />
      </aside>
      <GuideSpotlight />

      <main className="g-main">
        <header id="overview" className="g-sec g-hero">
          <div className="g-hero-grid">
            <div>
              <p className="g-eyebrow" data-audience="start"><BookOpen aria-hidden="true" />Guide</p>
              <h1 className="display">How Bloody-Roar works</h1>
              <p className="lead">
                Clients post GitHub issues with a USDC reward. Developers apply and deliver a pull request. An escrow contract holds the money, so neither side, nor the platform, can take it back unilaterally.
              </p>
              <div className="g-actions">
                <Link href="/marketplace" className="btn btn-p"><Compass aria-hidden="true" />Browse bounties</Link>
                {user?.role !== "ADMIN" && <Link href="/issues/create" className="btn btn-o"><Plus aria-hidden="true" />Post a bounty</Link>}
                <Link href="/profile" className="btn btn-o"><Settings aria-hidden="true" />Set up profile</Link>
              </div>
            </div>
            <nav aria-label="Pick your path" className="g-paths">
              {PATHS.map(([audience, title, links]) => {
                const [, Icon] = AUDIENCE[audience]!;
                return (
                  <div key={audience} className="g-path" data-audience={audience}>
                    <p><Icon aria-hidden="true" />{title}</p>
                    <ul>{links.map(([href, label]) => <li key={href}><a href={href}>{label}<ArrowRight aria-hidden="true" /></a></li>)}</ul>
                  </div>
                );
              })}
            </nav>
          </div>
          <LifecycleFigure />
        </header>
        <GuideChips />

        <Section id="account" audience="start" title="Account & roles">
          <p>Your wallet is your account. Press {ui("Connect wallet")} in the top bar, then {ui("Continue with MetaMask")}. MetaMask asks you to sign a one-time message: no transaction, no gas. A new wallet gets an account on its first sign-in. You need the MetaMask browser extension.</p>
          <p>Then open {ui("Profile")} to add a name, avatar, skills and links (GitHub, LinkedIn, portfolio). Keep your skills current: bounties that match them notify you.</p>
          <p>One account can do both: post bounties as a client and solve other people&apos;s bounties as a developer. What you can do on a bounty depends on your part in it: its owner sets up checks, selects, funds and reviews; the selected developer submits and gets paid. You cannot apply to your own bounty. The {ui("Client")} or {ui("Developer")} label in profile settings only changes how your profile is shown, not your permissions.</p>
          <Note>Funding and payouts use test USDC on Base Sepolia. Make sure your wallet is on that network before you sign.</Note>
        </Section>

        <Section id="post-a-bounty" audience="client" title="Posting a bounty">
          <p>Open {ui("Post a bounty")} from the top bar. The form has three steps: {ui("Describe")}, {ui("Source and criteria")}, {ui("Review and publish")}. Step 1 is below; Figure 2 numbers its fields.</p>
          <Walk figure={<PostFormFigure />} items={[
            ["Title", "10 to 120 characters. Name the bug or feature and where it lives, e.g. the function or page."],
            ["Category and difficulty", <>Bug fix, feature, smart contract, security audit, and so on. Developers filter by both. Choose {ui("Bug fix")} if you want AI to write tests that run on your code.</>],
            ["Required skills", "Up to 10. Developers with these skills get notified."],
            ["Description", <>Markdown, at least 30 characters. Start with {ui("## Problem")}: what happens now and how to reproduce it. For a bug, give one concrete example: calling X with Y should return Z. Paste screenshots straight into the box or choose files (up to 4 images, 5 MB each); the first one is the cover in the marketplace.</>],
            ["Acceptance criteria", <>One criterion per line, up to 20, each one something you can check: a value, a screen, a passing test. This list is what a delivery is judged against in a dispute. If your description already has an {ui("## Acceptance criteria")} section, this box is locked and that section is used instead.</>],
            ["Bounty amount and reward token", "What the developer receives, between 0.5 and 100,000. You pay 10% on top when funding."],
            ["Estimated duration and application deadline", "The duration sets expectations, not a contract deadline. The application deadline is the last day developers can apply; it must be tomorrow or later."],
            ["GitHub repository", "The repo the developer works on. It also fills in the source for automated checks in step 2."],
          ]} />
          <p>{ui("Check my scope")} is optional: AI lists unclear parts and the questions a developer may ask. {ui("Continue")} saves a private draft and moves to step 2.</p>
          <p>In {ui("Source and criteria")} you can add the source code (see the next section). Without runnable source, {ui("Draft criteria with AI")} turns your description into written criteria; an optional note tells AI what to stress. In {ui("Review and publish")} you approve criteria, then press {ui("Publish bounty")}.</p>
          <Note>Publishing is free and needs no signature. By publishing you agree that the developer keeps a non-exclusive licence to reuse their fix. You can post up to 5 bounties a day.</Note>
        </Section>

        <Section id="source-checks" audience="client" title="Criteria and automated checks">
          <p>Every bounty needs at least one approved criterion before you can select a developer. Set them up in steps 2 and 3 of the form, or later on the bounty page: open the {ui("⋯")} menu and choose {ui("Manage source & checks")}. The {ui("Next step")} card in the sidebar says what is left.</p>
          <p>For a {ui("Bug fix")} with source code, AI writes tests that run on every delivery before it reaches you. The panel is called {ui("Automated checks")} and has three stages: {ui("Source")}, {ui("Confirm")}, {ui("Approve")}.</p>
          <Walk figure={<SourceChecksFigure />} items={[
            ["Add the source", <>Paste a public GitHub repository URL, keep the default branch or name another branch or tag, and press {ui("Prepare from GitHub")}. Or upload an archive (ZIP, RAR, 7Z, TAR, TAR.GZ) or up to 20 files, 50 MiB in total. The source is scanned for malware and secrets. Tests need a Vitest project (package.json) or a pytest project (pyproject.toml or requirements.txt).</>],
            ["Generate tests", <>Press {ui("Generate tests")}. AI reads your title, description, screenshots, skills and source, then runs your code. It takes about a minute and you can leave the page. If it misses a value, open {ui("Add details for AI")} and write it down, e.g. fee(100) returns 2.5, not 2.</>],
            ["Confirm the list", <>Under {ui("AI will write a test for each of these")}, each row shows what your code returns now and what it should return. Untick a row that is wrong, or press {ui("Edit")} to fix the value. {ui("Something is missing")} lets you ask AI again. Then press {ui("Write tests")}.</>],
            ["Approve the tests", <>Each test already ran on your current code. {ui("Reproduces the bug")} fails now and must pass after the fix; {ui("Protects working code")} passes now and must keep passing. Tick the ones you want and press {ui("Approve 2 tests")} (the number follows your ticks). The panel then shows how many checks will run on every submission.</>],
          ]} />
          <p>For other categories the panel is called {ui("Acceptance criteria")}. Press {ui("Draft text criteria")} to let AI suggest criteria from your description, or add your own, then {ui("Approve")} each one. For a bug fix without runnable source, use {ui("Draft criteria with AI")} in step 2 of the form. Written criteria do not run on deliveries, so you review them by hand.</p>
          <Note warn>If the bounty has runnable source, you need at least one approved test with code before you can select a developer. Replacing the source resets approved tests. Checks lock once you select a developer.</Note>
        </Section>

        <Section id="select-fund" audience="client" title="Select a developer and fund the escrow">
          <p>Applications appear in {ui("Review Applicants")} in the sidebar of your bounty. Open a developer&apos;s profile to see skills, reputation and past work, or press {ui("Message")} to ask questions first. {ui("Reject")} declines an application.</p>
          <Walk figure={<ApplicantsFigure />} items={[
            ["Set the delivery deadline", "The last day the developer can submit. If nothing arrives by then, you can claim a refund."],
            ["Select developer", <>Your wallet opens right away. Sign the funding terms, approve the USDC, then confirm the deposit. If you close the wallet, you have {ui("24 hours")} to press {ui("Fund escrow")} in the reward card and finish, or {ui("Cancel reservation")} to pick someone else.</>],
          ]} />
          <p>Once the deposit confirms, the bounty moves to {ui("In progress")} and the developer can start.</p>
          <EscrowFigure />
          <Note>A developer who fixed a similar bounty can offer to reuse that fix for 50% of the bounty. Their application then shows the reuse price and what you deposit with the fee.</Note>
        </Section>

        <Section id="review" audience="client" title="Review a delivery">
          <p>When the developer submits, you get a notification and the delivery shows up in the {ui("Delivery & Submissions")} tab with the PR link, summary, files, test results and an AI acceptance report. The report is advisory and never blocks a release. Check the delivery against your acceptance criteria, then choose:</p>
          <ReviewFigure />
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            <li>{ui("Release")}: a dialog shows what the developer receives, the platform fee and the total paid from your escrow. Press {ui("Confirm release")}; the contract pays out. Afterwards leave a rating.</li>
            <li>{ui("Request changes")}: write what is missing. The note is saved on Bloody-Roar only. The developer submits a new version, which restarts the 7-day window.</li>
            <li>{ui("Raise dispute")}: only if you cannot agree. See <a href="#disputes" style={{ color: "var(--link)" }}>Disputes</a>.</li>
          </ul>
          <Note warn>If you do nothing for 7 days after the latest submission, the developer can claim the payment.</Note>
        </Section>

        <Section id="find-apply" audience="developer" title="Find and apply">
          <Steps items={[
            ["Find a bounty", <>Search the {ui("Marketplace")} by keyword, category or skill. Open a bounty to read the scope, acceptance criteria, approved tests and discussion.</>],
            ["Ask before applying", "Unclear scope is the main cause of disputes. Ask in the discussion first; the client's answer is part of the record."],
            ["Apply", <>Write a short message on how you will solve it and how long it takes, then press {ui("Apply to this task")}. Track it in the Dashboard under {ui("Applications")}; you can withdraw it while it is pending.</>],
            ["Wait for funding", "When the client selects you, they have 24 hours to fund. Start coding only after the bounty shows In progress; before that no money is locked."],
          ]} />
          <Note>If you already fixed a similar bounty, the page says so. You can tick {ui("Reuse my fix")} to offer it for 50% of the bounty, and you may get a window to apply first.</Note>
        </Section>

        <Section id="submit-work" audience="developer" title="Submit your code">
          <p>You work in the client&apos;s repository as usual: fork it, push a branch and open a pull request on GitHub. Bloody-Roar does not host code; you submit a reference to it. On the bounty page open the {ui("Delivery & Submissions")} tab and fill in {ui("Submit your delivery")}.</p>
          <Walk figure={<SubmitFigure />} items={[
            ["Upload patch", <>Write a {ui("Summary of changes")} (what changed and how to verify it), paste the {ui("Pull request URL")}, and optionally the {ui("Commit SHA")}. Files up to 50 MB are optional, except when the bounty has approved tests: then a .patch or .diff file is required, because the tests run on that file and not on the PR link. Press {ui("Save draft to run tests")} after attaching it.</>],
            ["Run tests", <>Only when the client approved automated tests; otherwise the bar says {ui("Run tests (not required)")}. You need {ui("All checks passed")} to continue. Open {ui("View test log")} if something fails, fix it, save the draft again and rerun.</>],
            ["Prepare", <>{ui("Prepare submission")} freezes the delivery and computes its hash. If you edit any field afterwards, prepare again.</>],
            ["Sign", <>{ui("Submit for review")} opens your wallet. Signing records the delivery hash on-chain and starts the client&apos;s 7-day review window.</>],
          ]} />
          <Note warn>You cannot change a delivery after you sign. If the client requests changes, submit a new version; each one shows as Delivery v1, v2, … in the list.</Note>
          <Note>A prepared submission expires after a while. If signing fails with “expired”, just press Prepare submission again.</Note>
        </Section>

        <Section id="get-paid" audience="developer" title="Get paid">
          <p>When the client accepts, the escrow moves the full bounty to your claimable balance. Open {ui("Wallet & claims")} in the sidebar and press {ui("Withdraw funds")} to send it to your wallet.</p>
          <p>If the client stays silent for 7 days after your latest submission, a {ui("Claim review timeout")} button appears on the bounty. Press it to get paid without their answer.</p>
        </Section>

        <Section id="rules" audience="reference" title="Escrow rules">
          <p>The 7-day, 72-hour and 10% values are constants in BloodyRoarEscrow.sol; the 24-hour funding window is set when the client selects a developer. Nobody can change them for a funded bounty.</p>
          <dl className="g-rules">
            {RULES.map(([value, text]) => (
              <div key={value}><dt className="mono">{value}</dt><dd>{text}</dd></div>
            ))}
          </dl>
        </Section>

        <Section id="disputes" audience="reference" title="If something goes wrong">
          <p>Before a dispute, try {ui("Propose settlement")} under {ui("Escrow actions")}: offer a split of the escrow as the client&apos;s share in percent. If the other side presses {ui("Accept settlement")}, the contract pays it out at once.</p>
          <Steps items={[
            ["Raise a dispute", <>Either side, from the bounty page: press {ui("Raise dispute")}, explain what was agreed and what was delivered, attach evidence (screenshots, logs, links) and press {ui("Confirm dispute")}.</>],
            ["Evidence window", "The other side has 72 hours to submit counterparty evidence. No ruling happens before it closes."],
            ["Ruling", "An arbiter compares the delivery with the acceptance criteria and the discussion, then rules. The ruling can be challenged once before it is finalized."],
            ["Payout", "The contract pays out the result. If the arbiter does not rule in time, either side can split the escrow."],
          ]} />
        </Section>

        <Section id="faq" audience="reference" title="FAQ">
          <div className="g-faq">
            {FAQ.map(([question, answer]) => (
              <details key={question}>
                <summary>{question}<ChevronDown aria-hidden="true" /></summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </Section>
        <aside className="g-cta" aria-label="Get started">
          <div>
            <b>Ready to start?</b>
            <p>Connect MetaMask, fill in your profile, then post a bounty or pick one to solve.</p>
          </div>
          <div className="g-actions">
            {user?.role !== "ADMIN" && <Link href="/issues/create" className="btn btn-p"><Plus aria-hidden="true" />Post a bounty</Link>}
            <Link href="/marketplace" className="btn btn-o"><Compass aria-hidden="true" />Browse bounties</Link>
          </div>
        </aside>
      </main>
    </div>
  );
}
