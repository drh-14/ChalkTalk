import * as zlib from "node:zlib";
import { fork } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("keeps the actual serving process alive after bad input but exits 1 for an unexpected writer failure", async () => {
  const directory = await mkdtemp(join(tmpdir(), "input-safety-process-"));
  const child = fork(
    fileURLToPath(
      new URL(
        "../../../../tests/fixtures/input-safety-process.ts",
        import.meta.url,
      ),
    ),
    [],
    {
      execArgv: ["--import", "tsx"],
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        TMPDIR: directory,
        NODE_ENV: "test",
        LIFECYCLE_EVIDENCE_DIRECTORY: directory,
        LIFECYCLE_REQUEST_DIRECTORY: directory,
        LIFECYCLE_RELEASE_ID: "input-safety-test",
        LIFECYCLE_IMAGE_DIGEST: `sha256:${"0".repeat(64)}`,
      },
      stdio: ["ignore", "ignore", "pipe", "ipc"],
    },
  );
  let stderr = "";
  child.stderr!.on("data", (chunk) => {
    stderr += String(chunk);
  });
  const exited = new Promise<number | null>((resolve) =>
    child.once("exit", resolve),
  );
  try {
    const port = await Promise.race([
      new Promise<number>((resolve) =>
        child.once("message", (message: { port: number }) =>
          resolve(message.port),
        ),
      ),
      exited.then((code) => {
        throw new Error(`Child exited before ready: ${code}: ${stderr}`);
      }),
    ]);
    const base = `http://127.0.0.1:${port}`;
    const cases = [
      {
        headers: {},
        body: JSON.stringify({ email: "private".repeat(23000) }),
        status: 413,
      },
      {
        headers: { "Content-Encoding": "private-unsupported" },
        body: "{}",
        status: 415,
      },
      {
        headers: {
          "Content-Type": "application/json; charset=private-unsupported",
        },
        body: "{}",
        status: 415,
      },
      {
        headers: { "Content-Encoding": "gzip" },
        body: "private-corrupt",
        status: 400,
      },
      {
        headers: { "Content-Encoding": "br" },
        body: "private-corrupt-compressed-input",
        status: 400,
      },
      {
        headers: { "Content-Encoding": "deflate" },
        body: "private-corrupt-compressed-input",
        status: 400,
      },
      {
        headers: { "Content-Encoding": "zstd" },
        body: "private-corrupt-compressed-input",
        status: typeof zlib.createZstdDecompress === "function" ? 400 : 415,
      },
      { headers: {}, body: "{", status: 400 },
    ];
    for (const testCase of cases) {
      const response = await fetch(
        `${base}/api/v1/account-verification-requests`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", ...testCase.headers },
          body: testCase.body,
        },
      );
      expect(response.status).toBe(testCase.status);
      expect(await response.text()).not.toContain("private");
      expect((await fetch(`${base}/ready`)).status).toBe(200);
      expect((await fetch(`${base}/health`)).status).toBe(200);
      expect(child.exitCode).toBeNull();
    }
    const cookie = await fetch(`${base}/api/v1/sessions/current`, {
      method: "DELETE",
      headers: {
        Origin: "https://localhost:5173",
        Cookie: "__Host-chalktalk_session=%",
      },
    });
    expect(cookie.status).toBe(400);
    expect((await fetch(`${base}/ready`)).status).toBe(200);
    const fatal = await fetch(`${base}/api/v1/account-verification-requests`, {
      method: "POST",
      headers: {
        Origin: "https://localhost:5173",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: "new@example.edu" }),
    });
    expect(fatal.status).toBe(500);
    await fatal.text();
    expect(await exited).toBe(1);
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL");
    await exited;
    await rm(directory, { recursive: true, force: true });
  }
}, 10_000);
