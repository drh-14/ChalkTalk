import { createServer } from "node:http";
import { createApp } from "../../apps/api/src/http/app.js";
import { createProcessLifecycle } from "../../apps/api/src/lifecycle/process.js";
import { loadEnvironment } from "../../apps/api/src/config/environment.js";
import type { AuthService } from "../../apps/api/src/auth/service.js";

const lifecycle = createProcessLifecycle("api");
let port: number;
await lifecycle.start(async () => {
  const environment = loadEnvironment({
    NODE_ENV: "test",
    AUTH_TOKEN_SECRET: "input-process-test-secret-at-least-32-characters",
  });
  const authService = {
    requestVerificationIdempotently: async () => {
      throw new Error("private unexpected writer failure");
    },
  } satisfies Pick<AuthService, "requestVerificationIdempotently">;
  const server = createServer(
    createApp({
      environment,
      lifecycle: lifecycle.runtime,
      authService: authService as AuthService,
    }),
  );
  lifecycle.runtime.onCutoff(() => server.closeIdleConnections());
  lifecycle.runtime.closeResource(
    "transport",
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as { port: number }).port;
});
process.send?.({ port: port! });
