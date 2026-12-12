# Local source-security migration handoff

Continued Codex session `01a264e5-3ea5-7843-b62c-927e07997633` after the user approved backing up source metadata and migrating `bloody_roar_local`. The previous session stopped before performing the approved operation.

## Change and verification

- Confirmed the local PostgreSQL endpoint on port 5433 was missing only migration `20261211010000_source_security_guard`.
- Saved a full custom-format database dump and source metadata before migration. The host pg_dump was too old; used PostgreSQL 16 tools in the existing `bloody_roar_postgres` container and verified the archive with `pg_restore --list`.
- Applied the existing migration with Prisma `migrate deploy`, using a temporary copy of schema/migrations and explicit local connection settings without loading repository environment files. No migration SQL was edited.
- Migration added source-security columns and the source-input relation. Its existing SQL moves READY/PROCESSING snapshots to PENDING, clears analysis metadata and increments attempts so they are scanned again. Before migration there were 151 READY sources and 18 FAILED sources.
- A real GraphQL `setIssueSource` request on the migrated local database, using temporary isolated owner/token/issue records, accepted `https://github.com/sympy/sympy` at `sympy-1.15.0rc1` and returned both status and securityStatus as PENDING. The temporary records were removed afterward.
- Verified all original source IDs remain and counts are unchanged: 193 issues, 169 source snapshots and 110 test cases.
- `bun --no-env-file run test src/test/issue-source.db.test.ts --maxWorkers=1 --minWorkers=1` in apps/web: 6/6 passed against the existing isolated local `_test` database, with TEST_DATABASE_URL, DATABASE_URL and DIRECT_URL explicitly supplied.
- Root `bun --no-env-file run typecheck`: passed.
- Root `bun --no-env-file run lint`: passed.
- Confirmed the original working-tree status and tracked diff were unchanged before adding this report. No application code, commits or pushes were made in this continuation.

## Local artifacts

Private directory: `/tmp/capstone-local-source-migration-20261211T135414Z/`.

- `database-before.dump`: full database backup, 7,623,458 bytes.
- `source-metadata.json`: source metadata before migration.
- `counts-before.json`, `counts-after.json`, `data-preservation.json`.
- `migration.log`, `local-api-smoke.log`, `api-regression.log`.
- `git-status.txt`, `baseline.diff`, `untracked-hashes.json`: working-tree baseline.

Typecheck and lint logs: `/tmp/capstone-resumed-typecheck.log` and `/tmp/capstone-resumed-lint.log`. Backups contain local application data, remain outside Git in a private directory, and should be retained elsewhere if longer-term recovery is needed because temporary storage can be cleared.

## Limits

This continuation verifies the approved migration and the previously failing Prepare operation. It does not establish completion of source scanning, live AI generation, independent verification or publish/approve gates. No fresh SymPy or UCYield end-to-end run, build, contract operation or blockchain transaction was performed. Existing historical AI-testgen results were not revalidated here. Reload the bounty page and prepare the source again; source readiness still depends on the worker and source-security results.
