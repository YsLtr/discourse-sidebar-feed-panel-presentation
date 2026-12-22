#!/usr/bin/env node
/**
 * Capture real Discourse sites with and without the built userscript.
 *
 * Usage:
 *   node scripts/capture-screenshots.mjs [--only linuxdo] [--chrome /path/to/chrome]
 *
 * Requires a local Chrome/Chromium/Brave binary and network access. The script
 * uses the DevTools Protocol directly, so it has no npm dependencies. Screenshots
 * are written as WebP files to assets/screenshots. The userscript itself is read
 * from ../discourse-sidebar-feed-panel/dist/discourse-sidebar-feed-panel.user.js
 * by default; pass --userscript to use another build.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
function arg(name, fallback = null) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] ?? fallback : fallback;
}
const only = arg("only");
const chrome = arg("chrome") || process.env.CHROME_BIN || ["/opt/brave-origin-bin/brave", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
const userscriptPath = resolve(arg("userscript") || join(ROOT, "..", "discourse-sidebar-feed-panel", "dist", "discourse-sidebar-feed-panel.user.js"));
const OUT = join(ROOT, "assets", "screenshots");
const SITES = [
  { id: "linuxdo", url: "https://linux.do/", name: "LINUX DO" },
  { id: "meta", url: "https://meta.discourse.org/latest", name: "Discourse Meta" },
  { id: "openai", url: "https://community.openai.com/", name: "OpenAI Developer Community" },
  { id: "chrultrabook", url: "https://forum.chrultrabook.com/", name: "Chrultrabook Forum" },
];
if (!chrome) throw new Error("No Chrome/Chromium/Brave binary found. Pass --chrome.");

const userscript = await readFile(userscriptPath, "utf8");
const profile = await mkdtemp(join(tmpdir(), "sfp-presentation-"));
await mkdir(OUT, { recursive: true });

const browser = spawn(chrome, [
  "--headless=new",
  "--no-sandbox",
  "--disable-gpu",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-extensions",
  "--disable-blink-features=AutomationControlled",
  "--remote-debugging-port=0",
  `--user-data-dir=${profile}`,
  "--window-size=1440,900",
  "about:blank",
], { stdio: "ignore" });

async function waitForPort() {
  const file = join(profile, "DevToolsActivePort");
  const started = Date.now();
  while (Date.now() - started < 20000) {
    try {
      const lines = (await readFile(file, "utf8")).split("\n").filter(Boolean);
      if (lines[0]) return lines[0];
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Chrome did not expose a DevTools port");
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  call(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async evaluate(expression, awaitPromise = true) {
    const result = await this.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise });
    if (result.exceptionDetails) throw new Error(`Evaluation failed: ${JSON.stringify(result.exceptionDetails)}`);
    return result.result?.value;
  }
}

let cdp;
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
  await cdp.call("Network.enable");
  await cdp.call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  await cdp.call("Network.setUserAgentOverride", {
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
    acceptLanguage: "zh-CN,zh;q=0.9,en;q=0.8",
  });

  async function waitFor(expression, timeoutMs = 25000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (await cdp.evaluate(expression).catch(() => false)) return true;
      await new Promise((r) => setTimeout(r, 400));
    }
    return false;
  }

  async function screenshot(path) {
    const { data } = await cdp.call("Page.captureScreenshot", { format: "webp", quality: 88, fromSurface: true, captureBeyondViewport: false });
    await writeFile(path, Buffer.from(data, "base64"));
    return Buffer.byteLength(data, "base64");
  }

  const injection = `(function(){
    const store = new Map();
    const PREFIX = "__sfp_capture_gm__:";
    store.set(PREFIX + "sfp_site:" + encodeURIComponent(location.origin) + ":sfp_feed_mode_enabled", true);
    globalThis.GM_getValue = (key, fallback) => store.has(key) ? store.get(key) : fallback;
    globalThis.GM_setValue = (key, value) => store.set(key, value);
    globalThis.GM_deleteValue = (key) => store.delete(key);
    globalThis.GM_addStyle = (css) => { const s = document.createElement("style"); s.textContent = css; (document.head || document.documentElement).appendChild(s); return s; };
    globalThis.GM_registerMenuCommand = () => {};
    globalThis.unsafeWindow = window;
    ${userscript.replace(/<\/script>/gi, "<\\/script>")}
    return true;
  })()`;

  for (const site of SITES) {
    if (only && site.id !== only) continue;
    console.log(`[capture] ${site.name}`);
    await cdp.call("Page.navigate", { url: site.url });
    await waitFor("document.readyState === 'complete'", 30000);
    await waitFor("!!document.querySelector('#d-sidebar')", 25000);
    await new Promise((r) => setTimeout(r, 4500));
    const nativePath = join(OUT, `${site.id}-native.webp`);
    await screenshot(nativePath);
    console.log(`  native  -> ${nativePath}`);
    await cdp.evaluate(injection);
    await waitFor("!!document.querySelector('.sfp-toggle-btn')", 15000);
    await cdp.evaluate(`(() => {
      const toggle = document.querySelector('.sfp-toggle-btn');
      if (toggle && !toggle.classList.contains('active') && !document.querySelector('.sfp-feed-container')) toggle.click();
      return !!toggle;
    })()`);
    const ok = await waitFor("document.querySelectorAll('.sfp-topic-item').length >= 5", 25000);
    if (!ok) {
      const diag = await cdp.evaluate(`JSON.stringify({
        title: document.title, url: location.href, sidebar: !!document.querySelector('#d-sidebar'),
        toggles: document.querySelectorAll('.sfp-toggle-btn').length,
        containers: document.querySelectorAll('.sfp-feed-container').length,
        items: document.querySelectorAll('.sfp-topic-item').length,
        container: !!(window.Discourse && window.Discourse.__container__),
        anchors: [...document.querySelectorAll('#site-logo, .logo-wrapper, .d-header .title a, .header-logo')].length
      })`);
      console.warn(`  feed did not render on ${site.id}: ${diag}`);
    }
    await new Promise((r) => setTimeout(r, 1200));
    const feedPath = join(OUT, `${site.id}-feed.webp`);
    await screenshot(feedPath);
    console.log(`  feed    -> ${feedPath}`);
    await new Promise((r) => setTimeout(r, 600));
  }
  cdp.ws.close();
} finally {
  browser.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 400));
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
