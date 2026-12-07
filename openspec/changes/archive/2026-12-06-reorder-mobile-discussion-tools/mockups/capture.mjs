/* global document, innerWidth, console */
import { chromium, expect } from "@playwright/test";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { URL } from "node:url";
const dir = resolve("test-results/mobile-toolbar-design");
mkdirSync(dir, { recursive: true });
const css = readFileSync(new URL("./proposed.css", import.meta.url), "utf8");
const browser = await chromium.launch();
const page = await browser.newPage();
// Keep the existing thread-events connection in memory; no live backend is used.
await page.routeWebSocket("**/api/v1/thread-events", () => {});
const results = [];
const shot = async (name) => {
  await page.screenshot({
    path: resolve(dir, name + ".png"),
    fullPage: true,
    animations: "disabled",
    caret: "hide",
  });
};
async function propose() {
  await page.addStyleTag({ content: css });
  // Browser-only reordering of EXISTING nodes illustrates the required DOM/tab order.
  // No HTML, React or CSS source is modified; handlers remain on their original nodes.
  await page.evaluate(() => {
    const t = document.querySelector(".discussion-toolbar.mobile-tools");
    if (t) {
      t.insertBefore(t.querySelector(".create-post"), t.firstChild);
      t.insertBefore(
        t.querySelector(".filter-overlay-trigger"),
        t.querySelector(".mobile-search-toggle"),
      );
    }
  });
}
async function measure() {
  return page.locator(".discussion-toolbar").evaluate((t) => ({
    order: [...t.children].map(
      (e) => e.getAttribute("aria-label") || e.textContent.trim(),
    ),
    rects: [...t.querySelectorAll(":scope > button")].map((e) => {
      const r = e.getBoundingClientRect();
      return {
        name: e.getAttribute("aria-label") || e.textContent.trim(),
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
      };
    }),
    overflow: document.documentElement.scrollWidth > innerWidth,
  }));
}
try {
  for (const width of [320, 390])
    for (const archived of [false, true]) {
      await page.setViewportSize({ width, height: 780 });
      await page.request.get(
        `http://127.0.0.1:5198/__design/state${archived ? "?archived=1" : ""}`,
      );
      await page.goto(
        `http://127.0.0.1:5198/courses/course-1${archived ? "?filter=question&tag=optics&tag=waves" : ""}`,
      );
      await expect(page.locator(".create-post")).toBeVisible();
      await expect(
        page.getByText("How does light bend?", { exact: true }),
      ).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const label = `${width}-${archived ? "archived-count3" : "active"}`;
      await shot(label + "-before");
      await propose();
      await shot(label + "-after");
      const m = await measure();
      results.push({ scenario: label, ...m });
      expect(m.overflow).toBe(false);
      for (const r of m.rects) {
        expect(r.width).toBeGreaterThanOrEqual(44);
        expect(r.height).toBeGreaterThanOrEqual(44);
      }
      const create = page.locator(".create-post");
      await create.focus();
      await page.keyboard.press("Tab");
      await expect(page.locator(".filter-overlay-trigger")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.locator(".mobile-search-toggle")).toBeFocused();
      await page.keyboard.press("Enter");
      const input = page.getByRole("searchbox", { name: "Search posts" });
      await expect(input).toBeFocused();
      await shot(label + "-search-open");
      // Clear and outside dismissal retain the current app's focus and query semantics.
      await input.fill("light");
      await page.getByRole("button", { name: "Clear search" }).click();
      await expect(input).toBeVisible();
      await input.fill("refraction");
      await page.keyboard.press("Escape");
      await expect(page.locator(".mobile-search-toggle")).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(input).toHaveValue("refraction");
      await page.keyboard.press("Escape");
      await page.keyboard.press("/");
      await expect(input).toBeFocused();
      await page.getByText("How does light bend?", { exact: true }).focus();
      // Use a non-navigating outside pointer target; do not mutate course/post state.
      await page.locator(".app-bar-course").click();
      await expect(input).not.toBeVisible();
      await page.locator(".mobile-search-toggle").click();
      await expect(input).toHaveValue("refraction");
      await page.setViewportSize({ width: 851, height: 780 });
      await expect(input).toBeFocused();
      await page.setViewportSize({ width, height: 780 });
      await expect(input).toBeFocused();
      // React restores its baseline DOM order on breakpoint change; reapply mock-only order.
      await propose();
      await page.keyboard.press("Escape");
      await page.locator(".filter-overlay-trigger").click();
      await expect(
        page.getByRole("dialog", { name: "Post filters" }),
      ).toBeVisible();
      await shot(label + "-filters-open");
      const overlay = await page
        .getByRole("dialog", { name: "Post filters" })
        .boundingBox();
      expect(overlay.x).toBeGreaterThanOrEqual(0);
      expect(overlay.x + overlay.width).toBeLessThanOrEqual(width);
      expect(overlay.y).toBeGreaterThanOrEqual(0);
      expect(overlay.y + overlay.height).toBeLessThanOrEqual(780);
      await page.keyboard.press("Escape");
      await expect(page.locator(".filter-overlay-trigger")).toBeFocused();
    }
  await page.request.get("http://127.0.0.1:5198/__design/state");
  for (const width of [851, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("http://127.0.0.1:5198/courses/course-1");
    await expect(
      page.getByRole("searchbox", { name: "Search posts" }),
    ).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await shot(`${width}-desktop-before`);
    const before = await measure();
    await propose();
    await shot(`${width}-desktop-after`);
    const after = await measure();
    expect(after).toEqual(before);
    expect(
      readFileSync(resolve(dir, `${width}-desktop-after.png`)).equals(
        readFileSync(resolve(dir, `${width}-desktop-before.png`)),
      ),
    ).toBe(true);
    results.push({ scenario: `${width}-desktop-unchanged`, ...after });
  }
  writeFileSync(
    resolve(dir, "measurements.json"),
    JSON.stringify(results, null, 2),
  );
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
