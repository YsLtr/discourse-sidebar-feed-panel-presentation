#!/usr/bin/env node
/**
 * Local UX / accessibility audit for the presentation page.
 * Requires the preview server (npm run dev) and a Chrome/Chromium/Brave binary.
 * Usage: node scripts/audit.mjs [--url http://127.0.0.1:4173] [--chrome ...]
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const argv = process.argv.slice(2);
const arg = (name, fallback = null) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] ?? fallback : fallback;
};
const url = arg("url") || "http://127.0.0.1:4173";
const chrome =
  arg("chrome") ||
  process.env.CHROME_BIN ||
  ["/opt/brave-origin-bin/brave", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
if (!chrome) throw new Error("No Chrome/Chromium/Brave binary found. Pass --chrome.");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = await mkdtemp(join(tmpdir(), "sfp-presentation-audit-"));
const auditDir = join(ROOT, "docs", "audit");
await mkdir(auditDir, { recursive: true });

const browser = spawn(chrome, [
  "--headless=new", "--no-sandbox", "--disable-gpu", "--no-first-run",
  "--no-default-browser-check", "--disable-extensions", "--disable-blink-features=AutomationControlled",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1440,900", "about:blank",
], { stdio: "ignore" });

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: done, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : done(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  call(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }
  async evaluate(expression, awaitPromise = true) {
    const result = await this.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise });
    if (result.exceptionDetails) throw new Error(`Evaluation failed: ${JSON.stringify(result.exceptionDetails)}`);
    return result.result?.value;
  }
  waitForEvent(method, timeout = 20000) {
    const start = Date.now();
    return new Promise((resolve, reject) => {
      const timer = setInterval(() => {
        const index = this.events.findIndex((e) => e.method === method);
        if (index >= 0) {
          clearInterval(timer);
          resolve(this.events.splice(index, 1)[0].params);
        } else if (Date.now() - start > timeout) {
          clearInterval(timer);
          reject(new Error(`Timeout waiting for ${method}`));
        }
      }, 100);
    });
  }
}

async function waitForPort() {
  const file = join(profile, "DevToolsActivePort");
  const start = Date.now();
  while (Date.now() - start < 20000) {
    try {
      const lines = (await readFile(file, "utf8")).split("\n").filter(Boolean);
      if (lines[0]) return lines[0];
    } catch {}
    await sleep(100);
  }
  throw new Error("Chrome did not expose a DevTools port");
}

function summarizeImages() {
  return [...document.images].map((img) => ({
    src: img.getAttribute("src"),
    alt: img.alt ? "ok" : "decorative",
    loaded: img.complete && img.naturalWidth > 0,
  }));
}

let cdp;
const report = { url, checks: {}, axe: null, consoleErrors: [] };
try {
  const port = await waitForPort();
  let page = null;
  for (let attempt = 0; attempt < 50 && !page; attempt++) {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    if (!page) await new Promise((r) => setTimeout(r, 200));
  }
  if (!page) throw new Error("Chrome did not expose a page target");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  cdp = new CDP(ws);
  await cdp.call("Page.enable");
  await cdp.call("Runtime.enable");
  await cdp.call("Log.enable");
  await cdp.call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  await cdp.call("Page.navigate", { url });
  await cdp.waitForEvent("Page.loadEventFired");
  await sleep(900);

  report.checks.initial = await cdp.evaluate(`(() => {
    const selected = document.querySelector('[role="tab"][aria-selected="true"]');
    return {
      title: document.title,
      h1: document.querySelector('h1')?.textContent.trim(),
      activeSite: selected?.dataset.site,
      native: document.querySelector('#shot-native')?.getAttribute('src'),
      feed: document.querySelector('#shot-feed')?.getAttribute('src'),
      sections: [...document.querySelectorAll('main section[id]')].map((s) => s.id),
      heroImageLoaded: document.querySelector('.hero-visual img')?.naturalWidth > 0,
    };
  })()`);

  // Scroll through the page to trigger lazy images, then come back to the top.
  const height = await cdp.evaluate("document.documentElement.scrollHeight");
  for (let y = 0; y < height; y += 700) {
    await cdp.evaluate(`window.scrollTo(0, ${y})`);
    await sleep(120);
  }
  await sleep(700);
  await cdp.evaluate("window.scrollTo(0, 0)");
  await sleep(200);
  report.checks.images = await cdp.evaluate(`(${summarizeImages.toString()})()`);
  report.checks.overflowDesktop = await cdp.evaluate("({ scrollWidth: document.documentElement.scrollWidth, innerWidth, overflow: document.documentElement.scrollWidth - innerWidth > 1 })");

  report.checks.scrollHeight = await cdp.evaluate("document.documentElement.scrollHeight");
  const { data: desktop } = await cdp.call("Page.captureScreenshot", { format: "webp", quality: 86, fromSurface: true });
  await writeFile(join(auditDir, "desktop.webp"), Buffer.from(desktop, "base64"));
  const metrics = await cdp.call("Page.getLayoutMetrics");
  const contentSize = metrics.cssContentSize || metrics.contentSize;
  const { data: full } = await cdp.call("Page.captureScreenshot", {
    format: "webp", quality: 78, fromSurface: true, captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: contentSize.width, height: contentSize.height, scale: 1 },
  });
  await writeFile("/tmp/sfp-presentation-full.webp", Buffer.from(full, "base64"));

  // Site tabs.
  await cdp.evaluate("document.querySelector('#tab-meta').click()");
  await sleep(350);
  // TOC scroll spy.
  await cdp.evaluate(`(() => {
    const target = document.querySelector('#performance');
    const top = target.getBoundingClientRect().top + window.scrollY - 80;
    const root = document.documentElement;
    const previous = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, top);
    root.style.scrollBehavior = previous;
    return true;
  })()`);
  await sleep(450);
  report.checks.tocSpy = await cdp.evaluate("document.querySelector('.toc-link.active')?.getAttribute('href')");
  await cdp.evaluate("window.scrollTo(0, 0)");
  await sleep(250);

  report.checks.tabs = await cdp.evaluate(`(() => ({
    active: document.querySelector('[role="tab"][aria-selected="true"]')?.dataset.site,
    native: document.querySelector('#shot-native')?.getAttribute('src'),
    feed: document.querySelector('#shot-feed')?.getAttribute('src'),
    labelledby: document.querySelector('#showcase-panel')?.getAttribute('aria-labelledby'),
    selectedTabIndex: document.querySelector('#tab-meta')?.tabIndex,
  }))()`);

  // Keyboard tab navigation.
  await cdp.evaluate("document.querySelector('#tab-meta').focus()");
  await cdp.call("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 });
  await cdp.call("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 });
  await sleep(300);
  report.checks.tabKeyboard = await cdp.evaluate("document.querySelector('[role=tab][aria-selected=true]')?.dataset.site");

  // Dialog and focus.
  await cdp.evaluate("document.querySelector('#open-lightbox').focus(); document.querySelector('#open-lightbox').click()");
  await sleep(350);
  report.checks.dialog = await cdp.evaluate(`(() => ({
    open: document.getElementById('shot-dialog').open,
    title: document.getElementById('dialog-title').textContent,
    count: document.getElementById('dialog-count').textContent,
    focusInside: document.getElementById('shot-dialog').contains(document.activeElement),
    bodyLocked: document.documentElement.classList.contains('dialog-open'),
  }))()`);
  await cdp.evaluate("document.getElementById('dialog-next').click()");
  await sleep(250);
  report.checks.dialogNext = await cdp.evaluate("document.getElementById('dialog-title').textContent");
  await cdp.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await cdp.call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await sleep(300);
  report.checks.dialogClosedByEscape = await cdp.evaluate("!document.getElementById('shot-dialog').open");
  report.checks.focusReturned = await cdp.evaluate("document.activeElement?.id || document.activeElement?.className");

  // Clipboard copy.
  await cdp.call("Browser.grantPermissions", { origin: new URL(url).origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  await cdp.evaluate("document.querySelector('.copy-btn[data-copy]').click()");
  await sleep(350);
  report.checks.copy = await cdp.evaluate(`(async () => {
    let clipboard = null;
    try { clipboard = await navigator.clipboard.readText(); } catch (error) { clipboard = 'ERROR: ' + error.message; }
    return { clipboard, toast: document.getElementById('toast').textContent, toastShown: document.getElementById('toast').classList.contains('show') };
  })()`);

  // Axe. Download once at runtime; skip cleanly when offline.
  try {
    const axeSource = await (await fetch("https://cdn.jsdelivr.net/npm/axe-core@4.10.3/axe.min.js", { signal: AbortSignal.timeout(15000) })).text();
    if (!axeSource.includes("axe")) throw new Error("axe not downloaded");
    await cdp.evaluate(axeSource + "; true;");
    const axeResult = await cdp.evaluate(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } }).then((r) => ({
      violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 4).map((n) => ({ target: n.target, html: n.html.slice(0, 180), summary: n.failureSummary })) })),
      incomplete: r.incomplete.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 3).map((n) => ({ target: n.target, html: n.html.slice(0, 180) })) })),
      passes: r.passes.length,
    }))`);
    report.axe = axeResult;
  } catch (error) {
    report.axe = { skipped: true, reason: String(error) };
  }

  // Mobile pass at 375px.
  await cdp.call("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
  await cdp.call("Page.navigate", { url });
  await cdp.waitForEvent("Page.loadEventFired");
  await sleep(900);
  report.checks.mobile = await cdp.evaluate(`(() => {
    const style = (sel) => getComputedStyle(document.querySelector(sel));
    const rect = (sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? { width: r.width, height: r.height } : null; };
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth,
      overflow: document.documentElement.scrollWidth - innerWidth > 1,
      siteNavDisplay: style('.site-nav').display,
      mobileMenuDisplay: style('.mobile-menu').display,
      headerInstall: rect('.header-install'),
      menuSummary: rect('.mobile-menu summary'),
      primaryHeroButton: rect('.hero-actions .btn-primary'),
      pairColumns: style('.pair').gridTemplateColumns,
      dialogPairColumns: style('.dialog-pair').gridTemplateColumns,
    };
  })()`);
  await cdp.call("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  const { data: mobile } = await cdp.call("Page.captureScreenshot", { format: "webp", quality: 86, fromSurface: true });
  await writeFile(join(auditDir, "mobile.webp"), Buffer.from(mobile, "base64"));
  const mobileHeight = await cdp.evaluate("document.documentElement.scrollHeight");
  const mobileMetrics = await cdp.call("Page.getLayoutMetrics");
  const mobileContentSize = mobileMetrics.cssContentSize || mobileMetrics.contentSize;
  const { data: mobileFull } = await cdp.call("Page.captureScreenshot", {
    format: "webp", quality: 78, fromSurface: true, captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: mobileContentSize.width, height: mobileContentSize.height, scale: 1 },
  });
  await writeFile("/tmp/sfp-presentation-mobile-full.webp", Buffer.from(mobileFull, "base64"));
  report.checks.mobile.scrollHeight = mobileHeight;

  await cdp.evaluate("document.querySelector('.mobile-menu summary').click()");
  await sleep(150);
  report.checks.mobileMenu = await cdp.evaluate("document.querySelector('.mobile-menu').hasAttribute('open')");
  await cdp.evaluate("document.querySelector('.mobile-menu a[href=\"#install\"]').click()");
  await sleep(200);
  report.checks.mobileMenuClosed = await cdp.evaluate("!document.querySelector('.mobile-menu').hasAttribute('open')");

  // Capture any uncaught page errors emitted through the Runtime / Log domains.
  // Mid-size layout checks (no screenshots): tablet / small laptop.
  for (const [width, mobile] of [[1024, false], [768, false], [320, true]]) {
    await cdp.call("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile });
    await sleep(450);
    report.checks[`layout${width}`] = await cdp.evaluate(`({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth,
      overflow: document.documentElement.scrollWidth - innerWidth > 1,
      siteNavDisplay: getComputedStyle(document.querySelector('.site-nav')).display,
      mobileMenuDisplay: getComputedStyle(document.querySelector('.mobile-menu')).display,
      tocDisplay: getComputedStyle(document.querySelector('.toc')).display,
    })`);
  }

  report.consoleErrors = cdp.events
    .filter((e) => e.method === "Runtime.exceptionThrown" || (e.method === "Log.entryAdded" && e.params.entry.level === "error"))
    .map((e) => e.params.exceptionDetails?.text || e.params.entry?.text)
    .slice(0, 10);

  cdp.ws.close();
} finally {
  browser.kill("SIGTERM");
  await sleep(400);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}

console.log(JSON.stringify(report, null, 2));
