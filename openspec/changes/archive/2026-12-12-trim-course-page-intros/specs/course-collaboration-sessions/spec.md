## ADDED Requirements

### Requirement: Concise Collaboration introduction

The Collaboration introduction SHALL retain its explanation of live code/whiteboard work, invite-only privacy, and participant-only listing, but SHALL NOT display “Choose Start live session, then invite people from inside it.” The Collaboration heading, active-course Start live session action, creation form, invitation behavior, empty-state copy, and archived/disabled behavior SHALL remain unchanged.

#### Scenario: Member opens Collaboration

- **WHEN** a current member opens Collaboration on desktop or mobile in an active course
- **THEN** the helper sentence is absent, the existing heading and privacy description remain, and Start live session still opens the existing creation form

#### Scenario: Archived course remains read-only

- **WHEN** a current member opens Collaboration in an archived course
- **THEN** the existing archived empty-state wording remains and no Start live session action is offered
