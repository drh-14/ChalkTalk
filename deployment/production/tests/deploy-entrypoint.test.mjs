// Disposable Linux/Docker integration: real deploy entrypoint, builds, Compose,
// helper and containers; only Git/main and provider workload are synthetic.
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  writeFileSync,
  readFileSync,
  existsSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";

const run = (cmd, args, options = {}) =>
  execFileSync(cmd, args, {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    ...options,
  });
const docker = (args, options) => run("docker", args, options).trim();
const roles = ["api", "worker", "collaboration"];

function inside() {
  const root = process.env.FIXTURE_ROOT;
  const sha = randomBytes(20).toString("hex");
  const release = join(root, "releases", sha);
  const production = join(release, "deployment/production");
  const shared = join(root, "shared");
  mkdirSync(production, { recursive: true });
  mkdirSync(shared);
  mkdirSync(join(root, "bin"));
  writeFileSync(join(shared, "production.env"), "DOMAIN=fixture.invalid\n");
  copyFileSync(
    "/test/setup-lifecycle.sh",
    join(production, "setup-lifecycle.sh"),
  );
  // A fake Git public seam avoids all GitHub/production connections.
  writeFileSync(
    join(root, "bin/git"),
    `#!/bin/bash\ncase "$*" in\n 'ls-remote '*) printf '${sha}\\trefs/heads/main\\n';;\n *'rev-parse HEAD'*) echo '${sha}';;\n *'status --porcelain'*) :;;\n *) exit 1;;\nesac\n`,
    { mode: 0o755 },
  );
  const env = {
    ...process.env,
    CHALKTALK_DEPLOY_ROOT: root,
    PATH: join(root, "bin") + ":" + process.env.PATH,
  };
  for (const key of Object.keys(env))
    if (key.startsWith("LIFECYCLE_")) delete env[key];
  // The deployment must replace inherited identities rather than interpolate
  // a previous release into the production Compose model.
  env.LIFECYCLE_RELEASE_ID = "f".repeat(40);
  for (const role of roles)
    env["LIFECYCLE_" + role.toUpperCase() + "_IMAGE_DIGEST"] =
      "sha256:" + "f".repeat(64);
  writeFileSync(
    join(release, "writer.cjs"),
    `const fs=require('node:fs');const e=process.env.LIFECYCLE_EVIDENCE_DIRECTORY;if(e){const p=e+'/fixture.boot';const f=fs.openSync(p,'w',0o600);fs.writeSync(f,process.env.LIFECYCLE_RELEASE_ID);fs.fsyncSync(f);fs.closeSync(f);const d=fs.openSync(e,'r');fs.fsyncSync(d);fs.closeSync(d);try{fs.writeFileSync(process.env.LIFECYCLE_REQUEST_DIRECTORY+'/forbidden','x');process.exit(9)}catch{}}setInterval(()=>{},1000);`,
  );
  mkdirSync(join(release, "apps/api/dist/deployment"), { recursive: true });
  writeFileSync(
    join(release, "apps/api/dist/deployment/smoke.js"),
    "process.stdin.resume();\n",
  );
  for (const role of ["web", ...roles]) {
    writeFileSync(
      join(production, "Dockerfile." + (role === "web" ? "frontend" : role)),
      `FROM node:22-bookworm-slim\nLABEL fixture.role=${role}\nCOPY writer.cjs /writer.cjs\nCOPY apps /apps\nUSER node\nCMD ["node","/writer.cjs"]\n`,
    );
  }
  const digest = (role) =>
    "${LIFECYCLE_" + role.toUpperCase() + "_IMAGE_DIGEST:?required}";
  const services = {};
  services.migrate = {
    image: digest("api"),
    command: ["node", "-e", "process.exit(0)"],
  };
  for (const role of roles)
    services[role] = {
      image: digest(role),
      environment: {
        LIFECYCLE_RELEASE_ID: "${LIFECYCLE_RELEASE_ID:?required}",
        LIFECYCLE_IMAGE_DIGEST: digest(role),
        LIFECYCLE_EVIDENCE_DIRECTORY: "/evidence",
        LIFECYCLE_REQUEST_DIRECTORY: "/requests",
      },
      volumes: [
        {
          type: "bind",
          source: "${LIFECYCLE_HOST_ROOT:?required}/" + role + "/requests",
          target: "/requests",
          read_only: true,
          bind: { create_host_path: false },
        },
        {
          type: "bind",
          source: "${LIFECYCLE_HOST_ROOT:?required}/" + role + "/evidence",
          target: "/evidence",
          bind: { create_host_path: false },
        },
      ],
      depends_on: { migrate: { condition: "service_completed_successfully" } },
      network_mode: "none",
    };
  for (const role of [
    "web",
    "grafana",
    "prometheus",
    "loki",
    "alloy",
    "node-exporter",
    "node-exporter-network",
  ])
    services[role] = {
      image: "chalktalk-web:${LIFECYCLE_RELEASE_ID:?required}",
      network_mode: "none",
    };
  const composePath = join(production, "compose.yml");
  writeFileSync(
    composePath,
    JSON.stringify({ name: "ct-deploy-test-" + sha.slice(0, 12), services }),
  );
  const script = readFileSync("/test/deploy.sh", "utf8");
  const entrypoint = (phase) =>
    run("bash", ["-s", "--", phase, sha], { input: script, env });
  let expected;
  try {
    const stageOutput = entrypoint("stage");
    assert.match(stageOutput, /Release started/);
    // Finish and repeat enter through streamed bash with no lifecycle context.
    for (const key of Object.keys(env))
      if (key.startsWith("LIFECYCLE_")) delete env[key];
    assert.equal(readFileSync(join(shared, "pending.sha"), "utf8").trim(), sha);
    expected = Object.fromEntries(
      ["web", ...roles].map((role) => [
        role,
        docker([
          "image",
          "inspect",
          "--format",
          "{{.Id}}",
          `chalktalk-${role}:${sha}`,
        ]),
      ]),
    );
    const context = {
      ...env,
      LIFECYCLE_RELEASE_ID: sha,
      LIFECYCLE_HOST_ROOT: join(shared, "lifecycle"),
    };
    for (const role of roles)
      context["LIFECYCLE_" + role.toUpperCase() + "_IMAGE_DIGEST"] =
        expected[role];
    // Parse the actual full production model with disposable values, without
    // starting its external services or loading any production env/credentials.
    const config = JSON.parse(
      docker(
        [
          "compose",
          "--env-file",
          "/test/.env.example",
          "-f",
          "/test/compose.yml",
          "config",
          "--no-env-resolution",
          "--format",
          "json",
        ],
        { env: context },
      ),
    );
    for (const role of [...roles, "migrate"])
      assert.equal(
        config.services[role].image,
        expected[role === "migrate" ? "api" : role],
      );
    assert.equal(config.services.web.image, `chalktalk-web:${sha}`);
    for (const role of roles) {
      const id = docker(["compose", "-f", composePath, "ps", "-aq", role], {
        env: context,
      });
      const actual = JSON.parse(docker(["inspect", id]))[0];
      assert.equal(actual.Image, expected[role]);
      assert.equal(actual.State.Status, "running");
      assert.ok(actual.Config.Env.includes("LIFECYCLE_RELEASE_ID=" + sha));
      assert.ok(
        actual.Config.Env.includes("LIFECYCLE_IMAGE_DIGEST=" + expected[role]),
      );
      assert.equal(
        readFileSync(
          join(shared, "lifecycle", role, "evidence/fixture.boot"),
          "utf8",
        ),
        sha,
      );
      assert.equal(
        statSync(join(shared, "lifecycle", role, "evidence")).mode & 0o777,
        0o700,
      );
      assert.equal(
        statSync(join(shared, "lifecycle", role, "evidence")).uid,
        1000,
      );
    }
    // A discovery tag can change between stage and the external HTTPS check.
    // Finish must not create the success marker for that mismatched release.
    docker(["tag", expected.web, `chalktalk-api:${sha}`]);
    assert.throws(() => entrypoint("finish"));
    assert.equal(existsSync(join(shared, "deployed.sha")), false);
    docker(["tag", expected.api, `chalktalk-api:${sha}`]);
    const finishOutput = entrypoint("finish");
    assert.equal(
      readFileSync(join(shared, "deployed.sha"), "utf8").trim(),
      sha,
    );
    const repeatOutput = entrypoint("stage");
    assert.match(repeatOutput, /already marked successful/);
    entrypoint("finish");
    console.log("stage:", stageOutput.trim());
    console.log("finish:", finishOutput.trim() || "deployed marker written");
    console.log("repeat:", repeatOutput.trim());
    console.log(
      "repointed tag before finish: marker withheld; restored tag: finish accepted",
    );
    console.log(
      "Real entrypoint stage/fresh finish/repeat, private writes, immutable image/env and repointed-tag rejection passed",
    );
  } finally {
    const cleanupEnv = {
      ...env,
      LIFECYCLE_RELEASE_ID: sha,
      LIFECYCLE_HOST_ROOT: join(shared, "lifecycle"),
    };
    for (const role of roles)
      cleanupEnv["LIFECYCLE_" + role.toUpperCase() + "_IMAGE_DIGEST"] =
        expected?.[role] || "sha256:" + "1".repeat(64);
    docker(
      ["compose", "-f", composePath, "down", "--volumes", "--remove-orphans"],
      { env: cleanupEnv },
    );
    for (const role of ["web", ...roles]) {
      try {
        docker(["image", "rm", `chalktalk-${role}:${sha}`]);
      } catch (error) {
        console.error("Disposable fixture cleanup:", error.message);
      }
    }
  }
}

if (process.env.DEPLOY_TEST_INSIDE === "1") {
  inside();
} else {
  test(
    "actual deployment entrypoint prepares immutable lifecycle context in disposable Linux Docker",
    { timeout: 300_000 },
    () => {
      const temporary = mkdtempSync(join(tmpdir(), "ct-deploy-entrypoint-"));
      const token = randomBytes(6).toString("hex");
      const volume = "ct-deploy-entrypoint-" + token;
      const image = "ct-deploy-entrypoint-runner:" + token;
      try {
        const production = resolve(import.meta.dirname, "..");
        for (const file of [
          "deploy.sh",
          "setup-lifecycle.sh",
          "compose.yml",
          ".env.example",
        ])
          copyFileSync(join(production, file), join(temporary, file));
        copyFileSync(import.meta.filename, join(temporary, "test.mjs"));
        writeFileSync(
          join(temporary, "Dockerfile"),
          'FROM docker:cli AS cli\nFROM node:22-bookworm-slim\nCOPY --from=cli /usr/local/bin/docker /usr/local/bin/docker\nCOPY --from=cli /usr/local/libexec/docker/cli-plugins /usr/local/libexec/docker/cli-plugins\nCOPY . /test\nCMD ["node","/test/test.mjs"]\n',
        );
        docker(["build", "-t", image, temporary]);
        docker(["volume", "create", volume]);
        const mount = docker([
          "volume",
          "inspect",
          "--format",
          "{{.Mountpoint}}",
          volume,
        ]);
        const output = docker([
          "run",
          "--rm",
          "--network",
          "none",
          "--mount",
          `type=volume,src=${volume},dst=${mount}`,
          "--mount",
          "type=bind,src=/var/run/docker.sock,dst=/var/run/docker.sock",
          "-e",
          "DEPLOY_TEST_INSIDE=1",
          "-e",
          "FIXTURE_ROOT=" + mount,
          image,
        ]);
        assert.match(output, /repointed-tag rejection passed/);
        console.log(output.trim());
      } finally {
        try {
          docker(["volume", "rm", volume]);
        } catch (error) {
          console.error("Disposable fixture cleanup:", error.message);
        }
        try {
          docker(["image", "rm", image]);
        } catch (error) {
          console.error("Disposable fixture cleanup:", error.message);
        }
        rmSync(temporary, { recursive: true, force: true });
      }
    },
  );
}
