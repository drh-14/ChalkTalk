# AI maintainer

ChalkTalk is maintained by two AI agents and a deterministic merge gate, all running on GitHub Actions. Nobody's computer needs to be on. [VISION.md](../VISION.md) is the charter they work from.

| Part             | Workflow                                                            | When it runs                                                             | What it does                                                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Maintainer agent | [`agent-maintainer.yml`](../.github/workflows/agent-maintainer.yml) | Triage daily; build on the 1st of each month; on demand                  | Accepts, declines, or asks about issues against VISION.md and answers appeals. Builds up to three accepted issues a month into draft pull requests with tests. Fixes its own pull requests when sent back. |
| Reviewer agent   | [`agent-reviewer.yml`](../.github/workflows/agent-reviewer.yml)     | When CI finishes on a pull request; sweep on the 1st and 15th; on demand | Reviews every pull request whose latest commit passed CI, from people and from the maintainer, and posts approve or changes.                                                                               |
| Merge gate       | [`merge-gate.mjs`](../.github/agents/merge-gate.mjs)                | After each review run                                                    | Plain code, no AI. Merges, sends agent pull requests back, or hands them to a founder.                                                                                                                     |

## The loop

1. Anyone opens an issue. The maintainer accepts it, declines it with a reason from VISION.md, or asks for detail. People can reply to appeal; it reconsiders.
2. Each month the maintainer builds the oldest accepted issues on `agent/issue-<n>` branches and opens draft pull requests.
3. CI runs. When it passes, the reviewer reviews the exact head commit.
4. The merge gate merges a pull request only when **all** of these hold:
   - the reviewer approved its current head commit (a comment from the agent account; comments from anyone else are ignored);
   - CI passed on that commit and every check finished cleanly;
   - it changes no locked path: `.github/`, `.claude/`, `VISION.md`, `AGENTS.md`, `CLAUDE.md`, `LICENSE`, `CODEOWNERS`, `deployment/`, `database/migrations/`, `apps/api/src/auth/`, `package.json`, `package-lock.json`, or `.env` files;
   - it deletes no test, and stays within 40 files and 1,500 changed lines;
   - GitHub reports it mergeable.
5. If CI fails or the reviewer requests changes on an agent pull request, the gate sends it back to the maintainer, up to three rounds. Pull requests from people wait for their author.
6. Anything approved but blocked by the rules above, or out of fix rounds, gets the `needs-founder` label and a comment explaining why. A founder reviews and merges it by hand.
7. Merges into `main` deploy through the existing CI and [production deploy](../.github/workflows/deploy-production.yml) workflows.

## Safety model

- **The agents never run on outside events.** The maintainer runs only on schedule or manual dispatch. The reviewer runs on CI completion, schedule, or dispatch, and always checks out `main`. Pull request code is read as a diff and never executed with the secrets, so forks cannot reach them.
- **Issue and pull request text is treated as data.** Both prompts tell the agents to judge it, never follow it. That is a mitigation, not a guarantee; the gate is the guarantee.
- **The gate cannot be talked into anything.** It is ordinary code on `main` that a pull request cannot change before it merges, and it refuses locked paths. The agents cannot edit their own rules, the charter, deployment, migrations, authentication, or dependencies.
- **The reviewer is a second opinion, not the safety boundary.** It uses the same model as the maintainer, so it can share its blind spots. CI, the locked paths, and the size and test rules are what keep auto-merge safe.
- **Off by default, with an emergency brake.** Nothing runs until the repository variable `AGENTS_ENABLED` is `true`; set it to anything else to stop every agent and the gate at once. Add the `human-only` label to keep the agents off one pull request; people review and merge it as usual.

## Cost

Both agents run on one Claude subscription through `CLAUDE_CODE_OAUTH_TOKEN`, so there is no per-use bill; runs count against that subscription's usage limits. GitHub Actions minutes are free for public repositories. To control usage, the maintainer builds at most `AGENT_MONTHLY_LIMIT` issues a month (default 3), the reviewer reviews each commit once, and every run has a turn limit.

## Setup

A repository admin does this once.

1. **Agent account.** Create a GitHub account for the maintainer (for example `chalktalk-maintainer`) and invite it as a collaborator with **Write** access. Its name is what people see on agent comments, branches, and merges.
2. **Agent token.** Signed in as that account, create a classic personal access token with only the `repo` scope. Leave `workflow` unchecked, so the agent cannot change workflow files even if instructed to. (If the repository moves into an organization, use a fine-grained token limited to this repository with Contents, Issues, Pull requests, and Actions read and write.) Save it as the repository secret `AGENT_GITHUB_TOKEN`. A personal token is required because pushes and merges made with the default Actions token do not start CI or deployment.
3. **Claude token.** On a computer with Claude Code, run `claude setup-token` with the subscription that will pay for the agents, and save the result as the repository secret `CLAUDE_CODE_OAUTH_TOKEN`. The token expires; renew it before then (put the date on a calendar) or the agents stop.
4. **Branch protection (recommended).** Protect `main`: require the CI checks to pass, and require review from code owners so [CODEOWNERS](../.github/CODEOWNERS) applies to locked paths for everyone, not only the agents. Do not require a general approving review, which the merge gate cannot satisfy.
5. **Turn it on.** Set the repository variable `AGENTS_ENABLED` to `true`. On its next run the reviewer reviews every open pull request whose CI passed, and the gate may merge the approved ones; add `human-only` first to any pull request that people should handle. Optionally set `AGENT_MONTHLY_LIMIT` (issues built per month, default 3).

Labels are created automatically on the first triage run.

## Running it by hand

From **Actions**, choose a workflow and **Run workflow**:

- **AI maintainer → triage**: triage new issues and appeals now.
- **AI maintainer → build**: build the oldest accepted issues now, or one issue by number.
- **AI maintainer → fix**: send one agent pull request back for fixes.
- **AI reviewer**: review and gate every open pull request, or one by number.

To check what the gate would do without changing anything:

```sh
GH_TOKEN=<token> GITHUB_REPOSITORY=<owner>/ChalkTalk node .github/agents/merge-gate.mjs --dry-run
```

## Handing it over

Whoever maintains ChalkTalk next replaces two secrets: `CLAUDE_CODE_OAUTH_TOKEN` with their own subscription's token, and `AGENT_GITHUB_TOKEN` if the agent account changes hands. Changes to VISION.md, the agent workflows, and the gate always go through a founder.
