## Why

The course pulse summary has an unwanted trailing period, and the statistics title and subtitle need modestly more breathing room.

## What Changes

- Remove only the trailing period from every populated course pulse count/date/time-zone summary.
- Increase the statistics title/subtitle gap from 0.3rem to the existing `--space-2` token (0.5rem).
- Keep all other wording, layout, empty states, API behavior, and accessibility unchanged.

## Capabilities

### Modified Capabilities

- `course-statistics`: summary punctuation and heading spacing.

## Impact

Frontend rendering and focused unit/browser regression tests only; no dependencies or API changes.
