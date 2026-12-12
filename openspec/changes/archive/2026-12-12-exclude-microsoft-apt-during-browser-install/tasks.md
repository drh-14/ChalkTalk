## 1. Specification and source evidence

- [x] 1.1 Verify fresh main, failing CI log, runner installer, and current Microsoft configuration package; record evidence and validate the complete proposal/spec/design before coding.

## 2. Tests-first implementation

- [x] 2.1 Execute a disposable-filesystem regression of the parsed workflow shell and observe the Microsoft-refresh failure before implementing the source exclusion.
- [x] 2.2 Implement the narrow inline disable/restore helper and verify success, failure, interruptions, absent sources, precise matching, unsafe formats, unrelated sources, metadata restoration, and unchanged installer arguments through executable tests.
- [x] 2.3 Verify pinned Playwright OS packages do not require the Microsoft feed and run focused formatting/lint/workflow checks without altering dependency manifests or local APT settings.

## 3. Delivery verification

- [x] 3.1 Strictly validate and archive the verified OpenSpec change, then strictly validate the resulting main spec.

Publication follows the required full no-mistakes gate. A draft PR, single final commit, preserved managed attestations, and exact-head hosted CI verification remain delivery obligations, not claims made by this implementation checklist.
