import { Pool, type PoolClient } from "pg";
import argon2 from "argon2";
import { v7 as uuidv7 } from "uuid";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AuthService, type EmailSender } from "./service.js";
import { loadEnvironment } from "../config/environment.js";
import { getMigrationDirectory, runMigrations } from "../database/migrate.js";
import { createApp } from "../http/app.js";
import { createLifecycle } from "../lifecycle/runtime.js";

const url = process.env.TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
const schema = `auth_audit_${process.pid}_${Date.now()}`;
const environment = loadEnvironment({
  NODE_ENV: "test",
  AUTH_TOKEN_SECRET: "auth-audit-fixture-secret-at-least-32-characters",
});
let admin: Pool;
let pool: Pool;
const sender: EmailSender = { send: async () => {} };
const input = {
  verificationToken: "invalid-proof",
  password: "correct horse battery staple",
  displayName: "Audit",
};
const instantTiming = { now: () => 0, sleep: async () => {} };
function runningApp(authService: AuthService, configured = environment) {
  const lifecycle = createLifecycle({
    publish: async () => {},
    exit: () => {},
  });
  lifecycle.markRunning();
  return {
    app: createApp({ environment: configured, authService, lifecycle }),
    lifecycle,
  };
}

integration("signup durable admission with PostgreSQL", () => {
  beforeAll(async () => {
    admin = new Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({
      connectionString: url,
      options: `--search_path="${schema}"`,
      max: 1,
    });
    await runMigrations(pool, getMigrationDirectory());
  });
  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin?.end();
  });
  it.each([true, false])(
    "enforces the default 100-attempt limit before hashing invalid proofs, keyed=%s",
    async (keyed) => {
      const isolated = { ...environment, authTokenSecret: uuidv7() };
      const app = createApp({
        environment: isolated,
        authService: new AuthService(pool, isolated, sender),
      });
      const hash = vi.spyOn(argon2, "hash");
      try {
        for (let i = 0; i < 101; i++) {
          const pending = request(app)
            .post("/api/v1/users")
            .set("Origin", isolated.frontendBaseUrl);
          if (keyed) pending.set("Idempotency-Key", `fresh-${i}`);
          const response = await pending.send(input);
          expect(response.status, `attempt ${i + 1}`).toBe(i < 100 ? 422 : 429);
          expect(response.body.error.code).toBe(
            i < 100 ? "verification_token_invalid" : "rate_limited",
          );
          if (i === 100)
            expect(response.headers["retry-after"]).toMatch(/^[1-9]\d*$/);
        }
        expect(hash).toHaveBeenCalledTimes(100);
        const buckets = await pool.query(
          "SELECT request_count FROM rate_limit_buckets WHERE bucket_key LIKE 'signup:ip:%' ORDER BY updated_at DESC LIMIT 1",
        );
        expect(buckets.rows[0].request_count).toBe(101);
      } finally {
        hash.mockRestore();
      }
    },
    20_000,
  );

  it("counts concurrent fresh failed keys durably and keeps successful concurrent replays free", async () => {
    const limited = {
      ...environment,
      authTokenSecret: uuidv7(),
      rateLimits: { ...environment.rateLimits, signupPerIp: 2 },
    };
    const service = new AuthService(pool, limited, sender);
    const results = await Promise.allSettled(
      [0, 1, 2].map((i) =>
        service.createUserIdempotently(
          input,
          `parallel-invalid-${i}`,
          input,
          "192.0.2.1",
        ),
      ),
    );
    expect(
      results.map((r) =>
        r.status === "rejected" ? r.reason.status : r.value.status,
      ),
    ).toEqual([422, 422, 429]);
    const messages: string[] = [];
    const successful = new AuthService(
      pool,
      limited,
      {
        send: async (message) => {
          messages.push(message.text);
        },
      },
      instantTiming,
    );
    await successful.requestVerification("durable-replay@example.edu");
    const token = new URL(
      messages[0]!.match(/https?:\/\/\S+/)![0],
    ).searchParams.get("token");
    const body = { ...input, verificationToken: token };
    const [first, replay] = await Promise.all(
      [0, 1].map(() =>
        successful.createUserIdempotently(
          body,
          "successful-replay",
          body,
          "192.0.2.2",
        ),
      ),
    );
    expect(first).toEqual(replay);
    expect(first.status).toBe(201);
    await expect(
      successful.createUserIdempotently(
        body,
        "successful-replay",
        { ...body, displayName: "Conflict" },
        "192.0.2.2",
      ),
    ).rejects.toMatchObject({ status: 409, code: "idempotency_key_reused" });
    // Only one admission used by the successful pair; one fresh failure remains allowed.
    await expect(
      successful.createUserIdempotently(
        input,
        "after-replay",
        input,
        "192.0.2.2",
      ),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      successful.createUserIdempotently(
        input,
        "over-limit",
        input,
        "192.0.2.2",
      ),
    ).rejects.toMatchObject({ status: 429 });
    // Matching success remains replayable even after the source reaches its limit.
    await expect(
      successful.createUserIdempotently(
        body,
        "successful-replay",
        body,
        "192.0.2.2",
      ),
    ).resolves.toEqual(first);
  }, 10_000);
  it.each([true, false])(
    "keeps verification delivery rejection private and paced, keyed=%s",
    async (keyed) => {
      const isolated = { ...environment, authTokenSecret: uuidv7() };
      const messages: string[] = [];
      const setup = new AuthService(
        pool,
        isolated,
        {
          send: async (message) => {
            messages.push(message.text);
          },
        },
        instantTiming,
      );
      const activeEmail = `active-${uuidv7()}@example.edu`;
      await setup.requestVerification(activeEmail);
      const token = new URL(
        messages[0]!.match(/https?:\/\/\S+/)![0],
      ).searchParams.get("token");
      await setup.createUser({ ...input, verificationToken: token });
      const failing: EmailSender = {
        send: async () => {
          throw new Error("private-provider-rejection");
        },
      };
      const { app, lifecycle } = runningApp(
        new AuthService(pool, isolated, failing),
        isolated,
      );
      const responses = await Promise.all(
        [activeEmail, `new-${uuidv7()}@example.edu`].map(
          async (email, index) => {
            const pending = request(app)
              .post("/api/v1/account-verification-requests")
              .set("Origin", isolated.frontendBaseUrl);
            if (keyed)
              pending.set("Idempotency-Key", `rejection-${index}-${uuidv7()}`);
            const started = Date.now();
            const response = await pending.send({ email });
            return { response, elapsed: Date.now() - started };
          },
        ),
      );
      for (const { response, elapsed } of responses) {
        expect(response.status).toBe(202);
        expect(response.text).toBe("Accepted");
        expect(elapsed).toBeGreaterThanOrEqual(2000);
        expect(response.headers["set-cookie"]).toBeUndefined();
      }
      expect(responses[0]!.response.headers["content-type"]).toBe(
        responses[1]!.response.headers["content-type"],
      );
      expect((await request(app).get("/ready")).status).toBe(200);
      expect(lifecycle.state).toBe("RUNNING");
      await lifecycle.shutdown("signal");
    },
    10_000,
  );
  it.each([true, false])(
    "bounds stalled verification after commit without retaining a transaction, keyed=%s",
    async (keyed) => {
      const isolated = { ...environment, authTokenSecret: uuidv7() };
      const email = `stalled-${uuidv7()}@example.edu`;
      const key = `stalled-${uuidv7()}`;
      let started!: () => void;
      const entered = new Promise<void>((resolve) => {
        started = resolve;
      });
      let rejectDelivery!: () => void;
      let signal: AbortSignal | undefined;
      let calls = 0;
      let text = "";
      const stalled: EmailSender = {
        send: async (message, options) => {
          calls++;
          text = message.text;
          signal = options?.signal;
          started();
          // Intentionally ignore abort; public settlement must still be bounded,
          // and a late rejection must not become an unhandled rejection.
          await new Promise<void>((_resolve, reject) => {
            rejectDelivery = () => reject(new Error("private late rejection"));
          });
        },
      };
      const service = new AuthService(pool, isolated, stalled);
      const { app, lifecycle } = runningApp(service, isolated);
      const pid = (await pool.query("SELECT pg_backend_pid() AS pid")).rows[0]
        .pid;
      const begin = Date.now();
      const pending = request(app)
        .post("/api/v1/account-verification-requests")
        .set("Origin", isolated.frontendBaseUrl);
      if (keyed) pending.set("Idempotency-Key", key);
      const responsePromise = pending
        .send({ email })
        .then((response) => response);
      try {
        await entered;
        const tokens = await admin.query(
          `SELECT count(*)::int AS count FROM "${schema}".email_verification_tokens WHERE email=$1 AND superseded_at IS NULL`,
          [email],
        );
        expect(tokens.rows[0].count).toBe(1);
        const state = await admin.query(
          "SELECT state FROM pg_stat_activity WHERE pid=$1",
          [pid],
        );
        expect(state.rows[0]?.state).not.toMatch(/transaction/);
        if (keyed) {
          const records = await admin.query(
            `SELECT response_status FROM "${schema}".idempotency_records WHERE scope='verification' AND key=$1`,
            [key],
          );
          expect(records.rows).toEqual([{ response_status: 202 }]);
        }
        const response = await Promise.race([
          responsePromise,
          new Promise<undefined>((resolve) => setTimeout(resolve, 3000)),
        ]);
        expect(response).toBeDefined();
        expect(response!.status).toBe(202);
        expect(Date.now() - begin).toBeGreaterThanOrEqual(2000);
        expect(Date.now() - begin).toBeLessThan(3000);
        expect(signal?.aborted).toBe(true);
        expect((await request(app).get("/ready")).status).toBe(200);
        if (keyed) {
          // Replay does not send or charge again, even after the initial attempt timed out.
          const replay = await request(app)
            .post("/api/v1/account-verification-requests")
            .set("Origin", isolated.frontendBaseUrl)
            .set("Idempotency-Key", key)
            .send({ email });
          expect(replay.status).toBe(202);
          expect(calls).toBe(1);
          const conflict = await request(app)
            .post("/api/v1/account-verification-requests")
            .set("Origin", isolated.frontendBaseUrl)
            .set("Idempotency-Key", key)
            .send({ email: `other-${email}` });
          expect(conflict.status).toBe(409);
        }
        const token = new URL(
          text.match(/https?:\/\/\S+/)![0],
        ).searchParams.get("token");
        // The persisted token remains valid even when delivery is uncertain.
        await expect(
          service.createUser({ ...input, verificationToken: token }),
        ).resolves.toMatchObject({ email });
      } finally {
        rejectDelivery?.();
        await responsePromise;
        await lifecycle.shutdown("signal");
      }
    },
    8_000,
  );

  it("does not swallow verification persistence failures as mail failures", async () => {
    await pool.query(
      `CREATE FUNCTION fail_audit_verification() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.email='persistence-failure@example.edu' THEN RAISE EXCEPTION 'private persistence failure'; END IF; RETURN NEW; END $$`,
    );
    await pool.query(
      "CREATE TRIGGER fail_audit_verification BEFORE INSERT ON email_verification_tokens FOR EACH ROW EXECUTE FUNCTION fail_audit_verification()",
    );
    let calls = 0;
    try {
      const isolated = { ...environment, authTokenSecret: uuidv7() };
      const app = createApp({
        environment: isolated,
        authService: new AuthService(pool, isolated, {
          send: async () => {
            calls++;
          },
        }),
      });
      for (const keyed of [true, false]) {
        const pending = request(app)
          .post("/api/v1/account-verification-requests")
          .set("Origin", isolated.frontendBaseUrl);
        if (keyed) pending.set("Idempotency-Key", "persistence-failure");
        const response = await pending.send({
          email: "persistence-failure@example.edu",
        });
        expect(response.status).toBe(500);
        expect(response.body.error.code).toBe("internal_error");
        expect(response.text).not.toContain("private");
      }
      expect(calls).toBe(0);
    } finally {
      await pool.query(
        "DROP TRIGGER fail_audit_verification ON email_verification_tokens",
      );
      await pool.query("DROP FUNCTION fail_audit_verification()");
    }
  });

  it("serializes genuinely overlapping signup keys/replays and releases locks after rollback", async () => {
    const applicationName = `audit_overlap_${uuidv7()}`;
    const overlappingPool = new Pool({
      connectionString: url,
      options: `--search_path="${schema}"`,
      max: 4,
      application_name: applicationName,
    });
    try {
      const isolated = {
        ...environment,
        authTokenSecret: uuidv7(),
        rateLimits: { ...environment.rateLimits, signupPerIp: 1 },
      };
      let text = "";
      const service = new AuthService(
        overlappingPool,
        isolated,
        {
          send: async (message) => {
            text = message.text;
          },
        },
        instantTiming,
      );
      const email = `overlap-${uuidv7()}@example.edu`;
      await service.requestVerification(email);
      const verificationToken = new URL(
        text.match(/https?:\/\/\S+/)![0],
      ).searchParams.get("token");
      const body = { ...input, verificationToken };
      const key = uuidv7();
      const blocker = await pool.connect();
      let first: Promise<unknown> | undefined;
      const waitForLocks = async (expected: number) => {
        for (let i = 0; i < 100; i++) {
          const waiting = await admin.query(
            "SELECT count(*)::int AS count FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'",
            [applicationName],
          );
          if (waiting.rows[0].count >= expected) return;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        throw new Error("Signup calls did not overlap on PostgreSQL locks");
      };
      let attempts: PromiseSettledResult<unknown>[];
      try {
        await blocker.query("BEGIN");
        await blocker.query(
          "SELECT 1 FROM email_verification_tokens WHERE email=$1 FOR UPDATE",
          [email],
        );
        first = service.createUserIdempotently(body, key, body, "192.0.2.40");
        await waitForLocks(1);
        const replay = service.createUserIdempotently(
          body,
          key,
          body,
          "192.0.2.40",
        );
        const conflict = service.createUserIdempotently(
          body,
          key,
          { ...body, displayName: "Conflict" },
          "192.0.2.40",
        );
        const settled = Promise.allSettled([first, replay, conflict]);
        await waitForLocks(3);
        await blocker.query("ROLLBACK");
        attempts = await settled;
      } finally {
        await blocker.query("ROLLBACK");
        blocker.release();
        await first?.catch(() => undefined);
      }
      expect(attempts[0].status).toBe("fulfilled");
      expect(attempts[1]).toEqual(attempts[0]);
      expect(attempts[2]).toMatchObject({
        status: "rejected",
        reason: { status: 409 },
      });
      const failures = await Promise.allSettled(
        [0, 1, 2].map((i) =>
          service.createUserIdempotently(
            input,
            `failed-${i}`,
            input,
            "192.0.2.41",
          ),
        ),
      );
      expect(
        failures
          .map((r) =>
            r.status === "rejected" ? r.reason.status : r.value.status,
          )
          .sort(),
      ).toEqual([422, 429, 429]);
      const locks = await admin.query(
        "SELECT count(*)::int AS count FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE l.locktype='advisory' AND a.application_name=$1",
        [applicationName],
      );
      expect(locks.rows[0].count).toBe(0);
      const transactions = await admin.query(
        "SELECT count(*)::int AS count FROM pg_stat_activity WHERE application_name=$1 AND state LIKE '%transaction%'",
        [applicationName],
      );
      expect(transactions.rows[0].count).toBe(0);
    } finally {
      await overlappingPool.end();
    }
  }, 10_000);

  it.each(["unlock", "rollback"])(
    "discards the PostgreSQL connection when %s cleanup is uncertain",
    async (failure) => {
      const applicationName = `audit_cleanup_${uuidv7()}`;
      const cleanupPool = new Pool({
        connectionString: url,
        options: `--search_path="${schema}"`,
        max: 1,
        application_name: applicationName,
      });
      const pid = (await cleanupPool.query("SELECT pg_backend_pid() AS pid"))
        .rows[0].pid;
      const faultPool = new Proxy(cleanupPool, {
        get(target, property) {
          if (property === "connect")
            return async () => {
              const client = await target.connect();
              return new Proxy(client, {
                get(connection, field) {
                  if (field === "query")
                    return (...args: Parameters<PoolClient["query"]>) => {
                      const sql = String(args[0]);
                      if (
                        (failure === "unlock" &&
                          sql.includes("pg_advisory_unlock")) ||
                        (failure === "rollback" && sql === "ROLLBACK")
                      )
                        return Promise.reject(
                          new Error("synthetic cleanup failure"),
                        );
                      return (
                        connection.query as (...values: unknown[]) => unknown
                      )(...args);
                    };
                  const value = Reflect.get(connection, field);
                  return typeof value === "function"
                    ? value.bind(connection)
                    : value;
                },
              });
            };
          const value = Reflect.get(target, property);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      try {
        const isolated = { ...environment, authTokenSecret: uuidv7() };
        const service = new AuthService(faultPool, isolated, sender);
        await expect(
          service.createUserIdempotently(
            input,
            `cleanup-${failure}`,
            input,
            "192.0.2.50",
          ),
        ).rejects.toThrow("synthetic cleanup failure");
        // A max-one pool must replace, not reuse, a backend with a held lock or
        // uncertain rollback. Both failed and working paths use real PostgreSQL.
        const nextPid = (
          await cleanupPool.query("SELECT pg_backend_pid() AS pid")
        ).rows[0].pid;
        expect(nextPid).not.toBe(pid);
        const locks = await admin.query(
          "SELECT count(*)::int AS count FROM pg_locks WHERE pid=$1 AND locktype='advisory'",
          [pid],
        );
        expect(locks.rows[0].count).toBe(0);
        const healthy = new AuthService(cleanupPool, isolated, sender);
        await expect(
          healthy.createUserIdempotently(
            input,
            `cleanup-${failure}`,
            input,
            "192.0.2.50",
          ),
        ).rejects.toMatchObject({ status: 422 });
      } finally {
        await cleanupPool.end();
      }
    },
  );
});
