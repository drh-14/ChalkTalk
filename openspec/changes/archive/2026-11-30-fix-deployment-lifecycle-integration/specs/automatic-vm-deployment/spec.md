## ADDED Requirements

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
