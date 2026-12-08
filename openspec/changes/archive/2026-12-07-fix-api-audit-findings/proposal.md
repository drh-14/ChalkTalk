## Why

Four confirmed audit defects on main aecdb36b violate documented input safety, verification privacy, durable signup throttling and pagination completeness. Unauthenticated malformed requests can trigger fatal shutdown, so input classification is first priority.

## What Changes

- Classify recognized JSON parser/transport and malformed cookie errors as safe client errors without weakening unexpected unsafe-error fatal handling.
- Bound verification delivery outside persistence transactions and preserve uniform 202 pacing on delivery failure; settle the deadline/policy decision before this slice.
- Durably count new keyed signup attempts before expensive hashing without charging successful matching replays.
- Retain database timestamp precision in all three course/roster cursors using the existing exact-timestamp pattern.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `application-lifecycle`: Safe client-input failures do not initiate fatal drain.
- `authentication`: Verification delivery privacy and durable keyed signup admission.
- `course-management`: Exact timestamp cursors preserve forward pagination.

## Impact

Backend only: narrow changes to HTTP app, auth service, courses service, focused regression tests and corresponding API/OpenAPI/database references. No dependencies, migrations, frontend edits, deployment, real sends or unrelated feed changes. Deliver one scoped commit in a draft PR after strict OpenSpec validation, real disposable PG/S3 tests and full no-mistakes/final-head CI. No pending collaboration or deployment work is absorbed.
