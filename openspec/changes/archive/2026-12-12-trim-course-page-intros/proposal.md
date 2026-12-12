## Why

Remove two user-identified pieces of redundant course-page introductory copy without changing either feature.

## What Changes

- Remove only “Choose Start live session, then invite people from inside it.” from the Collaboration description.
- Remove only “, separate from Q&A posts” from the Threads introduction, keeping the final period and existing role-specific follow-up sentence.
- Preserve headings, controls, privacy information, session creation/invitations, feature-disabled and archived states, Threads updates, and existing layout/styling.

## Capabilities

### Modified Capabilities

- `course-collaboration-sessions`: constrain the displayed introduction.
- `public-course-threads`: constrain the displayed introduction.

## Impact

Two frontend copy expressions, observable UI tests, and mocked desktop/mobile browser coverage. No API, database, dependencies, or architectural changes.
