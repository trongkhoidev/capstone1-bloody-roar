"""Build Tram's deliverables #12 (Reflection and 360 Peer Evaluation) and #15 (Revised Documents).

    python docs/build_tram_deliverables.py

Facts are checked against origin/main ecbd513 and the Drive documents read on 28 Nov 2026.
"""
import os

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

TEMPLATE = "C:/Users/User/Downloads/TemplateDocument.docx"
HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, "submit-document", "tram")
LOGO = os.path.join(HERE, "diagrams", "tram", "dtu_logo.png")
TODAY = "November 28th, 2026"
TEXT_W = 17.0
J = WD_ALIGN_PARAGRAPH.JUSTIFY
C = WD_ALIGN_PARAGRAPH.CENTER

MEMBERS = [
    ("Khoi, Nguyen Trong", "29211154867", "Scrum Master / Backend Lead", "trongkhoidev@gmail.com"),
    ("Kien, Nguyen Huu Tam", "29219040320", "Smart Contract Engineer", "nguyenhuutamkien@gmail.com"),
    ("Hieu, Do Van", "29211153547", "Backend Engineer", "Dovanhieu2305@gmail.com"),
    ("Han, Doan Thi Ngoc", "29209049807", "UI/UX Designer & QA", "Dtngochan0604@gmail.com"),
    ("Tram, Nguyen Thi Bao", "29204322588", "UI/UX Designer & Tester", "nguyenthibaotram9128@gmail.com"),
]
SHORT = ["Khoi", "Kien", "Hieu", "Han", "Tram"]
MENTORS = ["Hoang, Le Kim"]
QUESTIONS = [
    "What challenges did you face while completing this project?",
    "What were the highlights for you/your team during this project?",
    "If you were to do the project again, what would you do differently?",
    "What is the most important thing you learned in this project?",
    "What part of the project did you do your best work on?",
    "What was the most enjoyable part of this project?",
    "What was the least enjoyable part of this project?",
    "How could you/your mentor(s) change this project to make it better next time?",
    "How did you share this project? (Examples: class or school presentation, guest collaboration, etc.)",
]

doc = None


def add_field(p, instr):
    for kind, extra in (("begin", None), ("instr", instr), ("separate", None), ("text", "1"), ("end", None)):
        if kind == "text":
            p.add_run(extra)
            continue
        r = p.add_run()._r
        if kind == "instr":
            it = OxmlElement("w:instrText"); it.set(qn("xml:space"), "preserve"); it.text = f" {extra} "; r.append(it)
        else:
            fc = OxmlElement("w:fldChar"); fc.set(qn("w:fldCharType"), kind); r.append(fc)


def clear_runs(p):
    for r in list(p.runs):
        r._r.getparent().remove(r._r)


def new_doc(header_text):
    global doc
    doc = Document(TEMPLATE)
    body = doc.element.body
    for el in list(body)[:-1]:
        body.remove(el)
    sec = doc.sections[-1]
    sec.page_width, sec.page_height = Cm(21.0), Cm(29.7)
    sec.left_margin, sec.right_margin = Cm(2.5), Cm(1.5)
    sec.top_margin, sec.bottom_margin = Cm(2.0), Cm(1.8)
    sec.header.is_linked_to_previous = False
    sec.footer.is_linked_to_previous = False
    for part in (sec.header, sec.footer, sec.first_page_header, sec.first_page_footer,
                 sec.even_page_header, sec.even_page_footer):
        for p in part.paragraphs[1:]:
            p._p.getparent().remove(p._p)
        for t in part.tables:
            t._tbl.getparent().remove(t._tbl)
        clear_runs(part.paragraphs[0])
    hp = sec.header.paragraphs[0]
    r = hp.add_run(header_text); r.font.size, r.font.italic, r.font.name = Pt(10), True, "Times New Roman"
    hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    fp = sec.footer.paragraphs[0]
    add_field(fp, "PAGE"); fp.alignment = C
    sec.different_first_page_header_footer = True
    uf = OxmlElement("w:updateFields"); uf.set(qn("w:val"), "true"); doc.settings.element.append(uf)
    return doc


def style(name):
    ids = {s.style_id: s for s in doc.styles}
    return ids.get(name.replace(" ", ""), name)


def para(text="", st="Body Text", bold=False, italic=False, align=J, size=None, after=4):
    p = doc.add_paragraph(style=style(st))
    if text:
        r = p.add_run(text); r.bold, r.italic = bold, italic
        if size:
            r.font.size = Pt(size)
    if align is not None:
        p.alignment = align
    p.paragraph_format.space_after = Pt(after)
    return p


def bullet(text, label=None, level=0):
    p = doc.add_paragraph(style=style("List Paragraph"))
    p.paragraph_format.left_indent = Cm(0.9 + 0.7 * level)
    p.paragraph_format.first_line_indent = Cm(-0.45)
    p.paragraph_format.space_after = Pt(2)
    p.add_run("•  " if level == 0 else "–  ")
    if label:
        p.add_run(label).bold = True
    p.add_run(text)
    p.alignment = J
    return p


def heading(text, level):
    p = doc.add_paragraph(style=style("Heading 5" if level == 1 else "Heading 6"))
    r = p.add_run(text)
    if level == 2:
        r.font.size, r.font.name, r.bold, r.italic = Pt(13), "Times New Roman", True, False
        r.font.color.rgb = RGBColor(0, 0, 0)
        p.paragraph_format.left_indent = Cm(0.4)
    p.paragraph_format.space_before, p.paragraph_format.space_after = Pt(12 if level == 1 else 8), Pt(6 if level == 1 else 4)
    p.paragraph_format.keep_with_next = True
    return p


def front_heading(text):
    p = doc.add_paragraph(style=style("Heading 4")); p.add_run(text); p.alignment = C
    p.paragraph_format.space_before, p.paragraph_format.space_after = Pt(12), Pt(8)


def caption(text):
    p = doc.add_paragraph(style=style("Normal")); p.alignment = C
    p.paragraph_format.space_before, p.paragraph_format.space_after = Pt(6), Pt(4)
    p.paragraph_format.keep_with_next = True
    p.add_run("Table ")
    add_field(p, "SEQ Table \\* ARABIC")
    p.add_run(f". {text}")
    for r in p.runs:
        r.font.name, r.font.size, r.italic = "Times New Roman", Pt(12), True


def figure(path, text, width=16.5):
    p = doc.add_paragraph(); p.alignment = C; p.paragraph_format.keep_with_next = True
    p.add_run().add_picture(path, width=Cm(width))
    p = doc.add_paragraph(style=style("Normal")); p.alignment = C
    p.paragraph_format.space_after = Pt(10)
    p.add_run("Figure ")
    add_field(p, "SEQ Figure \\* ARABIC")
    p.add_run(f". {text}")
    for r in p.runs:
        r.font.name, r.font.size, r.italic = "Times New Roman", Pt(12), True


def page_break():
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)


def _borders(t):
    b = OxmlElement("w:tblBorders")
    for side in ("top", "left", "bottom", "right", "insideH", "insideV"):
        e = OxmlElement(f"w:{side}")
        e.set(qn("w:val"), "single"); e.set(qn("w:sz"), "4"); e.set(qn("w:space"), "0"); e.set(qn("w:color"), "000000")
        b.append(e)
    t._tbl.tblPr.append(b)


def _shade(cell):
    s = OxmlElement("w:shd"); s.set(qn("w:val"), "clear"); s.set(qn("w:color"), "auto"); s.set(qn("w:fill"), "D9D9D9")
    cell._tc.get_or_add_tcPr().append(s)


def table(rows, widths, header=True, first_col_bold=False, size=11):
    t = doc.add_table(rows=len(rows), cols=len(rows[0]))
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    _borders(t)
    for i, row in enumerate(rows):
        for j, val in enumerate(row):
            c = t.cell(i, j); c.width = Cm(widths[j]); c.text = ""
            head = header and i == 0
            for k, ln in enumerate(str(val).split("\n")):
                p = c.paragraphs[0] if k == 0 else c.add_paragraph()
                p.style = doc.styles["Table Paragraph"]
                p.paragraph_format.space_before = p.paragraph_format.space_after = Pt(2)
                p.paragraph_format.left_indent = Cm(0.1)
                r = p.add_run(ln); r.font.size, r.font.name = Pt(size), "Times New Roman"
                r.bold = head or (first_col_bold and j == 0)
            if head or (first_col_bold and j == 0 and not header):
                _shade(c)
    if header:
        h = OxmlElement("w:tblHeader"); h.set(qn("w:val"), "true"); t.rows[0]._tr.get_or_add_trPr().append(h)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)
    return t


def toc(instr, title):
    front_heading(title)
    add_field(doc.add_paragraph(), instr)


def cover(title, version, filename, author, role, revisions):
    if os.path.exists(LOGO):
        p = doc.add_paragraph(); p.alignment = C; p.add_run().add_picture(LOGO, width=Cm(7))
    para("International School", "Normal", bold=True, align=C, size=16, after=10)
    para("Capstone Project 1", "Title", align=C)
    para("CMU-SE 450 – C1SE.25", "Heading 4", align=C, after=18)
    para(title, "Title", align=C)
    para(f"Version {version}", "Normal", align=C, size=13)
    para(f"Date: {TODAY}", "Normal", align=C, size=13, after=18)
    para("Bloody-Roar", "Normal", bold=True, align=C, size=20)
    para("Decentralized Bounty Marketplace", "Heading 1", align=C, after=18)
    para("Submitted by", "Normal", bold=True, align=C, size=13)
    for name, sid, _, _ in MEMBERS:
        para(f"{name} - {sid}", "Body Text", align=C, after=0)
    para("", after=10)
    para("Approved by", "Normal", bold=True, align=C, size=13, after=0)
    for mentor in MENTORS:
        para(mentor, "Body Text", align=C, after=0)
    para("", after=14)
    for who in ["Proposal Review Panel Representative:"] + ["Capstone Project 1 - Mentor:"] * len(MENTORS):
        para(who, "Normal", bold=True, size=13, align=None)
        para("Name\t\t\t\tSignature\t\t\t\tDate", after=14, align=None)
    page_break()

    front_heading("PROJECT INFORMATION")
    table([
        ["Project acronym", "Bloody-Roar"],
        ["Project Title", "Decentralized Bounty Marketplace"],
        ["Start Date", "18 Aug 2026"],
        ["End Date", "15 Dec 2026 (defense)"],
        ["Lead Institution", "International School, Duy Tan University"],
        ["Project Mentor", "\n".join(MENTORS)],
        ["Scrum master / Project Leader & contact details", "Khoi, Nguyen Trong\nEmail: trongkhoidev@gmail.com"],
        ["Partner Organization", "Duy Tan University"],
        ["Project Web URL", "https://github.com/trongkhoidev/capstone1-bloody-roar"],
    ], (5.5, 11.5), header=False, first_col_bold=True)
    table([["Team members", "Email", "Student ID"]] + [[n, e, s] for n, s, _, e in MEMBERS], (5.5, 7.0, 4.5))

    front_heading("DOCUMENT NAME")
    table([
        ["Document Title", title],
        ["Author(s)", author],
        ["Role", role],
        ["Date", TODAY],
        ["File name", filename],
    ], (5.5, 11.5), header=False, first_col_bold=True)

    front_heading("REVISION HISTORY")
    table([["Version", "Date", "Comments", "Author"]] + revisions, (1.8, 2.8, 9.0, 3.4))

    front_heading("DOCUMENT APPROVALS")
    para("The following signatures are required for approval of this document.")
    table([["Name & Role", "Signature", "Date"]] + [[f"{m}\nMentor", "", ""] for m in MENTORS]
          + [[f"{n}   Student ID: {s}\n{r}", "", ""] for n, s, r, _ in MEMBERS], (9.0, 4.5, 3.5))
    page_break()
    toc('TOC \\o "5-6" \\h \\z \\u', "TABLE OF CONTENTS")
    page_break()
    toc('TOC \\h \\z \\c "Table"', "LIST OF TABLES")
    page_break()


# =========================================================================== #12
TRAM_ANSWERS = [
    [
        "Turning the escrow rules into a clear interface. A bounty passes through a 24-hour funding reservation, "
        "the deposit, a 7-day review window counted from the latest submission, and the dispute phases (72-hour "
        "evidence window, 7-day challenge, 24-hour final notice). For each screen I had to learn which action a "
        "Client or a Developer may take in which phase.",
        "Keeping the screens in line with changing business decisions. When the fee changed to 10% paid by the "
        "client on top of the bounty (D-33) and the AI dispute analysis became advisory only, I reviewed the "
        "prototype screens against the new rules and listed the screens that had to change (US-142).",
        "Testing permissions for every action. The authorization matrix (docs/AUTHZ_MATRIX.md) gives the expected "
        "result of each GraphQL mutation for each kind of caller, and I used it as the oracle for role tests (US-155).",
        "Balancing coursework with sprint deadlines. Interface stories assigned to me in Sprints 8 and 9 (US-37, "
        "US-42, US-51, US-94, US-101) were still open on 26 Nov 2026.",
    ],
    [
        "My first code on main: the thirdweb wallet sign-in and the marketplace layout shell (commits 31e5608 and "
        "353cad9, 9 Sep 2026, US-110).",
        "The Business Function Diagram and the level-0 and level-1 Data Flow Diagrams that I drew for the earlier "
        "SRS (document #12 versions 1.3 and 1.4).",
        "On 25 Nov 2026 I wrote component tests, a profile-input schema test and axe-core accessibility tests for "
        "the shared UI components (branch feat/tram-ui-testing, commit 77a270a). They are not merged into main yet.",
        "For the team: the full money flow, from funding to claim, works end to end on a local Hardhat chain and "
        "is covered by 33 backend end-to-end suites (tests/e2e, E01 to E35), and the backlog grew to 158 tracked "
        "issues in Jira.",
    ],
    [
        "Push my work early and through my own pull requests. Git shows two of my commits on main; most screens I "
        "worked on reached main through commits merged by the Scrum Master, so my share is hard to prove.",
        "Record my work in Jira while doing it. Most of my finished stories were entered on 25 Nov 2026 to record "
        "past work, and the time log (docs/management/time-log.csv, US-26) still has no entries.",
        "Write the interface tests together with each component instead of at the end, and run a coverage report. "
        "vitest.config.ts sets an 80% threshold, but no coverage report has been produced yet.",
        "Walk through the full client flow on a local chain early (US-103) to find usability problems before the "
        "redesign.",
    ],
    [
        "In a Web3 application the backend prepares a transaction and the user signs it, so the interface must "
        "show pending, rejected and confirmed states honestly and never report success before the chain confirms it.",
        "Role-based interfaces: on each issue the same account can be the client or the developer (D-21), so each "
        "person should see only the actions they may take, and a disabled button should explain why.",
        "Testing beyond 'it renders': component tests with React Testing Library, accessibility checks with "
        "axe-core, and permission tests per role.",
        "A document is only correct when it matches the code. Checking my earlier SRS against the repository showed "
        "claims I had to remove, such as React Hook Form forms (the package is installed but no form uses it) and "
        "high test coverage (never measured).",
    ],
    [
        "The wallet sign-in and the marketplace layout shell (US-110).",
        "The business function and data flow diagrams of the earlier SRS.",
        "The cross-check of all submission documents for deliverable #15, which lists every conflict in IDs, "
        "figures and dates between the files.",
    ],
    [
        "Seeing two accounts chat in real time in the workroom.",
        "The redesign of the main screens with the dark theme (US-76).",
        "Watching the escrow flow, from deposit to claim, run through the interface on a local chain.",
    ],
    [
        "Reworking screens and documents when business rules changed mid-project (the fee model, advisory AI rulings).",
        "Entering past work into Jira afterwards instead of tracking it as it happened.",
        "Debugging test mocks for wallets and asynchronous state.",
    ],
    [
        "Review the interface wireframes before frontend development starts.",
        "Set up the Jira board in Sprint 1. It was created on 12 Nov 2026, so the backlog and the proposal drifted "
        "apart: the proposal planned five sprints, and the Jira board now has nine.",
        "Share more guidance on mocking blockchain wallets and WebSockets in tests.",
    ],
    [
        "Demonstrated the interface at the sprint reviews with our mentor.",
        "The project will be presented with a live demonstration to the defense council on 15 Dec 2026.",
    ],
]


def member_section(idx, num):
    name, sid, role, _ = MEMBERS[idx]
    heading(f"2.{num}. {name}'s Reflection", 2)
    table([
        ["Your Name", name],
        ["Role", role],
        ["Team Number/ Team Name", "Team C1SE.25"],
        ["Project title", "Bloody-Roar - Decentralized Bounty Marketplace"],
        ["How many students are on your team? List the team member's name",
         "There are 5 members in the team:\n" + "\n".join(m[0] for m in MEMBERS)],
    ], (6.0, 11.0), header=False, first_col_bold=True)
    para("Reflection (Required)", bold=True)
    for q, ans in zip(QUESTIONS, TRAM_ANSWERS if idx == 4 else [None] * 9):
        para(q, bold=True, after=2)
        if ans:
            for a in ans:
                bullet(a)
        else:
            para(f"[To be completed by {name}]", italic=True)


def build_12():
    fname = "12. C1SE25_Reflection_BloodyRoar_ver2.0.docx"
    new_doc("Capstone Project 1 - Reflection and 360 Peer Evaluation v2.0 - Bloody-Roar")
    cover("Reflection and 360 Peer Evaluation", "2.0", fname, "Tram, Nguyen Thi Bao", "UI/UX Designer & Tester", [
        ["1.0", "19-Oct-2026", "Initial baseline: requirements specification and testing outline", "Tram, Nguyen Thi Bao"],
        ["1.1", "27-Oct-2026", "Updated UI/UX design tokens, form validation and Vitest test matrix", "Tram, Nguyen Thi Bao"],
        ["1.2", "09-Nov-2026", "Integrated SRS, UI/UX, Test Plan and Individual Reflection", "Tram, Nguyen Thi Bao"],
        ["1.3", "09-Nov-2026", "Facts aligned with commit 74b21b6 and the other documents", "C1SE.25 Team"],
        ["1.4", "25-Nov-2026", "Fee aligned with D-33; VI/EN deferred to v1.5; FR-17, FR-18 added; stories renamed USR-01..USR-10", "C1SE.25 Team"],
        ["2.0", "28-Nov-2026",
         "Restructured as deliverable #12. Removed the SRS sections (now in Requirements #4 and Architecture #5) "
         "and the Test Plan section (merged into Test Plan #7). One reflection section per member with the same "
         "nine questions. Added the 360 peer evaluation. Tram's reflection checked against the code at ecbd513.",
         "Tram, Nguyen Thi Bao"],
    ])

    heading("1. Introduction", 1)
    heading("1.1. Purpose", 2)
    para("This document collects the individual reflection of each member of team C1SE.25 on Capstone Project 1 "
         "and the 360-degree peer evaluation of the team. Each member answers the same nine questions of the "
         "course reflection template, and each member rates every member, including themselves, on the same "
         "five criteria.")
    heading("1.2. Content Moved to Other Documents", 2)
    para("Versions 1.0 to 1.4 of this file also held an SRS and a Test Plan. That content now lives in the "
         "documents below, and other documents cite those IDs instead of this file.")
    caption("Where the earlier content of document #12 went")
    table([
        ["Earlier section (v1.4)", "Now in", "Note"],
        ["FR-01 to FR-18, USR-01 to USR-10", "#4 Requirements, Sections 2 and 4", "Current IDs FR-01 to FR-26 and USR-01 to USR-26; mapping in #4 Appendix A"],
        ["NFR-01 to NFR-08", "#5 Architecture Design, Section 3.4", "Quality attributes QA01 to QA10"],
        ["Business workflow and state transitions", "#4 Requirements, Section 5", ""],
        ["UI design system, screens, form validation, terminology, usability risks", "#6 UI Design", ""],
        ["Test plan, TC-01 to TC-10, test schedule", "#7 Test Plan", "Hand-off list: docs/submit-document/tram/7-TestPlan_merge_from_12.md"],
        ["BFD, DFD level 0 and level 1", "#5 Architecture Design or #13 Technical Report", "Images in docs/diagrams/tram/"],
    ], (5.6, 5.0, 6.4))
    heading("1.3. How the Document Is Completed", 2)
    bullet("Each member writes their own answers in Section 2 in their own words. Answers should name evidence "
           "(Jira key, commit or pull request) where one exists.")
    bullet("Each member fills one rating sheet in Section 3.3 and sends it to the document owner. The owner copies "
           "the scores into the summary (Section 3.4) and does not change them.")
    bullet("Each member signs the approvals page when their section is final.")
    caption("Completion status on 28 Nov 2026")
    table([["Member", "Reflection (Section 2)", "Rating sheet (Section 3.3)"]]
          + [[m[0], "Done" if i == 4 else "Not received", "Not received"] for i, m in enumerate(MEMBERS)],
          (6.0, 5.5, 5.5))

    heading("2. Individual Reflections", 1)
    for num, idx in enumerate(range(5), start=1):
        member_section(idx, num)

    heading("3. 360 Peer Evaluation", 1)
    heading("3.1. Criteria", 2)
    caption("Peer evaluation criteria")
    table([
        ["No", "Criterion", "What to look at"],
        ["C1", "Contribution to deliverables", "Share of the code, documents, tests and designs the member delivered for the team."],
        ["C2", "Quality of work", "Work is correct, tested, and matches the code and the agreed decisions."],
        ["C3", "Reliability and timeliness", "Finishes assigned stories in the sprint; reports early when late."],
        ["C4", "Communication and collaboration", "Joins meetings and daily updates, reviews pull requests, helps others."],
        ["C5", "Initiative and problem solving", "Finds and fixes problems without being asked; proposes workable options."],
    ], (1.4, 5.0, 10.6))
    heading("3.2. Rating Scale", 2)
    caption("Rating scale")
    table([
        ["Score", "Meaning"],
        ["5", "Excellent: well above what the team expected"],
        ["4", "Good: above what the team expected"],
        ["3", "Meets expectations"],
        ["2", "Below expectations: needed regular help or reminders"],
        ["1", "Well below expectations: work was missing or had to be redone"],
    ], (2.0, 15.0))
    para("Rules: give whole numbers from 1 to 5; write a comment for any score of 1, 2 or 5; rate yourself in "
         "the column with your own name. The peer average in Section 3.4 leaves out the self score.")
    heading("3.3. Rating Sheets", 2)
    for name, *_ in MEMBERS:
        caption(f"Rating sheet filled by {name}")
        table([["Criterion"] + SHORT] + [[f"C{i}", "", "", "", "", ""] for i in range(1, 6)]
              + [["Comment", "", "", "", "", ""]], (3.0, 2.8, 2.8, 2.8, 2.8, 2.8))
    heading("3.4. Summary", 2)
    caption("Peer evaluation summary")
    table([["Member", "C1", "C2", "C3", "C4", "C5", "Peer average", "Self score"]]
          + [[m[0], "", "", "", "", "", "", ""] for m in MEMBERS], (4.6, 1.4, 1.4, 1.4, 1.4, 1.4, 2.7, 2.7))
    heading("3.5. Recorded Evidence for Reference", 2)
    para("Raters can check their scores against the records below. Commit counts measure commits, not effort: "
         "pair work, design, reviews, documents and work merged by another member do not show in them. The time "
         "log has no entries, so hours cannot be compared.")
    caption("Recorded evidence per member")
    table([
        ["Member", "Commits on main (f1bd0c2, #10 Table 19)", "Jira issues assigned (26 Nov)", "Jira issues Done (26 Nov)"],
        ["Khoi, Nguyen Trong", "395 (86.6%)", "55", "31"],
        ["Kien, Nguyen Huu Tam", "38 (8.3%)", "28", "10"],
        ["Hieu, Do Van", "20 (4.4%)", "24", "17"],
        ["Han, Doan Thi Ngoc", "1 (0.2%)", "22 (two Jira accounts)", "12"],
        ["Tram, Nguyen Thi Bao", "2 (0.4%)", "18", "8"],
    ], (4.6, 4.6, 4.0, 3.8))
    para("Sources: Management (#10) Section 4.2; Jira project US exported on 26 Nov 2026 (epics excluded).", italic=True)

    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, fname)
    doc.core_properties.title = "Bloody-Roar - Reflection and 360 Peer Evaluation"
    doc.save(out)
    print("saved", out)


# =========================================================================== #15
DOCS = [
    ["#0", "Registration Form", "0-CAPSTONE PROJECT REGISTRATION FORM-C1SE25.docx", "-", "25-Nov-2026", "Khoi", "Submitted"],
    ["#1", "Final Report", "Not on the drive yet", "-", "-", "Hieu", "Not started"],
    ["#2", "Proposal", "2. C1SE25-Proposal_Bloody-Roar.docx", "1.3", "27-Nov-2026", "Khoi", "Updated"],
    ["#2", "AI Usage Disclosure", "2-AI USAGE DISCLOSURE STATEMENT (CMU)-C1SE25.docx", "-", "25-Nov-2026", "Khoi", "Change list in Drafts (Khoi)"],
    ["#3", "Project Plan", "3. C1SE25_ProjectPlan_BloodyRoar_ver1.1.docx", "1.3", "27-Nov-2026", "Khoi", "Updated; file name says ver1.1"],
    ["#3", "Product Backlog", "3. C1SE25_ProductBacklog_BloodyRoar_ver1.0.docx", "1.0", "27-Nov-2026", "Khoi", "New (not checked in this pass)"],
    ["#3", "Sprint Backlog", "3. C1SE25_SprintBacklog_BloodyRoar_ver1.0.docx", "1.0", "27-Nov-2026", "Khoi", "New (not checked in this pass)"],
    ["#4", "Requirements", "4. C1SE25_Requirements_BloodyRoar_ver1.0.docx", "1.0", "26-Nov-2026", "Khoi", "Final; the _DRAFT file can be removed"],
    ["#5", "Architecture Design", "5. ArchitectureDesign_Caps1_BloodyRoar_v1.1.docx", "1.3", "25-Nov-2026", "Kien", "Needs update (QA01-QA10, FR-01..FR-26)"],
    ["#6", "UI Design", "6. UI_Design_v1.docx", "1", "25-Nov-2026", "Hieu", "Needs update (FR per screen, missing screens)"],
    ["#7", "Test Plan", "7. C1SE25-TestPlan_Bloody-Roar.docx", "1.4", "25-Nov-2026", "Han", "Needs update (FR-01..FR-26, D-21)"],
    ["#8", "Test Cases and Test Data", "8. TestCases (folder)", "-", "25-Nov-2026", "Han", "Needs update (not checked in this pass)"],
    ["#9", "Test Report and Bug Report", "Not on the drive yet", "-", "-", "Han", "Not started"],
    ["#9", "Client Flow Test Report (US-103), input for #9", "C1SE25_ClientFlowTestReport_US-103_BloodyRoar_ver1.0.docx", "1.0", "04-Dec-2026", "Tram", "Automated checks done; manual checks pending"],
    ["#10", "Management", "10. C1SE25_Management_BloodyRoar_ver1.0.docx", "1.2", "27-Nov-2026", "Khoi", "Updated; file name says ver1.0"],
    ["#11", "Code Standards", "Not on the drive yet", "-", "-", "Kien", "Not started"],
    ["#12", "Reflection and 360 Peer Evaluation", "12. C1SE25_Reflection_BloodyRoar_ver3.0.docx", "3.0", "04-Dec-2026", "Tram", "Team evaluation and sprint retrospective added; 4 reflections, 5 rating sheets and the Sprint 9 review pending"],
    ["#12", "Team retrospective", "Reflection_Caps1_BloodyRoar_v1.0.docx", "1.1", "25-Nov-2026", "Khoi", "Separate file; ends at 9 Nov; see finding F-14"],
    ["#13", "Technical Report", "13. Technical_Report_v1.docx", "1", "25-Nov-2026", "Hieu", "Needs update (not checked in this pass)"],
    ["#14", "Source Code", "origin/main 252a500 (latest, 29 Nov); ecbd513 and f1bd0c2 cited in documents", "-", "29-Nov-2026", "Kien", "Reference commit differs between files"],
    ["#15", "Revised Documents and Defense Slides", "15. C1SE25_RevisedDocuments_BloodyRoar_ver1.2.docx", "1.2", "04-Dec-2026", "Tram", "This document; slides draft v1.0 (15. C1SE25_DefenseSlides_BloodyRoar_ver1.0.pptx)"],
]

FINDINGS = [
    ["F-01", "Dates", "#4 Requirements: End Date 05 Dec 2026, Defense 'December 2026', Sprint 7 16-25 Nov, no Sprint 9. "
     "#2, #3, #10: defense 15 Dec 2026. Jira: Sprint 7 18-25 Nov, Sprint 9 06-15 Dec.",
     "Khoi to decide the release date and whether Sprint 9 exists; then #4 and Jira follow #2/#3/#10.", "Khoi", "Open"],
    ["F-02", "Dates", "#5 and #7 still show End Date 30 Oct 2026; #5 business constraints end on 30 Oct / 15 Nov.",
     "Use '15 Dec 2026 (defense)' as in #2, #3, #10.", "Kien, Han", "Open"],
    ["F-03", "FR IDs", "#5 Section 3.1 and #7 cite FR-01..FR-18 and USR-01..USR-10 in 'the SRS' (document #12). Document #12 no longer holds requirements.",
     "Cite #4 (FR-01..FR-26, USR-01..USR-26).", "Kien, Han", "Open"],
    ["F-04", "QA IDs", "#5 defines QA01-QA05 (QA04 Performance and QA05 Privacy describe the Target Platform Assistant and Knowledge Base). "
     "#4 Table 8 defines QA01-QA10 with different names (QA02 is Authentication security, not AI advisory boundary).",
     "#5 adopts the QA01-QA10 list of #4; old QA04/QA05 move to a 'Target' appendix.", "Kien", "Open"],
    ["F-05", "Review window", "Contract: review deadline = submittedAt + REVIEW_PERIOD (7 days from the latest submission). "
     "#10 D-03 and #7 FC16 say '7 days after the delivery deadline'. #4 USR-16 is correct.",
     "Fix #7 FC16 and #7 Sprint 2 limit; add a note to D-03 in #10.", "Han, Khoi", "Open"],
    ["F-06", "Sandbox", "#5 describes Verification Runs on GitHub Actions (Target). Code runs tests in a Docker sandbox in the worker "
     "(worker/runner/sandbox.ts, TestRun, SourceSnapshot), as #2, #3 and #4 state.",
     "#5 adds the worker sandbox to the C&C, module and allocation views.", "Kien", "Open"],
    ["F-07", "Actors", "#7 FC01 and role table, and #2 Section 4.2 (context description), still use separate Client and Developer roles.",
     "Use Guest, User, Admin, Arbiter Safe (D-21).", "Han, Khoi", "Open"],
    ["F-08", "Stack", "#7 role table: Han 'shadcn/ui components', Tram 'React Hook Form + Zod'. "
     "Code: no shadcn/ui package (only its CSS variable naming), react-hook-form installed but unused, Zod runs server-side.",
     "Remove shadcn/ui and React Hook Form from role descriptions.", "Han", "Open"],
    ["F-09", "Tests", "#7 FC32 and Table 1 cite suite E32 and 'E01 to E32'. tests/e2e at ecbd513 has 33 suites: e01-e31, e33, e35 (no e32, no e34).",
     "Cite the real suites; drop or rename FC32.", "Han", "Open"],
    ["F-10", "Tests", "Contract test count: #5 QA01 '35 Hardhat unit tests'; #10 and #3 '39 passing on 27 Nov 2026'.",
     "Use the latest run (39) with its date, or re-run on the reference commit (#9).", "Kien, Han", "Open"],
    ["F-11", "Reference commit", "Status note and #4 use ecbd513 (454 commits, PR #38). #3 and #10 use f1bd0c2 (PR #48). "
     "origin/main is now 252a500 (499 commits, PR #60, 29 Nov 2026).",
     "Pick one reference commit for the final set and cite it in every document.", "Khoi", "Open"],
    ["F-12", "Version labels", "Cover version and file name differ: #3 (v1.3 / ver1.1), #5 (v1.3 / v1.1), #10 (v1.2 / ver1.0).",
     "Rename the files to the cover version before the final upload.", "Owners", "Open"],
    ["F-13", "Jira status", "#3 and #10 note that US-106, US-107, US-108 are still To Do in Jira although PR #34 merged them on 25 Nov.",
     "Move the three stories to Done.", "Khoi", "Open"],
    ["F-14", "Reflection", "Two reflection files: this #12 (individual reflections) and Reflection_Caps1_BloodyRoar_v1.0 (sprint retrospective "
     "to 9 Nov, still cites the Target AI layer, 'Docker sandbox to v2' and End Date 30 Oct).",
     "Fixed in #12 v3.0: Section 3 holds a retrospective for Sprints 1 to 9 from the Jira board of 3 Dec 2026; "
     "the separate retrospective file can be dropped.", "Khoi, Tram", "Closed"],
    ["F-15", "Time log", "docs/management/time-log.csv has only its header; actual cost cannot be computed (#3 Section 4.3).",
     "Every member logs hours before the final upload.", "All", "Open"],
    ["F-16", "Document #12", "Earlier #12 (v1.4) claimed 'high test coverage' and React Hook Form forms; coverage was never measured.",
     "Fixed in #12 v2.0.", "Tram", "Closed"],
    ["F-17", "ERD and class diagram", "The new ERD and class diagram show 40 tables and 28 enums. Schema on origin/main 252a500 has 38 models "
     "and 25 enums. Extra: TestGenRun and enum TestGenStatus (only in plan AI_TESTGEN_DESIGN_2026-11-22, not on any pushed branch); "
     "Credential with CredentialKind and CredentialStatus (only on unmerged branch feat/US-2.4-profile-credentials). Fields not on main: "
     "Issue.brief, Issue.briefHash, TestCase.generationRunId, criterionRef, baseFailureKind, validation.",
     "Either draw from main (38/25) or keep the extra tables labelled [Target] and change the '38 models, 25 enums' figure everywhere.",
     "Hieu, Khoi", "Open"],
    ["F-18", "Actors in diagrams", "D-21 (team meeting 25 Nov) sets actors Guest, User, Admin, Arbiter Safe. The diagram assignment of "
     "25 Nov sets Client, Developer, Admin, Arbiter Safe, and the schema enum UserRole is CLIENT, DEVELOPER, ADMIN. "
     "Tram's context diagram and DFDs follow the assignment (Client, Developer).",
     "Khoi to choose one actor list for all diagrams (#4 use cases, context, DFD, sequence). Tram redraws if D-21 wins.",
     "Khoi", "Open"],
    ["F-19", "Class diagram content", "Each class lists the Prisma client API (count, create, findMany, upsert ...) instead of domain "
     "methods; the ERD is one figure of 40 tables, unreadable on an A4 page. The assignment asked for domain methods and 5 group "
     "figures plus one overview.",
     "Replace generated methods with domain operations (fund, submit, release, raiseDispute ...); split the ERD into 5 groups.",
     "Hieu", "Open"],
    ["F-20", "Target document for BFD/DFD", "The assignment places the BFD and DFDs in 'SRS (doc 12)'. #12 v2.0 no longer holds the SRS; "
     "requirements are in #4 and the context diagram in #2 Section 4.1.",
     "Khoi to choose #4 or #13 for the BFD and DFDs, and #2 4.1 for the context diagram. Figures are in Appendix A.",
     "Khoi", "Open"],
]

DIAGRAMS = [
    ["1-2", "Khoi", "Sequence (login, funding), ADD + C4 + C&C", "Not received by Tram", "-"],
    ["3-4", "Kien", "Sequence (release, dispute), escrow state and activity", "Not received by Tram", "-"],
    ["5", "Hieu", "ERD", "Received 30 Nov (one overview)", "F-17, F-19"],
    ["6", "Hieu", "Class diagram and module view", "Class diagram received 30 Nov", "F-17, F-19"],
    ["7-8", "Han", "Use case diagram and specifications, 3 activity diagrams", "Not received by Tram", "-"],
    ["9", "Tram", "BFD", "Done (Appendix A, Figure 1)", "F-20"],
    ["10", "Tram", "Context diagram, DFD level 0 and level 1", "Done (Appendix A, Figures 2-4)", "F-18, F-20"],
]

TRAM_FIGURES = [
    ("09-bfd.png", "Business Function Diagram (BFD)"),
    ("10a-context-diagram.png", "Context diagram of the Bloody-Roar system"),
    ("10b-dfd-level0.png", "Data Flow Diagram, level 0"),
    ("10c-dfd-level1.png", "Data Flow Diagram, level 1"),
]

FIGURES = [
    ["Platform fee", "10% paid by the client on the developer share; 100 USDC bounty -> 110 USDC deposit", "#2, #3, #4, #10", "-", "Consistent"],
    ["Reuse price", "50% of listed bounty; 100 -> 50 + 5 = 55 USDC deposit (REUSE_PRICE_BPS 5000)", "#2, #3, #4", "-", "Consistent"],
    ["Schema", "38 models, 25 enums", "#4, #5", "New ERD and class diagram (40 tables, 28 enums)", "See F-17"],
    ["Review window", "7 days from the latest submission", "#4", "#7 FC16, #10 D-03", "See F-05"],
    ["Dispute timing", "Evidence 72 h, challenge 7 days, final notice 24 h, arbiter stall 30 days (50/50)", "#4, #5, #7, #10", "-", "Consistent"],
    ["AI Guard", "21 local checks (20 regex + 1 BIP-39); model optional", "#2, #3, #4", "#5 does not state the count", "Consistent"],
    ["Upload limits", "File 50 MB, image 5 MB, avatar 256 KB, chat file 10 MB", "#4", "-", "Only in #4"],
    ["Test runs", "At most 20 per issue per 24 hours", "#4", "-", "Only in #4"],
    ["Budget", "1,050 hours, USD 2,670", "#2, #3, #5, #10", "-", "Consistent"],
    ["Defense date", "15 Dec 2026", "#2, #3, #10", "#4 (Dec 2026, end 05 Dec), #5, #7 (30 Oct)", "See F-01, F-02"],
]


def build_15():
    global TODAY, MENTORS
    TODAY = "December 4th, 2026"
    MENTORS = ["Hoang, Le Kim", "Sanh, Tran Kim"]
    fname = "15. C1SE25_RevisedDocuments_BloodyRoar_ver1.2.docx"
    new_doc("Capstone Project 1 - Revised Documents v1.2 - Bloody-Roar")
    cover("Revised Documents", "1.2", fname, "Tram, Nguyen Thi Bao", "UI/UX Designer & Tester", [
        ["1.0", "28-Nov-2026", "Version table of deliverables #0 to #15; cross-check of IDs, figures and dates between the files on the shared drive", "Tram, Nguyen Thi Bao"],
        ["1.1", "30-Nov-2026", "Check of the new ERD and class diagram against the schema (F-17 to F-20); diagram status; Tram's BFD, context and DFD figures in Appendix A; reference commit updated to 252a500", "Tram, Nguyen Thi Bao"],
        ["1.2", "04-Dec-2026", "Tram's rows updated: #12 v3.0, Client Flow Test Report US-103 v1.0 (input for #9), F-14 closed; "
                               "mentor Sanh, Tran Kim added; draft defense slides v1.0", "Tram, Nguyen Thi Bao"],
    ])
    heading("1. Introduction", 1)
    heading("1.1. Purpose", 2)
    para("This document tracks the version of every submission document of team C1SE.25 and lists the conflicts "
         "between them. Each finding names the files, the correct value checked against the code, the change "
         "needed and the owner. It is updated each time a document is uploaded, until the defense.")
    heading("1.2. Method", 2)
    bullet("Documents were read from the shared drive folder 'Bloody-Roar C1SE.25 - Submit Documents' on 28 Nov 2026.")
    bullet("Values were checked against the code at origin/main ecbd513 (for example the review window in "
           "apps/contracts/contracts/BloodyRoarEscrow.sol, the suites in tests/e2e and the packages in apps/web/package.json).")
    bullet("Version 1.1 (30 Nov 2026) adds the check of the new ERD and class diagram against the schema on origin/main 252a500.")
    bullet("Version 1.2 (4 Dec 2026) updates only Tram's rows (#9 input, #12, #15) and finding F-14. The other rows are "
           "still from the check of 28 to 30 Nov 2026 and are rechecked before the final upload.")
    bullet("Shared rules from the team meeting of 25 Nov 2026: FR and USR IDs from #4; QA01 to QA10; actors Guest, "
           "User, Admin and Arbiter Safe (D-21).")
    bullet("#3 Product and Sprint Backlog, #6, #8 and #13 were not read in this pass; their known gaps are in the "
           "team task list of 26 Nov 2026.")

    heading("2. Document Version Table", 1)
    caption("Version of each deliverable on 28 Nov 2026 (Tram's rows on 4 Dec 2026)")
    table([["No", "Document", "File on the drive", "Version", "Date", "Owner", "Status"]] + DOCS,
          (1.0, 2.8, 5.0, 1.3, 2.1, 1.3, 3.5), size=9)

    heading("3. Cross-Check Findings", 1)
    caption("Conflicts between documents")
    table([["ID", "Topic", "Finding", "Change needed", "Owner", "Status"]] + FINDINGS,
          (1.1, 1.7, 6.2, 4.4, 1.6, 1.4), size=9)

    heading("4. Shared Figures", 1)
    para("The figures below were checked against the code and must read the same in every document.")
    caption("Shared figures and where they appear")
    table([["Item", "Value in code", "Correct in", "Wrong or missing in", "Status"]] + FIGURES,
          (2.4, 5.6, 2.8, 3.8, 2.4), size=9)

    heading("5. Diagrams", 1)
    para("Status of the diagram assignment of 25 Nov 2026 (draft 28 Nov, cross-review 30 Nov, insert into the documents 02 Dec). "
         "The ERD and class diagram were checked against packages/database/prisma/schema.prisma on origin/main 252a500.")
    caption("Diagram status on 30 Nov 2026")
    table([["No", "Owner", "Diagram", "Status", "Findings"]] + DIAGRAMS, (1.2, 1.6, 7.0, 4.8, 2.4), size=9)

    heading("6. Defense Slides", 1)
    para("A first draft of the defense slides (15. C1SE25_DefenseSlides_BloodyRoar_ver1.0.pptx, 4 Dec 2026) follows "
         "the outline below. Values that findings F-01 to F-06 still question are marked on the slides and are "
         "checked again once those findings are closed. Outline:")
    for s in ["Problem and solution (#2)", "Actors and main flow: post, select, fund, submit, review, claim (#4)",
              "Architecture: web, worker with Docker sandbox, escrow contract, Arbiter Safe (#5)",
              "Money rules: 10% fee, 50% reuse price, review and dispute windows (#4)",
              "Live demonstration on the local chain (proposed in #10, Q4)",
              "Testing: unit, contract and end-to-end results (#7, #9)",
              "Management: sprints, decisions D-01 to D-33, team evidence (#3, #10)",
              "Lessons learned and next steps (#12)"]:
        bullet(s)

    page_break()
    heading("Appendix A. Diagrams by Tram", 1)
    para("Drawn for the diagram assignment (items 9 and 10). Actor names follow the assignment (Client, Developer); "
         "see F-18. Sources: docs/diagrams/tram/ (SVG and PNG, regenerated by make_diagrams.py).")
    for f, text in TRAM_FIGURES:
        figure(os.path.join(HERE, "diagrams", "tram", f), text)

    out = os.path.join(OUT_DIR, fname)
    doc.core_properties.title = "Bloody-Roar - Revised Documents"
    doc.save(out)
    print("saved", out)


if __name__ == "__main__":
    import sys
    if "15" not in sys.argv[1:]:
        build_12()
    build_15()
