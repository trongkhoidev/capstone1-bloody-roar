# US-180 review follow-up

Status: Approved. This supplements the [original US-180 spec](US-180_SPEC_2026-12-12.md).

The client explicitly confirms the approved criteria before releasing funds and can inspect the submitted patch behind an advisory AI finding. Both changes are in the existing review UI and use the current data and permissions.

## DR-009 · Release checklist

- In the release dialog, load all and only approved `TestCase` records, including manual cases. Render one checkbox per case keyed by its ID with its Given, When and Then. Start every checkbox unchecked and require the client to check them all. AI results never set checklist state.
- Clear checks when the dialog reopens or the selected delivery changes. Keep confirmation disabled while criteria load or if the request fails. On failure, show a retry action. A successful empty response shows a legacy notice and permits release under the existing conditions.
- Retain the stale-delivery guard and verify the existing payout amounts exactly in the release flow.

## US-181 · Inline patch evidence

- When the client opens a file-and-line evidence item, fetch the submitted patch on demand through the current authorized `patchUrl`. Show the matching new-file line in context inline and highlight that exact line. Use the patch's new-side paths and line positions and render its contents as escaped text.
- If the patch or target is absent, the reference does not match, or fetching fails, explain that the evidence could not be located or loaded. Keep the existing authorized patch download available whenever a `patchUrl` is present.
- The evidence remains advisory. Use the existing authorization and download route.

## Implementation and verification

The two local tickets are independent. Implementation starts after spec approval and is limited to the review UI and its tests. The existing API, permissions, schema, contract and money flow serve both tickets.

For each ticket, apply `tdd` and `claude-design-system`, run its acceptance tests from the CLI, verify the review surface in an isolated Chrome DevTools MCP QA session, and apply `code-review`. Run root typecheck and lint and exercise the affected client-review journey in local E2E on chain `31337`. Open the follow-up PR against PR #94's branch, `fix/US-46-testgen-flow-fixes`, after verification.
