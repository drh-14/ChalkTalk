import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createServer } from "vite";
import { expect, test } from "@playwright/test";

const root = resolve(import.meta.dirname, "../..");
const evidence = resolve(
  root,
  "test-results/browser-screenshots/statistics-polish",
);
let vite, origin;
test.beforeAll(async () => {
  await mkdir(evidence, { recursive: true });
  vite = await createServer({
    root: resolve(root, "apps/web"),
    server: { host: "127.0.0.1", port: 0 },
  });
  await vite.listen();
  origin = vite.resolvedUrls.local[0].replace(/\/$/, "");
});
test.afterAll(async () => {
  await vite?.close();
});

async function open(page, questions, timeZone) {
  await page.routeWebSocket("**/api/v1/**", () => {});
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const respond = (body) => route.fulfill({ json: body });
    switch (url.pathname) {
      case "/api/v1/sessions/current":
        return respond({
          data: {
            id: "session",
            user: {
              id: "user-1",
              displayName: "Professor",
              email: "prof@example.edu",
            },
            csrfToken: "csrf",
            expiresAt: "2090-01-01T00:00:00Z",
          },
        });
      case "/api/v1/courses/course-1/members/user-1":
        return respond({ data: { role: "instructor" } });
      case "/api/v1/courses/course-1":
        return respond({
          data: { id: "course-1", name: "Physics", status: "active" },
        });
      case "/api/v1/courses/course-1/statistics/pulse":
        expect(url.searchParams.get("timeZone")).toBe(timeZone);
        return respond({
          data: {
            courseId: "course-1",
            timeZone,
            firstQuestionAt: questions
              ? questions === 1
                ? "2025-01-02T12:00:00Z"
                : "2026-08-24T12:00:00Z"
              : null,
            lastQuestionAt: questions
              ? questions === 1
                ? "2025-01-02T12:00:00Z"
                : "2026-11-18T12:00:00Z"
              : null,
            questions,
            answered: 0,
            unanswered: questions,
            medianFirstAnswerMinutes: null,
            hours: Array.from({ length: 7 }, (_, day) =>
              Array.from({ length: 24 }, (_, hour) =>
                day === 1 && hour === 10 ? questions : 0,
              ),
            ),
            weeks: questions ? [{ weekStart: "2026-08-23", questions }] : [],
            topics: [],
            helpers: [],
            generatedAt: "2026-11-18T12:00:00Z",
          },
        });
      case "/api/v1/courses/course-1/statistics":
        return respond({
          data: {
            courseId: "course-1",
            period: "30d",
            dailyActivity: [],
            postsViewed: 0,
            averageResponseTimeSeconds: null,
            generatedAt: "2026-11-18T12:00:00Z",
          },
        });
      case "/api/v1/courses/course-1/statistics/students":
        return respond({
          data: [],
          page: { hasMore: false, nextCursor: null },
        });
      case "/api/v1/courses/course-1/threads/unread-count":
      case "/api/v1/users/me/notifications/unread-count":
        return respond({ data: { count: 0 } });
      case "/api/v1/courses":
        return respond({
          data: [],
          page: { hasMore: false, nextCursor: null },
        });
      default:
        throw new Error(`Unexpected mocked API request: ${url.pathname}`);
    }
  });
  await page.goto(`${origin}/courses/course-1/statistics`);
}

async function checkHeading(page, subtitleText) {
  const title = page.getByRole("heading", {
    name: "Course statistics",
    exact: true,
  });
  const subtitle = page.getByText(subtitleText, { exact: true });
  await expect(title).toBeVisible();
  await expect(subtitle).toBeVisible();
  const titleBox = await title.boundingBox();
  const subtitleBox = await subtitle.boundingBox();
  expect(subtitleBox.y - (titleBox.y + titleBox.height)).toBeCloseTo(8, 1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await expect(
    page.getByRole("region", { name: "Course statistics" }),
  ).toBeVisible();
}

for (const viewport of [
  { name: "desktop", width: 1440, height: 1000 },
  { name: "mobile", width: 390, height: 844 },
]) {
  for (const scenario of [
    {
      name: "normal",
      questions: 9,
      timeZone: "America/New_York",
      expected:
        "9 questions from Aug 24, 2026 – Nov 18, 2026, shown in America/New York time",
    },
    {
      name: "singular",
      questions: 1,
      timeZone: "Europe/London",
      expected:
        "1 question from Jan 2, 2025 – Jan 2, 2025, shown in Europe/London time",
    },
    { name: "empty", questions: 0, timeZone: "America/New_York" },
  ]) {
    test(`${viewport.name} ${scenario.name} pulse punctuation and heading spacing`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport,
        locale: "en-US",
        timezoneId: scenario.timeZone,
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      try {
        await open(page, scenario.questions, scenario.timeZone);
        if (scenario.questions) {
          await expect(page.locator(".pulse-span")).toHaveText(
            scenario.expected,
          );
          await expect(
            page.getByRole("group", { name: "Questions by weekday and hour" }),
          ).toBeVisible();
        } else {
          await expect(
            page.getByRole("heading", { name: "No questions yet" }),
          ).toBeVisible();
          await expect(page.locator(".pulse-span")).toHaveCount(0);
        }
        await checkHeading(
          page,
          "When students ask, what they ask about, and who answers",
        );
        await page.screenshot({
          path: resolve(evidence, `${viewport.name}-${scenario.name}.png`),
          fullPage: true,
        });
        if (scenario.name === "normal") {
          await page
            .getByRole("button", { name: "Activity", exact: true })
            .click();
          await expect(
            page.getByText("No students are currently enrolled."),
          ).toBeVisible();
          await checkHeading(
            page,
            "Discussion activity and current student participation",
          );
          await expect(page.getByLabel("Period")).toBeVisible();
          await page.screenshot({
            path: resolve(evidence, `${viewport.name}-activity.png`),
            fullPage: true,
          });
        }
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    });
  }
}
