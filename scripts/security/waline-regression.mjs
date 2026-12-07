// Runs entirely against local synthetic data. Never posts to the real Waline server.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "node:http";

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const control = process.argv.includes("--vulnerable-control");
const output = join(root, ".artifacts/waline-security", control ? "vulnerable-control" : "regression");
await mkdir(output, { recursive: true });
const esbuild = require(createRequire(require.resolve("tsx/package.json")).resolve("esbuild"));
const waline = dirname(require.resolve("@waline/client"));
const patch = await readFile(join(waline, "slim.js"), "utf8");
assert.match(patch, /sanitizeWalineHtml\(i\.parse\(st\(e,t\)\)\)/, "Pinned Waline preview patch is absent");
assert.match(patch, /renderWalineUsers\(o,e,a,t\)/);
assert.match(patch, /renderWalineRecentComments\(a,e\)/);
await esbuild.build({
  stdin: { contents: `import * as client from ${JSON.stringify(join(waline, "slim.js"))};import * as security from ${JSON.stringify(join(waline, "security.js"))};window.testWaline={...client,...security};`, resolveDir: root },
  outfile: join(output, "fixture.js"), bundle: true, format: "iife", platform: "browser",
  plugins: control ? [{ name: "local-vulnerable-control", setup(build) {
    build.onLoad({ filter: /[\\/]slim\.js$/ }, async ({ path }) => ({
      contents: (await readFile(path, "utf8")).replace("sanitizeWalineHtml(i.parse(st(e,t)))", "i.parse(st(e,t))"), loader: "js",
    }));
  }}] : [],
});
const playwrightPath = process.env.PLAYWRIGHT_MODULE;
const { chromium } = playwrightPath ? await import(pathToFileURL(playwrightPath).href) : await import("playwright");
const script = await readFile(join(output, "fixture.js"));
const server = createServer((request, response) => {
  response.setHeader("Content-Type", request.url === "/fixture.js" ? "text/javascript" : "text/html");
  response.end(request.url === "/fixture.js" ? script : '<!doctype html><html><head><meta charset="utf-8"></head><body><div id="waline"></div><div id="users"></div><div id="recent"></div><script src="/fixture.js"></script></body></html>');
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}) });
const checks = [];
try {
  const page = await browser.newPage();
  const requests = [];
  page.on("pageerror", error => console.log("fixture page error:", error.message));

  page.on("request", request => requests.push({ url: request.url(), method: request.method() }));
  const payload = '<img src="/missing-image" onerror="window.__walineXss=1"><svg onload="window.__walineXss=2"></svg><a href="javascript:window.__walineXss=3">unsafe link</a><form><input autofocus onfocus="window.__walineXss=4"></form><style>body{display:none}</style>';
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/api/")) {
      let data;
      if (url.pathname === "/api/comment") data = { errno: 0, data: { count: 1, page: 1, pageSize: 10, totalPages: 1, data: [{ objectId: "security-fixture", nick: "Fixture", mail: "fixture@example.test", user_id: 2, type: "guest", comment: "<p>Safe displayed comment</p>", orig: payload, children: [], time: new Date().toISOString(), insertedAt: new Date().toISOString(), url: "/fixture/", status: "approved", avatar: "" }] } };
      else if (url.pathname === "/api/user") data = { errno: 0, data: { objectId: 1, type: "administrator", nick: "Test moderator" } };
      else data = { errno: 0, data: {} };
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(data) });
    }
    if (url.pathname === "/" || url.pathname === "/fixture.js") return route.continue();
    return route.fulfill({ status: 404, body: "fixture missing" });
  });
  await page.addInitScript(() => {
    localStorage.setItem("WALINE_USER", JSON.stringify({ objectId: 1, type: "administrator", nick: "Test moderator", token: "synthetic-not-a-real-token" }));
  });
  await page.goto(origin);
  await page.evaluate(() => {
    window.__walineXss = 0;
    localStorage.setItem("WALINE_USER", JSON.stringify({ objectId: 1, type: "administrator", nick: "Test moderator", token: "synthetic-not-a-real-token" }));
    window.instance = window.testWaline.init({ el: "#waline", serverURL: location.origin, path: "/fixture/", lang: "en", emoji: false, search: false, highlighter: false, texRenderer: false, imageUploader: false, pageview: false });
  });
  await page.waitForTimeout(1000);
  await writeFile(join(output, "fixture-requests.json"), JSON.stringify(requests, null, 2));
  await writeFile(join(output, "fixture-dom.html"), await page.content());
  await page.locator("#security-fixture").waitFor();
  const buttons = await page.locator("#security-fixture button").evaluateAll(nodes => nodes.map(n => ({ text: n.textContent, title: n.title, aria: n.getAttribute("aria-label"), cls: n.className })));
  await writeFile(join(output, "fixture-buttons.json"), JSON.stringify(buttons, null, 2));
  const edit = page.locator("#security-fixture .wl-edit");
  await edit.click();
  await page.waitForFunction(() => document.querySelector("#waline textarea")?.value.includes("__walineXss"));
  await page.waitForTimeout(150);
  if (control) {
    assert.notEqual(await page.evaluate(() => window.__walineXss), 0, "Control must reproduce the original vulnerable preview");
    checks.push("Local control without preview filter reproduced script execution; no real account or network");
  } else {
  assert.equal(await page.evaluate(() => window.__walineXss), 0);
  assert.equal(await page.locator("#waline .wl-preview [onerror], #waline .wl-preview [onload], #waline .wl-preview form, #waline .wl-preview style, #waline .wl-preview a[href^='javascript:']").count(), 0);
  checks.push("Admin edit of raw hostile comment does not execute, even while preview is hidden");
  await page.locator("#waline textarea").fill('**Hello 世界** [safe link](https://example.test/) <img class="wl-emoji" src="/emoji.png" alt="开心">');
  await page.waitForFunction(() => document.querySelector("#waline .wl-preview strong")?.textContent === "Hello 世界");
  assert.equal(await page.locator('#waline .wl-preview a[href="https://example.test/"]').count(), 1);
  assert.equal(await page.locator("#waline .wl-preview img.wl-emoji").count(), 1);
  checks.push("Markdown, Chinese text, safe links and emoji HTML survive");
  const widget = await page.evaluate(payload => {
    const users = document.querySelector("#users");
    window.testWaline.renderWalineUsers(users, [{ nick: payload, link: 'javascript:window.__walineXss=9', avatar: 'x" onerror="window.__walineXss=10', label: payload, level: 1 }], "list", {});
    const recent = document.querySelector("#recent");
    window.testWaline.renderWalineRecentComments(recent, [{ nick: payload, url: 'javascript:window.__walineXss=11', comment: payload + '<strong>safe body</strong>' }]);
    return { unsafe: document.querySelectorAll('#users [onerror],#users [onload],#users a[href^="javascript:"],#recent [onerror],#recent [onload],#recent a[href^="javascript:"]').length, literal: users.textContent.includes(payload), body: recent.querySelector("strong")?.textContent };
  }, payload);
  assert.deepEqual(widget, { unsafe: 0, literal: true, body: "safe body" });
  assert.equal(await page.evaluate(() => window.__walineXss), 0);
  checks.push("Widget metadata stays literal, unsafe link schemes rejected and comment HTML sanitized");
  }
  assert.equal(requests.some(request => request.method !== "GET"), false);
  assert.equal(requests.some(request => new URL(request.url).origin !== origin), false);
  checks.push("Only synthetic local GET requests; no production comments or mail sent");
  await page.screenshot({ path: join(output, "preview-safe.png"), fullPage: true });
  await writeFile(join(output, "regression.json"), JSON.stringify({ ok: true, at: new Date().toISOString(), checks, requests: requests.length }, null, 2));
  console.log(JSON.stringify({ ok: true, checks }, null, 2));
} catch (error) {
  await writeFile(join(output, "regression.json"), JSON.stringify({ ok: false, checks, error: error.message }, null, 2));
  throw error;
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
