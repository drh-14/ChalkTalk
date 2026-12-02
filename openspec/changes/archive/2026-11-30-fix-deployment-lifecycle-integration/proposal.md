## Why

Production deployment run 45534502684 at c911db7850259b1838f2a42d1b42c125718efc91 stopped at runtime Compose validation: mandatory lifecycle identities were absent before images were built. The approved producer contract requires private directories and real immutable identities, not operator-supplied placeholders.

## What Changes

- Build the exact release without evaluating runtime Compose interpolation; inspect actual immutable image IDs and non-root runtime UID/GID.
- Provision lifecycle directories with the exact release helper, then bind validated release/image identities before runtime config/start.
- Pin writer and migration image selection to inspected IDs, verify resulting writer container image/environment identities, and reconstruct the same context for separate finish/repeat invocations.
- Add tests at the real deployment entrypoint with initially unset lifecycle variables and fail-closed fault injection; preserve existing ordinary migration, provider-smoke, HTTPS-finalization and security guards.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `automatic-vm-deployment`: add explicit lifecycle-ready release preparation and independently checked container identity requirements to normal deployment. This capability exists on inspected remote main, although this planning checkout predates it.

## Impact

Proposed implementation: deployment/production/deploy.sh, deployment/production/compose.yml, deployment/production/tests/test_deploy.py, focused lifecycle regression coverage and deployment/production/LIFECYCLE.md. No new dependency, lifecycle wire change, database migration, bootstrap behavior change, replacement activation, hold clearing, production contact or workflow/settings change.

Planning edits are confined to this OpenSpec change. Shared deploy/bootstrap custody remains with the security gate; implementation requires explicit serialized handoff and preservation of its frozen changes. Eventual delivery is a separate one-commit draft PR with no-mistakes and exact-head CI, not authorized publication in this planning phase.
