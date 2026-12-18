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
  ["24 h", "To fund after selecting a developer, or the bounty reopens."],
  ["7 days", "To review the latest delivery. Silence lets the developer claim."],
  ["72 h", "For the other side to answer a dispute."],
  ["10%", "Fee paid by the client on top. A 100 USDC bounty costs 110."],
];

const FAQ = [
  ["Does publishing cost anything?", "No. You only sign and pay when you fund the developer you selected."],
  ["Do I need automated tests?", "No. But you need at least one approved criterion before you can select a developer. Without tests, you review by hand."],
  ["Can I finish a bounty later?", "Yes. Continue saves a private draft. Nobody sees it until you publish."],
  ["How many bounties can I post?", "Up to 5 a day."],
  ["Can I edit a signed delivery?", "No. Submit a new version instead (v2, v3, …)."],
  ["Where is my money after release?", "In Wallet & claims. Press Withdraw funds."],
  ["Is the AI the final judge?", "No. AI drafts criteria, tests and reports. You approve tests, and an arbiter rules disputes."],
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
        <p className="g-hint"><MousePointerClick aria-hidden="true" />Hover a step to find it.</p>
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
          <p>Your MetaMask wallet is your account. Press {ui("Connect wallet")}, then {ui("Continue with MetaMask")}, and sign a one-time message. No gas.</p>
          <ul className="g-list">
            <li>One account can both post and solve bounties.</li>
            <li>The bounty owner sets up checks, selects, funds and reviews. The selected developer submits and gets paid.</li>
            <li>Add skills in {ui("Profile")} to get notified about matching bounties.</li>
          </ul>
          <Note>Payments use test USDC on Base Sepolia. Switch your wallet to that network first.</Note>
        </Section>

        <Section id="post-a-bounty" audience="client" title="Posting a bounty">
          <p>{ui("Post a bounty")} has three steps: {ui("Describe")}, {ui("Source and criteria")}, {ui("Review and publish")}. Step 1:</p>
          <Walk figure={<PostFormFigure />} items={[
            ["Title", "10–120 characters. Say what is broken and where."],
            ["Category and difficulty", <>Pick {ui("Bug fix")} to get AI tests that run on your code.</>],
            ["Required skills", "Up to 10. Matching developers are notified."],
            ["Description", "What happens now, how to reproduce it, and one example: X with Y should return Z. Paste screenshots here."],
            ["Acceptance criteria", "One per line, up to 20. A delivery is judged against them."],
            ["Amount and token", "0.5 to 100,000. You pay 10% on top when funding."],
            ["Duration and deadline", "The application deadline must be tomorrow or later."],
            ["GitHub repository", "Also fills in the source for checks."],
          ]} />
          <p>{ui("Continue")} saves a private draft. Step 2 adds source or AI-drafted criteria. Step 3 is where you approve criteria and press {ui("Publish bounty")}.</p>
          <Note>Publishing is free. You can post up to 5 bounties a day.</Note>
        </Section>

        <Section id="source-checks" audience="client" title="Criteria and automated checks">
          <p>You need at least one approved criterion before you can select a developer. Set them up while posting, or later from the {ui("⋯")} menu, {ui("Manage source & checks")}.</p>
          <p>For a {ui("Bug fix")} with source code, AI writes tests that run on every delivery:</p>
          <Walk figure={<SourceChecksFigure />} items={[
            ["Add the source", <>A public GitHub repo, or an archive up to 50 MiB. Tests need Vitest or pytest.</>],
            ["Generate tests", <>Takes about a minute. AI reads your bounty and runs your code.</>],
            ["Confirm the list", <>Check each &quot;now → should be&quot; value. Untick or {ui("Edit")} wrong ones, then {ui("Write tests")}.</>],
            ["Approve the tests", <>Tick the tests to keep and press {ui("Approve")}.</>],
          ]} />
          <p>Other categories get written criteria: press {ui("Draft text criteria")} or add your own, then approve them.</p>
          <Note warn>With runnable source, you need one approved test with code. Replacing the source resets approvals. Checks lock once you select a developer.</Note>
        </Section>

        <Section id="select-fund" audience="client" title="Select and fund">
          <p>Applicants appear in the bounty sidebar. Open a profile or {ui("Message")} them first.</p>
          <Walk figure={<ApplicantsFigure />} items={[
            ["Set the delivery deadline", "The last day the developer can submit. Miss it and you can claim a refund."],
            ["Select developer", <>Your wallet opens to fund the escrow. Closed it? You have {ui("24 hours")} to press {ui("Fund escrow")}.</>],
          ]} />
          <EscrowFigure />
        </Section>

        <Section id="review" audience="client" title="Review a delivery">
          <p>New deliveries appear in the {ui("Delivery & Submissions")} tab, with test results and an advisory AI report.</p>
          <p>Download the patch and <a href="/run-patch.sh" download style={{ color: "var(--link)" }}>run-patch.sh</a> into the root of a fresh copy of the original source. Open a terminal there with Git installed (Git Bash on Windows). Run <code>bash run-patch.sh correct.patch</code> using the downloaded patch filename. After you see “Applied”, review the changes and run the checks in the developer’s summary.</p>
          <ReviewFigure />
          <Note warn>No answer for 7 days lets the developer claim the payment.</Note>
        </Section>

        <Section id="find-apply" audience="developer" title="Find and apply">
          <Steps items={[
            ["Find a bounty", <>Search the {ui("Marketplace")} and read the criteria and approved tests.</>],
            ["Ask first", "Unclear scope causes most disputes. Ask in the discussion."],
            ["Apply", <>Say how and how fast, then press {ui("Apply to this task")}.</>],
            ["Wait for funding", <>Start coding once the bounty shows {ui("In progress")}.</>],
          ]} />
          <Note>Fixed a similar bounty before? Tick {ui("Reuse my fix")} to offer it for 50%.</Note>
        </Section>

        <Section id="submit-work" audience="developer" title="Submit your code">
          <p>Open a pull request on the client&apos;s repo, then fill in {ui("Submit your delivery")}:</p>
          <Walk figure={<SubmitFigure />} items={[
            ["Your changes", <>Write a summary. When the bounty has tests, a .patch or .diff file is required and the PR link is optional. To export staged changes from the original commit, run <code>git diff --cached --binary --output=fix.patch</code>. Press {ui("Save and run tests")}.</>],
            ["Automated checks", <>Watch the run move through its steps until {ui("All checks passed")}. At least half of the approved tests must pass. If the patch does not apply, the panel lists the paths it could not find. Skipped when there are no tests.</>],
            ["AI review", <>An advisory AI review of each acceptance criterion plus code quality: repo conventions, scope and paths, code review, security, tests and lint.</>],
            ["Prepare and sign", <>{ui("Prepare submission")} freezes the delivery, then {ui("Submit for review")} records it on-chain and starts the 7-day review.</>],
          ]} />
          <Note warn>A signed delivery cannot change. Submit a new version instead.</Note>
        </Section>

        <Section id="get-paid" audience="developer" title="Get paid">
          <p>After release, open {ui("Wallet & claims")} and press {ui("Withdraw funds")}. If the client is silent for 7 days, press {ui("Claim review timeout")} on the bounty.</p>
        </Section>

        <Section id="rules" audience="reference" title="Escrow rules">
          <dl className="g-rules">
            {RULES.map(([value, text]) => (
              <div key={value}><dt className="mono">{value}</dt><dd>{text}</dd></div>
            ))}
          </dl>
        </Section>

        <Section id="disputes" audience="reference" title="Disputes">
          <p>Try {ui("Propose settlement")} first: offer a split, and it pays out once the other side accepts.</p>
          <Steps items={[
            ["Raise dispute", "Explain what was agreed and attach evidence."],
            ["Evidence", "The other side has 72 hours to respond."],
            ["Ruling", "An arbiter rules. It can be challenged once."],
            ["Payout", "The contract pays the result."],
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
            <p>Connect MetaMask, then post or pick a bounty.</p>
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
