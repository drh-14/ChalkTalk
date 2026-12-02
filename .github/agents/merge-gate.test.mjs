import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_FIX_ROUNDS, evaluate, lockedReason } from "./merge-gate.mjs";

const SHA = "a".repeat(40);
const OLD = "b".repeat(40);
const AGENT = "chalktalk-maintainer";
const repo = { full_name: "org/ChalkTalk" };
const review = (verdict, sha = SHA, login = AGENT) => ({
  user: { login },
  body: `Looks good.\n<!-- chalktalk-review sha=${sha} verdict=${verdict} -->`,
});
const fixRequest = () => ({
  user: { login: AGENT },
  body: `<!-- chalktalk-fix-requested sha=${OLD} -->`,
});

function input({ pr, ...overrides } = {}) {
  return {
    pr: {
      head: { sha: SHA, ref: "agent/issue-12", repo },
      base: { repo },
      additions: 40,
      deletions: 10,
      mergeable: true,
      mergeable_state: "clean",
      ...pr,
    },
    files: [{ filename: "apps/web/src/threads/views.tsx", status: "modified" }],
    ciRuns: [
      {
        name: "CI",
        head_sha: SHA,
        status: "completed",
        conclusion: "success",
        created_at: "2026-12-01T10:00:00Z",
      },
    ],
    checkRuns: [{ name: "verify", status: "completed", conclusion: "success" }],
    comments: [review("approve")],
    agentLogin: AGENT,
    ...overrides,
  };
}
const decide = (overrides) => evaluate(input(overrides)).action;

test("merges an AI-approved pull request with green CI and no locked paths", () => {
  assert.equal(decide(), "merge");
});

test("waits while CI runs and asks for review once CI passes", () => {
  assert.equal(decide({ ciRuns: [] }), "wait");
  assert.equal(
    decide({
      ciRuns: [
        { ...input().ciRuns[0], status: "in_progress", conclusion: null },
      ],
    }),
    "wait",
  );
  assert.equal(decide({ comments: [] }), "review");
});

test("only trusts reviews of the current commit written by the agent account", () => {
  assert.equal(decide({ comments: [review("approve", OLD)] }), "review");
  assert.equal(
    decide({ comments: [review("approve", SHA, "someone-else")] }),
    "review",
  );
  assert.equal(
    decide({ comments: [review("approve"), review("changes")] }),
    "fix",
  );
});

test("uses the latest CI run for the head commit", () => {
  const runs = [
    {
      name: "CI",
      head_sha: SHA,
      status: "completed",
      conclusion: "failure",
      created_at: "2026-12-01T09:00:00Z",
    },
    {
      name: "CI",
      head_sha: SHA,
      status: "completed",
      conclusion: "success",
      created_at: "2026-12-01T10:00:00Z",
    },
  ];
  assert.equal(decide({ ciRuns: runs }), "merge");
});

test("sends failing agent pull requests back, and stops after the fix limit", () => {
  const failed = [{ ...input().ciRuns[0], conclusion: "failure" }];
  assert.equal(decide({ ciRuns: failed }), "fix");
  assert.equal(decide({ comments: [review("changes")] }), "fix");
  const rounds = Array.from({ length: MAX_FIX_ROUNDS }, fixRequest);
  assert.equal(decide({ comments: [...rounds, review("changes")] }), "founder");
});

test("waits for human authors instead of dispatching the agent", () => {
  const human = { pr: { head: { sha: SHA, ref: "feature/threads", repo } } };
  assert.equal(decide({ ...human, comments: [review("changes")] }), "wait");
  const fork = {
    pr: {
      head: {
        sha: SHA,
        ref: "agent/issue-1",
        repo: { full_name: "fork/ChalkTalk" },
      },
    },
  };
  assert.equal(decide({ ...fork, comments: [review("changes")] }), "wait");
});

test("hands locked paths, deleted tests, and oversized changes to a founder", () => {
  for (const filename of [
    ".github/workflows/ci.yml",
    "VISION.md",
    "AGENTS.md",
    "deployment/production/compose.yml",
    "database/migrations/099_x.sql",
    "apps/api/src/auth/service.ts",
    "package-lock.json",
    "apps/web/package.json",
    ".env.production",
  ])
    assert.equal(
      decide({ files: [{ filename, status: "modified" }] }),
      "founder",
      filename,
    );
  assert.equal(
    decide({
      files: [
        {
          filename: "docs.md",
          previous_filename: "AGENTS.md",
          status: "renamed",
        },
      ],
    }),
    "founder",
  );
  assert.equal(
    decide({
      files: [{ filename: "apps/web/src/a.test.tsx", status: "removed" }],
    }),
    "founder",
  );
  assert.equal(decide({ pr: { additions: 1400, deletions: 200 } }), "founder");
  const many = Array.from({ length: 41 }, (_, i) => ({
    filename: `apps/web/src/f${i}.ts`,
    status: "added",
  }));
  assert.equal(decide({ files: many }), "founder");
});

test("waits on failed or running checks and unmergeable pull requests", () => {
  assert.equal(
    decide({
      checkRuns: [{ name: "lint", status: "completed", conclusion: "failure" }],
    }),
    "wait",
  );
  assert.equal(
    decide({ checkRuns: [{ name: "lint", status: "queued" }] }),
    "wait",
  );
  assert.equal(
    decide({ pr: { mergeable: null, mergeable_state: "unknown" } }),
    "wait",
  );
  assert.equal(
    decide({ pr: { mergeable: false, mergeable_state: "dirty" } }),
    "wait",
  );
});

test("locks only the intended paths", () => {
  assert.equal(lockedReason("apps/web/src/app/App.tsx"), undefined);
  assert.equal(lockedReason("apps/api/src/posts/service.ts"), undefined);
  assert.equal(lockedReason("documentation/api/posts.md"), undefined);
  assert.ok(lockedReason(".claude/settings.json"));
});
