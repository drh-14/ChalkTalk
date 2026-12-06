# Implementation and verification evidence

## Approved scope

Approval confirmed 2026-12-06: mobile New post → Filters → Search, including wrapped View saved draft at 320px; desktop unchanged. Implementation through validation and one-commit draft PR was authorized. No merge, ready-for-review or production action is authorized.

## Changes

- Mobile keyed render array in `apps/web/src/posts/views.tsx` now places create, Filters, Search toggle, then the search region. Existing keys, refs, state and handlers remain unchanged; the desktop array is untouched.
- Effective mobile grid assignments and the first track follow the approved design. Mobile create height can grow and its label wraps; its plus cannot shrink. No desktop styling changed.
- Component assertions cover active/archived DOM and Tab order, desktop semantic order, and input/Clear focus/query retention on breakpoint changes.
- New mocked-API Playwright file covers 320/390 active count 0 and archived counts 3/12 (type + folder group + ten tags), visible label/icon containment, >=44px targets, row order, overflow, Search/Filters interactions, desktop 851/1280, mobile 850, and detail/back/composer access. HTTP and thread-event WebSocket are mocked, not a real API/database.
- Existing filter-panel browser tests now assert the approved mobile order and derive overlay edges from the new first/last controls; all desktop and viewport-boundary assertions are retained.
- The existing `test:browser:mocked` package script includes the new file so the existing answer-browser CI job runs it and uploads its ignored screenshots. No manifest dependency or lockfile changes.

## Tests-first record

Before changing product source:

1. `npx --no-install vitest run apps/web/src/posts/views.test.tsx -t 'toolbar DOM and keyboard order'`: two expected failures (active/archived), actual order Search → create → Filters versus requested create → Filters → Search.
2. `npx --no-install playwright test tests/browser/mobile-discussion-toolbar.spec.mjs --workers=1 --grep '320px active' --output=test-results/playwright-mobile-toolbar`: expected failure on the same actual DOM ordering assertion.
3. Captured desktop 851/1280 screenshots and measured toolbar boxes before product edits.

After implementation:

- Focused toolbar component tests passed; the complete posts views file passed all 186 cases.
- `npx --no-install vitest run --project web`: **49 files, 647 tests passed**.
- Focused new browser suite: **10 passed**.
- Browser regression command with `mobile-discussion-toolbar.spec.mjs`, `filter-panel.spec.mjs`, `discussion-layout.spec.mjs`, `post-drafts.spec.mjs`: **44 passed**, mocked APIs. The first wider run identified three old-order geometry assertions; updating them to the approved order resolved those failures without removing boundary/desktop checks.
- `npm run typecheck`, `npm run lint`, `npm run format:check`, and scoped formatting passed. The preserved mockup scripts needed explicit Node/browser callback global declarations for repository lint.
- Strict change validation passed before sync; all 50 canonical specs and all 5 active changes passed strict validation before sync. Post-sync results are recorded below once complete.

The initially authored browser fixture used a non-UUID folder ID and targeted the wrong folders path. Correcting the fixture to the documented UUID form and actual post-folders route enables the full 12-count stress case rather than weakening the assertion. A native hidden radio is selected with focus/Space, avoiding a forced pointer action. An initially captured toggle reference was stale after unmount/remount across desktop; the component test now queries the current visible Search button. These are test-harness corrections, not additional product changes.

## Evidence and desktop comparison

PNG screenshots for every tested user-visible toolbar/search/filter/detail/composer scenario are generated under ignored `test-results/browser-screenshots/mobile-discussion-toolbar/`; RED logs, GREEN logs and pre-implementation desktop baselines are kept locally under `test-results/` and the original approved design evidence is preserved separately. No PNG is committed. The no-mistakes Test/PR phases must collect and upload the final screenshots as inline PR attachments.

Desktop DOM order and measured boxes are exactly equal to the pre-implementation baseline at 851 and 1280. Pixel comparison found only 17/42 differing pixels at the search input border (focus/antialias timing); do not describe the production before/after PNGs as byte-identical. The historical design-only CSS-injection comparisons were byte-identical as documented in their own index.

## Operational delivery status

At this pre-publication evidence snapshot, no-mistakes, PR creation and final-head CI are **pending**, not claimed passed. Their final outcomes, exact SHA, one-commit count, draft status, review state and uploaded screenshot links must be recorded in the PR and final handoff. Any gate findings/fixes must be disclosed. No unrelated audit/dependency changes are included.

## OpenSpec overlap coordination

The user explicitly approved updating only the overlapping mobile-toolbar block in unarchived `polish-discussion-filters`. That block now matches this approved contract so later archive cannot restore the old order or drop the added scenarios. All other content in that older spec delta is byte-preserved; no other file in that change is edited and the change remains unarchived.

## Archive verification

Synced the one modified canonical toolbar requirement and archived this change as `2026-12-06-reorder-mobile-discussion-tools`. The canonical block and the authorized older-change block exactly match this delta. All **50 canonical specs** and all **4 remaining active changes** pass strict validation. This archived change passes strict archived-task validation. The repository-wide archived-task audit also reports **15 pre-existing archived changes with incomplete tasks** (158 passed/15 failed); none of those older archive files was changed by this task. They are not claimed repaired or waived.
