# Actual-app design preview evidence

> Historical design-only evidence from 2026-12-03, before implementation. The user approved it on 2026-12-06. Current implementation and validation status is recorded in `../implementation.md`; the harness here is preserved for provenance, not the production regression suite. Reproducing the original before images requires the baseline main SHA recorded in design.md.

Status: design only; visual approval pending. Product source unchanged.

## Reproduce

From the assigned workspace root, with repository lockfile dependencies installed:

```sh
node openspec/changes/archive/2026-12-06-reorder-mobile-discussion-tools/mockups/serve-mocked-app.mjs
# In a second terminal, using the project-pinned Playwright browser:
node openspec/changes/archive/2026-12-06-reorder-mobile-discussion-tools/mockups/capture.mjs
openspec validate --archived --strict --no-interactive # includes unrelated historical archive findings
```

The isolated mock server uses port 5198 with `strictPort`, the actual `apps/web` Vite app, and a mock adapter derived from the existing discussion-controls browser fixture. All HTTP API calls and the thread-events WebSocket are intercepted; no real API or database is used. The WebSocket is an idle in-memory channel, not live-event coverage. Early captures logged refused WebSocket proxy connections; final captures mock that channel explicitly. Source fixture IDs/text remain unchanged so unaffected UI comes from actual components and styling. `/__design/state` switches only the in-memory fixture between active and archived. Do not expose this local design server publicly.

`proposed.css` is preview-only injected styling. The browser harness moves existing toolbar nodes to demonstrate the intended DOM/tab order with original handlers attached. Neither operation edits product source. React must own the ordering in eventual implementation; the harness is not shipping code.

## Captures

All raw PNGs are under the ignored `test-results/mobile-toolbar-design/` directory. The gallery shows top-of-page crops via HTML only; raw files are full-page screenshots. File suffixes are `before`, `after`, `search-open`, `filters-open` for each of:

- `320-active`: ordinary New post, no active count.
- `390-active`: ordinary New post, no active count.
- `320-archived-count3`: View saved draft and a count of 3 (Questions plus two tags).
- `390-archived-count3`: same archived/count stress at 390px.

Also `851-desktop-before/after.png` and `1280-desktop-before/after.png`. Desktop before/after PNGs are byte-identical after disabling entrance animations, and measured geometry/DOM order is equal. `measurements.json` contains button order/geometry and document overflow for all six scenarios. `capture.log` records the same successful run output.

## Actual checks passed

Four mobile scenarios: DOM order create/Filters/Search (hidden search-region label appears separately in measurements); Tab create → Filters → Search; same-row targets >=44px in both dimensions; no horizontal document overflow; Search Enter focuses input; Clear stays open; Escape restores toggle focus; query survives reopen; slash focuses input; outside pointer hides it without clearing query; 851px and back retains input focus; Filters opens, remains within viewport, Escape restores trigger focus. Six screenshot pairs/states use actual components and mocked responses. Two desktop scenarios have identical measured controls and byte-identical full-page screenshots with/without mock CSS.

Initial simple reordering clipped the archived label at 320px. The proposed wrapping correction is included in the final images, giving a 66.22px row for that case; the 390px archived and ordinary rows stay 44px. This is the material visual tradeoff for approval, not a hidden implementation assumption.

## Boundaries and remaining work

This is not the implementation regression suite. Green-border visual assertions, outside-target focus assertion, maximum active count, input/Clear breakpoint variants, selected-detail/back and composer/saved-draft entry must be covered in the future test file named in `../design.md` after user approval. No production tests, no-mistakes gate, commit, push, PR, or archive is claimed or performed. Strict OpenSpec validation passed after preserving all canonical scenario names in the MODIFIED block.

T3 preview was attempted first; twice failed with “The browser is not producing screenshot frames.” The owned preview tab was closed and repository Playwright Chromium used instead. `npm ci --ignore-scripts` installed the locked dependencies without manifest/lock changes; npm reported one high and one critical audit finding. Dependency remediation is outside this design-only scope.

## Safe base preservation

See `../design.md` Base safety. Independent bundle verification evidence is at `/Users/darrenh/.t3/design-backups/mobile-toolbar-search-order-20261203T132119/evidence.txt`. No prior child worktree or other branch was edited.
