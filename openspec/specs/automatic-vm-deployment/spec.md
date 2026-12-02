# automatic-vm-deployment Specification

## Purpose

Define the trust, serialization, and verification requirements for automatic production releases from successful current-main CI runs.

## Requirements

### Requirement: Successful current main only

The deployment workflow SHALL accept only a successful `push` CI run from this repository's `main` whose SHA is still the current remote `main`. It SHALL recheck before production mutation and never expose production secrets to untrusted CI runs.

#### Scenario: Stale or untrusted CI

Given a failed, forked, non-push, or no-longer-current CI run, when the workflow completes, then no production mutation or secret-using step runs.

### Requirement: Serialized exact release

The VM SHALL serialize release changes with bootstrap and other deploys, check out the exact tested SHA detached, use the shared production env for Compose interpolation and containers, build before starting, and stop on migration or health failure without automatic database rollback.

#### Scenario: Build or migration failure

Given a failed build or migration, when deployment stops, then it retains the previous checkout and does not mark the new SHA successful. A failed migration may have changed the database; recovery requires inspection rather than an automatic rollback.

### Requirement: Smoke before success

For each new successful SHA, deployment SHALL verify the migration ledger, private Storage write/read/delete with cleanup, one Resend-accepted synthetic email to `chalktalk602@gmail.com`, and external HTTPS web/API. It SHALL mark success only after those checks; repeat of an already successful SHA SHALL not resend the synthetic email. A successful provider smoke SHALL leave the release eligible for finalization even when the deployment script is streamed over SSH and the smoke command otherwise accepts stdin.

#### Scenario: Successful deployment and repeat

Given a current, tested main SHA, when all checks pass, then it becomes the successful SHA and a repeated run skips provider smoke.

#### Scenario: Streamed script reaches finalization

Given a deployment script streamed over SSH into Bash, when provider smoke succeeds and attempts to read its stdin, then the stage still persists the pending release marker and the finish phase marks that SHA successful.

### Requirement: Disposable pre-merge provider integration

Pull-request CI SHALL start a local Supabase PostgreSQL and private S3-compatible Storage instance without production secrets, run ChalkTalk migrations and API containers against it, and test real HTTP authentication, course, and resource flows including unauthorized access and provider failure.

#### Scenario: Authorized flow

Given an empty local Supabase instance, when a test account signs in, creates a course, and uploads a resource through the API, then authorized download returns the original bytes and the object is present in local Storage.

#### Scenario: Denial and failure

Given the same course, when an unauthorized account requests its private resource or a storage operation fails, then the API rejects the request without exposing private bytes or leaving a committed resource row.

#### Scenario: Cleanup

After the CI job succeeds or fails, local API and migration containers and the disposable Supabase data SHALL be stopped and removed.

### Requirement: Production API revision headers survive HTTPS gateway

The production HTTPS gateway SHALL preserve API-provided ETags on `/api/*` responses without adding a compression-specific suffix, so a client can use a revision ETag as `If-Match` for an authorized write. Non-API web responses MAY remain compressed.

#### Scenario: Production client reads then writes a versioned resource

- **WHEN** a browser reads an API resource through the production gateway with zstd or gzip accepted and submits an authorized `If-Match` write
- **THEN** the gateway does not alter the revision token and the API can evaluate the precondition against its own ETag

### Requirement: Lifecycle-ready ordinary production deployment

Normal production deployment SHALL derive its lifecycle release identity from the exact tested Git SHA and each writer image identity from the actual built image's immutable ID. It SHALL build without requiring fabricated runtime lifecycle identities, reject missing, malformed or all-zero image identities, and replace caller-supplied stale lifecycle identity values. Before creating writers it SHALL provision private lifecycle storage with the exact release's setup helper and the actual non-root runtime UID/GID. It SHALL reject unsupported differing writer ownership rather than guessing or silently reassigning another role's storage. Runtime Compose validation and startup SHALL receive the same validated release and per-role image identities, and writer containers SHALL use those exact images without implicit rebuilding or pulling replacement images.

#### Scenario: Fresh environment and unprovisioned lifecycle storage

- **WHEN** an exact current-main deployment begins without lifecycle variables or lifecycle directories
- **THEN** its build succeeds independently of runtime interpolation, storage is safely provisioned before writer creation, and runtime validation/start receive the exact release and inspected nonzero image IDs

#### Scenario: Invalid identity or preparation failure

- **WHEN** build, image inspection, actual UID/GID discovery, directory provisioning or runtime validation fails
- **THEN** no new writer containers start and no new pending/success release marker is published

#### Scenario: Caller supplies stale lifecycle values

- **WHEN** inherited variables or shared env contain a previous release or image identity
- **THEN** deployment supplies its newly derived exact identities instead of trusting those values

### Requirement: Independently verified deployment identities across phases

Before publishing a pending release marker or accepting a marked/pending release during finish or repeat, deployment SHALL verify each API, worker and collaboration container's actual immutable image ID, configured lifecycle release and image identity, running state and release Compose provenance against independently inspected expected images for the requested release. Missing, mismatched or ambiguous container identity SHALL NOT finalize a release. Finish SHALL reconstruct validation context in a fresh process without rebuilding, provisioning, starting services, running migrations or resending provider smoke. Existing trusted-main, exact-clean-checkout, serialization, stage-only maintenance guards, migration failure, diagnostics, external-HTTPS and marker semantics SHALL remain intact; this integration SHALL NOT clear holds, stage replacement requests or claim replacement eligibility.

#### Scenario: Stage then fresh finish

- **WHEN** stage succeeds and external HTTPS checks pass, then finish is invoked with lifecycle variables initially unset
- **THEN** finish reconstructs valid identity context, verifies the actual release containers, and atomically records success without build/start/provider smoke

#### Scenario: Container differs from expected image or advertised identity

- **WHEN** any writer container uses another image or advertises another release/image identity despite having the expected Compose path and running status
- **THEN** stage withholds its pending marker and finish refuses success; repeat cannot incorrectly skip a required restore

#### Scenario: Maintenance custody and ordinary migration behavior

- **WHEN** a stage is held or stale, or an already-staged finish runs under a hold
- **THEN** security's stage-only guard and allowed finish semantics remain unchanged, and any ordinary deployment still uses only its existing migration behavior
