## Why

Compose startup installs dependencies during image builds but repeats four installs on fresh named volumes because the existing helper marker is absent. Measurements identify this as a small, bounded optimization without removing smoke coverage.

## What Changes

- User-approved minimal seeding only: run the existing dependency helper during each development image build, so its successful npm ci writes the existing Node-version/root-lockfile marker into node_modules before volume initialization.
- Preserve runtime helper semantics and fallback for missing, stale, Node-mismatched or root-lockfile-mismatched markers. Failed installs must not produce a success marker.
- Add executable image/fresh-volume/fallback tests and run them in existing CI; retain every startup matrix, browser, timeout and security assertion.
- Measure before/after under equivalent local conditions; report actual results, not the earlier estimated 1–3 minute CI opportunity as proven savings.

## Capabilities

### New Capabilities

- `local-dependency-seeding`: development-image dependency installations seed the existing runtime fingerprint for Docker volume copy-up.

### Modified Capabilities

None.

## Impact

Four local Dockerfiles, focused executable container tests and their CI invocation; existing runtime helper unchanged. No package manifest/lockfile edits, dependencies, provider/Mailpit, apt, cache-export, readiness, timeout or security changes.

Arbitrary dependency-tree corruption detection, package/config/platform/ABI fingerprint expansion and concurrent installs into one shared volume are explicitly outside this change. A matching marker retains its existing trust semantics; seeding after successful npm ci does not claim stronger integrity guarantees.
