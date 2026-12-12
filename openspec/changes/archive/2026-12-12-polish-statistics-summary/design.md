## Context

The user approved two small visual changes to the existing Statistics page. The pulse summary is rendered in one shared JSX path; heading subtitle margins are shared by Course pulse and Activity.

## Decisions

Remove the literal terminal period in that shared summary rendering, preserving dynamic count, date, and time-zone formatting. Set the heading paragraph's top margin to `var(--space-2)`, a modest increase from 0.3rem to 0.5rem without restructuring the layout.

## Verification

The agreed observable seams are rendered CourseStatistics text (mocked fetch) and the real browser Statistics page (mocked HTTP API). First demonstrate a failing exact-summary assertion, implement punctuation, then demonstrate a failing browser title/subtitle gap assertion and implement spacing. Cover singular/plural and alternate dates/time zones; retain the no-questions empty state. Browser scenarios run at desktop and mobile widths, assert the 8px default-token gap and absence of horizontal overflow, and capture each scenario. Run frontend tests, typecheck, lint, formatting, strict OpenSpec validation, and the full no-mistakes gate. Archive this change after implementation verification.

## Non-goals

No redesign, unrelated text edits, data changes, dependencies, full-stack testing, deployment, or shared runtime configuration changes.
