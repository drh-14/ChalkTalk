## Context

See proposal.md for the failure. Inspected remote main was fetched at c911db7850259b1838f2a42d1b42c125718efc91 on 2026-11-27. Relevant sources: deployment/production/{deploy.sh,compose.yml,setup-lifecycle.sh,LIFECYCLE.md}, documentation/api/application-lifecycle.md, openspec/specs/{automatic-vm-deployment,application-lifecycle}/spec.md, Dockerfiles, test_deploy.py, lifecycle.test.mjs, deploy-production.yml and the automatic-deployment design reference. This planning checkout is an older unrelated branch; do not checkout/rebase/reset it or mistake its absent lifecycle files/specs for remote-main state.

The failing script runs full runtime `compose config --quiet` then `compose build`. Compose interpolates the whole model even for build/ps, so merely moving config after compose build does not fix the cycle. The four required variables are LIFECYCLE_RELEASE_ID and LIFECYCLE_{API,WORKER,COLLABORATION}_IMAGE_DIGEST. The per-container variable is LIFECYCLE_IMAGE_DIGEST. The helper needs root, takes a single UID/GID for all three roles, rejects unsafe paths, and owns no lock. Current images use USER node, not a numeric Config.User: inspecting that string alone is insufficient.

### Ownership/custody evidence

Read security owner 90927d26's full thread on 2026-11-27, latest report position 341: pipeline owns shared files at gate head 3a376107; worktree clean; review paused on redundant-python-rollout-gate, approval still necessary. Earlier explicit handoff at positions 336–337 says no concurrent shared edits. Safe slot requires gate custody release, guarded synchronization, and explicit owner freeze. No such release was found. A stale local t3/automated-ubuntu-security-updates branch at 55e22b2d is NOT the gate's authoritative current implementation.

Conflicts are precise: deployment/production/deploy.sh is required by this fix AND exclusively security-owned; deployment/production/ansible/bootstrap.yml remains security-owned but is NOT needed by this fix. Security deploy changes include stage-only deployment.hold checks before work and after lock acquisition, append-open lock, bounded lock wait <=600s, release-directory creation after stage checks, and finish still allowed under hold. Bootstrap changes include maintenance preparation before packages, native APT timeout 300s, verified maintenance setup near completion and only invocation-token clearing on success. Preserve all of them; never replace shared files with c911db78 versions. Other replacement owners do not own these shared callsites. Maintenance helpers/tasks/tests and workflow rollout decisions are outside this plan.

## Goals / Non-Goals

**Goals:** make the existing ordinary deployment honor its already-approved lifecycle host contract, with no manual lifecycle configuration and a tests-first entrypoint regression.

**Non-Goals:** no new lifecycle protocol, replacement activation or --no-deps seam, inventory/receipt consumer, external-writer fencing, holds, migration additions, bootstrap edits, settings, production connection/rerun or publication during planning. No UI changes or browser-test obligation is introduced.

## Decisions

### 1. Break the interpolation cycle with direct builds, not dummy identities

Use Docker build directly for the same four exact-release Dockerfiles and repository context, in the existing web/api/collaboration/worker scope; use release-qualified local tags `chalktalk-ROLE:SHA` as discovery handles. No runtime Compose invocation is permitted before identities exist. Current production builds have no Compose-only build args/targets; retain Dockerfile-specific ignore handling. This is smaller than maintaining a second build-only Compose model or adding a model-generation dependency. Do not run a partially interpolated production model, unset required guards, use zero hashes, reuse old IDs or source production.env as shell code. Build tags are lookup handles only, never evidence.

Inspect each completed image via docker image inspect .Id and validate strict sha256:64-lowercase-hex, rejecting all-zero. For each writer ID, discover effective UID/GID in a short-lived container by overriding entrypoint to node and reading process.getuid()/getgid(), with --network none, --read-only, no env or mounts, stdin /dev/null; do not execute application startup. Validate numeric nonzero UID/GID and equality across all three roles BEFORE invoking the helper. Different ownership fails closed: helper supports one common pair; do not call it repeatedly with different owners. Do not hardcode 1000 or infer it from USER node. Discovery starts no application writer or provider connection.

### 2. Exact stage sequence within existing serialization

1. Retain security stage guards before work/after bounded append-open deploy.lock, current-main checks, Docker >=28 check, release marker behavior and exact detached clean checkout validation. Existing release checks must not invoke runtime Compose prematurely: prepare expected image identity context before checking a marked release. Finish without a required marker must still fail without build/provision.
2. For a new/unrestored stage, remove stale pending marker at the existing safe point, recheck current main, build exact images directly. Inspect IDs and writer ownership as above. Recheck current main after build before provisioning/start.
3. Resolve/export LIFECYCLE_HOST_ROOT once (explicit caller override or `$shared/lifecycle`) and use exactly that absolute path for helper and Compose. Export SHA and three validated IDs, overriding stale process/env-file identities. Do not write credentials or derived identities into production.env or dirty the immutable checkout.
4. Invoke `sudo -n bash "$release/deployment/production/setup-lifecycle.sh" "$LIFECYCLE_HOST_ROOT" "$uid" "$gid" < /dev/null` (root may invoke bash directly). Exact release, never current symlink or bootstrap checkout. Preserve helper symlink/mode/idempotency behavior, existing evidence and holds. Failure is fatal; no chmod/chown workaround.
5. Update production Compose image selection: api and migrate use the required API immutable ID; worker/collaboration declare their required immutable IDs; web declares its release-qualified built tag. Retain build definitions for existing tooling, mounts/create_host_path:false, grace, env anchors, dependencies, networks and observability. Run full runtime `compose config --quiet` only with derived identities. Recheck main immediately before start. Use `compose up ... --no-build --pull never` so runtime cannot silently replace inspected images; ordinary migration dependency still runs exactly as before.
6. Preserve diagnostic trap and existing migration/running checks. Independently inspect exactly one container per expected role: actual .Image equals its inspected image ID; Config.Env contains exactly the expected lifecycle release/image; state is running; config_files provenance remains exact release compose path. Check before provider smoke/pending marker. Keep smoke stdin /dev/null, atomic markers and external HTTPS-before-finish unchanged.

### 3. Fresh finish/repeat need real context, not persisted shell exports

Release-qualified tags permit image-ID reconstruction without a new identity file/manifest or mutation of release checkout. Under deploy.lock, inspect and validate the requested release's image tags, export exact SHA and role IDs, then use Compose ps and independent container checks. Never derive expected identities from container-advertised environment alone. Missing/pruned tags are fail-closed for finish; stage may perform its existing restore behavior. Tags re-pointed to another image must cause mismatch against actual container .Image, not acceptance from coherent self-report alone. The threat model remains existing trusted clean release + serialized host operations, not a new signed provenance system.

No rebuild, UID discovery container, setup invocation or service mutation in finish or genuinely successful repeat. Failed repeat identity checks follow existing restore-without-resending-email semantics; preserve prior successful smoke marker even if restore fails. Finish may execute during a maintenance hold per security's guard. Keep release_is_running checking all current web/app/observability services, adding writer checks rather than weakening existing provenance.

### 4. Regression seam and diagnosis discipline

Use the actual deploy.sh via subprocess, including bash -s stdin streaming, with git/docker/sudo/flock fixtures and temporary release tree. The existing test_deploy.py Docker stub accepts config without required variables, hiding this failure; lifecycle.test.mjs explicitly seeds all four variables and never exercises deployment. New fixture must reject any runtime Compose command with missing identities and log derived environment plus ordering without secrets. Git clone fixture must materialize the exact release helper/Dockerfiles as needed; no fake successful helper that prevents asserting invocation arguments/failure propagation.

Planning-only authorization deliberately defers diagnosing-bugs skill's executable RED loop and subsequent hypothesis-testing/fix phases. No new test or product edit has run here; do not claim reproduced/RED/GREEN. Proposed tight command is `python3 -m unittest discover -s deployment/production/tests -p test_deploy.py` after tests are added on the approved implementation base. Record actual pre-fix failure from the real stage entrypoint, not a shallow source-string assertion.

Ranked predictions for that implementation checkpoint: (1) missing runtime interpolation blocks current stage before build; (2) merely reordering full Compose build still fails model interpolation; (3) after resolving identities, absent private bind paths blocks creation unless helper ran; (4) stage-only exports leave independent finish broken. Test those boundaries without production contact; they do not reopen the approved producer protocol.

## Risks / Trade-offs

- Shared custody → hard prerequisite: parent obtains explicit freeze/release and coordinates a separate owner; no concurrent edits or whole-file cherry-pick of security work.
- Duplicated Dockerfile/tag mapping in shell → keep four explicit existing build inputs and assert parity with current Compose/Dockerfiles in tests; no extra build system.
- Release tags remain mutable handles → inspect immutable IDs, pin writer/migration image references, disable implicit builds/pulls and compare actual containers before markers; do not accept env self-report as proof.
- Writer UID/GID diverges in future → fail before chown; per-role helper redesign is separate scope, not an implicit change here.
- Lifecycle directories may be prepared before final config failure → no service mutation; private idempotent directories are safe, retained, and never evidence of deployment success.
- Failed post-start identity/migration/smoke check → report phase/state, withhold new markers, preserve old evidence, no automatic rollback; ordinary migration may already have changed DB.
- Existing workflow HTTPS-failure diagnostic directly invokes Compose without derived variables → it remains best-effort and may fail interpolation. Do not broaden this fix into workflow refactoring; stage/finish diagnostics use the derived context. Mention this limitation at handoff.

## Migration Plan

No schema or data migration beyond existing ordinary deployment. After user/parent plan approval and explicit custody handoff, implement on a separate current-main feature branch preserving security decisions. Run regression RED then GREEN, focused production Python tests and real disposable Linux/Docker lifecycle tests; no production credentials or connection. Validate and archive OpenSpec, run repository checks and no-mistakes, consolidate to one commit, publish separate draft PR and verify CI on its exact final head. If security changes are not yet merged, parent must choose delivery sequencing/base explicitly rather than silently stacking or absorbing their commit. This is a delivery/custody gate, not an unresolved lifecycle design choice.

## Review status

User explicitly approved the direct Dockerfile build plus immutable runtime image selection approach on 2026-11-27. Planning is approved; no further architecture approval is required. Parent will assign implementation ownership once custody is safe. Ownership transfer and separate PR base remain coordination prerequisites; neither authorizes altering the security gate. This planning assignment makes no product edits.

Approved handoff: use the files, acceptance criteria and RED/GREEN sequence in tasks.md. Preferred base is freshly fetched remote main after security delivery has merged, so this remains a separate one-commit PR. If security is unmerged, stop for the parent to specify the exact frozen local/base commit and delivery sequence; never silently stack, copy security files, reset another workspace or absorb security history. Record the released security head and diff before taking custody, preserve all maintenance changes, and give one implementation owner the scoped files through final validation and draft delivery.

## Implementation authorization superseding planning custody assumptions

The implementation assignment explicitly selected freshly verified current main
`c911db7850259b1838f2a42d1b42c125718efc91`, not a stack on security PR278.
The user reported shared custody released/user-owned and bootstrap/deploy frozen
at `f2e2465a4148fc47ea6b5b2ad72949f64bf80fd6`, with fixture repair `abe5b22b`
separately owned. The user then authorized correcting only this task's clean,
exclusively owned prepared branch after full original-history preservation.
That correction and its preservation proofs are recorded in progress.md.

This supersedes the planning preference to wait for security merge. No security
product changes or commits are copied into this PR; the initial locking/guard
block from main is unchanged. Compatibility was verified by applying this scoped
lifecycle diff to a temporary frozen-security script and executing held stage,
allowed finish, append-lock preservation and bounded-wait rejection scenarios.
That is composition evidence, not a claim that PR278's unmerged security guards
are already shipped on main. Its bootstrap/maintenance/workflow scope remains
with its separate owner; future merge must retain both changes.
