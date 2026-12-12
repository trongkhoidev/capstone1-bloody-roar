"""Build deliverable #12 v3.0 (Reflection, Sprint Retrospective and 360 Peer Evaluation).

    python docs/build_12_reflection_v3.py

Reuses the layout helpers of build_tram_deliverables.py. Sprint figures come from the Jira project US
read on 6 Dec 2026, from the GitHub repository (main and pull requests) and from the team Drive documents of
6 Dec 2026 (Final Report v2.3, whose fixed 14-day sprint calendar this file follows).
"""
import os

import build_12_peer_form as peer
import build_tram_deliverables as b

b.TODAY = "December 4th, 2026"
b.MENTORS = ["Hoang, Le Kim", "Sanh, Tran Kim"]
MEMBER_WORK = [
    ["Khoi, Nguyen Trong", "Scrum Master, Backend Lead, AI Engineer",
     "Monorepo, wallet sign-in (SIWE), chat backend, worker and indexer, CI, money flow integration, test runner, "
     "inbox, 10% fee (D-33), Google sign-in, 50% reuse price; ran the sprints and the Jira board.",
     "Proposal, Project Plan, Requirements, Management"],
    ["Kien, Nguyen Huu Tam", "Smart Contract Engineer",
     "Escrow life cycle, UML diagrams for the proposal, chat file scanning and access checks, cold-start "
     "checkpoint, escrow diagrams.",
     "Architecture, Code Standards, Contract QA"],
    ["Hieu, Do Van", "Backend Engineer, front-end support",
     "GraphQL route and Pothos builder, issue and application modules, SIWE flow, escrow integration, submissions, "
     "runner environment, dispute opening rules, ERD, class and module diagrams.",
     "Final Report, UI Design, Technical Report"],
    ["Han, Doan Thi Ngoc", "UI/UX Designer, QA",
     "Sign-in and home page interface, screen designs, Playwright setup, manual test run (296 cases on 30 Nov), "
     "retest and Test Reports v1.2 to v1.4 (250 pass, 7 fail, 2 blocked, 37 not run on 4 Dec).",
     "Test Plan, Test Cases, Test Report, Bug Report"],
    ["Tram, Nguyen Thi Bao", "UI/UX Designer, Tester",
     "thirdweb sign-in and marketplace shell, shared form components, escrow flow in the interface, client flow test "
     "report for US-103 (40 scenarios, 4 Dec).",
     "Reflection, 360 Peer Evaluation"],
]
FNAME = "12. C1SE25_Reflection_BloodyRoar_ver3.3.docx"
PEER_SHEETS = {"Tram, Nguyen Thi Bao": peer.TRAM_SCORES}
CATEGORIES = ["Requirements", "Process", "Project Management", "Technology"]
OTHERS = "Kien, Nguyen Huu Tam\nHieu, Do Van\nHan, Doan Thi Ngoc\nTram, Nguyen Thi Bao"
NOT_RECORDED = "Meeting hours: not recorded (the repository holds no meeting minutes)"

SPRINTS = [
    {
        "name": "Sprint 1: Project foundation", "dates": "18 Aug – 31 Aug 2026", "jira": "10 of 10 issues Done", "commits": "22",
        "well": [
            "The core scope was agreed: posting bounties, applying, escrow payment and chat.",
            "Work was split by role from day one: backend, smart contract, interface design and front-end components.",
            "The first pull requests (#1, #2, #3, #5) were merged on 24-26 Aug.",
            "Monorepo with Bun workspaces, wallet sign-in, Prisma schema v1, custom Next.js server with GraphQL Yoga and Socket.IO, Hardhat with MockUSDC, design tokens and shared form components.",
        ],
        "bad": [
            "Escrow timing rules and fee rules were still open questions.",
            "The team had not used Scrum together before, so sprint goals were loose.",
            "There was no shared task board yet; the Jira board was created only on 12 Nov.",
            "Most members were new to Web3 tooling (thirdweb, Hardhat, viem).",
        ],
        "lessons": [
            "Write each business rule down with a number and an owner before coding it.",
            "Agree on one sprint goal sentence at planning.",
            "Track tasks in one shared tool from the first sprint.",
            "Plan research time for new tools inside the sprint.",
        ],
    },
    {
        "name": "Sprint 2: Sign-in and marketplace", "dates": "01 Sep – 14 Sep 2026", "jira": "9 of 9 issues Done", "commits": "10",
        "well": [
            "Marketplace, issue detail and create-issue screens matched the agreed scope.",
            "Front-end and backend pairs worked on the same feature (sign-in, applications).",
            "Marketplace work was merged through pull request #6 on 15 Sep.",
            "SIWE sign-in through thirdweb, room-based chat on Socket.IO, application module, first escrow state machine.",
        ],
        "bad": [
            "Requirements for the client and developer roles were still mixed in one screen.",
            "Only 10 commits reached main; finished work stayed on personal machines.",
            "No burn-down or time log was kept.",
            "Wallet state and session state were easy to get out of sync in the interface.",
        ],
        "lessons": [
            "Describe what each role may do on each screen.",
            "Push work daily to a branch and open a pull request early.",
            "Keep a time log from the first sprint.",
            "Test wallet sign-in on a clean browser profile.",
        ],
    },
    {
        "name": "Sprint 3: Chat, dashboard and AI", "dates": "15 Sep – 28 Sep 2026", "jira": "9 of 9 issues Done", "commits": "14",
        "well": [
            "Dashboard, admin page and chat screens were delivered.",
            "The proposal and UML diagrams were rewritten to match the agreed scope (US-113).",
            "Chat screens (US-131) and the navbar redesign (US-132) were split between two members so they could run in parallel.",
            "First AI model router and test-case generation, AI Guard masking secrets in chat, Playwright end-to-end tests for sign-in and marketplace.",
        ],
        "bad": [
            "AI features were added before the money flow was complete.",
            "12 of the 14 commits landed on one day (19 Sep).",
            "Decisions were not written down yet; the decision log was first committed on 29 Sep.",
            "The escrow contract still lacked dispute and timelock rules.",
        ],
        "lessons": [
            "Finish the money flow before optional features.",
            "Spread work across the sprint instead of the last days.",
            "Record each decision in a decision log.",
            "Harden the contract before building screens on it.",
        ],
    },
    {
        "name": "Sprint 4: Deployment and escrow base", "dates": "29 Sep – 12 Oct 2026", "jira": "11 of 11 issues Done", "commits": "11",
        "well": [
            "The decision log (QĐ-01 to QĐ-32) fixed the escrow timing, pull payments and chain finality rules.",
            "The backend execution plan split the remaining work into milestones M0 to M6.",
            "Prototype screens were checked against the new business decisions (US-142).",
            "Railway deployment, BloodyRoarEscrow contract, CI with Slither, nine test wallets and three Safes on Base Sepolia, TokenAmount scalar instead of Float for money.",
        ],
        "bad": [
            "Some screens had to change after the new decisions.",
            "No commits reached main from 6 Oct to 24 Oct (19 days); the reason was not recorded.",
            "Milestone sizes were estimated as S, M and L, not in hours.",
            "The old escrow module that accepted a transaction hash was still in the code.",
        ],
        "lessons": [
            "Check designs against decisions before coding screens.",
            "Report blockers at once instead of going quiet.",
            "Turn estimates into hours so progress can be compared.",
            "Remove old code paths as soon as the new one works.",
        ],
    },
    {
        "name": "Sprint 5: Indexer and money flow", "dates": "13 Oct – 26 Oct 2026", "jira": "10 of 10 issues Done", "commits": "6",
        "well": [
            "Funding reservation, deposit, submission, release, refund and claim were all specified.",
            "A local chain harness (Hardhat, MockUSDC, worker) let everyone test the flow.",
            "The interface was redesigned with a dark theme and a new logo (US-76).",
            "Worker app with a log scanner, event folding into projections, reorg detection and replay; EIP-712 funding intents.",
        ],
        "bad": [
            "Reviews and ratings were added while the core flow was still changing.",
            "All 6 commits landed on 25–26 Oct.",
            "92% of the commits on main came from one git identity (TEAM_EVIDENCE.md, 4 Nov).",
            "Jira marks the worker as Done in this sprint, but apps/worker first reached main on 27 Oct.",
        ],
        "lessons": [
            "Freeze the core flow before adding extras.",
            "Hold a mid-sprint check.",
            "Each member opens their own pull requests.",
            "Add chain tests together with the worker code.",
        ],
    },
    {
        "name": "Sprint 6: Disputes, operations and test runner", "dates": "27 Oct – 09 Nov 2026", "jira": "15 of 15 issues Done", "commits": "322 (216 of them on 27-30 Oct)",
        "well": [
            "Dispute rules, ruling by Safe and chat policy by phase were implemented as decided.",
            "Role-flow scenarios S1 to S10 were reported PASS on 3 Nov.",
            "The work of this sprint was recorded in Jira afterwards, once the board was created on 12 Nov.",
            "Dispute evidence and rulings, test runner with source snapshots, inbox, authorization matrix with resolver tests (US-155), escrow actions in the interface (US-156).",
        ],
        "bad": [
            "The release date and scope were fixed only in this sprint (US-25).",
            "216 commits landed in four days (27-30 Oct), which made review hard.",
            "Sprints 1 to 6 were entered into Jira after the fact, so their burn-down is empty.",
            "The sandbox test runner needs Docker on the worker machine (ADR-0010), which slowed setup.",
        ],
        "lessons": [
            "Fix the release date at the start of the project.",
            "Merge in small pull requests.",
            "Use the board from day one so progress is visible.",
            "Document machine setup in a runbook.",
        ],
    },
    {
        "name": "Sprint 7: Money safety and test runner", "dates": "10 Nov – 23 Nov 2026", "jira": "9 of 9 issues Done", "commits": "49",
        "well": [
            "The fee rule was settled on 23 Nov (QĐ-33): the client pays 10% on top, so a 100 USDC bounty costs 110 USDC.",
            "Stories were written with clear acceptance criteria in Jira.",
            "Money-safety work was done before new features.",
            "Environment whitelist for child processes, patch scanning before tests run, full file tree for snapshots, warning for bounties without automated checks (US-28).",
        ],
        "bad": [
            "The fee change came late and documents had to be updated.",
            "Only three members had issues in this sprint.",
            "The time log (US-26) still had no entries.",
            "A contract change for the new fee meant a new deployment.",
        ],
        "lessons": [
            "Settle money rules first; everything else depends on them.",
            "Give each member at least one story per sprint.",
            "Log hours weekly.",
            "Plan contract changes together, one redeploy at a time.",
        ],
    },
    {
        "name": "Sprint 8: UI flows and AI", "dates": "24 Nov – 07 Dec 2026 (in progress)", "jira": "20 of 30 issues Done on 6 Dec", "commits": "177 by 6 Dec",
        "well": [
            "Interface stories had detailed specifications: role panels, three-step bounty wizard, review and submission screens.",
            "The backend exposes availableActions, so the interface shows the reason a button is locked instead of guessing.",
            "Kien finished all 9 of his issues in this sprint.",
            "Draft bounties and publishIssue, AI scope check, AI chat catch-up, focus files for AI test generation, Google sign-in (US-106, Done 5 Dec).",
        ],
        "bad": [
            "On 6 Dec, Tram had 0 of 5 stories Done and Han 2 of 6; Tram's pull "
            "requests #73, #74 and #75 and Han's #68 to #71, opened on 3 Dec, were still waiting for review.",
            "The review and submission screens (US-38, US-39) were merged on 29 Nov (pull requests #55, #56, #59), "
            "but were moved to Done in Jira only on 4 Dec, so the board under-reported the sprint for five days.",
            "Stories were not always marked In Progress when work started, so progress was hard to see on the board.",
            "Front-end tests depend on mocks for wallets and sockets, which take time to write.",
        ],
        "lessons": [
            "Move a story to In Progress the day work starts, and to Done the day its pull request is merged.",
            "Split stories that block others and merge the blocking part first.",
            "Review small pull requests within a day.",
            "Share one set of test mocks for wallets and sockets.",
        ],
    },
    {
        "name": "Sprint 9: Testing and release", "dates": "08 Dec – 15 Dec 2026 (not started)", "jira": "10 of 19 issues Done before the sprint starts", "commits": "-",
        "well": ["To be filled at the sprint review."] * 4,
        "bad": ["To be filled at the sprint review."] * 4,
        "lessons": ["To be filled at the sprint review."] * 4,
    },
]


def retro_table(title, rows):
    b.caption(title)
    b.table([["Category", "Notes"]] + [[c, r] for c, r in zip(CATEGORIES, rows)], (4.2, 12.8))


def sprint_section(num, sprint):
    b.heading(f"3.{num}. {sprint['name']}", 2)
    b.caption(f"Sprint {num} summary")
    b.table([
        ["Coordinator", "Khoi, Nguyen Trong (Scrum Master)"],
        ["Participants", OTHERS],
        ["Dates", sprint["dates"]],
        ["Metrics", f"Jira: {sprint['jira']}\nCommits on main: {sprint['commits']}\n{NOT_RECORDED}"],
    ], (4.2, 12.8), header=False, first_col_bold=True)
    retro_table(f"Sprint {num}: what went well", sprint["well"])
    retro_table(f"Sprint {num}: what did not go well", sprint["bad"])
    retro_table(f"Sprint {num}: lessons learned", sprint["lessons"])


def member_section(idx, num):
    name, _, role, _ = b.MEMBERS[idx]
    b.heading(f"4.{num}. {name}'s Reflection", 2)
    b.table([
        ["Your Name", name],
        ["Role", role],
        ["Team Number/ Team Name", "Team C1SE.25"],
        ["Project title", "Bloody-Roar - Decentralized Bounty Marketplace"],
        ["How many students are on your team? List the team member's name",
         "There are 5 members in the team:\n" + "\n".join(m[0] for m in b.MEMBERS)],
    ], (6.0, 11.0), header=False, first_col_bold=True)
    b.para("Reflection (Required)", bold=True)
    answers = TRAM_ANSWERS if idx == 4 else [None] * len(b.QUESTIONS)
    for question, answer in zip(b.QUESTIONS, answers):
        b.para(question, bold=True, after=2)
        if answer:
            for line in answer:
                b.bullet(line)
        else:
            b.para(f"[To be completed by {name}]", italic=True)


TRAM_ANSWERS = [list(a) for a in b.TRAM_ANSWERS]
TRAM_ANSWERS[1][3] = ("For the team: the full money flow, from funding to claim, works end to end on a local Hardhat chain "
                      "and is covered by the backend end-to-end suites in tests/e2e (45 of 45 passed on 4 Dec), and the "
                      "Jira board tracked 165 issues on 6 Dec 2026.")
TRAM_ANSWERS[0][3] = ("Balancing coursework with sprint deadlines. On 6 Dec 2026 none of my Sprint 8 stories was Done "
                      "in Jira. US-37 (role panels), US-42 (bounty wizard) and US-101 (English strings) have pull "
                      "requests #75, #74 and #73, opened on 3 Dec and not yet reviewed; the team moved US-37 to the "
                      "product backlog on 6 Dec (CR-09) to keep Sprint 9 within capacity. For US-103 I ran the client "
                      "flow test on 4 Dec; the story is In Progress until the manual wallet checks are filled in.")
TRAM_ANSWERS[1].insert(3, "The client flow test report for US-103 (4 Dec 2026, commit f9583a5): all 40 client scenarios, "
                       "from sign-in to payout, have automated evidence that passed; 8 of them still need a manual "
                       "check with a real MetaMask window. The team Test Report v1.2 cites it.")


def build():
    b.new_doc("Capstone Project 1 - Reflection and 360 Peer Evaluation v3.3 - Bloody-Roar")
    b.cover("Reflection and 360 Peer Evaluation", "3.3", FNAME, "Tram, Nguyen Thi Bao", "UI/UX Designer & Tester", [
        ["1.0", "19-Oct-2026", "Initial baseline: requirements specification and testing outline", "Tram, Nguyen Thi Bao"],
        ["1.1", "27-Oct-2026", "Updated UI/UX design tokens, form validation and Vitest test matrix", "Tram, Nguyen Thi Bao"],
        ["1.2", "09-Nov-2026", "Integrated SRS, UI/UX, Test Plan and Individual Reflection", "Tram, Nguyen Thi Bao"],
        ["1.3", "09-Nov-2026", "Facts aligned with commit 74b21b6 and the other documents", "C1SE.25 Team"],
        ["1.4", "25-Nov-2026", "Fee aligned with D-33; VI/EN deferred to v1.5; FR-17, FR-18 added; stories renamed USR-01..USR-10", "C1SE.25 Team"],
        ["2.0", "28-Nov-2026", "Restructured as deliverable #12: SRS moved to #4 and #5, Test Plan merged into #7; one reflection "
                               "per member with the same nine questions; 360 peer evaluation added.", "Tram, Nguyen Thi Bao"],
        ["3.0", "04-Dec-2026", "Added Team Evaluation (Section 2) and a retrospective for each sprint with four tables "
                               "(Section 3), using the Jira board on 3 Dec 2026. Individual reflections and the 360 peer "
                               "evaluation moved to Sections 4 and 5. Added mentor Sanh, Tran Kim and the roles, work "
                               "and documents of each member from the Scrum Master's member evaluation draft. Team "
                               "sections are a draft for the team to confirm.",
         "Tram, Nguyen Thi Bao"],
        ["3.1", "04-Dec-2026", "Progress checked again on 4 Dec 2026 against Jira, GitHub and the team Drive: Sprint 8 "
                               "commits and open pull requests, US-38 and US-39 merged but still In Review in Jira, "
                               "the US-103 client flow test report, and Test Report v1.2. Jira updated the same day: US-38 and US-39 "
                               "to Done, US-103 to In Progress.", "Tram, Nguyen Thi Bao"],
        ["3.2", "05-Dec-2026", "Tram's rating sheet filled in Section 5.3 from her 360 form "
                               "(12. C1SE25_360PeerEvaluation_Tram.docx); the other four sheets and the summary wait for "
                               "the forms of the other members.", "Tram, Nguyen Thi Bao"],
        ["3.3", "06-Dec-2026", "Aligned with Final Report v2.3: sprint names and the fixed 14-day calendar (Sprint 6 "
                               "27 Oct to 09 Nov, Sprint 7 10 to 23 Nov, Sprint 8 24 Nov to 07 Dec, Sprint 9 08 to 15 "
                               "Dec), commits recounted per window; Jira and GitHub read again on 6 Dec (Sprint 8 20 of "
                               "30 Done, US-106 Done, PR #76 open, US-37 moved to the product backlog by CR-09).",
         "Tram, Nguyen Thi Bao"],
    ])

    b.heading("1. Introduction", 1)
    b.heading("1.1. Project Overview", 2)
    b.para("Bloody-Roar is a bounty marketplace for software tasks. A client posts a problem with a reward, developers "
           "apply, and the client selects one developer. The reward is locked in a USDC escrow smart contract and is "
           "paid out only when the client accepts the delivery, when a deadline passes, or when a dispute is ruled. "
           "Optional AI features help write acceptance criteria and run automated checks on a delivery, but they "
           "only advise and never move money.")
    b.para("Capstone Project 1 covers the full money flow on a local chain and on Base Sepolia, the marketplace, the "
           "workroom chat, disputes and the first AI features. The project ran from 18 Aug 2026 to the defense on "
           "15 Dec 2026 in nine sprints.")
    b.heading("1.2. Purpose of the Document", 2)
    b.para("This document records what team C1SE.25 learned. Section 2 evaluates the team as a whole. Section 3 looks "
           "back at each sprint: what went well, what did not, and what we would change. Section 4 holds each "
           "member's own reflection on the nine course questions, and Section 5 holds the 360 peer evaluation.")
    b.heading("1.3. Content Moved to Other Documents", 2)
    b.para("Versions 1.0 to 1.4 of this file also held an SRS and a Test Plan. That content now lives in the documents "
           "below.")
    b.caption("Where the earlier content of document #12 went")
    b.table([
        ["Earlier section (v1.4)", "Now in", "Note"],
        ["FR-01 to FR-18, USR-01 to USR-10", "#4 Requirements, Sections 2 and 4", "Current IDs FR-01 to FR-26 and USR-01 to USR-26"],
        ["NFR-01 to NFR-08", "#5 Architecture Design, Section 3.4", "Quality attributes QA01 to QA10"],
        ["UI design system, screens, form validation", "#6 UI Design", ""],
        ["Test plan, TC-01 to TC-10, test schedule", "#7 Test Plan", ""],
        ["BFD, DFD level 0 and level 1", "#5 Architecture Design or #13 Technical Report", "Images in docs/diagrams/tram/"],
    ], (5.6, 5.0, 6.4))
    b.heading("1.4. Sources", 2)
    b.bullet("Jira project US, read on 6 Dec 2026: 165 issues, of which 154 are not epics.")
    b.bullet("GitHub repository trongkhoidev/capstone1-bloody-roar: commits on main (611 on 6 Dec) and pull requests up to #76.")
    b.bullet("Team Drive documents of 6 Dec 2026: Final Report v2.3 (folder FINAL), Test Report v1.4 and the US-103 client flow test report.")
    b.bullet("Git history of main and docs/management/TEAM_EVIDENCE.md for commit counts per sprint window.")
    b.bullet("Decision log QĐ-01 to QĐ-33 in docs/management/MEETING_MINUTES.md.")
    b.bullet("Meeting hours and personal hours are not given: the repository holds no meeting minutes and the time "
             "log (docs/management/time-log.csv) has no entries.")
    b.para("Note: the Jira board was created on 12 Nov 2026. Issues of Sprints 1 to 6 were entered afterwards to record "
           "work already done, which is why those sprints show every issue as Done.", italic=True)

    b.heading("2. Team Evaluation", 1)
    b.heading("2.1. How the Team Joined the Process", 2)
    b.bullet("We worked in Scrum with two-week sprints. Khoi, Nguyen Trong acted as Scrum Master and backend lead; "
             "each member owned one area: smart contract, backend, interface design and QA, interface code and tests.")
    b.bullet("Before coding, each member studied the tools of their area: Solidity with Hardhat and OpenZeppelin, "
             "GraphQL Yoga with Pothos, Prisma with PostgreSQL, Socket.IO, Next.js with React, and wallet sign-in "
             "with thirdweb.")
    b.bullet("Rules for the whole team were kept in the repository (AGENTS.md): branch and commit naming, testing "
             "before finishing, and never committing secrets.")
    b.bullet("Business rules were agreed as numbered decisions (QĐ-01 to QĐ-33), so code and documents could cite "
             "the same rule.")
    b.bullet("Members also worked outside their main area: Han built backend modules (US-135, US-149, US-150, US-154), "
             "Kien built the chat inbox (US-79), and Tram checked the prototype screens against the new business "
             "rules (US-142).")
    b.heading("2.2. Expectations", 2)
    b.bullet("Ship a working product, not a mock-up: real escrow payments on a test network, with every money step "
             "covered by tests.")
    b.bullet("Each member grows in a new field: blockchain, real-time systems, AI-assisted testing or accessible "
             "interface design.")
    b.bullet("Practise Scrum for real: plan, deliver and review every two weeks, and keep the board up to date.")
    b.bullet("Improve communication and work calmly under deadline pressure.")
    b.heading("2.3. What We Learned", 2)
    b.bullet("Building a Web3 application where the backend prepares a transaction, the user signs it in a wallet, "
             "and the interface waits for the chain before reporting success. Handling money as exact integer "
             "amounts, never floating point. Testing a contract, a worker and a web app together on a local chain.",
             label="Technical knowledge: ")
    b.bullet("A shared rule is only useful when it is written down. Our decision log let five people build "
             "the same behaviour without asking each other every time.", label="Teamwork: ")
    b.bullet("Small pull requests are reviewed faster and break less. A board that is updated daily shows problems "
             "early; a board filled in afterwards only records history.", label="Management: ")
    b.heading("2.4. Experience", 2)
    b.bullet("Members took on unfamiliar work outside their main role, as listed in Section 2.1, and asked for "
             "help when they were stuck.", label="Cohesion: ")
    b.bullet("Other commitments left gaps, such as 19 days without commits to main in October (the reason was not recorded). "
             "We caught up later, but with large bursts of commits that were hard to review.", label="Time conflicts: ")
    b.bullet("When an option was unclear, we wrote down the choices, picked one, and recorded it as a "
             "numbered decision with its reason. Late changes, such as the 10% fee in QĐ-33, were applied to code "
             "and documents together.", label="Decision making: ")
    b.heading("2.5. Direction of Development", 2)
    b.bullet("Run the full product on Base Sepolia and then on a main network after a contract audit (US-102, US-162).")
    b.bullet("Google sign-in through an in-app wallet, so users without a crypto wallet can join (US-106).")
    b.bullet("Safer chat files: deep scanning, file reports and user blocking (US-90 to US-97, US-32, US-33).")
    b.bullet("An AI review report for each delivery that cites the code it checked (US-59 to US-63).")
    b.bullet("Collect usage statistics and feedback from real clients and developers after release.")

    b.heading("3. Sprint Retrospective", 1)
    b.para("Each sprint below has a summary table and three tables, one each for what went well, what did not go "
           "well and the lessons learned. Every table looks at four areas: requirements, process, project "
           "management and technology.")
    for num, sprint in enumerate(SPRINTS, start=1):
        sprint_section(num, sprint)

    b.heading("4. Individual Reflections", 1)
    b.para("Each member answers the nine course questions in their own words and names evidence (Jira key, commit "
           "or pull request) where one exists.")
    for num, idx in enumerate(range(5), start=1):
        member_section(idx, num)

    b.heading("5. 360 Peer Evaluation", 1)
    b.heading("5.1. Criteria", 2)
    b.caption("Peer evaluation criteria")
    b.table([
        ["No", "Criterion", "What to look at"],
        ["C1", "Contribution to deliverables", "Share of the code, documents, tests and designs the member delivered for the team."],
        ["C2", "Quality of work", "Work is correct, tested, and matches the code and the agreed decisions."],
        ["C3", "Reliability and timeliness", "Finishes assigned stories in the sprint; reports early when late."],
        ["C4", "Communication and collaboration", "Joins meetings and daily updates, reviews pull requests, helps others."],
        ["C5", "Initiative and problem solving", "Finds and fixes problems without being asked; proposes workable options."],
    ], (1.4, 5.0, 10.6))
    b.heading("5.2. Rating Scale", 2)
    b.caption("Rating scale")
    b.table([
        ["Score", "Meaning"],
        ["5", "Excellent: well above what the team expected"],
        ["4", "Good: above what the team expected"],
        ["3", "Meets expectations"],
        ["2", "Below expectations: needed regular help or reminders"],
        ["1", "Well below expectations: work was missing or had to be redone"],
    ], (2.0, 15.0))
    b.para("Rules: give whole numbers from 1 to 5; write a comment for any score of 1, 2 or 5; rate yourself in the "
           "column with your own name. The peer average in Section 5.4 leaves out the self score.")
    b.heading("5.3. Rating Sheets", 2)
    b.para("Each member fills in the form 12. C1SE25_360PeerEvaluationForm_BloodyRoar_ver1.0.docx on the team Drive; "
           "the scores are copied below. Full comments stay in each member's form.")
    for name, *_ in b.MEMBERS:
        filled = PEER_SHEETS.get(name)
        b.caption(f"Rating sheet filled by {name}")
        if filled:
            rows = [filled["rows"][m[0]] for m in b.MEMBERS]
            b.table([["Criterion"] + b.SHORT] + [[f"C{i + 1}"] + [r[i] for r in rows] for i in range(5)]
                    + [["Comment", "See 12. C1SE25_360PeerEvaluation_Tram.docx", "", "", "", ""]],
                    (3.0, 2.8, 2.8, 2.8, 2.8, 2.8))
        else:
            b.table([["Criterion"] + b.SHORT] + [[f"C{i}", "", "", "", "", ""] for i in range(1, 6)]
                    + [["Comment", "", "", "", "", ""]], (3.0, 2.8, 2.8, 2.8, 2.8, 2.8))
    b.heading("5.4. Summary", 2)
    b.caption("Peer evaluation summary")
    b.table([["Member", "C1", "C2", "C3", "C4", "C5", "Peer average", "Self score"]]
            + [[m[0], "", "", "", "", "", "", ""] for m in b.MEMBERS], (4.6, 1.4, 1.4, 1.4, 1.4, 1.4, 2.7, 2.7))
    b.heading("5.5. Recorded Evidence for Reference", 2)
    b.para("Raters can check their scores against the records below. Issue counts measure tickets, not effort: pair "
           "work, design, reviews and work merged by another member do not show in them. The time log has no "
           "entries, so hours cannot be compared.")
    b.caption("Jira issues per member on 6 Dec 2026")
    b.table([
        ["Member", "Issues assigned", "Issues Done", "Sprint 8 Done"],
        ["Khoi, Nguyen Trong", "61", "38", "6 of 7"],
        ["Kien, Nguyen Huu Tam", "28", "25", "9 of 9"],
        ["Hieu, Do Van", "24", "24", "3 of 3"],
        ["Han, Doan Thi Ngoc", "23 (two Jira accounts)", "14", "2 of 6"],
        ["Tram, Nguyen Thi Bao", "18", "8", "0 of 5"],
    ], (5.0, 4.0, 4.0, 4.0))
    b.para("Source: Jira project US read on 6 Dec 2026, epics excluded. US-38 and US-39 were moved to Done on 4 Dec, "
           "after their merge on 29 Nov. Pull requests still in review (#68 to #75) are not counted as Done.", italic=True)
    b.caption("Role, work and documents of each member")
    b.table([["Member", "Role", "Main work", "Documents owned"]] + MEMBER_WORK, (3.6, 3.2, 6.8, 3.4), size=10)
    b.para("Source: DRAFT - C1SE25_MemberEvaluation_BloodyRoar.docx by the Scrum Master (team Drive, 1 Dec 2026). "
           "Contribution percentages are left to that document.", italic=True)

    os.makedirs(b.OUT_DIR, exist_ok=True)
    out = os.path.join(b.OUT_DIR, FNAME)
    b.doc.core_properties.title = "Bloody-Roar - Reflection and 360 Peer Evaluation"
    for part in [b.doc.part] + [s.part for sec in b.doc.sections for s in (sec.header, sec.footer, sec.first_page_header,
                                                                       sec.first_page_footer, sec.even_page_header, sec.even_page_footer)]:
        used = part.element.xml
        for rid, rel in list(part.rels.items()):
            if rel.reltype.endswith("/image") and f'"{rid}"' not in used:
                part.rels.pop(rid)
    b.doc.save(out)
    print("saved", out)


if __name__ == "__main__":
    build()
