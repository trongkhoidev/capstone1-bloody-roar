"""Generate Tram's diagrams: BFD, Context diagram (Proposal 4.1), DFD level 0 and level 1.

Run:  python make_diagrams.py        -> writes *.svg next to this file
Then: python render_png.py           -> writes *.png (needs Google Chrome)
"""
import os
import textwrap

from svglib import FILL_GROUP, Diagram

OUT = os.path.dirname(os.path.abspath(__file__))


def wrap(s, n):
    """Wrap text; '~' is a non-breaking space ("24~h" never splits)."""
    return [ln.replace("~", " ") for ln in textwrap.wrap(s, n)]


# =====================================================================
# 9. BFD - Business Function Diagram
# =====================================================================
BFD = [
    ("1. Account Management", [
        "1.1 Sign in with wallet (SIWE) or Google",
        "1.2 Manage sessions & sign out",
        "1.3 Update profile",
        "1.4 Link / unlink GitHub (OAuth)",
        "1.5 Receive notifications",
    ]),
    ("2. Marketplace", [
        "2.1 Browse, search & filter bounties",
        "2.2 View bounty details",
        "2.3 Post bounty & acceptance criteria",
        "2.4 Edit / cancel bounty",
        "2.5 Comment on bounty",
        "2.6 Apply / withdraw application",
        "2.7 Select / reject developer",
        "2.8 Reuse a solved issue (reuse price)",
    ]),
    ("3. Escrow & Payment", [
        "3.1 Reserve funding (24~h)",
        "3.2 Approve USDC & deposit (bounty~+~10%~fee)",
        "3.3 Release funds",
        "3.4 Claim payout",
        "3.5 Refund on missed delivery",
        "3.6 Claim after review timeout",
        "3.7 Mutual settlement",
        "3.8 Index on-chain escrow events",
    ]),
    ("4. Work Delivery", [
        "4.1 Private chat",
        "4.2 Edit / delete messages",
        "4.3 Submit work / PR link",
        "4.4 Track PR status (GitHub webhook)",
        "4.5 Approve or request changes",
        "4.6 Review & rate developer",
    ]),
    ("5. Dispute Resolution", [
        "5.1 Raise dispute",
        "5.2 Submit evidence (72~h)",
        "5.3 Initial ruling",
        "5.4 Challenge ruling (7~days)",
        "5.5 Final ruling (24~h~notice)",
        "5.6 Arbiter timeout split (30~days)",
    ]),
    ("6. Administration", [
        "6.1 Ban / unban users",
        "6.2 Set user role",
        "6.3 Hide / unhide bounty",
        "6.4 Draft ruling for Arbiter Safe",
        "6.5 Monitor activity & admin log",
        "6.6 Reconcile chain & database",
    ]),
    ("7. AI Services", [
        "7.1 AI Guard: redact secrets in chat",
        "7.2 AI TestGen: BDD test cases",
        "7.3 AI dispute analysis (advisory)",
        "7.4 Model Router with fallback",
        "7.5 Log AI usage",
    ]),
]


def make_bfd():
    colw, gap, margin = 222, 14, 30
    n = len(BFD)
    W = margin * 2 + n * colw + (n - 1) * gap
    child_h, child_step, first_child = 48, 60, 262
    max_children = max(len(c) for _, c in BFD)
    H = first_child + max_children * child_step + 20
    d = Diagram(W, H)

    root = d.box(W / 2, 52, 560, 60, ["BLOODY-ROAR", "Decentralized Bounty Marketplace"],
                 size=17, fill=FILL_GROUP, weight="bold", sw=2)
    bus_y = 130
    xs = [margin + i * (colw + gap) + colw / 2 for i in range(n)]
    d.line([(W / 2, root.bottom), (W / 2, bus_y)], arrow="none", width=1.6)
    d.line([(xs[0], bus_y), (xs[-1], bus_y)], arrow="none", width=1.6)

    for (title, children), cx in zip(BFD, xs):
        g = d.box(cx, 190, colw, 62, wrap(title, 22), size=15, fill=FILL_GROUP, weight="bold", sw=1.8)
        d.line([(cx, bus_y), (cx, g.top)], arrow="none", width=1.6)
        left = cx - colw / 2
        spine_x = left + 14
        last_mid = None
        for i, child in enumerate(children):
            cy = first_child + i * child_step + child_h / 2
            d.box(left + 30 + (colw - 30) / 2, cy, colw - 30, child_h, wrap(child, 25), size=12.5)
            d.line([(spine_x, cy), (left + 30, cy)], arrow="none")
            last_mid = cy
        d.line([(spine_x, g.bottom), (spine_x, last_mid)], arrow="none")
    d.save(os.path.join(OUT, "09-bfd.svg"))


# =====================================================================
# 10a / 10b. Context diagram (Proposal 4.1) and DFD level 0
# =====================================================================
# Shared layout: the system sits in the middle; each external entity has
# one "in" (entity -> system) and one "out" (system -> entity) flow.
CX, CY = 800, 520


def context_layout(d, center, flows, legend):
    big = (190, 64)
    client = d.entity(130, 150, *big, ["Client"])
    admin = d.entity(130, 520, *big, ["Admin"])
    dev = d.entity(130, 890, *big, ["Developer"])
    github = d.entity(1470, 150, *big, ["GitHub", "(OAuth + GitHub App)"], size=13)
    chain = d.entity(1470, 520, *big, ["Base Sepolia (L2)", "Escrow contract + USDC"], size=13)
    ai = d.entity(1470, 890, *big, ["AI Providers", "(Groq / Gemini)"], size=13)
    storage = d.entity(800, 62, 230, 60, ["Supabase Storage", "(S3-compatible)"], size=13)
    arbiter = d.entity(800, 1000, 230, 60, ["Arbiter Safe", "(2-of-3 multisig)"], size=13)

    f = flows
    # Left side: label above the upper line, below the lower line
    d.line([(130, 140), (670, 140), (670, CY)], client, center)
    d.text(240, 132, f["client_in"], anchor="start", valign="bottom", size=13, halo=True)
    d.line([(650, CY), (650, 160), (130, 160)], center, client)
    d.text(240, 168, f["client_out"], anchor="start", valign="top", size=13, halo=True)

    d.line([(130, 505), (CX, 505)], admin, center)
    d.text(240, 497, f["admin_in"], anchor="start", valign="bottom", size=13, halo=True)
    d.line([(CX, 535), (130, 535)], center, admin)
    d.text(240, 543, f["admin_out"], anchor="start", valign="top", size=13, halo=True)

    d.line([(130, 880), (650, 880), (650, CY)], dev, center)
    d.text(240, 872, f["dev_in"], anchor="start", valign="bottom", size=13, halo=True)
    d.line([(670, CY), (670, 900), (130, 900)], center, dev)
    d.text(240, 908, f["dev_out"], anchor="start", valign="top", size=13, halo=True)

    # Right side (mirror)
    d.line([(1470, 140), (930, 140), (930, CY)], github, center)
    d.text(1360, 132, f["github_in"], anchor="end", valign="bottom", size=13, halo=True)
    d.line([(950, CY), (950, 160), (1470, 160)], center, github)
    d.text(1360, 168, f["github_out"], anchor="end", valign="top", size=13, halo=True)

    d.line([(1470, 505), (CX, 505)], chain, center)
    d.text(1360, 497, f["chain_in"], anchor="end", valign="bottom", size=13, halo=True)
    d.line([(CX, 535), (1470, 535)], center, chain)
    d.text(1360, 543, f["chain_out"], anchor="end", valign="top", size=13, halo=True)

    d.line([(1470, 880), (950, 880), (950, CY)], ai, center)
    d.text(1360, 872, f["ai_in"], anchor="end", valign="bottom", size=13, halo=True)
    d.line([(930, CY), (930, 900), (1470, 900)], center, ai)
    d.text(1360, 908, f["ai_out"], anchor="end", valign="top", size=13, halo=True)

    # Top / bottom
    d.line([(785, CY), (785, 62)], center, storage)
    d.text(777, 290, f["storage_out"], anchor="end", size=13, halo=True)
    d.line([(815, 62), (815, CY)], storage, center)
    d.text(823, 290, f["storage_in"], anchor="start", size=13, halo=True)

    d.line([(785, CY), (785, 1000)], center, arbiter)
    d.text(777, 770, f["arbiter_out"], anchor="end", size=13, halo=True)
    d.line([(815, 1000), (815, CY)], arbiter, center)
    d.text(823, 770, f["arbiter_in"], anchor="start", size=13, halo=True)

    legend(d)


def make_context():
    d = Diagram(1600, 1200)
    center = d.ellipse(CX, CY, 190, 80, ["BLOODY-ROAR", "SYSTEM"], size=19)
    flows = {
        "client_in": ["Post bounty & acceptance criteria", "Select developer",
                      "Fund escrow (approve + deposit USDC)", "Approve work / request changes",
                      "Raise dispute & submit evidence"],
        "client_out": ["Applicants & bounty status", "Deliverables & PR status",
                       "Escrow / payment status, notifications"],
        "admin_in": ["Manage users & bounties (ban, role, hide)", "Request AI dispute analysis",
                     "Draft ruling"],
        "admin_out": ["Platform activity & audit log", "AI dispute analysis report"],
        "dev_in": ["Sign in (SIWE), browse & apply", "Chat, submit work / PR link",
                   "Claim payout", "Raise dispute & submit evidence"],
        "dev_out": ["Bounty details & selection result", "Review feedback",
                    "Payment & dispute status"],
        "github_in": ["OAuth identity", "Pull request status (webhook)"],
        "github_out": ["OAuth authorization request"],
        "chain_in": ["Escrow events", "Transaction confirmations"],
        "chain_out": ["Prepared escrow transactions", "Contract state reads"],
        "ai_in": ["Redaction result", "BDD test cases", "Dispute analysis"],
        "ai_out": ["Chat text, bounty text,", "dispute evidence (prompts)"],
        "storage_out": ["Upload files", "& evidence"],
        "storage_in": ["Private", "file URLs"],
        "arbiter_out": ["Ruling draft", "& evidence", "summary"],
        "arbiter_in": ["Signed", "ruling", "(2-of-3)"],
    }

    def legend(d):
        top, h = 1075, 105
        d.box(800, top + h / 2, 1100, h, [], fill="#ffffff", rx=0, sw=1.4)
        d.ellipse(480, top + 42, 62, 26, [], size=12)
        d.text(480, top + 88, "System", size=14)
        d.line([(735, top + 42), (865, top + 42)])
        d.text(800, top + 88, "Interaction", size=14)
        d.entity(1120, top + 42, 120, 50, [])
        d.text(1120, top + 88, "Actor / External system", size=14)

    context_layout(d, center, flows, legend)
    d.save(os.path.join(OUT, "10a-context-diagram.svg"))


def make_dfd0():
    d = Diagram(1600, 1200)
    center = d.process(CX, CY, 400, 170, "0", ["Bloody-Roar", "Decentralized Bounty", "Marketplace"], size=16)
    flows = {
        "client_in": ["Bounty details & acceptance criteria", "Developer selection",
                      "Deposit / release signatures", "Review decision",
                      "Dispute claim & evidence"],
        "client_out": ["Applicant list", "Submission & PR status",
                       "Escrow balance & notifications"],
        "admin_in": ["Moderation commands", "Analysis request & ruling draft"],
        "admin_out": ["Activity & audit log", "AI dispute analysis"],
        "dev_in": ["SIWE signature & profile", "Application",
                   "Messages & submission", "Claim request & evidence"],
        "dev_out": ["Bounty listings", "Selection result & feedback",
                    "Payout & dispute status"],
        "github_in": ["OAuth identity", "PR status events"],
        "github_out": ["OAuth request"],
        "chain_in": ["Escrow events", "Transaction receipts"],
        "chain_out": ["Prepared transactions", "State queries"],
        "ai_in": ["Model output (redaction,", "test cases, analysis)"],
        "ai_out": ["Prompts (chat, bounty,", "dispute evidence)"],
        "storage_out": ["File objects", "(evidence,", "attachments)"],
        "storage_in": ["Private", "file URLs"],
        "arbiter_out": ["Ruling draft", "& evidence", "summary"],
        "arbiter_in": ["Signed", "ruling"],
    }

    def legend(d):
        top, h = 1075, 105
        d.box(800, top + h / 2, 1100, h, [], fill="#ffffff", rx=0, sw=1.4)
        d.process(430, top + 42, 120, 56, "ID", [], size=12)
        d.text(430, top + 88, "Process", size=14)
        d.line([(735, top + 42), (865, top + 42)])
        d.text(800, top + 88, "Data flow", size=14)
        d.entity(1150, top + 42, 120, 50, [])
        d.text(1150, top + 88, "External entity", size=14)

    context_layout(d, center, flows, legend)
    d.save(os.path.join(OUT, "10b-dfd-level0.svg"))


# =====================================================================
# 10c. DFD level 1 (Gane & Sarson). One row per process; Client and
# Developer are repeated on the left of each row (duplicate marker).
# =====================================================================
def make_dfd1():
    W, H = 1900, 1690
    d = Diagram(W, H)
    PX, PW, PH = 560, 230, 130          # process column
    EX, EW, EH = 120, 170, 50           # left entities
    RX, RW, RH = 1780, 190, 58          # right entities
    SX, SW, SH = 860, 240, 36           # data stores
    LBL = 215                           # left label x

    def participants(y, pid, name, c_in, c_out, d_in, d_out, first=False):
        p = d.process(PX, y, PW, PH, pid, name)
        c = d.entity(EX, y - 48, EW, EH, ["Client"], size=13, dup=not first)
        v = d.entity(EX, y + 48, EW, EH, ["Developer"], size=13, dup=not first)
        d.line([(EX, y - 55), (PX, y - 55)], c, p)
        d.text(LBL, y - 61, c_in, anchor="start", valign="bottom", halo=True)
        d.line([(PX, y - 41), (EX, y - 41)], p, c)
        d.text(LBL, y - 36, c_out, anchor="start", valign="top", halo=True)
        d.line([(EX, y + 41), (PX, y + 41)], v, p)
        d.text(LBL, y + 36, d_in, anchor="start", valign="bottom", halo=True)
        d.line([(PX, y + 55), (EX, y + 55)], p, v)
        d.text(LBL, y + 61, d_out, anchor="start", valign="top", halo=True)
        return p

    def store_link(p, s, y_from):
        d.line([(p.right - 1, y_from), (s.left + 1, s.cy)], arrow="both")

    def lanes(p, ent, y_in, y_out, lab_in, lab_out, lx=1230):
        """ent -> p on y_in (label above), p -> ent on y_out (label below)."""
        d.line([(ent.cx, y_in), (p.cx, y_in)], ent, p)
        d.text(lx, y_in - 5, lab_in, valign="bottom", halo=True)
        d.line([(p.cx, y_out), (ent.cx, y_out)], p, ent)
        d.text(lx, y_out + 5, lab_out, valign="top", halo=True)

    # ---- R1: 1.0 Manage Account --------------------------------------
    y = 150
    p1 = participants(y, "1.0", ["Manage", "Account"],
                      "SIWE signature", "Session cookie",
                      "SIWE signature & profile", "Session cookie", first=True)
    github = d.entity(RX, y, RW, RH, ["GitHub"], size=13)
    lanes(p1, github, y - 10, y + 10, "OAuth identity", "OAuth request")
    d1 = d.store(SX, 250, SW, SH, "D1", "Users & Sessions")
    store_link(p1, d1, y + 50)

    # ---- R2: 3.0 Process Escrow & Payment ----------------------------
    y = 400
    p3 = participants(y, "3.0", ["Process Escrow", "& Payment"],
                      "Deposit / release signatures", "Escrow status",
                      "Claim request", "Payout status")
    chain = d.entity(RX, y, RW, RH, ["Base Sepolia (L2)", "Escrow + USDC"], size=13)
    d.line([(PX, y - 10), (RX, y - 10)], p3, chain)
    d.text(1230, y - 15, "Prepared transactions", valign="bottom", halo=True)
    d.line([(RX, y + 10), (PX, y + 10)], chain, p3)
    d.text(1230, y + 15, "Escrow events & receipts", valign="top", halo=True)
    d5 = d.store(SX, 495, SW, SH, "D5", "Escrow Projection")
    store_link(p3, d5, y + 50)

    # ---- R3: 2.0 Manage Marketplace ----------------------------------
    y = 650
    p2 = participants(y, "2.0", ["Manage", "Marketplace"],
                      "Bounty details, selection", "Applicant list",
                      "Application", "Bounty listings & result")
    # 2.0 -> 3.0 : selection opens a 24 h funding reservation
    d.line([(620, y), (620, 400)], p2, p3)
    d.text(612, 525, ["Selected developer", "& amount"], anchor="end", halo=True)
    storage = d.entity(RX, 612, RW, RH, ["Supabase Storage"], size=13)
    d.line([(PX, 600), (RX, 600)], p2, storage)
    d.text(1560, 595, "Bounty attachments", valign="bottom", halo=True)
    d.line([(RX, 622), (PX, 622)], storage, p2)
    d.text(1560, 627, "File URLs", valign="top", halo=True)
    d3 = d.store(SX, 560, SW, SH, "D3", "Applications")
    d.line([(p2.right - 1, 595), (d3.left + 1, d3.cy)], arrow="both")
    d2 = d.store(SX, 745, SW, SH, "D2", "Bounties & Test Cases")
    store_link(p2, d2, y + 50)

    # ---- 7.0 Run AI Services (serves 2.0, 4.0, 5.0) --------------------
    p7 = d.process(1300, 900, 230, 110, "7.0", ["Run AI", "Services"])
    ai = d.entity(RX, 900, RW, RH, ["AI Providers", "(Groq / Gemini)"], size=13)
    lanes(p7, ai, 890, 910, "Model output", "Prompts", lx=1555)
    d7 = d.store(1560, 800, SW, SH, "D7", "AI Logs")
    d.line([(1400, p7.top + 1), (d7.left + 1, d7.cy)], arrow="end")
    # 2.0 <-> 7.0
    d.line([(PX, 640), (1320, 640), (1320, 900)], p2, p7)
    d.text(1328, 740, ["Bounty", "description"], anchor="start", halo=True)
    d.line([(1280, 900), (1280, 660), (PX, 660)], p7, p2)
    d.text(1272, 740, ["BDD test", "cases"], anchor="end", halo=True)

    # ---- R4: 4.0 Manage Work Delivery --------------------------------
    y = 900
    p4 = participants(y, "4.0", ["Manage Work", "Delivery"],
                      "Review decision, messages", "Submission & PR status",
                      "Messages, work / PR link", "Review feedback")
    d.line([(PX, 890), (1300, 890)], p4, p7)
    d.text(1010, 885, "Chat messages", valign="bottom", halo=True)
    d.line([(1300, 910), (PX, 910)], p7, p4)
    d.text(1010, 915, "Redacted messages", valign="top", halo=True)
    d4 = d.store(SX, 830, SW, SH, "D4", "Messages & Submissions")
    d.line([(p4.right - 1, 855), (d4.left + 1, d4.cy)], arrow="both")
    github2 = d.entity(910, 1040, 190, 50, ["GitHub"], size=13, dup=True)
    d.line([(github2.left + 10, 1040), (650, 1040), (650, 900)], github2, p4)
    d.text(760, 1047, "PR status events", valign="top", halo=True)

    # ---- R5: 5.0 Resolve Dispute -------------------------------------
    y = 1150
    p5 = participants(y, "5.0", ["Resolve", "Dispute"],
                      "Dispute claim & evidence", "Ruling & dispute status",
                      "Evidence / challenge", "Ruling & dispute status")
    d.line([(PX, 1140), (1280, 1140), (1280, 900)], p5, p7)
    d.text(1272, 1060, ["Dispute", "evidence"], anchor="end", halo=True)
    d.line([(1320, 900), (1320, 1160), (PX, 1160)], p7, p5)
    d.text(1328, 1060, ["Advisory", "analysis"], anchor="start", halo=True)
    arbiter = d.entity(RX, 1192, RW, RH, ["Arbiter Safe", "(2-of-3)"], size=13)
    d.line([(PX, 1185), (RX, 1185)], p5, arbiter)
    d.text(1555, 1180, "Ruling draft & evidence summary", valign="bottom", halo=True)
    d.line([(RX, 1200), (PX, 1200)], arbiter, p5)
    d.text(1555, 1205, "Signed ruling", valign="top", halo=True)
    d6 = d.store(SX, 1265, SW, SH, "D6", "Disputes & Rulings")
    d.line([(p5.right - 1, 1212), (d6.left + 1, d6.cy)], arrow="both")
    storage2 = d.entity(1110, 1310, 190, 50, ["Supabase Storage"], size=13, dup=True)
    d.line([(660, 1150), (660, 1310), (1110, 1310)], p5, storage2)
    d.text(840, 1316, "Evidence files", valign="top", halo=True)

    # ---- R6: 6.0 Administer Platform ---------------------------------
    y = 1430
    p6 = d.process(PX, y, PW, PH, "6.0", ["Administer", "Platform"])
    admin = d.entity(EX, y, EW, 60, ["Admin"], size=14)
    d.line([(EX, y - 10), (PX, y - 10)], admin, p6)
    d.text(LBL, y - 16, ["Moderation commands,", "analysis request, ruling draft"],
           anchor="start", valign="bottom", halo=True)
    d.line([(PX, y + 10), (EX, y + 10)], p6, admin)
    d.text(LBL, y + 16, ["Audit log,", "AI dispute analysis"], anchor="start", valign="top", halo=True)
    # 5.0 <-> 6.0
    d.line([(480, 1150), (480, y)], p5, p6)
    d.text(472, 1290, ["Dispute case", "& AI analysis"], anchor="end", halo=True)
    d.line([(520, y), (520, 1150)], p6, p5)
    d.text(528, 1290, ["Ruling", "draft"], anchor="start", halo=True)
    d1b = d.store(SX, 1385, SW, SH, "D1", "Users & Sessions", dup=True)
    d2b = d.store(SX, 1435, SW, SH, "D2", "Bounties & Test Cases", dup=True)
    d8 = d.store(SX, 1485, SW, SH, "D8", "Admin Log & Notifications")
    for s, note in ((d1b, "Ban / role update"), (d2b, "Hide / unhide bounty"), (d8, "Admin action record")):
        d.line([(p6.right - 1, s.cy), (s.left + 1, s.cy)])
        d.text(s.right + 14, s.cy, note, anchor="start", size=12, italic=True)

    # ---- Legend ------------------------------------------------------
    top = 1575
    d.box(W / 2, top + 50, 1500, 92, [], rx=0)
    d.process(330, top + 40, 110, 52, "ID", [], size=12)
    d.text(330, top + 82, "Process", size=13)
    d.entity(560, top + 40, 110, 44, [])
    d.text(560, top + 82, "External entity", size=13)
    d.entity(780, top + 40, 110, 44, [], dup=True)
    d.text(780, top + 82, "Duplicated entity", size=13)
    d.store(1010, top + 40, 150, 34, "D#", "")
    d.text(1010, top + 82, "Data store", size=13)
    d.store(1220, top + 40, 150, 34, "D#", "", dup=True)
    d.text(1220, top + 82, "Duplicated store", size=13)
    d.line([(1380, top + 40), (1490, top + 40)])
    d.text(1435, top + 82, "Data flow", size=13)
    d.line([(1540, top + 40), (1650, top + 40)], arrow="both")
    d.text(1595, top + 82, "Read / write", size=13)

    d.save(os.path.join(OUT, "10c-dfd-level1.svg"))


if __name__ == "__main__":
    make_bfd()
    make_context()
    make_dfd0()
    make_dfd1()
    print("SVG written to", OUT)
