# Move mobile Search after Filters

## Why

Mobile discussion tools currently read Search, New post, Filters. Put related discovery controls together by placing Search immediately after Filters, leaving New post first and desktop untouched.

## What Changes

- At the existing 850px mobile threshold, use New post → Filters → Search in both visual and DOM/tab order. Retain the existing labelled, stretched New post button and icon-only Search.
- Keep expanded search on the next full-width row and retain current search/filter/focus behavior.
- Permit the existing archived “View saved draft” label to wrap rather than clip when a filter count leaves too little room at 320px. Preserve the plus icon and at least 44px targets.
- No desktop, API, database, filtering, composer or overlay redesign.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `course-discussion-frontend`: mobile toolbar order and narrow long-label fit.

## Impact

Approved implementation scope: `apps/web/src/posts/views.tsx`, `apps/web/src/styles.css`, `apps/web/src/posts/views.test.tsx` and a focused real-browser test `tests/browser/mobile-discussion-toolbar.spec.mjs`. No dependency or public-interface changes. Preserve the approved design artifacts alongside the implementation and verification evidence.

## Approval

User visual approval confirmed on 2026-12-06: mobile New post → Filters → Search, including wrapping View saved draft at 320px; desktop unchanged. Ownership expanded to tests-first implementation, validation, OpenSpec sync/archive, full no-mistakes and one-commit draft PR delivery. No merge, ready-for-review or production actions.
