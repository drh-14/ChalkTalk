#!/usr/bin/env node
/* global document */
/** Render Mermaid once, then export both formats from the same VM-centered frame. */
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, URL } from "node:url";

const source = fileURLToPath(new URL("./architecture.mmd", import.meta.url));
const svgUrl = new URL("./architecture.svg", import.meta.url);
const svgPath = fileURLToPath(svgUrl);
const pngPath = fileURLToPath(new URL("./architecture.png", import.meta.url));
execFileSync("mmdc", ["-i", source, "-o", svgPath, "-b", "white"], {
  stdio: "inherit",
});

const svg = readFileSync(svgPath, "utf8");
const labeled = svg.replace(
  /<svg\b([^>]*)>/,
  '<svg$1 aria-labelledby="architecture-title architecture-description"><title id="architecture-title">ChalkTalk deployment architecture</title><desc id="architecture-description">A browser connects to services on a virtual machine. A Node.js worker runs jobs, Hocuspocus and Yjs provide CRDT collaboration, the services use Supabase PostgreSQL and object storage, and the API and worker connect to the Resend API over HTTPS.</desc>',
);
if (labeled === svg) throw new Error("Mermaid did not produce an SVG root");
writeFileSync(svgPath, labeled);

// Reuse Mermaid CLI's existing Puppeteer installation; no new dependency.
const mmdcPath = realpathSync(
  execFileSync("which", ["mmdc"], { encoding: "utf8" }).trim(),
);
const puppeteer = createRequire(mmdcPath)("puppeteer");
const browser = await puppeteer.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.goto(svgUrl.href);
  const frame = await page.evaluate(() => {
    const bounds = document.documentElement.viewBox.baseVal;
    const vm = document.querySelector('.cluster[id$="-VM"] > rect');
    if (!vm) throw new Error("Architecture diagram needs its VM group");
    const center =
      Number(vm.getAttribute("x")) + Number(vm.getAttribute("width")) / 2;
    // Expand only the outer frame. Never translate nodes, labels, or edge paths.
    const halfWidth = Math.max(
      center - bounds.x,
      bounds.x + bounds.width - center,
    );
    return {
      x: center - halfWidth,
      y: bounds.y,
      width: halfWidth * 2,
      height: bounds.height,
    };
  });
  if (
    ![frame.x, frame.y, frame.width, frame.height].every(Number.isFinite) ||
    frame.width <= 0 ||
    frame.height <= 0
  )
    throw new Error("Architecture diagram has an invalid frame");
  const framed = labeled
    .replace(
      /viewBox="[^"]+"/,
      `viewBox="${frame.x} ${frame.y} ${frame.width} ${frame.height}"`,
    )
    .replace(/max-width: [\d.]+px/, `max-width: ${frame.width}px`);
  if (framed === labeled) throw new Error("Architecture frame was not updated");
  writeFileSync(svgPath, framed);

  // Rasterize the final framed SVG, not the unframed Mermaid source.
  const width = 784;
  await page.setViewport({
    width,
    height: Math.ceil((width * frame.height) / frame.width),
    deviceScaleFactor: 2,
  });
  await page.goto(svgUrl.href);
  await page.screenshot({ path: pngPath });
} finally {
  await browser.close();
}
