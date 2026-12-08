## ADDED Requirements

### Requirement: Recognized HTTP input failures remain nonfatal

The API SHALL translate recognized JSON parser/transport client failures before business processing to the existing Error envelope: JSON over 128 KiB to 413 payload_too_large, unsupported content encoding or JSON charset to 415 unsupported_media_type, malformed JSON/compressed content or request framing to 400 invalid_request. Malformed cookie percent encoding SHALL return 400 invalid_request at cookie decoding after applicable Origin checks. These client errors SHALL NOT initiate fatal drain. Unexpected or ambiguous unsafe-operation failures SHALL retain fatal handling. Responses SHALL omit sensitive input and exception details.

#### Scenario: Unauthenticated malformed body

- **WHEN** a running API receives oversized JSON, unsupported encoding/charset or corrupt compressed JSON before authentication
- **THEN** it returns the documented safe 4xx, remains ready with 200, and serves the next request without fatal exit

#### Scenario: Invalid cookie after allowed Origin

- **WHEN** an unsafe authenticated route receives an allowed Origin and malformed percent-encoded cookie
- **THEN** it returns 400 invalid_request without disclosing the cookie or stopping the process

#### Scenario: Unexpected writer error

- **WHEN** an admitted unsafe handler throws an unexpected or ambiguous server error
- **THEN** it returns the generic internal_error envelope and initiates fatal shutdown as before

#### Scenario: Malformed supported compression retains readiness

- **WHEN** the JSON parser reports malformed gzip, deflate, Brotli or a runtime-supported Zstandard body as a client error
- **THEN** the API returns 400 invalid_request without fatal drain and serves the next request; an unsupported runtime codec instead returns 415 unsupported_media_type
