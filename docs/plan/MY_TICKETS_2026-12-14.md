# My open tickets: plan (2026-12-14)

Source: Jira `project = US AND assignee = currentUser() AND statusCategory != Done`.
Baseline: `main` at `32b22df` (after testgen PRs #94 US-46 and #101 US-180).

| Ticket | Jira status | Real state | Action |
| --- | --- | --- | --- |
| US-195 CI worker sharding | To Do | Not started; worker job now 67 min on `main` | Build (below) |
| US-171 settlement closes dispute | To Do | Done: PR #96 merged, fix in `apps/worker/src/effects/resolved.ts:45`, test in `effects-resolved.test.ts:129` | Move to Done |
| US-53 chat files (umbrella) | To Do | MVP children done (US-89, 94, 95, 96, 97); US-98 QA In Review (Hân); US-90..93 are `[Enhance]`, owned by trongkhoidev | Close after US-98, or split the enhance children out |
| US-102 Base Sepolia deploy | To Do | Deferred by the 15/11 decision; label `post-release` | Do not start; needs explicit go-ahead (contract deploy, `ESCROW_ADDRESS`) |

## Impact of the testgen PRs

- #101 added Docker-backed tests (`lint-patch.test.ts`, the acceptance report path) and a fourth image, `bloodyroar-lint-runner:1`. Shard timing from the US-195 description is stale; the timings cache will replace it after the first run.
- Every shard must build all four images and refresh ClamAV signatures, because any shard may receive a Docker test file.
- `main` CI is green after the merge, so US-169, US-170 and US-171 still hold.

## US-195 plan

Brief (from the ticket, confirm):
1. What + why: cut the `worker` check from ~67 min to ~20 min with 4 shards.
2. Quality bar: each test file runs exactly once across shards; job names in required checks still match.
3. Tools: Bun docs via context7 (`--shard`, `--timings`, `--update-timings`, cache restore/save pattern); no new dependencies.
4. Stop and ask: if Bun 1.4.0 lacks `--shard`, before bumping `bun-version` for every job; if a branch protection rule requires the `worker` check by name.
5. The check: a PR run where the 4 shards finish in about 20 min and the union of files across shard logs equals `ls apps/worker/test/*.test.ts`.
6. Where: `.github/workflows/ci.yml` only; branch `feat/US-195-worker-ci-shards` from `origin/main`; one PR.
7. Goal: the worker check finishes in about 20 minutes, without losing or repeating any test file.

Not complex (one file, CI only, no money/contract/schema/auth), so no grilling and no spec.

Tasks:
1. Check Bun 1.4.0 supports `bun test --shard`/`--timings`; else bump `bun-version` in all jobs to 1.4.4 (local version).
2. Turn `worker` into `strategy.matrix.shard: [1, 2, 3, 4]`, `fail-fast: false`. Each shard keeps its own Postgres service, migrate, image build, ClamAV refresh and Hardhat.
3. Replace the test step with `bun --env-file=../../.env test --shard=$i/4 --update-timings --timings=.bun-test-timings/next/$i.json` plus the restored timings files, run from `apps/worker`. No `--parallel` (files share one `_test` DB).
4. Restore timings with `actions/cache/restore@v4`; upload per-shard timings; add a `worker-timings` job that merges artifacts and saves the cache.
5. Keep the required-check name working: add a `worker` aggregate job (`needs: worker-shard`, `if: always()`, fails unless all shards succeeded), and rename the matrix job to `worker-shard`.
6. Verify on the PR: shard durations, and the file union check from item 5 of the Brief.

Skills: `find-docs`/context7 (Bun), `code-review` in a fresh Sonnet subagent for the diff. `tdd` does not apply to a workflow file; the PR run is the test.

QA test cases: none expected for a CI task; check the Sprint sheet for a CI/ops case before closing.
