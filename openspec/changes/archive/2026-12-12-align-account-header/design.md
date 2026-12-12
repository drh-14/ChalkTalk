## Context

Operate-mode refinement: shared navigation supports the account task while the central settings form remains the primary content. AppBar uses the home variant on /home and /account. The home variant limits its inner width to 64rem, with an existing adjacent .home-shell override removing the cap only on /home. AccountPage renders an adjacent .account-page main. Course headers use their own layout.

## Decision

Add .account-page to the existing home-variant adjacent-main max-width override. Reuse the existing 1.25rem padding and all controls. This is narrower than removing the shared max-width or redesigning AppBar variants. No markup or focus order changes are needed.

## Non-goals

No content layout, copy, form behavior, notification layout, global tokens, course navigation, product context files, or unrelated changes.

## Verification

Compare rendered brand and right action edges against /home at 1440, 390 and 320px. Assert the account main retains its centered 64rem cap, inputs and controls remain visible, header height is unchanged, and the existing keyboard menu open/dismiss/focus behavior works without horizontal overflow. Capture screenshots for normal and narrow account states. Existing account/App unit tests supplement browser checks.
