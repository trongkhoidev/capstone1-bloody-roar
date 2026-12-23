# Source Security Guard

Source uploads stay private until a background worker finishes checks. Security scanning runs even when the test runner is disabled; automatic dependency preparation still requires `TEST_RUNNER_ENABLED`. ZIP, RAR, 7Z, TAR, TAR.GZ and up to 20 individual UTF-8 source/config/text files use the same extractor and guard as pinned GitHub snapshots. Raw SOURCE attachment downloads are disabled; participants download only the released internal TAR.GZ snapshot.

## Decisions

Processing status (`PENDING`, `PROCESSING`, `READY`, `FAILED`) is separate from `securityStatus`:

- `PENDING`: waiting/checking; source is unavailable for execution/download.
- `PASSED`: these checks detected no risks. This is not a guarantee of safety.
- `WARNING`: sensitive files, possible credentials or specific suspicious script behavior. Owner must review and acknowledge the report version. Recipients can read credentials in the runtime source; revoke/rotate real credentials. Acknowledgement never authorizes sending secrets to AI.
- `BLOCKED`: confident antivirus signature or unsafe archive structure. Replace the source; no override.
- `INCOMPLETE`: scanner unavailable/timeout, malformed output, stale/missing signatures, encrypted/corrupt/unreadable or nested content, scanner heuristics/limits. Keep the draft; provide inspectable content or retry (at most two explicit retries).

Warnings are bound to owner, content hash and report version. Acknowledgement requeues the sealed archive, checks its checksum and reevaluates current rules/signatures. Changed reports require new acknowledgement. Changing source clears acknowledgement and cancels previous generated checks. Processing tokens prevent replaced jobs from publishing.

Suspicious scripts can be acknowledged for sharing, but their framework/install command remain unset, so automatic dependency preparation and tests stay disabled. Runner/dependency entry points also run the guard and reject these scripts. Shell file extensions, `eval`, `curl`, `rm` or `postinstall` alone do not establish malware.

Credential-name rules distinguish values such as `webhookToken` from ordinary identifiers such as `tokenizer`, `token_type`, `password_label` and `password_min_length`. Explicit unquoted credential values in environment/YAML/INI/properties/TOML configuration are checked even below Gitleaks' entropy threshold. Known whole-value placeholders and environment/template references are excluded; an otherwise opaque credential containing the word `example` is not a placeholder. URLs embedding a password are checked too.

Registry configuration (`.npmrc`, `.pypirc`, `pip.conf`, `pip.ini`) warns for possible authentication values or credential-bearing URLs, rather than its filename alone. Public PEM blocks and public-key filenames do not trigger the private-file filename rule; all content still passes the credential and antivirus checks. `.env` remains a sensitive-file warning, while unrelated `.environment.ts` and `.envoy.yaml` names do not. AI filtering remains independently conservative and may omit harmless configuration/public-key files.

Script heuristics ignore Markdown/reStructuredText/AsciiDoc examples and comment-only `#`/`//` lines. This exception does not suppress credential or antivirus detection in those files. Download-and-execute commands, encoded execution and credential-file upload patterns remain warnings, including shell process substitution and curl form/upload options. Script checks are static patterns, not a parser or proof of program behavior.

Runtime files are retained, including acknowledged credentials. AI context, file inventory, symbols, focused reads and Repomix skeletons exclude detected secret-bearing files. Runner output/messages/measurements are withheld for sensitive sources; other output passes the existing masker. Findings contain locations/rules and redacted evidence, never captured secret values. Only the owner can read detailed reports. Keys are never verified by calling their providers.

## Runtime

Build from the repository root (no Bun dependency installation needed):

```sh
docker build -t bloodyroar-source-guard:1 -f apps/worker/guard/Dockerfile .
```

The Dockerfile-specific ignore file limits the build context to guard tooling. The image contains Gitleaks v8.30.0, Debian ClamAV, Python and libarchive. Set `SOURCE_GUARD_IMAGE` to the tested image tag/digest and `SOURCE_GUARD_SIGNATURES` to an absolute directory containing signatures. Default local paths are `bloodyroar-source-guard:1` and repository `.data/clamav`. These settings apply to the worker. Object-storage buckets must remain private. Docker daemon must be available; absence fails closed.

Update signatures outside source scanning, into a staging directory:

```sh
mkdir -p .data/clamav-staging
docker run --rm --user=0 --network=bridge --entrypoint=sh \
  -v "$PWD/.data/clamav-staging:/var/lib/clamav" bloodyroar-source-guard:1 \
  -c 'printf "DatabaseDirectory /var/lib/clamav\nDatabaseOwner root\nDatabaseMirror database.clamav.net\n" > /tmp/freshclam.conf; freshclam --config-file=/tmp/freshclam.conf --stdout'
```

Verify the updated database, publish an immutable versioned directory, update `SOURCE_GUARD_SIGNATURES`, and restart workers. Do not mutate active signature directories in place. Daily signature metadata older than seven days makes scans incomplete. Engine, signature digest and managed rule/code versions are recorded; refresh the image regularly for engine/security updates. Uploaded `.gitleaks*`, allow comments and ignore files cannot disable the managed Gitleaks configuration.

Scanners run concurrently in one non-root, network-disabled container: read-only root/input, no capabilities, no privilege escalation, 1 GiB RAM, two CPUs, 64 PIDs, 64 MiB temporary disk, 256 MiB per-file OS limit, 60-second outer timeout, 45-second engine timeout and bounded reports/logs. Timed-out containers are forcibly removed. No Docker socket or host secrets enter the container. Scanner output parsing is strict; warnings/skips cannot become a pass.

Extraction uses the same restricted image with a scoped writable output. Limits: 50 MiB total upload per Prepare, 20 loose files, 200 MiB expanded, 50 MiB per extracted file, 20,000 headers, depth 32, 255 bytes per path segment, 60 seconds. All headers are validated before extraction; streamed bytes are counted too. TAR and ZIP symlinks are copied into regular files only when their target is an existing regular file in the same archive. Copied bytes count toward the expanded limits, and executable permission is retained. Absolute, escaping, malformed, missing, chained and directory link targets are rejected. Other links, special files, absolute/traversal paths, Unicode/case collisions and file/directory conflicts are rejected. Multi-volume/encrypted formats that cannot be inspected are incomplete. Nested archives are not recursively expanded and require replacement with inspectable files. Over-expanded source must be reduced, not merely recompressed.

GitHub only follows the existing public root-URL/ref policy. The resolved commit is fetched shallowly in an isolated network-enabled acquisition container: no user checkout/hooks/submodules/LFS execution, 256 MiB repository tmpfs, 50 MiB archive file limit and bounded time/resources. Extraction/scanning then disable networking. Only the selected snapshot is scanned, not history. Submodule/LFS pointers produce incomplete results rather than fetching external content.

Complete reports are cached within an owner-specific directory next to signatures, keyed by content hash, engine/signature versions and managed code/config. At most 100 bounded reports per owner are retained. Incomplete reports are never cached. There is no cross-owner cache lookup/API. Dependency cache contents and downloaded dependencies are not claimed to be antivirus-scanned; cache storage is trusted worker infrastructure. Every runner invocation checks the original snapshot, including cache hits, and still executes only in the existing restricted sandbox.

Rollout requires the new Prisma migration and `bun run db:generate`. Stop old workers before applying schema/startup changes; the migration requeues legacy READY/PROCESSING snapshots for guard checks. This implementation applied the migration only to dedicated localhost `_test` databases. Production migration/deployment requires separate authorization. Snapshot storage retains the repository's existing single-worker/shared-disk limitation.

## Verification and measurement

```sh
bun run typecheck
bun run lint
bun run build
SOURCE_GUARD_TESTS=1 bun test apps/worker/test/source-security.test.ts
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5433/bloody_source_guard_test SOURCE_GUARD_TESTS=1 bun run --cwd apps/web test src/test/source-security.db.test.ts
PLAYWRIGHT_BROWSERS_PATH=/tmp/br-playwright bun run --cwd apps/web playwright test --config ui-e2e/source-security.config.ts
```

The Playwright fixture mounts the actual SourcePanel and intercepts GraphQL at the UI boundary; database/scanner lifecycle tests are separate. UI checks cover 390px/1280px, polling/draft-input preservation, warning acknowledgement, blocked/incomplete/retry, and axe WCAG A/AA controls. Happy paths use real scanners; scanner-error tests inject failures at the process boundary; EICAR is an inert antivirus test file, never executed. The small RAR fixture comes from [libarchive v3.7.7](https://github.com/libarchive/libarchive/blob/v3.7.7/libarchive/test/test_read_format_rar5_stored.rar.uu) under its [BSD license](https://github.com/libarchive/libarchive/blob/v3.7.7/COPYING). The 7Z fixture contains only `main.ts` with `export const value = 42;`.

Measured on 2026-12-11, macOS arm64, Apple M1 Pro, 10 logical CPUs, 16 GiB RAM, Docker Desktop; three sequential Prepare lifecycle samples per fixture, real Gitleaks/ClamAV (1.4.6, daily 28208). The local harness writes upload bytes/attachment, requests a snapshot and immediately runs the worker. These are not HTTP/network latency or production queue measurements.

| Fixture | Upload bytes | Round | Receive/request ms | Scan ms | Prepare-to-READY ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Source text | 15,026 | 1 (cold) | 16 | 11,208 | 13,188 |
| Source text | 15,026 | 2 (cached) | 18 | 117 | 1,774 |
| Source text | 15,026 | 3 (cached) | 12 | 132 | 1,822 |
| TAR.GZ, 49 MiB random data | 51,396,201 | 1 (cold) | 20 | 14,246 | 20,069 |
| TAR.GZ, 49 MiB random data | 51,396,201 | 2 (cached) | 29 | 287 | 5,781 |
| TAR.GZ, 49 MiB random data | 51,396,201 | 3 (cached) | 36 | 339 | 6,303 |

The 2–5 second goal is not met on cold scans: loading ClamAV signatures dominates. A persistent private clamd service is a future deployment optimization, not implemented here. HTTP Prepare only queues work; the user continues editing. Existing worker cadence (10 seconds), backlog and UI polling (5 seconds) add visible latency beyond these measurements. No SLA is established.

CLI integration references: [Gitleaks directory/config/redaction flags](https://github.com/gitleaks/gitleaks/blob/master/README.md), [ClamAV scanning](https://docs.clamav.net/manual/Usage/Scanning.html), [ClamAV limits and heuristic alerts](https://github.com/Cisco-Talos/clamav/blob/main/docs/man/clamscan.1.in).

## Verified implementation result

Final checks used Bun and CLI only. Web unit suite: 960 passed, 218 database/opt-in tests skipped in that unit-only run. Source security integration with real Gitleaks/ClamAV: 16 verified, including the isolated timeout rerun described below, including every supported format, EICAR quarantine at runner/dependency boundaries, sensitive output suppression, scanner timeout/unavailability, overflow, nested/encrypted/multipart archives, hardlinks, case-insensitive Git config paths, and aggregate expanded quotas. Additional local PostgreSQL lifecycle tests cover warning acknowledgement, replacement invalidation, script sharing without execution, malware without override and participant download/report privacy. The existing backend source-to-base-test-to-submission integration passed in real Docker/PostgreSQL. Five selected sandbox isolation/cache/red-green tests, 11 patch-scan database tests, two worker recovery tests, 13 database package tests and two desktop/mobile Playwright tests passed. Typecheck, lint and web production build passed.

Existing READY unit fixtures now include valid security reports. The reservation-hash fixture also needed verified base-test metadata to match the evidence gate already present in the working tree; its hash assertions remain unchanged.

The root `test:e2e:backend` orchestration was not run because it deploys local contracts and rewrites deployment configuration. No contracts were deployed, and no commit, push, production migration or changes to actual `.env` secrets were made. Validation used only dedicated localhost databases ending `_test`. Cold-scan performance and dependency-cache coverage limitations remain as described above. Sensitive-source output suppression can limit AI probes; tests still execute against the intact runtime files.

RAR volume detection follows the [RAR main-header specification](https://www.rarlab.com/technote.htm#mainhead). It runs before libarchive, which can otherwise accept the complete entries from an incomplete first volume. ZIP volume markers are also rejected as incomplete.

## Resume hardening on 2026-12-11

Runtime scans now persist their decision before dependencies, probes, generated tests or submission tests execute. A newly blocked/incomplete report or a changed warning report revokes source release and clears acknowledgement and AI artifacts. Updates match the snapshot attempt, archive hash and storage path, so an old job cannot quarantine a replacement. Extraction failures at these boundaries also persist `INCOMPLETE` before returning an error. Developer patch findings stop the patched run without quarantining the client's original source.

If ClamAV emits a specific malware signature before timing out or returning an error, the finding is retained and the decision remains `BLOCKED`; incomplete scanning never removes an already observed malware finding. Partial antivirus logs are bounded. Heuristics remain incomplete rather than becoming high-confidence malware. The Publish availability response now follows the same source-release gate as the mutation.

Existing AI/database fixtures were updated with explicit released-source metadata. The skeleton integration now acknowledges the warning before generating AI artifacts and checks that runtime credential files remain byte-for-byte intact. A retry-prompt assertion now checks the actual request's attempts, separately from the system instructions, which also contain literal-validation examples.

Resume verification includes 960 web unit tests and 216 web database tests passing. The latter skips two opt-in source-guard tests and one Docker backend-flow test, which are verified separately. All 16 guard tests were verified with the real scanner image: one full run had 15 passes and one ClamAV timeout, and the isolated rerun of that test passed (71.5 seconds for three uncached scans). The timeout runs remained fail-closed. A separate scanner-boundary fault test verifies that a signature emitted before timeout remains blocked. These reruns do not establish a latency SLA; the measurement table above records the earlier controlled benchmark.

The resumed worker snapshot suite passed all six tests with real PostgreSQL/Docker, including warning acknowledgement before skeleton generation, intact runtime credentials, runtime quarantine, extraction failure and stale-attempt protection. Both opt-in GraphQL lifecycle tests passed in isolation after a timeout in the combined run. The script-sharing test now creates its own draft/publish preconditions so an earlier failure cannot cause an unrelated authorization failure. No assertions were removed or relaxed.

A final combined worker run exposed a privacy-regex performance problem: the variable-length EVM-key lookbehind ran before rejecting non-word-boundary positions. The predicates were reordered without changing their matching position. With Bun 1.4.0 on the machine described above, 200 warmups and one 100,000-character `x` sample measured 13,551.95 ms before versus 0.164 ms after; the existing context-limit test improved from 14.1 seconds to 6.05 ms in the combined worker suite. These are raw-regex/unit timings, not Prepare latency. Existing private-key/public-hash masking assertions passed. The 3,200-file extraction test now allows manifest-free directories, checks that they have no runnable framework, and has a scoped 30-second Docker-test limit.

The default worker command (`bun run --cwd apps/worker test`) passed 194 tests, with 229 database/Docker/GitHub opt-in tests skipped. Separate enabled runs passed six snapshot-worker database tests, the testgen happy path plus Vitest/Python probes (three tests), both GraphQL security lifecycle tests, and the source-to-verified-submission backend flow. Privacy/upload/context regression tests passed all 39 checks. The full backend orchestration remains unrun because it deploys contracts and rewrites deployment configuration; no deployment was authorized.

After the final regex/test changes, `bun run typecheck`, `bun run lint`, `bun run build`, and `git diff --check` passed. The final web unit run passed 960 tests (219 opt-in skips); the final default worker run passed 194 tests (229 opt-in skips). Desktop/mobile Playwright passed both tests. The database-package unit command passed 10 tests with nine database-dependent skips; the enabled source/database suites above use the dedicated local `_test` database. Skills used for the resumed work: TDD, diagnosing-bugs, code-review and Playwright CLI. No commit, push, contract deployment, non-test migration or secret-file edits were performed.

## Detection calibration on 2026-12-12

Added regression tests through the real `scanSource` interface before correcting false positives and missed credentials. The labeled corpus covers 77 source/config/script examples: 34 ordinary examples produce no findings, while 43 sensitive-file, credential or suspicious-script examples produce the expected warnings. These are representative fixtures, not an estimate of detection accuracy on arbitrary repositories. Three additional uploaded ignore-control files verify that client configuration, ignore fingerprints, Git ignore rules and allow comments cannot hide provider credentials in source or documentation.

The corpus includes normal tokenizer/auth/UI code, placeholder/runtime references, internal build/postinstall commands, registry-only configuration, public keys, documentation/comments, hardcoded provider tokens, database/basic-auth URLs, low-entropy unquoted configuration, template files containing actual credential literals, generated private keys disguised as public keys, encoded execution, shell process substitution and credential-file upload commands. None of these ordinary or warning-only cases is classified as malware. EICAR remains blocked separately. No provider credentials are validated online; fixtures use synthetic values or newly generated disposable keys.

Archive coverage adds 16 invalid path/collision cases and four valid Unicode/space-containing paths. Five engine-boundary fault cases check Gitleaks failure/malformed JSON, antivirus failure/heuristics and stale signatures; all remain `INCOMPLETE`, rather than a pass or malware accusation. Existing tests retain coverage for every supported archive format, expanded/header quotas, nested/encrypted/multipart content, links/special files, timeout/unavailability, malware quarantine before dependencies/tests, sensitive output suppression and a specific antivirus signature surviving a later scanner error.

Verification used Gitleaks v8.30.0 and ClamAV 1.4.6 with daily signatures 28208, dated 2026-12-11. Built and tested `bloodyroar-source-guard:calibration-20261212`, then updated the local default `bloodyroar-source-guard:1` to the same image. The previous local image is retained as `bloodyroar-source-guard:before-calibration-20261212`. Rebuild/publish the guard image when rolling this code out to another environment; editing Python source alone does not update an existing scanner image.

Final checks:

- Root `SOURCE_GUARD_IMAGE=bloodyroar-source-guard:calibration-20261212 SOURCE_GUARD_TESTS=1 bun --no-env-file test apps/worker/test/source-security.test.ts`: 23 passed, no skips. The strengthened ordinary-script assertion also passed separately. Two targeted corpus tests passed again using the updated default image without a `SOURCE_GUARD_IMAGE` override.
- In `apps/web`, `bun --no-env-file run test --maxWorkers=2 --minWorkers=1`: 960 passed, 219 database/opt-in skips. With the guard enabled and the dedicated test URL, `src/test/source-security.db.test.ts` plus `src/test/issue-source.db.test.ts`: eight passed.
- In `apps/worker`, `bun --no-env-file test`: 195 passed, 235 database/Docker/GitHub opt-in skips. Separate enabled runs of `test/source-snapshot.db.test.ts` and `test/public-source.test.ts`: six and 28 passed. The latter includes a real pinned public GitHub snapshot and Docker red/green execution.
- `PLAYWRIGHT_BROWSERS_PATH=/tmp/br-source-calibration-browsers bun --no-env-file run playwright test --config ui-e2e/source-security.config.ts` in `apps/web`: both mobile/desktop tests passed, including accessibility assertions. The sandbox blocked Chromium's macOS IPC startup; the same headless CLI tests passed outside that sandbox.
- Root `bun --no-env-file run typecheck`, `bun --no-env-file run lint`, `bun --no-env-file run build` and `git diff --check`: passed.

Database checks used only the newly created localhost `bloody_source_calibration_20261212_test` database, migrated from a temporary schema/migrations copy without loading repository secret files. No existing application database was migrated. Full backend contract orchestration was not run because it deploys contracts and rewrites deployment configuration. No commit, push, production deployment or secret-file edits were made. Cold-scan latency, Git-history/dependency exclusions, raw acknowledged credential sharing and the limits of signature/static-pattern detection still apply; these tests do not establish universal malware or secret detection.
