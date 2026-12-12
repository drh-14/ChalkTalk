import { Pool } from "pg";
import { v7 as uuidv7 } from "uuid";
import argon2 from "argon2";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getMigrationDirectory, runMigrations } from "../database/migrate.js";
import { AuthService } from "../auth/service.js";
import { SESSION_COOKIE_NAME } from "../auth/crypto.js";
import { loadEnvironment } from "../config/environment.js";
import { createApp } from "../http/app.js";
import { CourseService } from "./service.js";

const url = process.env.TEST_DATABASE_URL;
const integration = url ? describe : describe.skip;
const schema = `pagination_precision_${process.pid}_${Date.now()}`;
const environment = loadEnvironment({
  NODE_ENV: "test",
  AUTH_TOKEN_SECRET: "pagination-precision-secret-at-least-32-characters",
});
let admin: Pool;
let pool: Pool;
let passwordHash: string;
integration("exact course/roster pagination through authenticated HTTP", () => {
  beforeAll(async () => {
    admin = new Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({
      connectionString: url,
      options: `--search_path="${schema}"`,
    });
    await runMigrations(pool, getMigrationDirectory());
    passwordHash = await argon2.hash("correct horse battery staple");
  });
  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin?.end();
  });
  it.each([
    ["microsecond ties", ["123456", "123456", "123456", "123456"]],
    [
      "different submillisecond values",
      ["123001", "123999", "123500", "123500"],
    ],
    ["legacy millisecond values", ["123000", "123000", "123000", "123000"]],
  ])(
    "traverses %s once on all three routes, retaining authorization and cursor binding",
    async (_name, fractions) => {
      const organization = uuidv7();
      const owner = uuidv7();
      const outsider = uuidv7();
      const email = `${owner}@example.edu`;
      await pool.query(
        "INSERT INTO organizations(id,domain,name) VALUES($1,$2,'Precision')",
        [organization, `${organization}.edu`],
      );
      await pool.query(
        "INSERT INTO users(id,organization_id,email,display_name,password_hash) VALUES($1,$3,$4,'Owner',$5),($2,$3,$6,'Outsider',$5)",
        [
          owner,
          outsider,
          organization,
          email,
          passwordHash,
          `${outsider}@example.edu`,
        ],
      );
      const courses = fractions.map(() => uuidv7());
      const members = fractions.map(() => uuidv7());
      for (let i = 0; i < fractions.length; i++) {
        const timestamp = `2026-12-01T12:00:00.${fractions[i]}Z`;
        await pool.query(
          "INSERT INTO courses(id,organization_id,created_by_user_id,name,join_code,created_at) VALUES($1,$2,$3,'Precision',$4,$5)",
          [courses[i], organization, owner, `PREC000${i}`, timestamp],
        );
        await pool.query(
          "INSERT INTO course_memberships(course_id,user_id,role) VALUES($1,$2,'instructor')",
          [courses[i], owner],
        );
        await pool.query(
          "INSERT INTO users(id,organization_id,email,display_name,password_hash) VALUES($1,$2,$3,'Student',$4)",
          [members[i], organization, `${members[i]}@example.edu`, passwordHash],
        );
        await pool.query(
          "INSERT INTO course_memberships(course_id,user_id,role,created_at) VALUES($1,$2,'student',$3)",
          [courses[0], members[i], timestamp],
        );
      }
      const authService = new AuthService(pool, environment, {
        send: async () => {
          throw new Error("No mail expected");
        },
      });
      const app = createApp({
        environment,
        authService,
        courseService: new CourseService(pool),
      });
      const login = await authService.login(
        email,
        "correct horse battery staple",
      );
      const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(login.credential)}`;
      const expectedIndexes = [0, 1, 2, 3].sort(
        (a, b) =>
          fractions[b]!.localeCompare(fractions[a]!) ||
          courses[b]!.localeCompare(courses[a]!),
      );
      const paths = [
        "/api/v1/courses?status=active",
        `/api/v1/organizations/${organization}/courses?status=active`,
        `/api/v1/courses/${courses[0]}/members?role=student`,
      ];
      for (const [index, path] of paths.entries()) {
        const ids: string[] = [];
        let cursor: string | null = null;
        let firstCursor: string | null = null;
        for (let page = 0; page < 5; page++) {
          const response = await request(app)
            .get(
              `${path}&limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
            )
            .set("Cookie", cookie);
          expect(response.status).toBe(200);
          expect(response.body.data).toHaveLength(1);
          const row = response.body.data[0];
          expect(row.createdAt).toMatch(/\.123Z$/);
          ids.push(index === 2 ? row.user.id : row.id);
          cursor = response.body.page.nextCursor;
          firstCursor ??= cursor;
          if (!response.body.page.hasMore) {
            expect(cursor).toBeNull();
            break;
          }
          expect(cursor).toEqual(expect.any(String));
        }
        const expected =
          index === 2
            ? [0, 1, 2, 3]
                .sort(
                  (a, b) =>
                    fractions[b]!.localeCompare(fractions[a]!) ||
                    members[b]!.localeCompare(members[a]!),
                )
                .map((i) => members[i])
            : expectedIndexes.map((i) => courses[i]);
        expect(ids).toEqual(expected);
        expect(new Set(ids).size).toBe(4);
        const wrongFilter = path.replace(
          index === 2 ? "student" : "active",
          index === 2 ? "ta" : "archived",
        );
        expect(
          (
            await request(app)
              .get(`${wrongFilter}&cursor=${firstCursor}`)
              .set("Cookie", cookie)
          ).status,
        ).toBe(400);
        expect(
          (
            await request(app)
              .get(`${path}&cursor=invalid`)
              .set("Cookie", cookie)
          ).status,
        ).toBe(400);
        expect(
          (await request(app).get(`${path}&limit=0`).set("Cookie", cookie))
            .status,
        ).toBe(400);
        expect((await request(app).get(path)).status).toBe(401);
        // Previously-issued millisecond cursor shape is still accepted.
        const legacy = JSON.parse(
          Buffer.from(firstCursor!, "base64url").toString(),
        );
        legacy.createdAt = "2026-12-01T12:00:00.123Z";
        expect(
          (
            await request(app)
              .get(
                `${path}&cursor=${Buffer.from(JSON.stringify(legacy)).toString("base64url")}`,
              )
              .set("Cookie", cookie)
          ).status,
        ).toBe(200);
      }
      const outsiderLogin = await authService.login(
        `${outsider}@example.edu`,
        "correct horse battery staple",
      );
      expect(
        (
          await request(app)
            .get(paths[2]!)
            .set("Cookie", `${SESSION_COOKIE_NAME}=${outsiderLogin.credential}`)
        ).status,
      ).toBe(404);
    },
  );
});
