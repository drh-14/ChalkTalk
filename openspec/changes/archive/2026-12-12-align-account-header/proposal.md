## Why

Account settings retains a centered 64rem navigation container while the authenticated home header uses the viewport edges. This makes shared navigation jump inward on desktop.

## What Changes

- Extend the existing home header edge alignment to account settings, retaining the existing 1.25rem horizontal padding.
- Preserve account form width, content, behavior, shared header controls, and course headers.
- Verify public DOM geometry and keyboard behavior in mocked-API Chromium at desktop and narrow widths.

## Capabilities

### Modified Capabilities

- `home-header`: account settings shares home header edge alignment rather than the previous centered-header exception.

## Impact

One scoped CSS selector and browser regression coverage. No API, database, dependency, token, or component changes.
