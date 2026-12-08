## ADDED Requirements

### Requirement: Exact forward course and roster cursors

User-course, organization-course and course-member listing cursors SHALL preserve the database timestamp precision used for ordering and tuple comparison. Equal microsecond timestamps SHALL use the existing descending UUID tie-breaker; different submillisecond timestamps SHALL retain their true order. Opaque cursor fields/scope/filter binding, accepted legacy millisecond timestamps, public response timestamps, authentication, role and query validation SHALL remain unchanged. No feed pagination change is included.

#### Scenario: Microsecond ties and adjacent timestamps

- **WHEN** unchanged course or roster rows have equal or different nonzero microsecond timestamps and a client traverses with small pages
- **THEN** every eligible row appears once in descending timestamp/UUID order, with no omissions or duplicates

#### Scenario: Legacy cursor and foreign scope

- **WHEN** a client supplies a valid existing millisecond cursor or a cursor bound to another scope/filter
- **THEN** the former remains accepted and the latter remains 400 invalid_request
