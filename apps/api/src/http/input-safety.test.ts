import * as zlib from "node:zlib";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createLifecycle } from "../lifecycle/runtime.js";
import { loadEnvironment } from "../config/environment.js";
import type { AuthService } from "../auth/service.js";

const environment = loadEnvironment({
  NODE_ENV: "test",
  AUTH_TOKEN_SECRET: "input-safety-test-secret-at-least-32-characters",
  FRONTEND_ORIGINS: "https://app.example.edu",
  FRONTEND_BASE_URL: "https://app.example.edu",
});
function fixture(authService?: AuthService) {
  const exits: number[] = [];
  const lifecycle = createLifecycle({
    publish: async () => {},
    exit: (code) => {
      exits.push(code);
    },
  });
  lifecycle.markRunning();
  return {
    lifecycle,
    exits,
    app: createApp({ environment, lifecycle, authService }),
  };
}

describe("client input safety with running lifecycle", () => {
  it.each([
    [
      "oversized JSON",
      {},
      JSON.stringify({ email: "private".repeat(23000) }),
      413,
      "payload_too_large",
    ],
    [
      "unsupported encoding",
      { "Content-Encoding": "private-encoding" },
      "{}",
      415,
      "unsupported_media_type",
    ],
    [
      "unsupported charset",
      { "Content-Type": "application/json; charset=private-charset" },
      "{}",
      415,
      "unsupported_media_type",
    ],
    [
      "corrupt gzip",
      { "Content-Encoding": "gzip" },
      "private-not-gzip",
      400,
      "invalid_request",
    ],
    [
      "corrupt Brotli",
      { "Content-Encoding": "br" },
      "private-corrupt-compressed-input",
      400,
      "invalid_request",
    ],
    [
      "corrupt deflate",
      { "Content-Encoding": "deflate" },
      "private-corrupt-compressed-input",
      400,
      "invalid_request",
    ],
    [
      "corrupt or unsupported Zstandard",
      { "Content-Encoding": "zstd" },
      "private-corrupt-compressed-input",
      typeof zlib.createZstdDecompress === "function" ? 400 : 415,
      typeof zlib.createZstdDecompress === "function"
        ? "invalid_request"
        : "unsupported_media_type",
    ],
    ["malformed JSON", {}, '{"private":', 400, "invalid_request"],
  ] as const)(
    "rejects %s before Origin/auth without fatal shutdown",
    async (_name, headers, body, status, code) => {
      const { app, lifecycle, exits } = fixture();
      const response = await request(app)
        .post("/api/v1/account-verification-requests")
        .set("Content-Type", "application/json")
        .set(headers)
        .send(body);
      expect(response.status).toBe(status);
      expect(response.body).toEqual({
        error: {
          code,
          message: expect.any(String),
          requestId: expect.any(String),
          details: [],
        },
      });
      expect(response.headers["x-request-id"]).toBe(
        response.body.error.requestId,
      );
      expect(response.text).not.toContain("private");
      expect(response.headers["set-cookie"]).toBeUndefined();
      expect(response.headers["access-control-allow-origin"]).toBeUndefined();
      expect((await request(app).get("/ready")).status).toBe(200);
      expect((await request(app).get("/health")).body).toEqual({
        status: "ok",
      });
      expect(exits).toEqual([]);
      await lifecycle.shutdown("signal");
    },
  );

  it.each(["%", "%GG", "%C3%28"])(
    "rejects malformed cookie %s only after Origin validation",
    async (cookie) => {
      const { app, lifecycle, exits } = fixture();
      const forbidden = await request(app)
        .delete("/api/v1/sessions/current")
        .set("Cookie", `__Host-chalktalk_session=${cookie}`);
      expect(forbidden.status).toBe(403);
      expect(forbidden.body.error.code).toBe("origin_not_allowed");
      const response = await request(app)
        .delete("/api/v1/sessions/current")
        .set("Origin", environment.frontendBaseUrl)
        .set("Cookie", `__Host-chalktalk_session=${cookie}`)
        .set("X-CSRF-Token", "private-csrf");
      expect(response.status).toBe(400);
      expect(response.body.error).toMatchObject({
        code: "invalid_request",
        details: [],
      });
      expect(response.text).not.toContain(cookie);
      expect(response.text).not.toContain("private-csrf");
      expect(response.headers["set-cookie"]).toBeUndefined();
      expect(response.headers["access-control-allow-origin"]).toBe(
        environment.frontendBaseUrl,
      );
      expect((await request(app).get("/ready")).status).toBe(200);
      expect((await request(app).get("/health")).status).toBe(200);
      expect(exits).toEqual([]);
      await lifecycle.shutdown("signal");
    },
  );

  it("retains missing-session errors for validly encoded cookies", async () => {
    const { app, lifecycle } = fixture();
    const response = await request(app)
      .delete("/api/v1/sessions/current")
      .set("Origin", environment.frontendBaseUrl);
    expect(response.status).toBe(401);
    expect((await request(app).get("/ready")).status).toBe(200);
    await lifecycle.shutdown("signal");
  });

  it.each([
    new Error("private persistence failure"),
    Object.assign(new Error("private service client-status failure"), {
      status: 400,
      expose: true,
    }),
    Object.assign(new Error("private spoofed parser failure"), {
      type: "entity.too.large",
      status: 413,
    }),
  ])(
    "retains fatal handling for unexpected unsafe errors, including parser-shaped service errors",
    async (error) => {
      const authService = {
        requestVerificationIdempotently: async () => {
          throw error;
        },
      } satisfies Pick<AuthService, "requestVerificationIdempotently">;
      const { app, lifecycle, exits } = fixture(authService as AuthService);
      const response = await request(app)
        .post("/api/v1/account-verification-requests")
        .set("Origin", environment.frontendBaseUrl)
        .send({ email: "new@example.edu" });
      expect(response.status).toBe(500);
      expect(response.body.error.code).toBe("internal_error");
      expect(response.text).not.toContain("private");
      await lifecycle.shutdown("fatal");
      expect(exits).toEqual([1]);
      expect((await request(app).get("/ready")).status).toBe(503);
    },
  );
});
