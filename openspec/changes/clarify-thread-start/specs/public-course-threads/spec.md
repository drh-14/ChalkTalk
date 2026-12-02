## ADDED Requirements

### Requirement: Threads explain how to start a conversation

The Threads tab SHALL show a short explanation of what Threads are for. Staff of an active course SHALL see a "New thread" button at the top, and its empty state SHALL point to it. Students SHALL see wording that staff create threads and members start conversations inside one; no board-creation control SHALL be shown to them.

#### Scenario: Student sees an empty Threads tab

- **WHEN** a student opens Threads in an active course with no boards
- **THEN** the page explains Threads and that staff create them, with no creation button

#### Scenario: Staff sees the start action

- **WHEN** staff opens Threads in an active course
- **THEN** a "New thread" button is visible beside the explanation
