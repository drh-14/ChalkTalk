## ADDED Requirements

### Requirement: Durable admission for new keyed signup attempts

The API SHALL count new keyed signup attempts durably before Argon2 hashing and outside the account creation rollback. The default limit SHALL remain 100 attempts per source IP per hour, including attempts rejected for invalid verification proofs. Matching successful idempotent replays SHALL retain their original response without another admission charge; conflicting reuses SHALL retain 409. Concurrent calls SHALL preserve these semantics.

#### Scenario: Invalid proofs with fresh keys

- **WHEN** a source sends 101 valid-shaped account creation requests with invalid verification proofs and fresh idempotency keys within one window
- **THEN** the first 100 return 422 and the 101st returns 429 with Retry-After, just as the unkeyed control, and failed creation cannot roll back the counter

#### Scenario: Concurrent successful matching replay

- **WHEN** concurrent matching requests share a signup idempotency key
- **THEN** they create one account and return the same stored success while counting one new attempt

### Requirement: Verification delivery cannot disclose registration

For valid verification requests admitted by rate limits, the API SHALL return the same 202 no sooner than two seconds for new and active-account addresses even when verification delivery rejects or times out. Token and keyed-result persistence failures SHALL remain distinguishable errors, not delivery failures. Delivery SHALL be bounded and SHALL NOT hold a persistence transaction while awaiting the provider. Existing token supersession, single-use and successful idempotency behavior SHALL remain intact. Tokens and keyed 202 results SHALL commit before the single delivery attempt, bounded at 750 ms and aborted at timeout. Matching keyed replays SHALL NOT resend; a fresh request is needed after a failed attempt. Timeout does not guarantee that the provider did not accept the message or promise exactly-once delivery.

#### Scenario: Delivery rejects

- **WHEN** the verification transport rejects for a new address, keyed or unkeyed
- **THEN** the public result and minimum pacing match the active-account control, with no sensitive transport details

#### Scenario: Delivery stalls

- **WHEN** the verification transport stalls
- **THEN** the request completes within the approved transport bound plus response pacing and no database transaction remains held for delivery
