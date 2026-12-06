import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { createServer } from "vite";
import { expect, test } from "@playwright/test";

const root = resolve(import.meta.dirname, "../..");
const evidence =
  process.env.TOOLBAR_EVIDENCE_DIR ??
  resolve(root, "test-results/browser-screenshots/mobile-discussion-toolbar");
mkdirSync(evidence, { recursive: true });
let vite, origin;
test.beforeAll(async () => {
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

const date = "2026-10-01T00:00:00Z";
const post = {
  id: "post-1",
  courseId: "course-1",
  type: "question",
  deleted: false,
  title: "How does light bend?",
  bodyMarkdown: "Explain refraction.",
  author: {
    userId: "user-1",
    displayName: "Alex",
    anonymous: false,
    deleted: false,
  },
  anonymous: false,
  private: false,
  tags: [],
  attachments: [],
  createdAt: date,
  updatedAt: date,
  lastActivityAt: date,
  version: 1,
};
async function mockApi(page, status = "active") {
  const requests = [];
  const course = {
    id: "course-1",
    organizationId: "org-1",
    name: "Physics",
    status,
    joinCode: null,
    allowAnonymousPosting: true,
    allowPrivatePosting: true,
    allowFollowupResolution: true,
    createdAt: date,
    updatedAt: date,
    version: 1,
  };
  const member = {
    id: "membership-1",
    courseId: course.id,
    user: { id: "user-1", displayName: "Alex" },
    role: "student",
    createdAt: date,
    updatedAt: date,
    version: 1,
  };
  // Idle mocked channel: no real API, database or live-event backend.
  await page.routeWebSocket("**/api/v1/thread-events", () => {});
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    requests.push(url);
    const data = (value) =>
      route.fulfill({ headers: { ETag: '"v1"' }, json: { data: value } });
    const list = (value) =>
      route.fulfill({
        json: { data: value, page: { hasMore: false, nextCursor: null } },
      });
    if (path.endsWith("/sessions/current"))
      return data({
        id: "session-1",
        user: { id: "user-1", displayName: "Alex", email: "alex@example.edu" },
        csrfToken: "csrf",
        expiresAt: "2090-01-01T00:00:00Z",
      });
    if (path === "/api/v1/courses/course-1") return data(course);
    if (path === "/api/v1/courses") return list([course]);
    if (path.endsWith("/members/user-1")) return data(member);
    if (path.endsWith("/members")) return list([member]);
    if (path.endsWith("/post-folders"))
      return list([
        {
          id: "01a0e5cc-58ae-7009-9f43-d5453c12bca9",
          courseId: course.id,
          name: "Optics",
          order: 0,
          createdAt: date,
          updatedAt: date,
          version: 1,
        },
      ]);
    if (path.endsWith("/post-draft"))
      return data({
        courseId: course.id,
        content: null,
        updatedAt: null,
        version: 1,
      });
    if (path.endsWith("/posts")) return list([post]);
    if (path === "/api/v1/posts/post-1") return data(post);
    if (path.endsWith("/answers")) return data([]);
    if (path.endsWith("/followups"))
      return route.fulfill({
        json: { data: [], meta: { total: 0, nextCursor: null } },
      });
    if (path.endsWith("/notifications/count")) return data({ unread: 0 });
    if (
      path.endsWith("/notifications") ||
      path.endsWith("/collaboration-sessions")
    )
      return list([]);
    return route.fulfill({
      status: 404,
      json: { error: { code: "not_found", message: "Not found" } },
    });
  });
  return requests;
}
const toolbar = (page) => page.locator(".discussion-toolbar");
const create = (page) => toolbar(page).locator(".create-post");
const filters = (page) =>
  toolbar(page).getByRole("button", { name: "Filters", exact: true });
const toggle = (page) =>
  toolbar(page).getByRole("button", { name: "Search posts" });
const input = (page) => page.getByRole("searchbox", { name: "Search posts" });
async function shot(page, name) {
  await page.screenshot({
    path: resolve(evidence, `${name}.png`),
    fullPage: true,
    animations: "disabled",
    caret: "hide",
  });
}
async function open(page, width, status = "active", count = 0) {
  await page.setViewportSize({ width, height: 780 });
  const requests = await mockApi(page, status);
  const params = new URLSearchParams();
  if (count) params.set("filter", "question");
  for (let n = 0; n < (count === 12 ? 10 : count ? 2 : 0); n++)
    params.append("tag", `topic-${n}`);
  if (count === 12)
    params.set("folder", "01a0e5cc-58ae-7009-9f43-d5453c12bca9");
  await page.goto(`${origin}/courses/course-1?${params}`);
  await expect(create(page)).toBeVisible();
  await expect(page.getByText(post.title, { exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  if (count)
    await expect(filters(page)).toHaveAccessibleDescription(
      `${count} active filters`,
    );
  return requests;
}
async function mobileGeometry(page, label) {
  const buttons = toolbar(page).locator(":scope > button");
  expect(
    await buttons.evaluateAll((nodes) =>
      nodes.map(
        (e) =>
          e.getAttribute("aria-label") ??
          e.textContent.replace(/\d+$/, "").trim(),
      ),
    ),
  ).toEqual([label, "Filters", "Search posts"]);
  const rects = await buttons.evaluateAll((nodes) =>
    nodes.map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  );
  for (const r of rects) {
    expect(r.width).toBeGreaterThanOrEqual(44);
    expect(r.height).toBeGreaterThanOrEqual(44);
    expect(r.y).toBe(rects[0].y);
  }
  for (let n = 1; n < rects.length; n++)
    expect(rects[n].x).toBeGreaterThanOrEqual(
      rects[n - 1].x + rects[n - 1].width,
    );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  // Check rendered text fragments AND the plus icon, not just document overflow.
  const fits = await create(page).evaluate((button) => {
    const b = button.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(button.querySelector("span"));
    return [
      ...range.getClientRects(),
      button.querySelector("svg").getBoundingClientRect(),
    ].every(
      (r) =>
        r.left >= b.left &&
        r.right <= b.right &&
        r.top >= b.top &&
        r.bottom <= b.bottom,
    );
  });
  expect(fits).toBe(true);
  return rects;
}
async function assertSearchBorder(page, expanded) {
  await expect(toggle(page)).toHaveAttribute("aria-expanded", String(expanded));
  const actual = await toggle(page).evaluate((e) => {
    const s = getComputedStyle(e);
    if (e.getAttribute("aria-expanded") !== "true")
      return s.borderTopColor === "rgba(0, 0, 0, 0)";
    const probe = document.createElement("span");
    probe.style.color = "var(--accent-ink)";
    e.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    return s.borderTopColor === expected;
  });
  expect(actual).toBe(true);
}

for (const width of [320, 390])
  for (const [status, count] of [
    ["active", 0],
    ["archived", 3],
    ["archived", 12],
  ]) {
    test(`${width}px ${status} count ${count}: toolbar, search and overlay`, async ({
      page,
    }) => {
      const requests = await open(page, width, status, count);
      const key = `${width}-${status}-count${count}`;
      const label = status === "archived" ? "View saved draft" : "New post";
      const rects = await mobileGeometry(page, label);
      if (width === 320 && status === "archived")
        expect(rects[0].height).toBeGreaterThan(44);
      await shot(page, `${key}-toolbar`);
      await create(page).focus();
      await page.keyboard.press("Tab");
      await expect(filters(page)).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(toggle(page)).toBeFocused();
      await assertSearchBorder(page, false);
      await page.keyboard.press("Enter");
      await expect(input(page)).toBeFocused();
      await assertSearchBorder(page, true);
      const row = await toolbar(page).getByRole("search").boundingBox();
      const tb = await toolbar(page).boundingBox();
      expect(row.x).toBe(tb.x);
      expect(row.width).toBe(tb.width);
      expect(row.y).toBeGreaterThanOrEqual(rects[0].y + rects[0].height);
      await shot(page, `${key}-search-empty`);
      await input(page).fill("refraction");
      await expect
        .poll(() =>
          requests.some(
            (u) =>
              u.pathname.endsWith("/posts") &&
              u.searchParams.get("q") === "refraction",
          ),
        )
        .toBe(true);
      await shot(page, `${key}-search-query`);
      await page.keyboard.press("Escape");
      await expect(toggle(page)).toBeFocused();
      await expect(input(page)).not.toBeVisible();
      await assertSearchBorder(page, false);
      await page.keyboard.press("/");
      await expect(input(page)).toBeFocused();
      await expect(input(page)).toHaveValue("refraction");
      for (const target of [
        input(page),
        page.getByRole("button", { name: "Clear search" }),
      ]) {
        await target.focus();
        await page.setViewportSize({ width: 851, height: 780 });
        await expect(target).toBeFocused();
        await page.setViewportSize({ width, height: 780 });
        await expect(target).toBeFocused();
      }
      await page.getByRole("button", { name: "Clear search" }).click();
      await expect(input(page)).toBeVisible();
      await expect(input(page)).toHaveValue("");
      await assertSearchBorder(page, true);
      await input(page).fill("refraction");
      const outside = page.getByRole("button", {
        name: "Current section: Discussion",
        exact: true,
      });
      // A focusable, non-navigating outside control must retain the pointer's focus.
      await outside.click();
      await expect(outside).toBeFocused();
      await expect(input(page)).not.toBeVisible();
      await assertSearchBorder(page, false);
      await outside.click();
      await toggle(page).click();
      await expect(input(page)).toHaveValue("refraction");
      await filters(page).click();
      const overlay = page.getByRole("dialog", { name: "Post filters" });
      await expect(overlay).toBeVisible();
      expect(
        await overlay.evaluate((e) => e.contains(document.activeElement)),
      ).toBe(true);
      const r = await overlay.boundingBox();
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(width);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.y + r.height).toBeLessThanOrEqual(780);
      await shot(page, `${key}-filters`);
      await page.keyboard.press("Escape");
      await expect(filters(page)).toBeFocused();
      await filters(page).click();
      await page.getByRole("button", { name: "Close filters" }).click();
      await expect(filters(page)).toBeFocused();
      await filters(page).click();
      await outside.click();
      await expect(outside).toBeFocused();
      await expect(overlay).not.toBeVisible();
      await outside.click();
      await filters(page).click();
      await overlay.getByRole("radio", { name: "Notes", exact: true }).focus();
      await page.keyboard.press("Space");
      await expect
        .poll(() =>
          requests.some(
            (u) =>
              u.pathname.endsWith("/posts") &&
              u.searchParams.get("type") === "note",
          ),
        )
        .toBe(true);
      await page.keyboard.press("Escape");
      await shot(page, `${key}-filtered`);
      await mobileGeometry(page, label);
    });
  }

test("desktop stays unchanged at 851 and 1280px", async ({ page }) => {
  await open(page, 851);
  for (const width of [851, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(toggle(page)).toHaveCount(0);
    await expect(input(page)).toBeVisible();
    expect(
      await toolbar(page).evaluate((e) =>
        [...e.children].map((n) =>
          n.getAttribute("role") === "search"
            ? "Search posts"
            : (n.getAttribute("aria-label") ?? n.textContent.trim()),
        ),
      ),
    ).toEqual(["Search posts", "Filters", "New post"]);
    await expect(create(page)).toHaveAccessibleName("New post");
    await expect(create(page)).toHaveText("");
    const boxes = await Promise.all(
      [toolbar(page).getByRole("search"), filters(page), create(page)].map(
        (e) => e.boundingBox(),
      ),
    );
    expect(boxes[1].y).toBe(boxes[0].y);
    expect(boxes[2].y).toBe(boxes[0].y);
    expect(boxes[2].width).toBe(44);
    expect(boxes[2].height).toBe(44);
    expect(boxes[0].x + boxes[0].width).toBeLessThan(boxes[1].x);
    expect(boxes[1].x + boxes[1].width).toBeLessThan(boxes[2].x);
    await input(page).focus();
    await page.keyboard.press("Tab");
    await expect(filters(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(create(page)).toBeFocused();
    await page.mouse.move(0, 899);
    await create(page).blur();
    await shot(page, `${width}-desktop`);
    writeFileSync(
      resolve(evidence, `${width}-desktop.json`),
      JSON.stringify(boxes),
    );
  }
});

for (const status of ["active", "archived"])
  test(`${status}: detail back and create action remain available`, async ({
    page,
  }) => {
    await open(page, 390, status);
    await page.getByText(post.title, { exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Back to posts" }),
    ).toBeVisible();
    await shot(page, `${status}-detail`);
    await page.getByRole("button", { name: "Back to posts" }).click();
    await mobileGeometry(
      page,
      status === "archived" ? "View saved draft" : "New post",
    );
    await create(page).click();
    await expect(
      page.getByRole("button", { name: "Back to posts" }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Post title", exact: true }),
    ).toBeVisible();
    if (status === "archived")
      await expect(
        page.getByRole("textbox", { name: "Post title", exact: true }),
      ).toBeDisabled();
    await shot(page, `${status}-composer`);
  });

test("850px mobile retains the approved order", async ({ page }) => {
  await open(page, 850);
  await mobileGeometry(page, "New post");
  await shot(page, "850-mobile-toolbar");
});
