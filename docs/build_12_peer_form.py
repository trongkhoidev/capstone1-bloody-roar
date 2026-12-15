"""Build the 360 peer evaluation form, input for deliverable #12 Section 5.

    python docs/build_12_peer_form.py
"""
import os

import build_tram_deliverables as b

FNAME = "12. C1SE25_360PeerEvaluationForm_BloodyRoar_ver1.0.docx"
CRITERIA = [
    ["C1", "Contribution to deliverables", "Share of the code, documents, tests and designs the member delivered for the team."],
    ["C2", "Quality of work", "Work is correct, tested, and matches the code and the agreed decisions."],
    ["C3", "Reliability and timeliness", "Finishes assigned stories in the sprint; reports early when late."],
    ["C4", "Communication and collaboration", "Joins meetings and daily updates, reviews pull requests, helps others."],
    ["C5", "Initiative and problem solving", "Finds and fixes problems without being asked; proposes workable options."],
]
SCALE = [
    ["5", "Excellent: well above what the team expected"],
    ["4", "Good: above what the team expected"],
    ["3", "Meets expectations"],
    ["2", "Below expectations: needed regular help or reminders"],
    ["1", "Well below expectations: work was missing or had to be redone"],
]
EVIDENCE = [
    ["Khoi, Nguyen Trong", "Scrum Master, Backend Lead, AI Engineer", "61", "37", "5 of 7"],
    ["Kien, Nguyen Huu Tam", "Smart Contract Engineer", "28", "21", "9 of 9"],
    ["Hieu, Do Van", "Backend Engineer, front-end support", "24", "24", "3 of 3"],
    ["Han, Doan Thi Ngoc", "UI/UX Designer, QA", "23 (two Jira accounts)", "14", "2 of 6"],
    ["Tram, Nguyen Thi Bao", "UI/UX Designer, Tester", "18", "8", "0 of 5"],
]


def build():
    b.new_doc("Capstone Project 1 - 360 Peer Evaluation Form v1.0 - Bloody-Roar")
    b.para("360 Peer Evaluation Form", "Title", align=b.C)
    b.para("Team C1SE.25 · Bloody-Roar: Decentralized Bounty Marketplace · CMU-SE 450", "Normal", align=b.C, size=12)
    b.para("Version 1.0 · December 5th, 2026 · Prepared by Tram, Nguyen Thi Bao for deliverable #12, Section 5",
           "Normal", align=b.C, size=11, after=14)

    b.heading("1. How to Fill In This Form", 1)
    b.bullet("Each member fills in one copy of this form: score all five members, yourself included, on criteria C1 to C5.")
    b.bullet("Use whole numbers from 1 to 5 (Section 3). Write a comment for every score of 1, 2 or 5.")
    b.bullet("Score the whole project, 18 Aug to 15 Dec 2026, not only the last sprint.")
    b.bullet("Save the copy as 12. C1SE25_360PeerEvaluation_<YourShortName>.docx and send it to Tram, Nguyen Thi Bao. "
             "Tram copies the scores into #12 Section 5.3 and computes Section 5.4.")
    b.bullet("In Section 5.4 of #12 the peer average leaves out the self score; the self score is shown in its own column.")

    b.heading("2. Criteria", 1)
    b.caption("Peer evaluation criteria")
    b.table([["No", "Criterion", "What to look at"]] + CRITERIA, (1.4, 5.0, 10.6))

    b.heading("3. Rating Scale", 1)
    b.caption("Rating scale")
    b.table([["Score", "Meaning"]] + SCALE, (2.0, 15.0))

    b.heading("4. Rating Sheet", 1)
    b.table([["Rater (your name)", ""], ["Date", ""]], (5.0, 12.0), header=False, first_col_bold=True)
    b.caption("Scores given by the rater")
    b.table([["Member rated", "C1", "C2", "C3", "C4", "C5", "Comment"]]
            + [[m[0], "", "", "", "", "", ""] for m in b.MEMBERS], (4.4, 1.2, 1.2, 1.2, 1.2, 1.2, 6.6))
    b.para("Mark your own row with (self).", italic=True)
    b.caption("Overall comments")
    b.table([["What the team did best", ""], ["What the team should change", ""]], (5.0, 12.0),
            header=False, first_col_bold=True)

    b.heading("5. Recorded Evidence for Reference", 1)
    b.para("Use these records to check your scores. Issue counts measure tickets, not effort: pair work, design, "
           "reviews, documents and work merged by another member do not show in them. The team time log has no "
           "entries, so hours cannot be compared.")
    b.caption("Jira issues per member on 5 Dec 2026")
    b.table([["Member", "Role", "Issues assigned", "Issues Done", "Sprint 8 Done"]] + EVIDENCE,
            (4.2, 4.6, 3.0, 2.4, 2.8), size=10)
    b.para("Source: Jira project US read on 5 Dec 2026, epics excluded. Roles from the Scrum Master's member "
           "evaluation draft (team Drive, 1 Dec 2026). More evidence: #12 v3.1 Sections 3 and 5.5, #15 v1.3.",
           italic=True)

    os.makedirs(b.OUT_DIR, exist_ok=True)
    out = os.path.join(b.OUT_DIR, FNAME)
    b.doc.core_properties.title = "Bloody-Roar - 360 Peer Evaluation Form"
    for part in [b.doc.part] + [h.part for sec in b.doc.sections for h in (sec.header, sec.footer, sec.first_page_header,
                                                                          sec.first_page_footer, sec.even_page_header,
                                                                          sec.even_page_footer)]:
        used = part.element.xml
        for rid, rel in list(part.rels.items()):
            if rel.reltype.endswith("/image") and f'"{rid}"' not in used:
                part.rels.pop(rid)
    b.doc.save(out)
    print("saved", out)


if __name__ == "__main__":
    build()
