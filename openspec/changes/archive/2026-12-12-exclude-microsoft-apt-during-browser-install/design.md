## Context

CI run 48946038126 used ubuntu24/20261129.29 (20261129.29.1) and failed fetching `https://packages.microsoft.com/ubuntu/24.04/prod/dists/noble/InRelease` with 403. This proves a failing refresh, not a hosted-network or Microsoft policy root cause.

The runner image's [install-ms-repos.sh](https://github.com/actions/runner-images/blob/ubuntu24/20261129.29/images/ubuntu/scripts/build/install-ms-repos.sh) installs `packages-microsoft-prod.deb`. Read-only inspection of the current public [Noble configuration package](https://packages.microsoft.com/config/ubuntu/24.04/packages-microsoft-prod.deb) on 2026-12-12 found `/etc/apt/sources.list.d/microsoft-prod.list` containing:

```text
deb [arch=amd64,arm64,armhf signed-by=/usr/share/keyrings/microsoft-prod.gpg] https://packages.microsoft.com/ubuntu/24.04/prod noble main
```

## Goals / Non-Goals

Exclude only that inherited production feed during the existing Playwright installation. Restore by moving the original file, not recreating its bytes or metadata. No changes to Playwright, browser suites, Ubuntu or other Microsoft feeds, trust configuration, dependencies, Compose, or application behavior.

## Decisions

- Maintain a short inline Bash helper in the existing install step, not a general APT rewriting framework. Validate the known `.list` file contains exactly the current official active entry (comments/blank lines allowed). Refuse symlinks, non-regular files, any alternate `microsoft-prod.sources`, or unexpected/mixed/duplicate active entries. A missing source is a no-op. Format drift fails visibly rather than guessing how to edit deb822 stanzas.
- Use a private temporary directory under the source directory, then privileged rename to disable only the validated file. Moving the same original file back preserves content, mode, and owner. Install EXIT cleanup before the move; map INT/TERM to failed exits which invoke cleanup. Cleanup errors remain visible and fail the step. Do not glob-delete repositories or relax APT security checks.
- Keep `npx playwright install --with-deps chromium --only-shell` unchanged and unprivileged at the top level; Playwright retains its own existing privilege escalation for OS dependency installation.
- Approved test seam: execute the workflow's parsed install-step shell with a disposable filesystem, fake sudo mapping only the known source directory, and fake npx/APT-refresh behavior. Assert source visibility during installation, unrelated source integrity, exact restoration and metadata, exit status, and the actual installer arguments. The Python standard-library test uses the hosted image's existing Ruby Psych/JSON libraries to parse the workflow, then executes Bash with an explicit disposable source-directory environment seam and fake commands; no dependency is added.

## Risks / Trade-offs

Fail-closed format checks intentionally require maintenance if the hosted image changes. EXIT/INT/TERM cannot guarantee restoration after SIGKILL or loss of the ephemeral runner. Fixtures verify behavior but not live Ubuntu package resolution; inspect the pinned Playwright native dependency list and verify the real installation/browser suites on final-head hosted CI. No local global APT mutation or Docker is required.

## Open Questions

None; narrow strategy and disposable-filesystem command seam were approved in the implementation assignment.

## Verification evidence

- Before the fix, `python3 .github/tests/test_browser_install.py` failed with exit 100 and `Microsoft Noble InRelease: 403 Forbidden` from the fake installer refreshing the still-active fixture source. After the fix, all ten executable tests pass.
- Read-only inspection of [Playwright v1.64.1 nativeDeps.ts](https://github.com/microsoft/playwright/blob/v1.64.1/packages/playwright-core/src/server/registry/nativeDeps.ts), matching the unchanged lockfile, identifies 33 Ubuntu 24.04 tools/Chromium package names. All 33 appear in the official Noble [main](https://archive.ubuntu.com/ubuntu/dists/noble/main/binary-amd64/Packages.xz) or [universe](https://archive.ubuntu.com/ubuntu/dists/noble/universe/binary-amd64/Packages.xz) package indexes checked on 2026-12-12. This establishes Ubuntu availability, not a local APT solver run; final hosted CI must verify actual installation and all browser scenarios.
- Workflow YAML parses with Ruby Psych; the extracted installation shell passes `bash -n`. Repository formatting, ESLint, and TypeScript checks pass. Dedicated actionlint, shellcheck, and shfmt executables are unavailable locally; no tools or dependencies were installed to replace them.
- No local APT files, Docker/Colima resources, production services, or email providers were used. `npm ci` reported one existing high-severity dependency advisory; manifests and lockfile are unchanged and dependency remediation is outside this fix.
