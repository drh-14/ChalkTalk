// Deterministic merge gate for the ChalkTalk AI maintainer. No AI runs here:
// this script decides, from GitHub data alone, what happens to each open pull
// request into main.
//
//   review   CI passed on the head commit and the AI reviewer has not judged it yet.
//   fix      An agent pull request failed CI or got "changes"; send it back to the
//            maintainer agent (at most MAX_FIX_ROUNDS times).
//   founder  Approved, but it touches a locked path, deletes a test, is too large,
//            or ran out of fix rounds. Label it `needs-founder` for a human.
//   merge    The AI reviewer approved the exact head commit, CI and every check
//            passed, no locked path changed, and GitHub reports it mergeable.
//   wait     Anything else (CI running, author has changes to make, ...).
//
// Usage: GH_TOKEN=... GITHUB_REPOSITORY=owner/repo node merge-gate.mjs
//          [--plan]      print the pull requests awaiting AI review as JSON, change nothing
//          [--dry-run]   report decisions, change nothing
//          [pr ...]      only these pull requests

import console from "node:console";
import process from "node:process";

export const REVIEW_MARKER =
  /<!-- chalktalk-review sha=([0-9a-f]{40}) verdict=(approve|changes) -->/;
export const FIX_MARKER = "<!-- chalktalk-fix-requested";
export const MAX_FIX_ROUNDS = 3;
export const LIMITS = { files: 40, lines: 1500 };

// Paths the AI maintainer may never change on its own: its own rules and
// workflows, the project charter, deployment, schema migrations,
// authentication, dependencies, and secrets.
const LOCKED = [
  [/^\.github\//, "GitHub workflows and agent configuration"],
  [/^\.claude\//, "agent configuration"],
  [/^(VISION|AGENTS|CLAUDE)\.md$/, "project charter and agent rules"],
  [/^LICENSE/, "license"],
  [/(^|\/)CODEOWNERS$/, "code owners"],
  [/^deployment\//, "deployment"],
  [/^database\/migrations\//, "database migrations"],
  [/^apps\/api\/src\/auth\//, "authentication"],
  [/(^|\/)package(-lock)?\.json$/, "dependencies"],
  [/(^|\/)\.env/, "environment files"],
];
const TEST_FILE = /(^tests\/|\.test\.[cm]?[jt]sx?$|\.spec\.[cm]?[jt]sx?$)/;

export function lockedReason(path) {
  return LOCKED.find(([pattern]) => pattern.test(path))?.[1];
}

const byAgent = (comments, agentLogin) =>
  comments.filter((comment) => comment.user?.login === agentLogin);

/** The latest AI review verdict for `sha`, counting only the agent account's comments. */
export function latestVerdict(comments, agentLogin, sha) {
  let verdict;
  for (const comment of byAgent(comments, agentLogin)) {
    const match = REVIEW_MARKER.exec(comment.body ?? "");
    if (match && match[1] === sha) verdict = match[2];
  }
  return verdict;
}

export function fixRounds(comments, agentLogin) {
  return byAgent(comments, agentLogin).filter((comment) =>
    comment.body?.includes(FIX_MARKER),
  ).length;
}

/** Decide what happens to one pull request: { action, reasons }. */
export function evaluate({
  pr,
  files,
  ciRuns,
  checkRuns,
  comments,
  agentLogin,
  limits = LIMITS,
}) {
  const sha = pr.head.sha;
  const agentBranch =
    pr.head.ref.startsWith("agent/") &&
    pr.head.repo?.full_name === pr.base.repo.full_name;
  const sendBack = (reason) =>
    !agentBranch
      ? { action: "wait", reasons: [`${reason}; waiting for the author`] }
      : fixRounds(comments, agentLogin) >= MAX_FIX_ROUNDS
        ? {
            action: "founder",
            reasons: [`${reason} after ${MAX_FIX_ROUNDS} fix rounds`],
          }
        : { action: "fix", reasons: [reason] };

  const ci = ciRuns
    .filter((run) => run.name === "CI" && run.head_sha === sha)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  if (!ci || ci.status !== "completed")
    return { action: "wait", reasons: ["CI has not finished"] };
  if (ci.conclusion !== "success") return sendBack(`CI ${ci.conclusion}`);

  const verdict = latestVerdict(comments, agentLogin, sha);
  if (!verdict)
    return { action: "review", reasons: ["CI passed; awaiting AI review"] };
  if (verdict === "changes") return sendBack("AI review requested changes");

  if (checkRuns.some((run) => run.status !== "completed"))
    return { action: "wait", reasons: ["checks still running"] };
  const failed = checkRuns.filter(
    (run) => !["success", "neutral", "skipped"].includes(run.conclusion),
  );
  if (failed.length)
    return {
      action: "wait",
      reasons: failed.map((run) => `check ${run.name} ${run.conclusion}`),
    };

  const blockers = [];
  for (const file of files) {
    for (const path of [file.filename, file.previous_filename].filter(
      Boolean,
    )) {
      const reason = lockedReason(path);
      if (reason) blockers.push(`${path} is locked (${reason})`);
    }
    if (file.status === "removed" && TEST_FILE.test(file.filename))
      blockers.push(`${file.filename} deletes a test`);
  }
  if (files.length > limits.files)
    blockers.push(
      `${files.length} files exceeds the ${limits.files}-file limit`,
    );
  const lines = pr.additions + pr.deletions;
  if (lines > limits.lines)
    blockers.push(
      `${lines} changed lines exceeds the ${limits.lines}-line limit`,
    );
  if (blockers.length)
    return { action: "founder", reasons: [...new Set(blockers)] };

  if (pr.mergeable !== true)
    return {
      action: "wait",
      reasons: [`not mergeable yet (${pr.mergeable_state})`],
    };
  return {
    action: "merge",
    reasons: ["AI-approved, CI green, no locked paths"],
  };
}

// ---------------------------------------------------------------- GitHub I/O

async function main(argv) {
  const token = process.env.GH_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo)
    throw new Error("GH_TOKEN and GITHUB_REPOSITORY are required");
  const plan = argv.includes("--plan");
  const dryRun = plan || argv.includes("--dry-run");
  const only = argv.filter((arg) => /^\d+$/.test(arg)).map(Number);
  const log = (line) => (plan ? console.error(line) : console.log(line));

  async function github(path, init = {}) {
    const response = await globalThis.fetch(`https://api.github.com${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
    });
    if (!response.ok)
      throw new Error(
        `${init.method ?? "GET"} ${path}: ${response.status} ${await response.text()}`,
      );
    return response.status === 204 ? null : response.json();
  }
  async function all(path, key) {
    const items = [];
    for (let page = 1; ; page++) {
      const body = await github(
        `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`,
      );
      const batch = key ? body[key] : body;
      items.push(...batch);
      if (batch.length < 100) return items;
    }
  }
  const comment = (number, body) =>
    github(`/repos/${repo}/issues/${number}/comments`, {
      method: "POST",
      body: JSON.stringify({ body }),
    });

  const agentLogin = (await github("/user")).login;
  const listed = only.length
    ? await Promise.all(
        only.map((number) => github(`/repos/${repo}/pulls/${number}`)),
      )
    : await all(`/repos/${repo}/pulls?state=open&base=main`);
  const toReview = [];

  for (const { number } of listed) {
    const pr = await github(`/repos/${repo}/pulls/${number}`);
    if (pr.state !== "open" || pr.base.ref !== "main") continue;
    if (
      pr.labels.some(
        (label) =>
          label.name === "human-only" || label.name === "needs-founder",
      )
    ) {
      log(`#${number}: skipped (labeled human-only or needs-founder)`);
      continue;
    }
    const sha = pr.head.sha;
    const [files, ciRuns, checkRuns, comments] = await Promise.all([
      all(`/repos/${repo}/pulls/${number}/files`),
      all(`/repos/${repo}/actions/runs?head_sha=${sha}`, "workflow_runs"),
      all(`/repos/${repo}/commits/${sha}/check-runs`, "check_runs"),
      all(`/repos/${repo}/issues/${number}/comments`),
    ]);
    const decision = evaluate({
      pr,
      files,
      ciRuns,
      checkRuns,
      comments,
      agentLogin,
    });
    log(`#${number}: ${decision.action} - ${decision.reasons.join("; ")}`);
    if (decision.action === "review")
      toReview.push({
        pr: number,
        sha,
        fork: pr.head.repo?.full_name !== pr.base.repo.full_name,
      });
    if (dryRun) continue;

    if (decision.action === "merge") {
      if (pr.draft)
        await github("/graphql", {
          method: "POST",
          body: JSON.stringify({
            query:
              "mutation($id:ID!){markPullRequestReadyForReview(input:{pullRequestId:$id}){clientMutationId}}",
            variables: { id: pr.node_id },
          }),
        });
      await github(`/repos/${repo}/pulls/${number}/merge`, {
        method: "PUT",
        body: JSON.stringify({
          merge_method: "squash",
          sha,
          commit_title: `${pr.title} (#${number})`,
        }),
      });
      await comment(
        number,
        `Merged by the ChalkTalk AI maintainer: the AI review approved \`${sha.slice(0, 7)}\`, CI passed, and no locked paths changed.`,
      );
    } else if (decision.action === "founder") {
      await github(`/repos/${repo}/issues/${number}/labels`, {
        method: "POST",
        body: JSON.stringify({ labels: ["needs-founder"] }),
      });
      await comment(
        number,
        `The AI maintainer will not merge this on its own. A founder needs to review it:\n\n${decision.reasons.map((reason) => `- ${reason}`).join("\n")}`,
      );
    } else if (decision.action === "fix") {
      const marker = `${FIX_MARKER} sha=${sha} -->`;
      if (
        comments.some(
          (c) => c.user?.login === agentLogin && c.body?.includes(marker),
        )
      )
        continue;
      await github(
        `/repos/${repo}/actions/workflows/agent-maintainer.yml/dispatches`,
        {
          method: "POST",
          body: JSON.stringify({
            ref: "main",
            inputs: { mode: "fix", pr: String(number) },
          }),
        },
      );
      await comment(
        number,
        `${marker}\nSent back to the maintainer agent: ${decision.reasons.join("; ")}.`,
      );
    }
  }
  if (plan) console.log(JSON.stringify(toReview));
}

if (process.argv[1]?.endsWith("merge-gate.mjs")) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
