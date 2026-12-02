# Proposal

## Why

On phones the New post control is a small 44px plus squeezed between Search and Filters, leaving most of the toolbar row empty. On desktop the Filters overlay overhangs the toolbar, mixes accordion headers, highlighted rows, native checkboxes and a browser-default disclosure, and grows tall enough to scroll because every folder is a row.

## What Changes

- Mobile: New post becomes a labelled "+ New post" button that stretches between Search and Filters.
- Filters overlay: aligns to the toolbar's width, uses the raised surface, and replaces accordions with always-visible sections: Show as wrapping chips, Sort by as a segmented control, folders as chips (first six plus a "more" control), and existing tag chips with Any/All as a segmented control.
- Header gains a global Clear all and an icon Close; the Filters trigger shows an active-filter count badge.
- Filtering, sorting, folder, tag, URL and duplicate-review semantics are unchanged; the tag section's own Clear all is replaced by the header control.

Approved mockups: https://claude.ai/artifact/TBHHdTywouBGzXoayVShu8

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `course-discussion-frontend`: filter overlay presentation, global Clear all and count badge, and the mobile New post button.

## Impact

Discussion toolbar and filter overlay markup/CSS in `apps/web/src/posts/views.tsx`, `useFilterOverlay.ts` and `styles.css`, with their component and browser tests. No API, database or dependency changes.
