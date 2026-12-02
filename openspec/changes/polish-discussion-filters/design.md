# Design

## Controls

Chips and segments stay native radio/checkbox inputs inside labels (input visually hidden, still focusable), so keyboard behavior, `disabled` during duplicate review, and existing accessible names ("Show", "Sort by", "Filter by folder", "Match") are preserved. A selected chip uses the accent fill with white bold text; a selected segment uses the raised surface with bold ink text and a subtle shadow inside the sunken track; both also expose the input's checked state; focus uses the existing yellow focus ring on the label.

## Sizing

`useFilterOverlay` measures the toolbar (trigger's parent) instead of the trigger alone: width = toolbar width clamped to the viewport minus 16px margins, left = toolbar left. Vertical placement and flipping are unchanged.

## Clear all and count

Clear all resets `filter`, `folders`, `tags` and `tagMatch` through the existing `changeFilters`, keeping `sort` and `q`. The badge count is (filter ? 1 : 0) + (folders ? 1 : 0) + tags.length. The badge is `aria-hidden`; the trigger keeps the accessible name "Filters" and gets `aria-describedby` pointing at visually hidden "N active filters" text.

## Folders

Show the first six folders, plus any selected folders beyond them, then a "N more folders" button that toggles to "Show fewer folders". The existing All posts checkbox and no-folder semantics are unchanged. Manage folders remains below, its disclosure restyled as a small text link.
