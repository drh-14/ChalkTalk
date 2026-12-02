## 1. Review and exclusive handoff prerequisites

- [x] 1.1 Record explicit user approval of direct Dockerfile builds and the finalized plan; verified in the 2026-11-27 user instruction. No additional architecture approval is required.
- [x] 1.2 Obtain explicit security-owner freeze after gate custody release and guarded synchronization; record authoritative head, safe edit slot and PR base. Verify the security pending decision is resolved by its owner/user, never by this task.
- [x] 1.3 On the approved isolated feature branch, read current instructions and compare frozen deploy/security deltas with inspected c911db78; verify no others' changes are overwritten and no bootstrap/maintenance/workflow edits enter the diff.

## 2. Tests first: real deployment entrypoint RED

- [x] 2.1 Extend deployment/production/tests/test_deploy.py fixtures to materialize release inputs, strictly enforce runtime Compose lifecycle interpolation, support direct builds/image IDs/effective UID-GID discovery/sudo helper/container env inspections, and log argument/env order. Explicitly remove inherited LIFECYCLE_RELEASE_ID and all three role digest variables in primary cases. Verify fixtures do not default missing identities to success.
- [x] 2.2 Add fresh stage followed by fresh finish and repeat via actual deploy.sh, plus streamed bash -s execution; assert real inspected IDs and exact SHA, helper path/root/UID/GID, build-before-config, setup-before-start, immutable runtime selections and no implicit builds/pulls. Run `python3 -m unittest discover -s deployment/production/tests -p test_deploy.py` against unchanged script; record expected RED for missing runtime interpolation/build preparation, not fixture/setup errors.
- [x] 2.3 Add failure matrix before implementation: failed build/inspect, empty/malformed/zero digest, stale inherited/shared-env identities, numeric/root/mismatched UID-GID, failed/unsafe setup, failed config, main moving during build, wrong/missing/ambiguous container, actual image vs advertised identity mismatch, missing discovery tags and finish with unset variables. Verify each failure asserts no new pending/success marker and no writer startup where failure is pre-start.
- [x] 2.4 Retain existing regression assertions: Docker >=28, exact clean checkout/current main, serialized stages, migration/worker/collaboration failure diagnostics, stdin protection, provider smoke failure, stale pending/success, restore without duplicate email and unchanged-service forced recreation. Add security held-stage/allowed-finish and append-lock/bounded-wait checks on frozen base. Verify RED evidence exercises behavior, not just source-string matching.

## 3. Minimal implementation GREEN

- [x] 3.1 Replace pre-identity runtime config/build with exact-release direct Docker builds and release-qualified discovery tags; inspect and strictly validate IDs and common effective non-root UID/GID without application startup or network. Verify entrypoint build/inspection tests GREEN and mapping parity with production Compose/Dockerfiles.
- [x] 3.2 Bind one lifecycle root, exact SHA and role IDs; invoke exact-release setup-lifecycle.sh through noninteractive root execution with stdin detached before runtime config/start. Verify stale env override, private storage arguments, setup failure and no-hold/evidence-cleanup regressions GREEN.
- [x] 3.3 Pin Compose api/migrate and worker/collaboration image selection to required immutable IDs, web to release-qualified built tag; retain runtime model/anchors/mounts/grace/dependencies and use no-build/no-pull startup. Verify actual resolved image references and existing migration checks GREEN.
- [x] 3.4 Reconstruct identity context before any runtime Compose query in fresh finish/repeat, and independently verify actual writer images/env/state/provenance before marker or successful-repeat acceptance. Verify no finish rebuild/provision/start, missing tag fail-closed, mismatched container rejection and restore-without-email tests GREEN.
- [x] 3.5 Update only relevant production lifecycle host-integration instructions to describe actual automated callsite and common UID/GID limitation, replacing now-stale no-callsites-integrated wording. Verify documentation matches executable sequence and explicitly does not claim replacement activation/fencing.

## 4. Integration and verification

- [x] 4.1 Run `bash -n deployment/production/deploy.sh deployment/production/setup-lifecycle.sh`; full focused production Python deployment/guard/workflow tests and frozen security regressions. Record commands/counts and ensure existing migration/provider/HTTPS-stage-finish semantics survive.
- [x] 4.2 On disposable Linux Docker only, run `node --test deployment/production/tests/lifecycle.test.mjs` (existing real private mount/fsync/non-root/signal coverage), and add/run focused entrypoint integration exercising real Compose parsing with initially unset lifecycle vars and actual built disposable role image IDs. Verify resulting container .Image and env agree, read-only requests and writable private evidence, retained files and unsafe-path rejection, without production services/credentials or real provider smoke.
- [x] 4.3 Run applicable repository formatting/lint/tests and strict OpenSpec validation; inspect scoped diff. Report unsupported checks honestly and resolve blockers before publication rather than treating a stub harness as full Docker acceptance.

## 5. Eventual separate draft delivery (not planning authorization)

- [x] 5.1 After implementation verification, archive this change using OpenSpec skill and validate archived/synced artifacts; confirm all planning/support artifacts remain under openspec and no unrelated files enter the commit.
- [ ] 5.2 Run complete no-mistakes workflow on scoped branch, address findings without bypass, consolidate implementation/gate fixes into one commit and verify final head. Report ask-user gates to parent/user; do not expand into security or replacement work.
- [ ] 5.3 Publish a separate draft PR, link it immediately, and verify exactly one commit and passing required CI on exact final SHA; update Intent/What Changed/Risk Assessment/Testing with actual results and remaining diagnostic limitation. Do not deploy, rerun failed production Actions, change settings or mark PR ready.
