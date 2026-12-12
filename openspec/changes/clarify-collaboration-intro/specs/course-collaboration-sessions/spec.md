## ADDED Requirements

### Requirement: Collaboration tab explains live sessions

The Collaboration tab SHALL explain that live code and whiteboard sessions are private to the creator and invitees and that the list shows only the viewer's own sessions. Its empty state SHALL say what will appear there and SHALL NOT suggest starting a session in an archived course. The former introduction-helper requirement to explain how to start a session was superseded by `trim-course-page-intros`; the active-course Start live session action and empty-state instructions remain.

#### Scenario: Member opens an empty Collaboration tab

- **WHEN** a member opens Collaboration in an active course with no sessions
- **THEN** the intro explains sessions and their privacy, the empty state explains what will appear, and the Start live session action remains available
