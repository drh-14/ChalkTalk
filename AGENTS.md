# Working instructions

## Delegation threshold

Handle small and medium changes directly. Use the architect → user decision → planning → implementation handoff only for large changes.

A change is large when it has unresolved structural decisions or substantial implementation risk, such as introducing a service or dependency, changing data ownership or component boundaries, defining a new cross-system protocol, requiring a migration, or coordinating several independently complex subsystems. Decide this before delegating. File count and repetitive edits alone do not make a change large.

Documentation wording, formatting, examples, schema parity, and mechanical cross-file updates are direct work. Once the user has approved an API or architecture decision, apply its documentation updates directly unless implementation still requires a new structural decision.

For direct work, inspect the affected files, make the change, run focused validation, and report the result. Use the change workflow below for behavior changes regardless of size. For large work, involve the user in architecture and planning decisions, then hand the approved plan to implementation without requesting redundant approval.

An explicit user request to skip or use delegation overrides the default threshold.

## Subagent progress monitoring

When starting or resuming subagent work, create a current-chat heartbeat automation if one is not already active for this chat. Check about every 10 minutes. The heartbeat should inspect all subagents for the chat and report only actionable changes: a decision or blocker, a failed check, PR publication, final CI, or completion. Keep unchanged and non-actionable polls quiet; do not approve gates or run production operations on the user's behalf.

At each subagent completion and heartbeat, check whether any subagent is still active. Once none are active, send any final handoff that is due and delete the heartbeat. Start a new heartbeat if subagent work resumes later. If heartbeat automation is unavailable, say so rather than promising automatic updates.

## OpenSpec artifact locations

Keep all OpenSpec proposals, designs, specs, tasks, and supporting design or planning artifacts under `openspec/`, following the existing change and archive conventions. Do not create or use root `docs/design/` or any other parallel root-level design folder for OpenSpec work. General documentation unrelated to OpenSpec retains its existing locations.

## UI design guidance

Before creating or revising UI, polishing visuals or UX copy, or reviewing UI, load the installed `impeccable` skill and the relevant playbook. Apply its guidance proportionally to the affected surface; a small copy or punctuation edit does not call for a redesign. If the skill is unavailable, report the gap before proceeding.

Preserve ChalkTalk's existing identity, design tokens, and reusable primitives. Impeccable guidance is subordinate to the approved scope, accessibility, security, and project rules. Discuss material visual or UX changes with the user and share rendered mockups for approval before implementing them, following the change workflow below.

Run Impeccable tools with `DO_NOT_TRACK=1` to suppress telemetry and daily update checks. Use the existing approved tooling. Impeccable does not authorize installing hooks, fonts, dependencies, browser integrations, automatic updates, or a wholesale redesign solely to satisfy its recommendations. Keep the required real-browser tests, mocked API coverage, screenshots, and draft-PR delivery in the change workflow below.

## Change workflow

1. For product, API, database, or UI behavior changes, create or update an OpenSpec change before implementation. Complete and validate its proposal, affected specs, design, and tasks; resolve material decisions with the user before coding. Wording-only documentation, formatting, and mechanical changes that do not alter behavior do not require an OpenSpec change.
2. Before coding UI-based changes, create and share mockups of the affected user-visible states and obtain user approval. Keep mockup coverage proportional to the affected states. Use the actual current application's styling, components, and tokens as the source of truth; show only the intended changes, preserving unaffected UI without mockup drift. For material UX revisions, refresh the mockups and obtain renewed approval before implementing the affected changes. Mockups supplement rather than replace the post-implementation real-browser tests and screenshots required below.
3. Implement the approved behavior with tests written from the specifications first. Run the relevant tests and repository checks, and archive the OpenSpec change after implementation and verification.
4. For every change touching frontend code or changing UI behavior, run automated tests of the affected flows in a real browser. Mock the application's API by default; use the real API and database only when the user explicitly requests full-stack coverage. Capture a screenshot for each tested user-visible scenario in an ignored output directory, then upload and attach it in the draft pull request description; do not commit screenshots to the repository. Unit and jsdom tests supplement rather than replace browser tests. If browser testing cannot run, report the gap and ask the user before publication.
5. Commit the scoped change on a feature branch. Documentation-only changes and non-executable image, diagram, or asset changes with no product or runtime behavior impact do not require the full no-mistakes gate. Instead, run focused checks appropriate to the content: formatting, link and anchor consistency, and rendering or visual approval where applicable; report the checks performed and any limitations. Configuration, workflows, schemas, migrations, executable or generated code, behavior-changing assets, and mixed PRs still require the full gate, even when they contain no application code. For gate-required changes, address its findings and verify the final head; if the gate is unavailable or blocked, report that explicitly rather than treating other checks as a gate pass. This exemption does not waive final-head CI verification or applicable visual approval requirements.
6. Publish or update a pull request in **draft** mode. If a publication tool opens it as ready, convert it to draft immediately. Keep it in draft until the user explicitly asks to mark it ready for review.
7. Every published PR head must contain **exactly one scoped commit**, including the initial draft, intermediate updates, and no-mistakes gate-fix publications. Consolidate the scoped work and gate fixes **before every publication or push**, not after waiting for CI. Before rewriting history, preserve it in an ordinary archive branch or tag; use a lease-protected force push for existing-branch updates. Verify the published PR contains exactly one commit and revalidate CI on the final rewritten head. If a pipeline would automatically publish multiple commits, stop before publication and report the tooling blocker for a user decision; do not alter or bypass no-mistakes, its proof consumer, or internal database references merely to squash. Intermediate publications have no exception unless the user explicitly overrides this rule. Apply this rule to future publications; do not retroactively rewrite already-published multi-commit PR heads without custody of the branch.

## Pull request presentation

- Title: use `type(scope): imperative summary` (for example, `fix(statistics): include imported history in course totals`). Use a scope when it helps identify the affected feature; omit it for a cross-cutting change. Choose the type that describes the change (`feat`, `fix`, `docs`, `refactor`, `test`, or `chore`). Describe the outcome rather than the workflow or another PR.
- Description: write for a reviewer of this PR using **Summary / Changes / Validation / Limitations**. State the goal and scoped changes, checks actually run and their results, material behavior, security, or deployment risks, and unverified scenarios. Disclose skips, approved exceptions, and unfinished verification. Identify a stacked base or dependency when present, without claiming the change is already on `main`.
- When using no-mistakes, use its existing `--no-publish-intent` option to keep internal execution instructions out of public PR descriptions; validation still receives the full intent. Leave no-mistakes itself unchanged.
- After publication and each pipeline-generated description update, clean the reviewer-facing body into the sections above and update it to match the final commit and CI results. Replace raw intent, transcripts, JSON dumps, and internal recovery instructions with concise summaries and valid evidence links.
- Preserve required pipeline metadata, hidden attestations, ownership markers, and managed appendices byte-for-byte, along with screenshot attachments and issue-closing references. Link browser screenshots as PR attachments where UI behavior changed. If cleanup would alter a managed or unverifiable section, report the conflict rather than weakening gate verification. Read back the published description and verify its content and preserved evidence before handoff.

## Specification-driven tests

When changing API or database behavior, derive tests from the applicable API and database references: `documentation/api/`, `documentation/openapi.yaml`, and `documentation/database.md`. At the appropriate public seam, cover the documented success response, headers, error cases, authentication and validation rules, lifecycle behavior, and persistence constraints affected by the change.
