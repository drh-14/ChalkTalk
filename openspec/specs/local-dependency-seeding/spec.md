# local-dependency-seeding Specification

## Purpose

Avoid redundant development-container dependency installation by seeding the existing Node-version/root-lockfile fingerprint during successful image builds, while preserving runtime fallback and marker trust semantics.

## Requirements

### Requirement: Seed installed development-image dependencies

The API, worker, collaboration and frontend development images SHALL run the existing dependency helper after their package manifests and root lockfile are available, so a successful build-time npm ci stores its existing fingerprint alongside the installed dependencies.

#### Scenario: Fresh named volume copies an installed image state

- **WHEN** a successfully built development image initializes a fresh node_modules named volume and the bind-mounted root lockfile and Node version match
- **THEN** the runtime helper skips npm ci and the installed application dependencies are usable

#### Scenario: Retained volume starts again

- **WHEN** the same image and matching inputs start again with the retained node_modules volume
- **THEN** npm ci is not repeated and the dependencies remain usable

### Requirement: Preserve runtime fallback and marker trust semantics

This optimization SHALL preserve the existing runtime helper's Node-version and root-lockfile-hash fingerprint semantics, without expanding its integrity or concurrency guarantees.

#### Scenario: Marker is missing or invalid

- **WHEN** the marker is absent, empty, partial or stale
- **THEN** the helper runs npm ci successfully before executing the requested command and recording the current fingerprint

#### Scenario: Node version or root lockfile changes

- **WHEN** either existing fingerprint input differs
- **THEN** the helper runs npm ci before executing the requested command

#### Scenario: Installation fails

- **WHEN** npm ci fails on an unseeded dependency state
- **THEN** the helper fails without executing the requested command or creating a success marker

#### Scenario: Matching existing marker is trusted

- **WHEN** a marker matches the existing Node-version/root-lockfile fingerprint
- **THEN** existing helper behavior is retained; arbitrary tree damage, package/config/platform/ABI changes outside those inputs and concurrent shared-volume installation are not newly detected or serialized
