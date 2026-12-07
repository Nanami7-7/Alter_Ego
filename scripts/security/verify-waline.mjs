// Fail early if a fresh install loses the security backport or an unpatched entry is used.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, readdir } from "node:fs/promises";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
const file = require.resolve("@waline/client");
const source = await readFile(file, "utf8");
assert.match(source, /sanitizeWalineHtml\(i\.parse\(st\(e,t\)\)\)/, "Waline preview security patch missing");
assert.match(source, /renderWalineUsers\(o,e,a,t\)/, "Waline user-list security patch missing");
assert.match(source, /renderWalineRecentComments\(a,e\)/, "Waline recent-comments security patch missing");
assert.match(await readFile(join(dirname(file), "security.js"), "utf8"), /DOMPurify\.sanitize/);
const config = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
assert.equal(config.dependencies["@waline/client"], "3.15.2");
assert.ok(config.pnpm.patchedDependencies["@waline/client@3.15.2"]);
async function scan(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = join(directory, entry.name);
    if (entry.isDirectory()) await scan(name);
    else if (/\.(?:[cm]?js|ts|svelte|astro)$/.test(entry.name)) {
      const text = await readFile(name, "utf8");
      for (const match of text.matchAll(/["'`](@waline\/client(?:\/[^"'`]+)?)["'`]/g)) {
        assert.ok(["@waline/client", "@waline/client/style", "@waline/client/waline.css", "@waline/client/meta"].includes(match[1]), `Unreviewed/unpatched Waline entry in ${name}: ${match[1]}`);
      }
    }
  }
}
await scan(join(root, "src"));
console.log("Waline pinned ESM security backport and source imports verified");
