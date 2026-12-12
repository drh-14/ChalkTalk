# browser-ci-dependency-install Specification

## Purpose

Keep browser CI dependency installation independent of the hosted runner's unrelated Microsoft production feed without weakening package verification or losing inherited source configuration.

## Requirements

### Requirement: Scoped dependency source exclusion

The answer-browser job MUST exclude only the official Ubuntu 24.04 Microsoft production source while executing its existing Playwright Chromium installation with OS dependencies. It MUST preserve Ubuntu, Microsoft VS Code, and other unrelated sources and MUST NOT disable TLS or signature verification or change the Playwright version or browser scenario coverage.

#### Scenario: Known hosted source is present

- **WHEN** the validated inherited Microsoft production source is present
- **THEN** the installer executes with that source absent from APT's active sources
- **AND** every unrelated source remains unchanged and the existing installation arguments are preserved

#### Scenario: Source is absent

- **WHEN** the known production source files are absent
- **THEN** the installer executes normally without source mutation

#### Scenario: Source format is unsafe or ambiguous

- **WHEN** the known source is a symlink, non-regular file, unexpected deb822 alternative, malformed entry, or contains multiple or unrelated active entries
- **THEN** setup fails before installation without mutating any source

### Requirement: Exact source restoration

The job MUST restore the disabled file's original content, ownership, and mode after installer success, installer failure, or catchable termination. Installation failure MUST remain a failure and cleanup failure MUST fail the step visibly. Uncatchable process termination and runner destruction are outside the restoration guarantee.

#### Scenario: Installation succeeds or fails

- **WHEN** the installer exits successfully or unsuccessfully
- **THEN** the original source file and metadata are restored and the installer's exit status is retained unless cleanup itself fails

#### Scenario: Catchable interruption

- **WHEN** the shell receives TERM or INT while the source is disabled
- **THEN** cleanup restores the source before the shell exits unsuccessfully
