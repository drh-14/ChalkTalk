## ADDED Requirements

### Requirement: Collaboration tab explains live sessions

The Collaboration tab SHALL explain that live code and whiteboard sessions are private to the creator and invitees, that the list shows only the viewer's own sessions, and, in an active course, how to start one. Its empty state SHALL say what will appear there and SHALL NOT suggest starting a session in an archived course.

#### Scenario: Member opens an empty Collaboration tab

- **WHEN** a member opens Collaboration in an active course with no sessions
- **THEN** the intro and empty state explain sessions, their privacy, and the Start live session action
