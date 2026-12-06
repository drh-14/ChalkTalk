# Mobile discussion toolbar design

## Context and current source

Inspected fetched remote main `e4ca274ddbeb588a48da2911afdad17eeb16fadb` and its `AGENTS.md` on 2026-12-03. This is a proportional presentation-only change within existing architecture, not a component-boundary or data-ownership change.

`Discussion` in `apps/web/src/posts/views.tsx` constructs keyed `toolControls`. Its mobile render array is toggle, create, filters, search; desktop is search, filters, create. `desktopTools` uses `(min-width: 851px)`. `styles.css` includes multiple toolbar rules, including a late, more-specific mobile Filters override. Change both the mobile render array and the effective grid assignments; CSS ordering alone would leave keyboard order wrong. Keep keys, refs, handlers and conditional desktop branch intact.

The canonical mobile requirement still describes icon-only New post, but actual main already has the labelled version. Existing unarchived `polish-discussion-filters` also modifies that requirement and documents the labelled button. The initial design prohibited editing/archiving that other change. On 2026-12-06 the user explicitly authorized updating only its overlapping toolbar wording to the approved text, preserving every other block and leaving that change unarchived. Before eventual archive, coordinate overlapping spec deltas so the later archive does not restore the old order. This change's delta is based on actual current UI and preserves the labelled button rather than reverting it.

## Decision proposed for approval

- Mobile columns: `minmax(0, 1fr) auto 44px`.
- Mobile DOM: create, filters, search toggle, search region. CSS columns: 1, 2, 3; search region spans row 2.
- New post takes the remaining space; keep existing colors, font, gap, icons, radii and margins. Search remains rightmost and adjacent to Filters.
- Keep all controls at least 44px in each dimension. Desktop selectors and DOM branch are unchanged.
- For a long archived label at 320px with a count badge, allow wrapping and auto height; preserve the icon at its existing size. This produces a ~66px toolbar row for the 3-count example, rather than clipped text. Standard New post remains 44px. At 390px the archived example fits in the existing 44px row. All buttons stay in one row; only the text inside the first button wraps.

Rejected: CSS `order`/grid-only reordering (tab order mismatch); fixed 44px height with nowrap (observed clipped archived label/plus at 320px); icon-only archived action or shortened label (unrequested loss of current visible wording); wrapping Search onto another row (breaks requested order/compact controls); changing desktop (out of scope).

**Approved 2026-12-06:** New post → Filters → Search, including the taller word-wrapped archived button at 320px with active filters. Implementation and one-commit draft-PR delivery were explicitly authorized. The earlier design-only boundary below records the original phase, not the current authorization.

## Behavioral invariants

Retain existing search label, aria-expanded/controls, query retention, live-search semantics, Clear behavior, green expanded border, slash shortcut, Escape return focus and outside-pointer dismissal without focus theft. Preserve breakpoint input/Clear focus restoration and stable refs. Preserve the nonmodal Post filters dialog, active count's screen-reader description, initial focus, Escape/close return focus, outside dismissal and viewport-bounded toolbar-aligned geometry. Do not rewrite `useFilterOverlay.ts`; its positioning already measures the entire toolbar. Preserve archived saved-draft behavior and deleting/loading disablement.

## Mockup construction and evidence

See `mockups/README.md` and `mockups/gallery.html`. Run the actual unmodified main app in Vite, with all `/api/v1/` requests intercepted by an in-process fixture adapter based on `tests/browser/course-discussion-controls.spec.mjs`. No real API/database. `proposed.css` is injected only in the browser. The capture harness also reorders the existing browser DOM nodes solely to illustrate tab/visual alignment; it does not edit React/HTML/product code or replace controls/handlers. This extra mock-only DOM step is explicitly needed to demonstrate keyboard order; implementation must express the order in React, not ship a DOM mutation.

Before screenshots are genuine current source; after screenshots differ only by injected mobile toolbar rules and mock-only node order. No invented restyling. PNGs and measurements live in ignored `test-results/mobile-toolbar-design/`, not committed artifacts. The source harness and manifest live under this OpenSpec change. These are design-preview checks, not a claim of production implementation verification.

## Exact implementation seams and acceptance tests

1. `apps/web/src/posts/views.tsx`: mobile keyed array only; do not alter desktop array or state/handlers.
2. `apps/web/src/styles.css`: effective mobile toolbar tracks/columns and narrow label wrapping. Consolidate only conflicting mobile toolbar assignments needed for this change; no unrelated CSS cleanup.
3. `apps/web/src/posts/views.test.tsx`: extend the existing labelled New post, archived label and mobile expansion tests near the end. Add DOM order assertions for active/archived mobile, unchanged desktop order, and resize focus behavior. Write and run failing assertions before source edits.
4. New `tests/browser/mobile-discussion-toolbar.spec.mjs`: use repository Playwright/Vite mocked-API conventions (fixture from `course-discussion-controls.spec.mjs`). Assert actual DOM order and Tab sequence create → Filters → Search at 320/390/850; same visual row, increasing x, no overlap/document overflow, each target >=44px. Test active and archived label/count 0/3, plus maximum supported count as a stress case. Assert label/icon stay inside button bounds (document overflow alone missed the initial clipped label).
5. In that browser file, test Search Enter/click focuses full-width row-2 input; query retention after Escape/reopen; slash; Clear stays open; outside dismissal retains query and clicked target focus; expanded border iff open; breakpoint 850↔851 while input or Clear focused does not strand focus. Filters opens viewport-bounded, retains count and filtering, focuses its first control, closes via Escape/Close with focus return, and outside dismissal does not steal focus. Test selected detail/back and New post/saved-draft entry without changing behavior.
6. At 851/1280 desktop, assert full input → Filters → icon-only New post, same geometry/style/screenshot baseline, no mobile toggle/wrap/overflow. Capture each user-visible scenario after implementation; upload to eventual draft PR.
7. Focused Vitest/browser suite, typecheck, lint, formatting, strict OpenSpec validation, then authorized downstream no-mistakes/draft delivery workflow. Archive only after implementation/verification. This task stops at visual approval.

## Base safety

The assigned workspace branch `t3/mobile-toolbar-search-order` was clean, newly created/renamed for this task, and registered in only this workspace. Original HEAD `55e22b2da280f8654e0270b95502445bb7b1df05` contained 3 commits not reachable from fetched main. Before safe base correction, created `refs/archive/mobile-toolbar-search-order/original-head-20261203T132119` and a complete no-prerequisite bundle at `/Users/darrenh/.t3/design-backups/mobile-toolbar-search-order-20261203T132119/original.bundle`. Imported that archive ref into an independent bare repository, compared all 175 reachable commit IDs with the source, and ran `fsck --full`. Only then reset this clean exclusive branch to fetched main. The initial bare clone did not auto-import the non-head archive ref; explicit bundle fetch fixed that, and verification completed before reset. Other branches/worktrees were not changed.

## Implementation handoff, 2026-12-06

The user authorized implementation through full no-mistakes and exact-final-head CI in this existing owned workspace, draft only. Current remote main remained at the inspected baseline; no additional reset/rebase was necessary. Before edits, all 33 approved artifact/evidence files were archived and independently SHA-256 compared against their bundle contents under `/Users/darrenh/.t3/design-backups/mobile-toolbar-approved-20261206T172946/`. The original named Git archive ref and independently verified complete-history bundle remain intact.

See `implementation.md` for executed RED/GREEN evidence and downstream delivery status. The existing overlay regression assertions in `tests/browser/filter-panel.spec.mjs` necessarily follow the approved mobile order, and `package.json` adds the focused browser file to the existing CI mocked-browser command. Neither change adds a dependency or redesigns behavior.

The older `polish-discussion-filters` mobile-toolbar requirement is synchronized to this approved toolbar contract under the explicit 2026-12-06 clarification. All content outside that one requirement block is byte-preserved, and that older change remains active.
