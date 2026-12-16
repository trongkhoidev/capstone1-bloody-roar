# US-37 review fixes

Follow-up to PR #75 (US-37, role panels, chat context bar and plain-English errors), merged into `main` as `07984a7` with six known issues from the code review of 2026-12-14. Branch: `fix/US-37-review-fixes`. Line numbers refer to `07984a7`.

Write the failing test first for each item (AGENTS.md), in `apps/web/src/test/error-messages.test.ts`, `chat-room-context.test.tsx` or `issue-role-panels.test.tsx`.

## 1. `ISSUE_NOT_OPEN` gives the wrong reason

- Where: `apps/web/src/lib/error-messages.ts:14`.
- Problem: every `ISSUE_NOT_OPEN` shows "Another developer was just selected for this bounty." The server also raises this code when the bounty is cancelled or closed (`application.module.ts`, "no longer accepts applications" and "no longer open for applicants").
- Failure: the client cancels an open bounty, a developer applies, and the UI says another developer was selected.
- Fix: use a neutral sentence ("This bounty is no longer open.") or keep the server message for this code.

## 2. `APPLICATION_NOT_WITHDRAWABLE` blames funding

- Where: `error-messages.ts:13`.
- Problem: always "The client is funding this application, so it can't be withdrawn now." The server raises the same code for an application that was already rejected, accepted or just processed.
- Failure: the client rejects the application, and the developer clicks Withdraw on a stale page. The UI says the client is funding it.
- Fix: a general sentence, or drop the code from the map so the server message shows.

## 3. `INVALID_ATTACHMENT` says "Finish uploading"

- Where: `error-messages.ts:54`.
- Problem: the server raises this code for more than 10 evidence files or duplicate IDs (`evidence.module.ts`), a file already attached elsewhere (`issue.module.ts`) and a conflicting source batch (`issue-source.module.ts`).
- Failure: attaching 11 dispute evidence files tells the user to finish uploading.
- Fix: remove the code from the map or use a neutral sentence.

## 4. `FORBIDDEN` and `NOT_FOUND` hide the server reason

- Where: `error-messages.ts:5-6`.
- Problem: mapped codes replace `reason.message` unconditionally, so specific reasons such as "Only the client can release" are lost.
- Fix: keep the server message for broad codes and map only codes whose server text is not user-friendly.

## 5. Chat bar shows "Review ends" after the bounty is resolved

- Where: `apps/web/src/components/chat/chat-context-bar.tsx:25`.
- Problem: `showReview` checks only `delivered && reviewDeadline`. Escrow data keeps both after the bounty becomes COMPLETED, DISPUTED or CANCELLED.
- Failure: after release, the chat header still says "Review ends <date>".
- Fix: add `status === "IN_PROGRESS"` to `showReview`.

## 6. Read-only banner text no longer matches QA case WRC-004

- Where: `apps/web/src/lib/chat-access.ts:49-50`.
- Problem: COMPLETED and CANCELLED rooms now say "… The room is kept as a read-only record." QA case WRC-004 and the probes look for `/Read-only now/`. Other references: `docs/claude-design/17_Bounty_completed.html`, `apps/web/ui-e2e/e43-chat-context.test.ts`, `docs/test-progress/US-37.md`.
- Fix: keep "Read-only now" in both sentences, or agree on the new text with QA and update the case and probes.

## Done when

- Each item has a test that failed before the fix.
- `bun run typecheck`, `bun run lint` and `bun run --cwd apps/web test` pass.
- WRC-004 is rerun and its status is recorded in `docs/test-progress/US-37.md`.
