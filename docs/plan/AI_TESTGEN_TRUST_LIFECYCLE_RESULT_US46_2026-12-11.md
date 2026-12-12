# US-46: oracle trust, repair diagnostics, and a UCYield lifecycle profile

Implementation date: 2026-12-11. This extends the existing pipeline; it does not establish support for arbitrary repositories or prove AI oracle correctness.

## Baseline and ownership

The checkout was `fix/US-46-testgen-flow-fixes` at `ba2a9f858e1b59e7adfc8aa44d39080c9208879d`. Extensive staged, unstaged, and untracked work already existed. Baseline status, both Git diffs, and before-images/hash manifest are in `/tmp/capstone-testgen-baseline-20261211/`. The final session manifest in `artifacts/testgen-us46-20261211/` identifies this session's changes independently of the diff against HEAD. Existing staged work remains unchanged. No commit, push, contract change, deployment, funding, or blockchain transaction was performed. A fresh isolated local test database was created for the final checks after a concurrent schema/client change; migrations were applied only to that new database, without resetting the original shared test database.

## Current combined-workspace limitation

Another session began a source-security change during final verification. Its new Prisma fields initially caused `securityStatus`/P2022 on the original test DB. Its migration also resets existing source-snapshot status/context, so this session did **not** apply it there. Instead it created `bloody_testgen_1211_141b819e_test` on the same verified local PostgreSQL server and applied migrations to that fresh database only.

The concurrent runner now rejects the unchanged test fixture with `Source security guard does not permit execution`, before reaching testgen. The final repair-request regression was therefore reproduced and verified in `/tmp/capstone-testgen-checkpoint-umvelmg3`, an isolated copy of this task's last green runner plus its focused changes, using the new test DB. All **11 protocol tests pass there**, including HTTP/request interruption, with unchanged assertions. The current workspace guard was preserved and was not bypassed. Current root typecheck passes, but integrated DB/Docker execution with the new guard is blocked. Earlier build, full suites and live runs below predate that concurrent feature; they are checkpoint evidence, not a claim that the final combined workspace is fully green. The manifest separates this session's expected file hashes from later concurrent workspace edits.

## Changes and before/after examples

- **Repair omission:** previously, invalid `SC-1.expected:30` disappeared when the repair returned only valid SC-2. Rejections now retain candidate ID, original target when parseable, and reason in a separate bounded ledger. A repair must repair that identity and target. Position is only diagnostic text. Valid sibling metadata wins over rewritten repair metadata. Interrupted output and failed repair requests preserve siblings and record bounded provider/budget diagnostics. A full 20-item prose gap list cannot hide the 60-item rejection ledger. Obligation/fault/candidate limits and the single repair attempt remain enforced.
- **Oracle authority:** a constant formula returning `1` can match a seed but be wrong on a new input. Seed agreement now leaves such AI inferences pending confirmation. Exact example/client expectations carry `confirmed_input` provenance. An independently specified executable contract can carry `reviewed_rule` provenance: the owner-confirmed brief must contain an exact line `Reviewed oracle src/search.ts#firstIndex: indexOf($1, $2)`. This binds the existing expression evaluator to a file/export and the current brief/source/plan versions. It is an explicit client contract, not automatic interpretation or proof of prose. Constants, computed output and seed agreement checks still apply. No new general expression language was added.
- **Evidence and approval:** old plan evidence with inferred or absent oracle provenance cannot be approved, reused as a verified candidate during regeneration, or laundered through budget re-verification. A regression demonstrated that pre-upgrade stable evidence previously kept being reused even though approval rejected it; regeneration now uses the shared approval-eligibility gate. Re-verification preserves the candidate, plan hash and reviewed oracle metadata. Existing approved plan checks lacking provenance need owner review: unapprove them, regenerate from confirmed expectations or an explicit executable contract, then approve the replacement. They are not silently grandfathered into funding eligibility. Type-changing expectations still need the exact actual/expected return-contract confirmation; UCYield's string-to-null notice reset exercises this gate. No tolerances were invented; existing exact money/typed literal checks remain in force.
- **Conclusions:** dependency timeouts are now classified as setup timeouts. Import, collection, runtime and infrastructure errors remain distinct from assertion witnesses. Passing guards are not bug fixes, intended coverage remains pending behavior review, and behavior reproduction is not root-cause proof. Fault tests exercise timeout, flaky output, stale probes, source changes and exhausted budget.
- **Boundary audit:** optional structured metadata retains source quote, threshold, units, domain, comparison, chosen values, representation, expected behavior, oracle basis, wrong behavior and clock profile. Unbound units, contradictory explicit comparison prose and unsupported clocks are held. Missing audit metadata is visible as an unreviewed boundary gap. It does not become measured coverage simply because a case is selected. Existing partition deduplication and original-criterion ledger remain intact.
- **UCYield:** `ucyield-internal-v1` uses the actual hook, React renderer and QueryClient, a deterministic clock, and reviewed offline API/auth/provider seams. It observes 59,999ms, exactly 60,000ms, the subsequent automatic poll and done response, verification failure/retry, unmount cleanup, and the exact zero anchor-start count. The scenario accepts only its fixed body, target/import and required helper paths. It does not grant arbitrary generated code access to renderer mocks, filesystem, network, process or environment APIs. Tested snapshot dependencies include React/react-test-renderer 19.2.0, Query 5.90.12 and Vitest 2.1.9.
- **Context and budgets:** the worker retrieves at most two additional direct dependencies, records excerpt paths and bounded omissions, and keeps existing context/completion limits. New measurements reserve 150 seconds for measurement plus 120 seconds for verification. Containers are limited to two per worker process; existing CPU/memory/network isolation remains. Dependency installation, extraction, collection/test execution, cache state and total timings are recorded; independent verification rounds retain their own timings/nonces. Reporter durations and whole-sandbox wall time have different scopes and should not be added into a cost forecast.
- **Evaluator:** `evaluate-testgen.ts` accepts evaluation-only gold bound to source hash and exact target. It records oracle correctness separately from final test acceptance/discrimination and retains every input case, including no-probe cases. Runtime exceptions remain separate from assertion-based discrimination. Replay scripts use the existing source job, GraphQL API, worker, sandbox and evaluator.

## Verification

All app tests used CLI tools. The initial suites/live runs explicitly set `TEST_DATABASE_URL`, `DATABASE_URL`, and `DIRECT_URL` to the user-supplied local `localhost:5433/bloody_cov_plan_test`; the database name was verified before use. Final isolated protocol checks set the same three variables to the newly created local test database named above. Fixtures delete only their own records. `bun --no-env-file` was used for deterministic tests, and configured provider access was loaded normally for live runs without printing credentials. No dependencies were added.

| Command / scope | Observed result |
| --- | --- |
| Initial omission + adversarial formula regressions | Both failed before the fixes; logs retained in validation artifacts |
| `bun --no-env-file test apps/worker/test/testgen-{plan,large-source,evidence,evaluation,scenario}.test.ts apps/worker/test/bug-probe.test.ts` | 55 passed, 9 Docker opt-ins skipped; separate Docker invocation below |
| Explicit test DB + `DOCKER_TESTS=1 bun --no-env-file test apps/worker/test/testgen-protocol.db.test.ts` | 10 passed in the last integrated checkpoint; 11 passed in the final isolated checkpoint, including failed repair requests. Current integrated execution is blocked by the concurrent guard. |
| Explicit test DB + `DOCKER_TESTS=1 bun --no-env-file test apps/worker/test/testgen-coverage.db.test.ts` | 9 passed; exact fees, correct/wrong sources, cancellation, conflicts, stale brief, type confirmation and regeneration of legacy oracle evidence |
| Explicit test DB + `DOCKER_TESTS=1 bun --no-env-file test apps/worker/test/testgen-coverage-faults.db.test.ts apps/worker/test/testgen-capacity.db.test.ts` | 8 passed; 5/20/50 case capacities all DONE. 50 cases used 61 sandbox invocations in 119 seconds of worker execution. This is capacity, not planner quality. |
| `DOCKER_TESTS=1 bun --no-env-file test apps/worker/test/testgen-scenario.test.ts apps/worker/test/testgen-evaluation.test.ts` | 26 passed; real JS/Python scenarios, final assertions, missing artifacts, alternative valid implementation, dtype and recovery controls |
| `DOCKER_TESTS=1 bun --no-env-file test apps/worker/test/testgen-lifecycle.test.ts` | 2 passed; correct hook passes, baseline and existing wrong hook fail by assertion |
| From `apps/web`: `bun --no-env-file x --no-install vitest run src/test/{model-router,testgen-context,analyze-bug.db,coverage-plan.db}.test.ts src/test/coverage-plan.test.tsx --maxWorkers=1 --minWorkers=1` with explicit DB variables | 72 passed in 5 files |
| Root `bun --no-env-file run typecheck` | Passed before and after the concurrent security changes |
| Root `bun --no-env-file run lint` | Passed, no warnings |
| `NEXT_BUILD_CPUS=1 bun --no-env-file run build` in isolated copy | Passed. Copy excludes environment files and uses installed dependencies. An earlier root invocation was stopped before page-data generation; its partial compilation is not the build evidence. |
| `git diff --check`, staged-baseline comparison, session diff review | Passed; final manifest records hashes |

Full unrelated web/worker/contract/E2E suites were not run. No GUI browser was used. Logs record actual invocations rather than summing repeated checks into one test count.

## Versioned deterministic benchmark

`tests/e2e/testgen-benchmark.mjs` constructs evaluation variants from existing prepared source snapshots and invokes the existing evaluator. Generation inputs and evaluation-only gold are separate artifacts. The targets are reviewer-authored controls, not fresh model generations; oracle agreement on these controls is not an AI oracle-quality rate.

Two source families, six fault variants, six input cases/probes, eighteen final variant executions:

| Case | Baseline | Correct | Wrong | Assertion discrimination |
| --- | --- | --- | --- | --- |
| UCYield existing stopped flow | assertion failure | pass | assertion failure | yes |
| UCYield threshold 60,001ms | assertion failure | pass | assertion failure | yes |
| UCYield missing notice reset | assertion failure | pass | assertion failure | yes |
| UCYield duplicate anchor start | assertion failure | pass | assertion failure | yes |
| SymPy existing wrong patch | assertion failure | pass | runtime error / TypeError | **no** |
| SymPy float/rounding loss | assertion failure | pass | assertion failure | yes |

Correct-patch acceptance: 6/6. Assertion-based discrimination: 5/6. The existing SymPy TypeError is explicitly not a discrimination control. No separate reviewed alternative-valid patch was available for these two real source families; the evaluator's existing alternative-valid unit/Docker control passed. Source hashes, test hashes, exact gold, per-case outcomes and measured stage data are in the benchmark artifacts. Monetary cost is unknown, not estimated from these runs.

## Fresh live evaluation

`tests/e2e/testgen-live.mjs` uses isolated local test records and real configured model calls. Expected values come from the user's explicit contracts and a narrow reviewed target allowlist, never from baseline or patches. Generation uses the confirmed-call path (`coverage:false`); these live runs do **not** establish live coverage-planner quality. Each successful run performs an independent baseline rerun and the actual local approval mutation. It sends no transactions.

Round 1 is retained as diagnostic evidence: both SymPy paths ingested and measured False, but the harness did not yet recognize their exact targets for confirmation; UCYield correctly required an exact nullable return-contract confirmation; the synthetic context read was blocked by the evaluation script's missing snapshot-directory setting. These were corrected in the replay script without changing expected values.

Round 2 completed all four input cases:

| Source | Indexed files | ZIP bytes | Snapshot preparation | Sampled RSS after preparation | End-to-end | Published / approved |
| --- | ---: | ---: | ---: | ---: | --- | ---: |
| SymPy original enclosing-directory ZIP | 2,096 | 9,360,499 | 29.71s | 169.53 MiB | DONE | 1 / 1 |
| SymPy GitHub tag `sympy-1.15.0rc1` | 2,096 | n/a | 43.44s | 213.47 MiB | DONE | 1 / 1 |
| UCYield ZIP lifecycle | 659 | 822,363 | 4.71s | 151.50 MiB | DONE | 1 / 1 |
| Reproducible 5,001-file synthetic source | 5,001 | 657,110 | 7.15s | 182.73 MiB | DONE | 1 / 1 |

The GitHub source resolved to `ca350db4db3dc2a6216fcef52d9e6c83f7d54504`. The synthetic source has 4,999 tiny modules, a manifest and a late entrypoint in a large file; it measures bounded ingestion/context/execution, not a complex 5,001-module application. RSS samples are not peak memory. DeepSeek `deepseek-flash` was recorded in provider audit rows. Token usage and latency are recorded; invoice cost remains unknown.

A whole-JSON masking operation in the Round 2 evaluation script mistakenly treated an encoded newline before `@pytest.mark.parametrize` as email text. The artifact restores only those decorators, with **every restored test code SHA-256 matching the worker's already-recorded evidence hash**. Its repair note records the original artifact hash. The script now masks string values before JSON serialization. This was an artifact serialization issue, not an oracle or test-code repair.

Round 3 repeated fresh generation on all four inputs: SymPy ZIP, UCYield and the synthetic source each completed and approved one test. SymPy GitHub measured False but used a separate `subbed` variable, outside the script's exact reviewed target allowlist, so that run remained `oracle_review_required` with zero published tests. Manual inspection confirmed the same supplied anchor expression; `live-reviewed-replay.json` replays that unchanged stored model scenario against the same Git revision through measurement, confirmation, generation, independent rerun and approval (one test). That reviewed replay is **not** another fresh model generation and does not replace the pending historical result.

The two correctly configured fresh repetitions therefore contain eight complete input records: seven completed approvals and one review hold. This is a descriptive outcome count, not a model-reliability estimate. Round 1 is a separate diagnostic run with harness configuration/binding issues, and the reviewed replay has its own denominator of one. Stage data in Round 3 distinguish analysis, measurement, generation/rerun and the two verification rounds. All 18 final benchmark variant runs were cold; live verification rounds recorded warm-cache behavior. Monetary costs remain unknown.

Final artifacts: `benchmark-final.json`, `benchmark-final-gold.json`, `benchmark-final-inputs.json`, `live-round1.json`, `live-round2.json`, `live-round3.json`, `live-reviewed-replay.json`, `session-manifest.json`, `session-changes.patch`, and `validation/`, all under `artifacts/testgen-us46-20261211/`. Earlier `benchmark*.json` outputs are retained as intermediate results. The sample is small; no statistical reliability claim is justified.

## Replay and limits

From the repository root:

```sh
bun --no-env-file tests/e2e/testgen-benchmark.mjs /tmp/testgen-benchmark-new.json
# With explicitly configured local _test DB variables and configured model access:
bun --env-file=.env tests/e2e/testgen-live.mjs /tmp/testgen-live-new.json
```

The benchmark requires `.data/snapshots/eval/{28-ucyield-verification-timeout,33-sympy-regression}{,-correct,-wrong}.tar.gz`. The live ZIP replay requires `/tmp/capstone-qa-sympy-1.15.0rc1.zip` and `sample/client/28-ucyield-verification-timeout/source.zip`; GitHub ingestion requires public network access. These source archives are existing local fixtures, not newly committed source distributions. Recreate source fixtures using the existing sample preparation workflow when absent. New output paths are required. Live replay refuses a database containing queued/running source, probe or generation jobs.

General React lifecycle profiles, live HTTP/provider sessions, browser storage and database-concurrency profiles remain unsupported. Boundary metadata validation is conservative and does not solve arbitrary prose contradictions, prove domains or derive floating precision. A missing boundary audit remains visible even when an exact expectation is confirmed. Failure/retry guard expectations are a reviewed fixture contract, separate from the three original UCYield bug criteria. Client-specified executable contracts still depend on correct human review. Generic scenario validation does not prove arbitrary projections observe the relevant behavior; the Python live evaluation uses a reviewed exact-target allowlist. This session did not restart existing long-running app/worker processes; the scripts imported current code in fresh processes. Resource limits are per worker process, not a distributed scheduler across worker instances. Timings are measured evidence, not SLA/cost predictions. No result claims arbitrary-repository support, guaranteed oracle correctness, exhaustive bug detection, or proven root cause.
