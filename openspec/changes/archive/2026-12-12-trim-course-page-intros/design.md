## Context and decision

This is an approved, narrow refinement of two existing Operate surfaces used by course members. Preserve the incumbent identity and all interaction behavior. Remove the conditional Collaboration helper sentence rather than removing its paragraph or changing controls. Remove the Threads comparison clause from the shared introduction while preserving its role-dependent suffix.

## Non-goals

No redesign, feature phaseout, polling changes, API/database work, or changes from other unmerged branches. The broader collaboration direction does not authorize feature removal.

## Verification

Write rendered-behavior tests before implementation and demonstrate RED, then GREEN. Exercise mocked Collaboration and Threads pages in Chromium at desktop and mobile sizes, retain relevant headings/actions/privacy/archived behavior, and capture each visible scenario. Run focused unit tests, typecheck, lint, formatting, strict OpenSpec validation, and the full no-mistakes gate. Archive after local verification; publish one commit in a draft PR and verify its final head/checks.
