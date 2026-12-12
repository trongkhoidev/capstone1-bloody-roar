"""Build the US-103 client flow test report.

    python docs/build_us103_test_report.py <results.json>

results.json holds the outcome of each automated suite, written after running
bun run test:e2e:local and the web Vitest suites on branch feat/US-103-client-ui-testing.
"""
import json
import os
import sys

import build_tram_deliverables as b

b.TODAY = "December 4th, 2026"
b.MENTORS = ["Hoang, Le Kim", "Sanh, Tran Kim"]
FNAME = "C1SE25_ClientFlowTestReport_US-103_BloodyRoar_ver1.0.docx"

# (id, area, scenario, expected, automated evidence keys, manual part or None)
SCENARIOS = [
    ("T01", "Sign-in", "Sign in with MetaMask account #2 (SIWE)", "Wallet asks to sign a message; the user menu appears", ["E01", "E32"], None),
    ("T02", "Sign-in", "Switch the wallet to another network", "The app asks to return to chain 31337", ["vitest:chain-guard"], "Switching networks in MetaMask"),
    ("T03", "Profile", "Edit name, bio, skills, location and save; enter invalid input", "Saved after reload; inline error on invalid input", ["vitest:profile-input", "vitest:profile-validation"], "Saving and reloading in the browser"),
    ("T04", "Profile", "Open the public profile /users/<id>", "Only public fields are shown", ["vitest:public-profile-github"], None),
    ("T05", "Sign-in", "Sign out from the user menu", "Guest state; protected pages ask to sign in", ["E01"], None),
    ("T06", "Marketplace", "Open /marketplace", "Seeded bounties listed with title, amount, skills, difficulty", ["E02", "vitest:marketplace"], None),
    ("T07", "Marketplace", "Search by keyword", "List filters correctly; clearing restores it", ["vitest:marketplace-query"], None),
    ("T08", "Marketplace", "Filter by category and change sort", "Results and count change correctly", ["vitest:marketplace-query"], None),
    ("T09", "Marketplace", "Filter with no result", "Empty state with a reset button", ["vitest:marketplace"], None),
    ("T10", "Bounty detail", "Open a bounty detail page", "Description, criteria, client, discussion shown", ["E32", "vitest:issue-description-markdown"], None),
    ("T11", "Post bounty", "Submit /issues/create with empty fields", "An error under each required field", ["vitest:create-issue-validation"], None),
    ("T12", "Post bounty", "Fill the form with mUSDC 100 and one criterion, post", "Bounty created and shown on the marketplace", ["E03", "vitest:create-issue-validation"], None),
    ("T13", "Post bounty", "Post a bounty that matches a solved one", "Reuse offer at 50% shown", ["E35", "vitest:similar-fix-label"], None),
    ("T14", "Post bounty", "Paste a secret-like string in the description", "AI Guard masks or blocks it", ["vitest:ai-guard", "vitest:content-guard"], None),
    ("T15", "Discussion", "Comment and reply on a bounty", "Comment shows at once; the other side is notified", ["vitest:issue-checks-warning", "E20"], None),
    ("T16", "Applications", "Developer #3 applies", "Application saved; client notified", ["E04"], None),
    ("T17", "Applications", "Withdraw then apply again", "Allowed before selection", ["E04", "vitest:similar-fix-label"], None),
    ("T18", "Applications", "Client selects developer #3 with a delivery deadline", "Developer notified; withdrawal locked", ["E04", "E08"], None),
    ("T19", "Escrow", "Client funds the escrow", "Total = bounty + 10% (100 -> 110); sign intent, approve, deposit", ["E05", "E32", "vitest:escrow-transaction-reuse"], None),
    ("T20", "Escrow", "Status after the deposit", "Funded state after the worker folds the event; balance falls by 110", ["E05", "E31"], None),
    ("T21", "Escrow", "Reject the MetaMask prompt half-way", "Failure shown, retry possible, no hang", ["vitest:submission-steps"], "Pressing Reject in MetaMask"),
    ("T22", "Delivery", "Developer drafts and submits work", "Client sees the delivery and is notified", ["E09", "E32", "vitest:submission-steps"], None),
    ("T23", "Delivery", "Client requests changes; developer resubmits", "Review window counts from the latest submission", ["E09", "vitest:client-review"], None),
    ("T24", "Release", "Client releases the payment", "Developer claimable = 100 mUSDC", ["E10", "E32", "vitest:client-review"], None),
    ("T25", "Release", "Developer withdraws on the dashboard", "Wallet +100 mUSDC; claimable back to 0", ["E10", "E11", "E32"], None),
    ("T26", "Review", "Client rates the developer", "Rating shows on the public profile", ["vitest:escrow-release"], "Rating form in the browser"),
    ("T27", "Dispute", "Client opens a dispute with evidence", "Dispute room opens; 72-hour window for the other side", ["E15", "vitest:client-review"], None),
    ("T28", "Dispute", "Developer submits counter-evidence", "Both sides' evidence visible", ["E15", "E25"], None),
    ("T29", "Dispute", "Admin opens /admin, Disputes", "The dispute is in the queue", ["E21", "E25"], None),
    ("T30", "Messages", "Client and developer chat in /messages", "Messages arrive in real time", ["E18", "E19", "E34"], None),
    ("T31", "Messages", "Send an image (< 5 MB) and a file (< 50 MB); try a larger one", "Allowed within limits; clear refusal above", ["vitest:upload-two-step", "vitest:upload-access"], "Size limits in the chat window"),
    ("T32", "Messages", "Send a private key or phone number", "Masked before delivery", ["E18", "vitest:chat-messages"], None),
    ("T33", "Notifications", "Bell on the navbar", "Unread badge; click marks as read", ["E20", "vitest:notifications-menu"], None),
    ("T34", "Dashboard", "Client opens /dashboard", "Posted bounties, escrow status, totals", ["vitest:dashboard-view", "vitest:analytics-projection"], None),
    ("T35", "Dashboard", "Developer opens /dashboard", "Active work, applications, claimable balance", ["vitest:dashboard-view", "E11"], None),
    ("T36", "Admin", "Admin #1 opens /admin", "Overview, users, moderation, disputes", ["E21", "vitest:admin-queries"], None),
    ("T37", "Admin", "Client types /admin directly", "Blocked; no admin data", ["E28", "vitest:admin-moderation"], None),
    ("T38", "UI/UX", "Device toolbar, iPhone 12, main pages", "No broken layout; mobile menu opens and closes", ["E34", "vitest:a11y"], "Visual check at 360-390 px"),
    ("T39", "UI/UX", "Switch light and dark theme", "Readable contrast; no flash on load", ["vitest:ui-preferences"], "Visual contrast check"),
    ("T40", "UI/UX", "Keyboard only: Tab, Enter, Esc on sign-in and post bounty", "Every control reachable; focus visible; Esc closes dialogs", ["vitest:a11y", "vitest:client-review"], "Keyboard walk-through"),
]


def outcome(keys, results):
    states = [results.get(k, "Not run") for k in keys]
    if any(s == "Fail" for s in states):
        return "Fail"
    if all(s == "Pass" for s in states):
        return "Pass"
    if any(s == "Pass" for s in states):
        return "Pass (partial)"
    return "Not run"


def label(key):
    return key.replace("vitest:", "") + (".test" if key.startswith("vitest:") else "")


def build(results_path):
    data = json.load(open(results_path, encoding="utf-8"))
    results, meta = data["results"], data["meta"]
    rows, manual = [], []
    for sid, area, scenario, expected, keys, manual_part in SCENARIOS:
        auto = outcome(keys, results)
        final = auto if not manual_part or auto == "Fail" else ("Pass (auto); manual pending" if auto.startswith("Pass") else "Manual pending")
        rows.append([sid, area, scenario, expected, ", ".join(label(k) for k in keys), final])
        if manual_part:
            manual.append([sid, manual_part, expected, ""])
    counts = {k: sum(1 for r in rows if r[5] == k) for k in sorted({r[5] for r in rows})}

    b.new_doc("Capstone Project 1 - Client Flow Test Report (US-103) v1.0 - Bloody-Roar")
    b.cover("Client Flow Test Report (US-103)", "1.0", FNAME, "Tram, Nguyen Thi Bao", "UI/UX Designer & Tester", [
        ["1.0", "04-Dec-2026", "First run of the client flow checklist T01-T40 against the automated suites on "
                               f"commit {meta['commit']}. Manual wallet and visual checks listed for completion.",
         "Tram, Nguyen Thi Bao"],
    ])

    b.heading("1. Introduction", 1)
    b.heading("1.1. Purpose", 2)
    b.para("This report records the test of the client side of Bloody-Roar for Jira story US-103 (S-906: review "
           "UI/UX and test the full client flow). It runs the 40 scenarios of the client flow checklist, T01 to T40, "
           "from sign-in to payout, and states for each one whether it passed and which test is the evidence.")
    b.heading("1.2. Scope", 2)
    b.bullet("In scope: sign-in, profile, marketplace, posting a bounty, applications, escrow funding, delivery, "
             "release and claim, disputes, messages, notifications, dashboards, the admin boundary and general UI/UX.")
    b.bullet("Out of scope: the developer-side review of US-104 (Han), Base Sepolia, and load testing.")
    b.heading("1.3. References", 2)
    b.bullet("Checklist: docs/plan/US-103_LOCAL_TEST_GUIDE_2026-12-03.md, Section 3 (T01-T40).")
    b.bullet("Authorization matrix: docs/AUTHZ_MATRIX.md. Local stack: docs/LOCAL_DEV.md.")
    b.bullet("Test Plan #7 and Test Report #8 of the team; this report adds evidence for the client flow.")

    b.heading("2. Test Environment", 1)
    b.caption("Test environment")
    b.table([
        ["Item", "Value"],
        ["Code", f"Branch feat/US-103-client-ui-testing at {meta['commit']} (origin/main {meta['main']} merged in)"],
        ["Date", meta["date"]],
        ["Machine", "Windows 11, Bun 1.4.2, Node.js, PostgreSQL 16 on localhost:5433"],
        ["Chain", "Hardhat node, chain 31337, fresh MockUSDC and BloodyRoarEscrow deployed by the harness"],
        ["Database", "bloody_roar_test, reset with prisma migrate reset before the run"],
        ["Services", "Web on port 4012, worker on 4011, AI mock on 4019, Hardhat on 18545"],
        ["UI automation", "Chrome headless through Playwright with a test wallet bridged to Hardhat (E32, E34)"],
    ], (4.0, 13.0))

    b.heading("3. Test Method", 1)
    b.bullet("Backend end-to-end: bun run test:e2e:local runs scenarios E01 to E35 against the real web server, "
             "worker, database and local chain.", label="Level 1. ")
    b.bullet("UI end-to-end: E32 (client funds, developer delivers, client releases, developer claims through the "
             "interface) and E34 (inbox on desktop and mobile) in headless Chrome.", label="Level 2. ")
    b.bullet("Component and unit tests: all web Vitest suites that do not need a database.", label="Level 3. ")
    b.bullet("Manual: steps that need a real MetaMask window or a visual judgement. They are listed in Section 6 "
             "for the tester to complete.", label="Level 4. ")
    b.para("A scenario is Pass when every automated test listed as its evidence passed. It is Pass (partial) when "
           "only part of the evidence ran. Pass (auto); manual pending means the automated part passed and a "
           "manual step is still open.")

    b.heading("4. Summary of Results", 1)
    b.caption("Automated suites")
    b.table([["Suite", "Total", "Passed", "Failed", "Note"]] + meta["suites"], (5.0, 1.8, 1.8, 1.8, 6.6))
    b.caption("Checklist outcome")
    b.table([["Outcome", "Scenarios"]] + [[k, str(v)] for k, v in counts.items()] + [["Total", str(len(rows))]], (10.0, 7.0))

    b.heading("5. Results per Scenario", 1)
    b.caption("Client flow checklist T01-T40")
    b.table([["ID", "Area", "Scenario", "Expected result", "Evidence", "Result"]] + rows,
            (1.1, 2.0, 4.0, 4.0, 3.6, 2.3), size=9)

    b.heading("6. Manual Checks to Complete", 1)
    b.para("These steps need a real wallet window or a visual check, which the automated suites cannot judge. "
           "Run them in Chrome with MetaMask as described in the checklist, Section 2, and fill in the last column.")
    b.caption("Manual checks")
    b.table([["ID", "Manual step", "Expected result", "Result (Pass/Fail)"]] + manual, (1.2, 5.3, 6.5, 4.0))

    b.heading("7. Defects and Environment Notes", 1)
    b.caption("Defects and notes")
    b.table([["No", "Finding", "Impact", "Action"]] + data["findings"], (0.9, 6.6, 4.5, 5.0), size=10)

    b.heading("8. Conclusion", 1)
    for line in data["conclusion"]:
        b.bullet(line)

    os.makedirs(b.OUT_DIR, exist_ok=True)
    out = os.path.join(b.OUT_DIR, FNAME)
    b.doc.core_properties.title = "Bloody-Roar - Client Flow Test Report (US-103)"
    b.doc.save(out)
    print("saved", out)


if __name__ == "__main__":
    build(sys.argv[1])
