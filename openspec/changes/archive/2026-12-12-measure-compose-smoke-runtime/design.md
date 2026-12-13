## Context and approved scope

The user approved **dependency-fingerprint seeding only**, after phase-level investigation. The existing entrypoint fingerprints the exact Node version and root package-lock.json hash, then writes its marker only after successful npm ci. Development images previously installed dependencies directly without that marker, so fresh Docker volumes repeated four installs.

The chosen implementation moves the existing helper into the dependency build layer and invokes it with `true`, replacing the direct npm ci call in API, worker, collaboration and frontend Dockerfiles. The helper itself, marker format, dependency manifests/lockfile, service-specific volumes and runtime commands remain unchanged. COPY of bulk source remains after dependency initialization.

**Explicit exclusions:** arbitrary dependency-tree corruption detection; package/config/platform/ABI fingerprint expansion; concurrent installation locking for shared volumes; Mailpit/provider/default changes; apt resilience; cache-export changes; readiness cadence/timeouts; workflow settings; production or shared-resource cleanup. A matching marker keeps its existing trust semantics. No stronger integrity or concurrency guarantee is claimed.

## Alternatives and risks

- Duplicating fingerprint generation in four Dockerfiles risks divergence from the entrypoint. Reusing the helper avoids a second calculation/protocol.
- Skipping image installation and installing only at startup would preserve redundant fresh-volume work and make images less self-contained; rejected.
- Combining service volumes or images, skipping builds, removing matrix cases or shortening waits is not part of this change.
- A stale matching marker still has the existing limitations above. Failed npm ci on unseeded state must not publish a success marker or run the requested command.

The executable regression suite builds all four real images, initializes fresh named volumes with bind-mounted fixture manifests, observes npm invocation counts and imports actual dependencies. It repeats retained-volume startup, corrupts/removes existing marker state, replays an old Node marker, changes the root lockfile, and exercises an actual failed npm ci. Tests use only unique owned containers/volumes/tags and synthetic local fixtures. The suite runs in the existing parallel deployment-runtime CI job, avoiding placing its fallback-install validation work on the Compose smoke critical path. All existing matrix/browser commands remain enabled and unchanged.

## Diagnosis and before/after measurements

Last successful complete [main Compose smoke](https://github.com/drh-14/ChalkTalk/actions/runs/48939630140/job/150521173107), source2e87be91: whole job1486s; startup matrix1203s; npm/browser/system install37s; subsequent stack96s; browser execution32s; file/API26s; self-repair22s; teardown32s. Matrix is approximately81% of that job. Its six negative and16 positive cases all passed. Historical apt-mirror tails are a separate issue and are not changed here. Sanitized CI timings remain in diagnostics/ci-baseline.json.

The local source base was freshly verified main e2202215 (only AGENTS changes after2e87be91). Before/after runs used the same existing Colima Linux/aarch64 backend, CPU2, RAM8GiB, data disk50GiB, repository dependency lock and launcher/harness topology. The after samples record the working-tree patch digest because implementation was not yet committed. Source files were frozen within each fresh/retained pair.

The diagnostic launcher retains API/worker/collaboration/web/gateway and canonical application health predicates/deadline, excluding host-privileged monitoring. It is **not a full smoke pass**, does not exercise email delivery, and does not replace full matrix validation. A no-cache build reruns Dockerfile commands but does **not** measure a cold registry pull; existing base/runtime images and shared cache were not pruned.

| Sample / seconds                      | Before fresh | After fresh | Before retained | After retained |
| ------------------------------------- | -----------: | ----------: | --------------: | -------------: |
| Ordinary build: whole launch          |      111.844 |     127.824 |          23.650 |         23.869 |
| Ordinary build: image build/export    |       31.380 |      73.868 |           1.544 |          1.670 |
| Ordinary build: runtime check         |       16.857 |       6.223 |           0.898 |          0.945 |
| Ordinary build: application readiness |       49.178 |      33.681 |          17.106 |         17.148 |
| No-cache build: whole launch          |      171.821 |     152.095 |          54.357 |         26.163 |
| No-cache build: image build/export    |       87.157 |     100.635 |          27.527 |          2.986 |
| No-cache build: runtime check         |       18.760 |       6.060 |           1.522 |          1.258 |
| No-cache build: application readiness |       51.959 |      31.331 |          21.052 |         17.538 |

**Directly proven effect:** each before fresh-volume cycle performed one API install (~9.7s) and three overlapping worker/collaboration/web installs (~21–23s). Every after startup and every retained startup performed **zero dependency reinstalls**. Build-time installs still occur when their layers are uncached; they are not skipped.

Fresh runtime-check plus application-readiness phase time fell66.035→39.904s in one pair and70.719→37.391s in the other. Migrations/semantic/bucket preparation remained approximately1s. Fully warm startup is essentially unchanged. The ordinary after build had a dependency-layer cache miss, so its whole fresh launch was **slower** despite removing startup installs. Export/unpack variance also dominates the post-no-cache retained difference; that saving is not credited to seeding.

The no-cache fresh sample improved19.726s overall, but these are representative single samples, not a distribution, controlled hosted-runner trial or proof of a1–3minute CI saving. Build/cache lineage differs and ARM/2CPU results cannot be transferred directly to hosted Linux. Exact nested matrix-child and cold-registry-pull attribution remain unmeasured. No performance threshold was substituted for correctness.

Reproduction: set CT_TIMING_DOCKER_HOST to an explicitly approved disposable backend and run diagnostics/phase-benchmark.py, optionally CT_TIMING_UNCACHED_FIRST_BUILD=1 and CT_TIMING_LABEL=after-seeding-. Outputs are the corresponding before-seeding-* and after-seeding-* JSON files. Shared image/cache data is never pruned; only exact owned project resources/tags are removed.

## Verification and delivery boundary

See verification.md for actual RED/GREEN, complete unchanged matrix, native-browser, file/API, self-repair and repository check results. No UI source or visible behavior changed; existing screenshot-producing browser flows ran, but no new mockup or screenshot publication requirement applies.

Archive follows local implementation verification and strict validation. Full no-mistakes, one-commit draft PR and final-head CI remain mandatory delivery checks; their live outcome belongs in the PR/handoff, not an assumption inferred from this implementation archive. No publication, production operation, ready-for-review transition or merge is authorized outside that workflow.

The later PR 306 `answer-browser` correction is limited to the existing synthetic visual-viewport test. Its anchor must be measured after fonts settle, because the approved browser flow does not require the anchor to retain its pre-font-swap position. The test waits for `document.fonts.ready` after folder/input content is present; a delayed-font case exercises the ordering without assuming platform-specific fallback metrics. This changes no application behavior, dependency seeding, or original viewport assertions.

The approved portability correction uses a test-controlled font already bundled in the existing lockfile-pinned Excalidraw dependency, not an installed OS font or a new asset/dependency. Two test-only faces of the same Liberation Sans WOFF2 use controlled metrics to establish the wide fallback and delayed normal face; the regression asserts an actual loading-to-loaded transition and two-line-to-one-line geometry before exercising the unchanged viewport contract. Linux evidence is the hosted failure; local macOS passes are not Linux verification.
