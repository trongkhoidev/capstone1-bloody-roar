# US-97 Plan: Report a chat file (C-8)

Spec: `docs/US-97_SPEC_2026-12-05.md`.
Jira: US-97 (C-8), parent US-53. Depends on US-95 (C-6, merged in #67).
Branch: `feat/US-97-chat-file-report`, worktree `../br-US-97`, based on `origin/main`.

## Current state on `main`

There is no `Report` model. `Attachment` has `messageId`, `conversationId`, `purpose` and `uploaderId`. `accessibleConversation` in `apps/web/src/lib/conversations.ts` already enforces room read access and throws `FORBIDDEN`. The chat room query already selects `attachments { id ... }`, but `chat-room.tsx` drops the `id` when it maps a message. `admin.module.ts` lists entities with `requireAdmin` and cursor paging, and `admin-view.tsx` renders one `glass` section per list.

## Tasks

### T1. Schema and migration

Add the enums, the model and the back-relations, then run `bun run db:generate` and create the migration against the local `_test` database.

### T2. Tests first, in `apps/web/src/test/chat-file-report.db.test.ts`

Real database, with fixtures following `chat-file-message.db.test.ts`. The tests go through the GraphQL schema, not Prisma directly.

- A room member reports a chat file, and the report appears in `adminReports` for an admin with the right reason, reporter and file name.
- A user outside the room gets `FORBIDDEN`.
- A second report of the same file by the same user gets `CONFLICT`.
- Reporting your own upload gets `INVALID_STATE`.
- A `PENDING` file, or a file in a soft-deleted message, gets `NOT_FOUND`.
- A non-admin calling `adminReports` is rejected.

No test for the rate limit: `rateLimit` is in-memory and already used by `editMessage`.

### T3. Implement `reportAttachment` and `adminReports`

The smallest diff that makes T2 pass.

### T4. UI

The report button in `chat-room.tsx` (keep the attachment `id` in the mapped message) and the admin section in `admin-view.tsx`, following `.agents/rules/claude-design-rules.md`. No browser testing; typecheck and lint cover it.

## Stop and ask

- Admins need to download reported files, which would change `canReadConversation`.
- The work needs a column change on `Attachment` or `Message`, beyond back-relation list fields.
- The `chat-room.tsx` change conflicts with an open US-94 branch.
- An existing chat or admin test starts failing for a reason not obviously caused by this change.

## Done when

- `bun run test` passes in `apps/web`, with `TEST_DATABASE_URL` pointing to `bloody_roar_test`.
- `bun run typecheck` and `bun run lint` pass from the repo root.
- Committed and pushed, with a PR to `main` opened only when you ask.

## Skills per task

- T1: `supabase-postgres-best-practices` (unique key and index).
- T2 and T3: `tdd`, `security-review`.
- T4: claude-design rules.
- PR: `pr`.
