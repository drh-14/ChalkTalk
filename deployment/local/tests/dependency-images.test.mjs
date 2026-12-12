import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  rmSync,
  appendFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import test from "node:test";

const root = resolve(".");
const owner = `ct-dependencies-${randomUUID().slice(0, 12)}`;
const images = [];
const volumes = [];
mkdirSync(join(root, "test-results"), { recursive: true });
const fixture = mkdtempSync(join(root, "test-results", `${owner}-`));
function docker(...args) {
  return spawnSync("docker", args, {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    timeout: 600_000,
  });
}
function success(result) {
  assert.equal(
    result.status,
    0,
    result.stderr || result.stdout || result.error,
  );
  return result.stdout;
}
function volume() {
  const name = `${owner}-${volumes.length}`;
  success(docker("volume", "create", "--label", `test.owner=${owner}`, name));
  volumes.push(name);
  return name;
}
function workspace(name) {
  const dir = join(fixture, name);
  for (const path of [
    "package.json",
    "package-lock.json",
    "apps/api/package.json",
    "apps/web/package.json",
  ]) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    copyFileSync(join(root, path), join(dir, path));
  }
  return dir;
}
const instrumentedEntrypoint = `
set -eu
mkdir /tmp/npm-probe
cat > /tmp/npm-probe/npm <<'WRAPPER'
#!/bin/sh
printf 'install\\n' >> /tmp/npm-calls
exec /usr/local/bin/npm "$@"
WRAPPER
chmod +x /tmp/npm-probe/npm
export PATH="/tmp/npm-probe:$PATH"
/usr/local/bin/ensure-node-modules node --input-type=module -e "await import('tsx'); await import('react'); console.log('DEPENDENCIES_USABLE')"
printf 'INSTALL_COUNT='
if [ -f /tmp/npm-calls ]; then wc -l < /tmp/npm-calls; else printf '0\\n'; fi
`;
function start(image, name, source, before = "") {
  return docker(
    "run",
    "--rm",
    "--label",
    `test.owner=${owner}`,
    "--mount",
    `type=volume,source=${name},target=/app/node_modules`,
    "--mount",
    `type=bind,source=${source},target=/app`,
    "--entrypoint",
    "sh",
    image,
    "-c",
    before + instrumentedEntrypoint,
  );
}

test(
  "development dependency image contract",
  { timeout: 1_800_000 },
  async (t) => {
    try {
      for (const target of ["api", "worker", "collaboration", "frontend"]) {
        await t.test(
          `${target}: fresh and retained bind-mounted volumes reuse installed dependencies`,
          () => {
            const image = `${owner}-${target}`;
            images.push(image);
            success(
              docker(
                "build",
                "--tag",
                image,
                "--file",
                `deployment/local/Dockerfile.${target}`,
                ".",
              ),
            );
            const name = volume();
            const source = workspace(target);
            for (const cycle of ["fresh", "retained"]) {
              const output = success(start(image, name, source));
              assert.match(output, /DEPENDENCIES_USABLE/, cycle);
              assert.match(output, /INSTALL_COUNT=0\s*$/, cycle);
            }
          },
        );
      }
      const image = `${owner}-api`;
      const name = volume();
      const source = workspace("fallback");
      for (const [scenario, before] of [
        [
          "missing marker",
          "rm /app/node_modules/.chalktalk-dependency-fingerprint\n",
        ],
        [
          "empty marker",
          ": > /app/node_modules/.chalktalk-dependency-fingerprint\n",
        ],
        [
          "partial marker",
          "printf node= > /app/node_modules/.chalktalk-dependency-fingerprint\n",
        ],
        [
          "stale marker",
          "printf stale > /app/node_modules/.chalktalk-dependency-fingerprint\n",
        ],
        [
          "previous Node version",
          "sed -i 's/^node=[^ ]*/node=v0.0.0/' /app/node_modules/.chalktalk-dependency-fingerprint\n",
        ],
      ]) {
        await t.test(
          `${scenario} safely reinstalls before running the command`,
          () => {
            const output = success(start(image, name, source, before));
            assert.match(output, /DEPENDENCIES_USABLE/);
            assert.match(output, /INSTALL_COUNT=1\s*$/);
            assert.match(
              success(start(image, name, source)),
              /INSTALL_COUNT=0\s*$/,
            );
          },
        );
      }
      await t.test(
        "changed root lockfile reinstalls and then reuses dependencies",
        () => {
          appendFileSync(join(source, "package-lock.json"), "\n");
          assert.match(
            success(start(image, name, source)),
            /INSTALL_COUNT=1\s*$/,
          );
          assert.match(
            success(start(image, name, source)),
            /INSTALL_COUNT=0\s*$/,
          );
        },
      );
      await t.test(
        "failed install does not seed a marker or run the command",
        () => {
          const result = start(
            image,
            name,
            source,
            "rm /app/node_modules/.chalktalk-dependency-fingerprint\nprintf invalid > /app/package-lock.json\n",
          );
          assert.notEqual(result.status, 0);
          assert.doesNotMatch(
            result.stdout,
            /DEPENDENCIES_USABLE|INSTALL_COUNT=/,
          );
          success(
            docker(
              "run",
              "--rm",
              "--label",
              `test.owner=${owner}`,
              "--mount",
              `type=volume,source=${name},target=/app/node_modules`,
              "--entrypoint",
              "sh",
              image,
              "-c",
              "test ! -e /app/node_modules/.chalktalk-dependency-fingerprint",
            ),
          );
        },
      );
    } finally {
      const containers = success(
        docker("ps", "-aq", "--filter", `label=test.owner=${owner}`),
      )
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (containers.length) success(docker("rm", "-f", ...containers));
      for (const name of volumes) success(docker("volume", "rm", name));
      for (const image of images) docker("image", "rm", image);
      rmSync(fixture, { recursive: true, force: true });
    }
  },
);
