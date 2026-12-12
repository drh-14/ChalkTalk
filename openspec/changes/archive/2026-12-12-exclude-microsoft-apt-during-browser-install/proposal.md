## Why

The answer-browser job in CI run 48946038126 failed when Playwright's OS dependency installation refreshed the inherited Microsoft Noble production feed and received HTTP 403. The browser dependencies do not need that feed; the reason for the remote denial is not established.

## What Changes

- Temporarily disable only the hosted Ubuntu 24.04 Microsoft production APT source during the existing Chromium installation command.
- Validate the known source format before changing anything and restore the exact file on normal completion, installation failure, or catchable interruption.
- Exercise the workflow shell with disposable source fixtures and fake privilege/installer commands; do not change local APT settings.
- Preserve all browser scenarios, Playwright version, Ubuntu sources, TLS and signature verification, and unrelated Microsoft sources.

## Capabilities

### New Capabilities

- `browser-ci-dependency-install`: Scoped, reversible exclusion of an unrelated inherited package feed during browser dependency setup.

### Modified Capabilities

None.

## Impact

Only answer-browser CI setup, its executable regression tests, and OpenSpec documentation. No application, Compose, dependency, database, or production-service changes.
