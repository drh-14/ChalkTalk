## Context and approved outcome

The supplied HTTP and real-PG17 audit evidence reproduces all four defects on aecdb36b; freshly fetched main remains that SHA. This task-owned T3 worktree is based only on main. Preserve all other agents and gate custody.

## Decisions

1. Translate only recognized parser errors at the parser boundary, where their provenance is known. Cookie decoding catches URIError at its own boundary. Use existing error codes/envelopes: 413 payload_too_large, 415 unsupported_media_type, 400 invalid_request. Retain fatal handling for unexpected/ambiguous unsafe errors and existing Origin/auth order.
2. Verification delivery: user approved durable token/idempotency commit before one abortable send bounded at 750 ms (the existing password-reset budget), paced minimum-two-second 202 on delivery rejection or timeout, no resend on matching replay; a fresh request is needed after failure. Persistence errors remain errors. No outbox, new retries or exactly-once guarantee.
3. Signup: user approved per-key session advisory lock on the same checked-out connection, replay check, durable autocommit admission before hashing, then atomic creation/idempotency transaction. Creation rollback cannot undo admission. Unlock before pool release; discard the connection if unlock/rollback cleanup is uncertain. No new framework or schema. Concurrent matching successful calls serialize and replay without another charge.
4. Courses: project exact UTC timestamp strings from PG alongside Date-based public response timestamps. Encode exact timestamp in existing opaque cursor shape; comparisons/order remain full precision and UUID tie-breakers unchanged. Accept existing millisecond cursors.

## Test seams and sequence

Seams explicitly authorized in assignment: actual HTTP with lifecycle, auth HTTP/service against disposable real PG with synthetic mail, course HTTP/service against real PG microseconds, persistence/rate counters and transaction state. Vertical RED/GREEN slices: P1 input errors and fatal control; signup rollback admission/replay/concurrency; exact pagination on all routes; verification delivery after decision. Focused and broad tests, typecheck, lint, formatting, strict spec validation, then archive/sync, single commit, isolated full no-mistakes gate, draft PR and final-head CI. Use uniquely named fixture resources and clean explicit environments, no inherited real .env. Browser work only if frontend changes become necessary (not expected).

## Risks

A bounded mail attempt cannot promise provider acceptance certainty at timeout. Same-connection session lock cleanup must never return a locked or transaction-uncertain connection to the pool; test max-one pools and real overlapping connections. Old already-issued lossy cursors cannot recover already-skipped rows, but remain accepted. Unexpected server errors must not be misclassified by globally trusting status/type fields.
