# Implementation verification

## Provenance and safety

Based only on freshly fetched main `aecdb36b07b789c52d6893eb27025f96adbc8215`; remote main independently rechecked unchanged. No pending collaboration/VM/docs branch was merged or edited. Task-owned disposable PostgreSQL 17.11 and SeaweedFS 4.48 used loopback ports, unique Compose projects/volumes, 768 MiB / 2 CPU bounds, synthetic credentials and clean explicit environments. Mail/providers were mocked; no real sends, production contact, inherited real .env, host privilege/daemon changes or shared-container changes. Only lockfile-pinned dependencies installed via `npm ci --ignore-scripts`.

## RED and GREEN

- HTTP/lifecycle: new suite initially failed seven malformed-input cases with 500. After narrow parser-boundary/cookie decoding classification, 20 focused HTTP/lifecycle cases passed. A separate actual child process stays ready/serves subsequent requests for oversized JSON, unsupported encoding/charset, corrupt gzip, malformed JSON and malformed cookie; a genuine unsafe failure still exits 1. Service errors carrying parser-like fields retain fatal handling.
- Signup: real PG default-limit regression failed at fresh-key attempt 101 (422 instead of 429); concurrent failed keys also escaped throttling. Keyed and unkeyed controls now return 100 x 422 then 429 with Retry-After and exactly 100 Argon2 calls. Real overlapping connections block on the proof row/advisory locks, return one successful result for matching replays, reject conflicts, preserve durable failed admissions and leave no advisory locks or transactions. A max-one pool also works. Injected unlock/rollback failures discard the real PG backend; cleanup uncertainty surfaces as a server failure rather than the original validation error.
- Verification: keyed/unkeyed new-address rejection initially returned 500 versus active-account paced 202. Approved 750 ms post-commit attempts now preserve minimum-two-second 202 on rejection/stall, do not resend matching keyed results, and retain a usable token. During delivery, real PG observers see the committed token/keyed 202 and no held transaction. The deliberately non-cooperative test sender is aborted, the request still completes, and its late rejection is observed. Persistence errors remain generic 500, not swallowed delivery errors.
- Pagination: equal and differing nonzero microseconds initially yielded empty subsequent pages; millisecond control passed. All three authenticated routes now traverse every row once in exact descending timestamp/UUID order with page size one, retaining legacy cursor acceptance, scope/filter validation and authorization. Public response timestamps remain millisecond-based. No feed changes.
- Extra stalled-send/overlap/cleanup regressions were also replayed against original main AuthService: all five selected desired-behavior tests failed. Final focused new-regression run passed 26/26; after the final lint-compliant cleanup propagation revision, auth suite passed 11/11 again.

## Broader checks

- Full unit/jsdom/API/real-PG/local-S3 run: **2,096 passed, 10 skipped**, 169 files passed and one skipped, 309.8 seconds. The final cleanup propagation revision received the focused auth rerun above; no claim that this earlier full run alone certifies the final gate head.
- The 10 skips remain six optional Mailpit SMTP capture cases and four opt-in k6 fixed-port fixture cases. No real-provider or shared fixed-port access was used to fill them.
- `npm run typecheck`, `npm run lint`, `npm run format:check`, `git diff --check`: passed after the final revision.
- `openspec validate --all --strict`: 56 passed, zero failed before archival (long-requirement informational notes only); archive performs spec sync and validation.
- Runtime: local Node 26.7.0, whereas CI declares Node 22. Final CI is required separately. Backend-only changes; no frontend/browser screenshots required.

Local raw logs/JSON and RED probes are retained under the task evidence directory outside the repository; a harness-only interrupted broad invocation is not used as passing evidence. Publication/no-mistakes/final-head CI and fixture cleanup remain delivery tasks, not certified by this implementation report.

## Final P1 compression-matrix closure

A focused supported-codec check found that the initial codec-code allowlist still classified corrupt Brotli (and Zstandard on Node 26) as an unexpected server error. The real lifecycle probe returned 500/internal_error, readiness 503 and exit 1. The strengthened HTTP/process tests were RED (3 failures, 13 passing controls) before the correction. JSON parser callback classification now accepts body-parser's exposed client 400 declarations, rather than relying on gzip-specific error codes; this trust is confined to that parser boundary, before any business handler. Unknown/server parser errors still propagate, and a service error carrying `status: 400, expose: true` remains a fatal generic server error.

The matrix now includes malformed gzip, deflate, Brotli, runtime-supported Zstandard (415 when the runtime lacks that codec), malformed JSON, oversized JSON, unsupported encoding/charset and invalid cookie encodings. The correct public AuthService method is injected with a typed `Pick` in control fixtures, preventing a future obsolete-method false positive. The real process stays ready and serves the next request for each client case, then exits 1 for the deliberately injected unsafe service failure.

Latest focused run: **30 passed**. Latest single broad run after the correction: **2,100 passed, 10 optional skipped** (169 files passed, one skipped), 304.49 seconds, real disposable PostgreSQL/S3. Typecheck, lint, formatting, diff check and strict specs also passed. Raw RED/GREEN and broad JSON logs remain in the task evidence directory; no production, provider or user data was used. Gate/final-head CI is separately required for publication of this corrected tree.
