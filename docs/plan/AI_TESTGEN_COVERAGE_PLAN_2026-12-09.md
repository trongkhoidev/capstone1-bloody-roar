# AI testgen: risk-based coverage plan (2026-12-09)

Branch `fix/US-46-testgen-flow-fixes`. BUG_FIX flow only. Nothing is committed or deployed.

## What changed

1. The planner makes a `CoveragePlan` (`packages/shared/src/testgen/plan.ts`): behaviour summary, impact level with a separate confidence, obligations, and candidates. Each candidate has a target call, a partition, a hypothesis (the wrong behaviour it catches), a technique and an expected-value source.
2. `reviewPlan` is code, not a model. It decides each candidate: `eligible`, `needs_confirmation`, `needs_info`, `rejected`, `duplicate`, `conflict`, `deferred`, `unsupported`. Model severity only sets the size range, never an approval.
3. The worker (`apps/worker/src/jobs/testgen.ts`) runs eligible candidates in batches of 10: probe, `generateCallTest`, verify, publish. The batch is published before the next one starts, so a crash or cancel keeps finished batches.
4. The web app shows the plan, counts, uncovered obligations, open questions and a per-test detail block. `confirmPlanExpected` stores a client value.

## Oracle rules

- Expected comes from a confirmed example, a quoted rule with a derivation the system evaluates itself (`oracle.ts`, no `eval`), or a client confirmation.
- A derivation is trusted only if it also reproduces every confirmed example of the same function (at least one must exist). A formula that disagrees (`DERIVATION_CONTRADICTS_SEED`) or has no example to check against (`DERIVATION_NO_ANCHOR`) goes to `needs_confirmation`, even when it equals the value the model proposed. The language has `eq lt lte gt gte if(...)` so one formula can cover a function with branches.
- Probe output is only `actual`. A candidate without a basis is `needs_info`.
- Two sources that disagree about the same input are a `conflict`.
- Duplicate key: obligation, partition, fault id (the plan lists each distinct wrong behaviour once as `F-n`; falls back to the hypothesis text when a candidate has no fault), observable. Rewording the hypothesis does not defeat it, and two cases with the same expected value but different faults are both kept. Exact-input duplicates and conflicts are checked against seeds and other candidates.
- Property, metamorphic and differential techniques are `unsupported` and reported as a gap.

## Size

low 5-8, medium 8-15, high 15-30, critical 20-50, hard cap 50. The selection takes one case per obligation first (a bug case before a guard), then fills. It never pads. A shortfall carries reasons.

## Safety

- Delete scope: a batch only replaces AI drafts whose `criterionRef` is in the batch or whose evidence is stale. Manual and approved tests are never touched.
- Reverify of a derived case reruns only that case.
- Sandbox cap = used + probes + 2 x batches.
- Planner failure is not fatal: seeds still run and the run records `PLAN_FAILED`.
- Candidates whose target or expected value contains a secret are rejected.

## Plan identity

- `confirmPlanExpected` takes `planId`. A tab that shows an older plan gets `CONFLICT` and the new plan is untouched.
- The report counts a derived case only if its `validation.planId` is the current plan. Run progress entries for derived cases carry the plan id.
- After a run finishes without error, unapproved derived drafts of the same plan that fell out of the selection are deleted. Manual and approved tests stay.

## Data

- `TestPlan` (one per issue) and `TestGenRun.coverage`. Migrations `20261209010000_test_plans`, `20261209020000_test_gen_run_coverage`. Applied only to a local `_test` database.
- Legacy cases stay readable. The `plan-v1` template version is new.

## Known limits

- The planner cannot repair a bad derived target. The candidate is dropped with the probe error code.
- Derivations use IEEE doubles and JSON-parsable arguments.
- Caller detection depends on the snapshot skeleton.
- The daily probe cap is not enforced on probes created by the worker. The per-run sandbox cap and the 5 runs per day bound it.
- No real-model smoke run was done.

## Measured (local Docker sandbox, fake planner, real runner)

Runner capacity only, not planner quality. 1 planner call per run. Token counts come from the fake planner response, so they are not real model usage.

| Total cases | Sandbox runs | Seconds | Result |
|---|---|---|---|
| 5 | 8 | 16 | 5 verified |
| 20 | 25 | 43 | 20 verified |
| 50 | 61 | 100 | 50 verified, 50 distinct criterion refs |

Sandbox runs = 2 for the seed + one probe per derived case + 2 per batch (verify and confirmation). 50 cases need 5 batches.

Acceptance fixtures (real Docker runs): the sorted-array suite and the fee suite each ran against deliberate wrong versions. The fee money case with an unspecified scenario stays `needs_info` while the baseline is stable. Fault tests passed: flaky case dropped on the confirmation run, probe timeout, stale probe, snapshot changed mid-run, budget exhausted before confirmation then reverify of one case, cancel between batches, two racing runs, planner schema failure, changed brief.

## Not measured

- No real model was called, so planner quality (how many obligations a real model finds) is unmeasured.
- Web `vitest` with `.env` loaded fails 6 provider-routing tests because real keys leak in. They pass without `--env-file`. Not caused by this change.
