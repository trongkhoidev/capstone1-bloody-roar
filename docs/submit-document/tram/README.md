# Tram's work index (Nguyen Thi Bao Tram)

Updated 12-Dec-2026. One row per piece of work, with its Jira story, its code and its document on Drive.
Jira: `https://trongkhoidev.atlassian.net/browse/<key>`. Drive folder: "Bloody-Roar C1SE.25 – Submit Documents".

## Code

| Jira | Work | Branch / PR | Status | Test record |
| --- | --- | --- | --- | --- |
| US-37 | Issue page split into role panels, friendly errors | `feat/US-37-friendly-errors`, PR #75 | In Review, synced with main e381f27 | `docs/test-progress/US-37.md` on the branch |
| US-42 | Three-step bounty wizard | `feat/US-42-post-bounty-wizard`, PR #74 | In Review, synced with main e381f27 | `docs/test-progress/US-42.md` on the branch |
| US-101 | English UI strings and notices | `fix/US-101-english-copy`, PR #73 | Merged into main | |
| US-103 | Client UI/UX review and full client flow test | `feat/US-103-client-ui-testing`, PR #77 | Merged into main | Client flow test report (Drive, below) |
| US-94 | Chat file and image UI: thumbnails, file size, rejection reasons | `feat/US-94-chat-file-ui`, PR to open | In Review | `docs/test-progress/US-94.md` on the branch |
| US-177 | Admin review of uploaded credential files (follow-up to Han's PR #88; the profile redesign and file upload are Han's) | `feat/US-177-credential-admin-review` (`da65067`), PR to open after #88 merges | Pushed; old `feat/US-177-credential-review` superseded | `docs/CREDENTIAL_REVIEW.md` |

Not started, with the reason:

| Jira | Work | Reason |
| --- | --- | --- |
| US-51 | Dispute countdown | Must reuse the countdown of US-85 (Han), which is still In Review. Deferred after 15-Dec in the roadmap. |
| US-63 | Advisory report UI | Needs US-59 (`ai_reviews` table and read API), still To Do. EP-8 is deferred after 15-Dec. |
| US-40 | Inbox upgrade | Deferred after 15-Dec in `docs/plan/ROADMAP_2026-08-01_to_2026-12-15.md`. |
| US-55 | UI checks with playwright-cli | Deferred after 15-Dec; depends on US-40 and US-42. |
| US-26 | Weekly time log | Needs Tram's real hours in `docs/management/time-log.csv`. |

## Documents

| Deliverable | File in this folder | Drive |
| --- | --- | --- |
| #12 Reflection v3.3 | `12. C1SE25_Reflection_BloodyRoar_ver3.3.docx` / `.pdf` | [docx](https://drive.google.com/file/d/1lm21r8Jeuleo8387Mhy3KpsKmT7F26wX/view), [pdf](https://drive.google.com/file/d/1MIZd-O5oFcsALlZwDSChUhkmjCL00Ywa/view) |
| #12 360 Peer Evaluation form (blank) | `12. C1SE25_360PeerEvaluationForm_BloodyRoar_ver1.0.docx` / `.pdf` | [docx](https://drive.google.com/file/d/1COZT63gDXtPzWqBDStAzNtSM_dYrQJzt/view) |
| #15 Revised Documents v1.4 | `15. C1SE25_RevisedDocuments_BloodyRoar_ver1.4.docx` / `.pdf` | [docx](https://drive.google.com/file/d/1qMvp-jJqTkkuhLQJ6M5-AZ_h618N6Sdi/view), [pdf](https://drive.google.com/file/d/13K7GWSp4Xu4_No1fNtxfa7vSKrAwacGC/view) |
| #15 Defense Slides v1.2 | `15. C1SE25_DefenseSlides_BloodyRoar_ver1.2.pptx` / `.pdf` | [pptx](https://drive.google.com/file/d/1hilTvCdUt8CnrwkWULlM63PWt5kuFPYS/view), [pdf](https://drive.google.com/file/d/1mSkwo4xxMAXvTiGcJXgDXAZZNszOxcE6/view) |
| US-103 Client Flow Test Report v1.0 | `C1SE25_ClientFlowTestReport_US-103_BloodyRoar_ver1.0.docx` / `.pdf` | [docx](https://drive.google.com/file/d/1JFYTK7sttuSqBqgXkZCYFriTvvTUBKCa/view) |
| Retest of Tram's QA cases (Sprint 1-3) on e381f27: 33 Pass, 1 Not Run (WE-004, US-85) | `testcase-retest/` | [folder](https://drive.google.com/drive/folders/1p1u8vhF_a4zsMPDSF8jZaItlFoDg9u-M) |

The filled 360 evaluation is kept on Drive only, not in this repository.
