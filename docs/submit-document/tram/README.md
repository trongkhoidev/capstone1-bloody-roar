# Tram's work index (Nguyen Thi Bao Tram)

Updated 14-Dec-2026 (afternoon). One row per piece of work, with its Jira story, its code and its document on Drive.
Jira: `https://trongkhoidev.atlassian.net/browse/<key>`. Drive folder: "Bloody-Roar C1SE.25 – Submit Documents".

## Code

| Jira | Work | Branch / PR | Status | Test record |
| --- | --- | --- | --- | --- |
| US-37 | Issue page split into role panels, friendly errors | `feat/US-37-friendly-errors`, PR #75 | In Review, synced with main 7dce8fe (merge 0a2ab44) | `docs/test-progress/US-37.md` on the branch |
| US-42 | Three-step bounty wizard | `feat/US-42-post-bounty-wizard`, PR #74 | Merged into main (14-Dec) | `docs/test-progress/US-42.md` on the branch |
| US-101 | English UI strings and notices | `fix/US-101-english-copy`, PR #73 | Merged into main | |
| US-103 | Client UI/UX review and full client flow test | `feat/US-103-client-ui-testing`, PR #77 | Merged into main | Client flow test report (Drive, below) |
| US-94 | Chat file and image UI: thumbnails, file size, rejection reasons | `feat/US-94-chat-file-ui`, PR #91 | Merged into main (12-Dec) | `docs/test-progress/US-94.md` on the branch |
| US-177 | Admin review of uploaded credential files (follow-up to Han's PR #88; the profile redesign and file upload are Han's) | `feat/US-177-credential-admin-review` (`da65067`), PR to open after #88 merges | Pushed; old `feat/US-177-credential-review` superseded | `docs/CREDENTIAL_REVIEW.md` |
| US-51 | Dispute countdown: stages, countdown of the current stage, who acts; reuses the US-85 countdown | `feat/US-51-dispute-countdown`, synced with main 7dce8fe after Han's PR #68 merged; PR to open | In Review | `docs/test-progress/US-51.md` on the branch |
| US-55 | Playwright CLI check of post bounty, issue, submit, review and inbox at 360/768/1440 px (E55) | `feat/US-55-ui-screen-check`, synced with main 7dce8fe (merge 9f0d597); PR to open | In Review | `docs/test-progress/US-55.md` on the branch |

Not started, with the reason:

| Jira | Work | Reason |
| --- | --- | --- |
| US-63 | Advisory report UI | Needs US-59 (`ai_reviews` table and read API), still To Do. EP-8 is deferred after 15-Dec. |
| US-40 | Inbox upgrade | Report and block menu needs US-32 (S-302) and US-33 (S-303), both To Do (Khoi). Deferred after 15-Dec in the roadmap. |
| US-26 | Weekly time log | Needs Tram's real hours in `docs/management/time-log.csv`. |

## Documents

| Deliverable | File in this folder | Drive |
| --- | --- | --- |
| #12 Reflection v3.3 | On Drive only; the newest copy in this folder is v3.1, `12. C1SE25_Reflection_BloodyRoar_ver3.1.docx` / `.pdf` | [docx](https://drive.google.com/file/d/1lm21r8Jeuleo8387Mhy3KpsKmT7F26wX/view), [pdf](https://drive.google.com/file/d/1MIZd-O5oFcsALlZwDSChUhkmjCL00Ywa/view) |
| #12 360 Peer Evaluation form (blank) | `12. C1SE25_360PeerEvaluationForm_BloodyRoar_ver1.0.docx` / `.pdf` | [docx](https://drive.google.com/file/d/1COZT63gDXtPzWqBDStAzNtSM_dYrQJzt/view) |
| #15 Revised Documents v1.4 | `15. C1SE25_RevisedDocuments_BloodyRoar_ver1.4.docx` / `.pdf` | [docx](https://drive.google.com/file/d/1qMvp-jJqTkkuhLQJ6M5-AZ_h618N6Sdi/view), [pdf](https://drive.google.com/file/d/13K7GWSp4Xu4_No1fNtxfa7vSKrAwacGC/view) |
| #15 Defense Slides v1.2 | `15. C1SE25_DefenseSlides_BloodyRoar_ver1.2.pptx` / `.pdf` | [pptx](https://drive.google.com/file/d/1hilTvCdUt8CnrwkWULlM63PWt5kuFPYS/view), [pdf](https://drive.google.com/file/d/1mSkwo4xxMAXvTiGcJXgDXAZZNszOxcE6/view) |
| US-103 Client Flow Test Report v1.0 | `C1SE25_ClientFlowTestReport_US-103_BloodyRoar_ver1.0.docx` / `.pdf` | [docx](https://drive.google.com/file/d/1JFYTK7sttuSqBqgXkZCYFriTvvTUBKCa/view) |
| Retest of Tram's QA cases (Sprint 1-3) on e381f27: 33 Pass, 1 Not Run (WE-004, US-85) | `testcase-retest/` | [folder](https://drive.google.com/drive/folders/1p1u8vhF_a4zsMPDSF8jZaItlFoDg9u-M) |
| Retest of Sprint 4 QA cases on main 392cbbd (17 Dec): 23 Pass, 6 Fail (gas BUG-011, RPC fallback BUG-012, docs BUG-013/014), 10 Not Run (testnet, Slither, UI widths) | `testcase-retest/testCase_Sprint-4_Tram-retest.xlsx`, `testcase-retest/evidence/sprint4-392cbbd/` | - |

The filled 360 evaluation is kept on Drive only, not in this repository.

To rerun the retest, from the repository root with Postgres on a `_test` database: `TEST_DATABASE_URL=... bun run docs/submit-document/tram/testcase-retest/evidence/run-tram-retest.ts`. It starts the harness (Hardhat, worker, web on 4012, AI mock on 4019) and runs `tram-retest.test.ts` from the same folder.
