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

Runtime files are retained, including acknowledged credentials. AI context, file inventory, focused reads and Repomix skeletons exclude detected secret-bearing files. Runner output/messages are withheld for sensitive sources; other output passes the existing masker. Findings contain locations/rules and redacted evidence, never captured secret values. Only the owner can read detailed reports. Keys are never verified by calling their providers.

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

Without the optional daemon, scanners run concurrently in one non-root, network-disabled container: read-only root/input, no capabilities, no privilege escalation, 1 GiB RAM, two CPUs, 64 PIDs, 64 MiB temporary disk, 256 MiB per-file OS limit, 60-second outer timeout, 45-second engine timeout and bounded reports/logs. Timed-out containers are forcibly removed. No Docker socket or host secrets enter the container. Scanner output parsing is strict; warnings/skips cannot become a pass.

Extraction uses the same restricted image with a scoped writable output. Limits: 50 MiB total upload per Prepare, 20 loose files, 200 MiB expanded, 50 MiB per extracted file, 20,000 headers, depth 32, 255 bytes per path segment, 60 seconds. All headers are validated before extraction; streamed bytes are counted too. Links, special files, absolute/traversal paths, Unicode/case collisions and file/directory conflicts are rejected. Multi-volume/encrypted formats that cannot be inspected are incomplete. Nested archives are not recursively expanded and require replacement with inspectable files. Over-expanded source must be reduced, not merely recompressed.

GitHub only follows the existing public root-URL/ref policy. The resolved commit is fetched shallowly in an isolated network-enabled acquisition container: no user checkout/hooks/submodules/LFS execution, 256 MiB repository tmpfs, 50 MiB archive file limit and bounded time/resources. Extraction/scanning then disable networking. Only the selected snapshot is scanned, not history. Submodule/LFS pointers produce incomplete results rather than fetching external content.

Complete reports are cached within an owner-specific directory next to signatures, keyed by content hash, engine/signature versions and managed code/config. At most 100 bounded reports per owner are retained. Incomplete reports are never cached. There is no cross-owner cache lookup/API. Dependency cache contents and downloaded dependencies are not claimed to be antivirus-scanned; cache storage is trusted worker infrastructure. Every runner invocation checks the original snapshot, including cache hits, and still executes only in the existing restricted sandbox.

Rollout requires the new Prisma migration and `bun run db:generate`. Stop old workers before applying schema/startup changes; the migration requeues legacy READY/PROCESSING snapshots for guard checks. This implementation applied the migration only to dedicated localhost `_test` databases. Production migration/deployment requires separate authorization. Snapshot storage retains the repository's existing single-worker/shared-disk limitation.

## Verification and measurement

```sh
bun run typecheck
bun run lint
bun run build
SOURCE_GUARD_TESTS=1 DOCKER_TESTS=1 bun test apps/worker/test/source-security.test.ts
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

The 2–5 second goal is not met on cold scans: loading ClamAV signatures dominates. These historical results predate the optional private clamd service described under Scan latency optimization below. HTTP Prepare only queues work; the user continues editing. The worker cadence at measurement time (10 seconds), backlog and UI polling (5 seconds) add visible latency beyond these measurements. No SLA is established.

CLI integration references: [Gitleaks directory/config/redaction flags](https://github.com/gitleaks/gitleaks/blob/master/README.md), [ClamAV scanning](https://docs.clamav.net/manual/Usage/Scanning.html), [ClamAV limits and heuristic alerts](https://github.com/Cisco-Talos/clamav/blob/main/docs/man/clamscan.1.in).

## PR scope and verification

This branch extracts the source guard from the US-46 development checkpoint onto main. It includes scanner/extractor/acquisition containers, source upload validation, private reviewed snapshot downloads, acknowledgement/retry lifecycle, publish and execution gates, conservative AI filtering, and false-positive calibration. It excludes the unrelated bug-probe, coverage-plan and test-generation upgrades.

The source-attempt and snapshot-symbol migrations are retained unchanged as prerequisites of the existing security migration. The symbols column is cleared during migration but this PR does not introduce symbol generation. Run Prisma generation after applying the schema. Stop old workers before deployment; legacy READY/PROCESSING snapshots are requeued and need a successful scan before release. Production migrations and image deployment remain separate operations.

Sensitive runtime files are deliberately retained after acknowledgement: authorized recipients can download them. AI filtering remains conservative. Static rules and antivirus signatures do not guarantee detection of every secret or malware variant; only the selected Git snapshot is inspected, and downloaded dependencies are outside this scanner's coverage.

Verified on the isolated PR worktree with Bun 1.4.0, real Gitleaks v8.30.0 and ClamAV 1.4.6 (daily 28208):

| Command / suite | Result |
| --- | --- |
| `bun --no-env-file run db:generate` | Passed; generated types included |
| Root `bun --no-env-file run typecheck`, `lint`, `build` | Passed |
| Web `bun --no-env-file run test --maxWorkers=2 --minWorkers=1` | 895 passed, 158 database/opt-in skips |
| Worker `bun --no-env-file test` | 126 passed, 173 database/Docker/GitHub skips |
| `SOURCE_GUARD_TESTS=1 bun --no-env-file test apps/worker/test/source-security.test.ts` | 23 passed, no skips |
| Web source-security/issue-source DB suites | 8 passed |
| Web brief-clarify/test-case-terms DB regression | 7 passed |
| Worker source-snapshot DB/Docker lifecycle | 6 passed |
| Worker test-runs DB regression | 11 passed |
| Public GitHub acquisition + red/green Docker test and privacy corpus | 28 passed |
| Playwright source-security fixture at 390px/1280px | 2 passed, including accessibility assertions |
| `git diff --check` | Passed |

External signature storage was set explicitly with `SOURCE_GUARD_SIGNATURES` for this worktree. Database tests used only the new localhost `bloody_source_pr_20261212_test` database. The first combined run produced an antivirus timeout in a lifecycle case, leaving the source `INCOMPLETE`; the isolated rerun passed both lifecycle tests without changing scanner timeouts or assertions. Cold scans remain resource-sensitive; run scanner-heavy suites sequentially. The malformed-patch regression now needs the existing Docker opt-in because every executable source is guarded; its fixture includes one inspectable regular file.

The Drive QA workbook could not be mapped because no Drive/Sheets connector or local XLSX was available. See `docs/test-progress/US-46.md`; no workbook case was claimed to pass. Full backend contract orchestration and production deployment/migration were not run.

CI builds the guard image and refreshes signatures in its disposable job directories before worker and backend E2E jobs. Security fixtures construct disposable credential values at runtime so repository secret checks stay enabled without test-directory allowlists.

## Scan latency optimization

The guard now checks credential names only at the start of each identifier, avoiding repeated suffix searches on long dotted source lines. It still scans the entire line and detects credentials after long string values. OpenSSH Ed25519, RSA and NIST ECDSA public-key records are structurally checked before exempting the private-key filename rule; malformed or mixed private content remains subject to findings. Gitleaks and antivirus inspect all file contents.

Dependency preparation, base/submission checks and test generation now pass the source owner's ID to the existing result cache. Each invocation still extracts the original snapshot, recomputes its content hash and validates the current engine, signatures and managed rules before a cache hit. Security observers still run for cached reports. Patched source is scanned separately. Source-job polling is two seconds; jobs remain sequential within one worker. UI polling remains five seconds.

An optional private ClamAV daemon keeps the engine and signatures loaded between scans. Without daemon configuration, the existing isolated `clamscan` path remains available. When a daemon is configured, connection errors or signature/policy mismatches produce `INCOMPLETE`, including when a previous report is cached. No automatic fallback masks daemon errors. Gitleaks still runs for uncached content. Daemon scans stream an explicit list of every source file, avoiding host-path access by the daemon.

The daemon uses the same guard image, immutable signature directory and `/guard/clamd.conf`. It has no network, source mount, Docker socket or project execution. Its readiness identity binds the loaded signature digest and engine version to the managed configuration/code. The scanner validates this identity and the live daemon version before cache lookup and before/after uncached antivirus scans. Replace/restart the daemon alongside worker image or immutable signature updates. Do not issue manual database reloads or mutate active signature directories.

For a local daemon, use a Docker named volume for its private socket (host bind-mounted Unix sockets are not portable to Docker Desktop). After building the updated guard image and setting `SOURCE_GUARD_SIGNATURES` to the immutable absolute signature directory:

```sh
export SOURCE_GUARD_IMAGE=bloodyroar-source-guard:1
export SOURCE_GUARD_CLAMD_SOCKET_VOLUME=bloodyroar-source-av-socket
docker volume create "$SOURCE_GUARD_CLAMD_SOCKET_VOLUME"
docker run --rm --network=none --user=0 \
  -v "$SOURCE_GUARD_CLAMD_SOCKET_VOLUME:/run/clamav" --entrypoint=sh "$SOURCE_GUARD_IMAGE" \
  -c "chown $(id -u):$(id -g) /run/clamav && chmod 700 /run/clamav"
docker run -d --name bloodyroar-source-av --network=none --read-only \
  --cap-drop=ALL --security-opt=no-new-privileges --memory=1g --cpus=2 --pids-limit=64 \
  --user="$(id -u):$(id -g)" --tmpfs /tmp:rw,nosuid,noexec,size=64m \
  -v "$SOURCE_GUARD_SIGNATURES:/var/lib/clamav:ro" \
  -v "$SOURCE_GUARD_CLAMD_SOCKET_VOLUME:/run/clamav" "$SOURCE_GUARD_IMAGE" /guard/clamd.py
docker exec bloodyroar-source-av test -f /run/clamav/ready.json
```

Wait for the readiness command to succeed before starting workers with `SOURCE_GUARD_CLAMD_SOCKET_VOLUME` set. Workers and daemon must use the same non-root UID/GID; when the worker runs as root its guard uses `1000:1000`, so initialize/run the daemon as `1000:1000` too. The directory is mode 700 and socket/identity are mode 600. Each guard mounts the socket volume read-only; project execution containers never receive it. The daemon needs about one GiB of reserved RAM in addition to scanner/runner capacity. Do not increase concurrent scans without measuring memory pressure. Deployment of this optional service remains an operator action; this PR does not deploy it.

Measured again on 2026-12-12 using the same generated fixtures and Docker limits as the review: Gitleaks v8.30.0, ClamAV 1.4.6, daily 28208; Docker Desktop has 4 CPUs/2.845 GiB RAM. Calls ran sequentially. Each row has two standalone scans, two daemon scans without the owner-report cache, and two owner-report-cache hits. The second uncached daemon scan can benefit from the daemon/OS internal caches; these are deliberately shown as a range. Every report was complete and had zero findings.

| Fixture | Standalone, seconds | Ready daemon, no owner-report cache, seconds | Owner-report cache, seconds |
| --- | ---: | ---: | ---: |
| 15 KB source text | 8.23–8.68 | 0.54–0.56 | 0.52–0.54 |
| 1,000 text files, about 1 MB | 12.89–13.63 | 1.45–6.19 | 0.81–0.85 |
| 49 MiB random binary | 10.24–10.77 | 0.81–3.00 | 0.58–0.60 |

The first uncached daemon call took 0.563s / 6.189s / 3.001s respectively. Daemon startup took 8.539s once, before those requests. The formerly timing-out benign 64 KB dotted source line completed in 0.560s through the ready daemon, with no findings. These are scanner-call wall times including Docker startup/cleanup, not full Prepare-to-READY or HTTP/network/queue/UI times. Many-file first scans still exceed the 2–5 second target. Upload extraction, repacking, synchronous Repomix and five-second UI polling still contribute to client-visible delay. No production latency SLA is claimed.

Optimization verification: 29 real scanner tests passed with no skips, root typecheck/lint/build passed, web unit suite 895 passed (158 opt-in/database skips), worker unit suite 126 passed (179 opt-in/database skips). The final image includes both clamd and clamdscan. CI now explicitly opts into the real scanner suite.
