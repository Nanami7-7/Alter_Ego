// Focused local regressions for the upgraded build dependencies. No network or site data.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, writeFile, readFile, readdir, mkdir, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import rss from "@astrojs/rss";
import sharp from "sharp";
import sanitizeHtml from "sanitize-html";
const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const temporary = await mkdtemp(join(tmpdir(), "alter-ego-build-security-"));
const checks = [];
async function exists(path) { try { await access(path); return true; } catch { return false; } }
try {
 // Exercise the installed serializer used by Svelte, including pooled Node buffers.
 const svelteRequire = createRequire(require.resolve("svelte/package.json"));
 const devalue = await import(pathToFileURL(svelteRequire.resolve("devalue")));
 const pooled = Buffer.from([17, 29]);
 const serialized = devalue.stringify(pooled);
 assert(serialized.length < 200, "Serializer leaked the surrounding Node buffer pool");
 assert.deepEqual(Array.from(devalue.parse(serialized)), [17, 29]);
 const cyclic = { text: "中文", date: new Date("2026-12-07"), map: new Map([["a", 1]]) };
 cyclic.self = cyclic;
 const restored = devalue.parse(devalue.stringify(cyclic));
 assert.equal(restored.self, restored);
 assert.equal(restored.text, cyclic.text);
 assert.equal(restored.date.getTime(), cyclic.date.getTime());
 assert.equal(restored.map.get("a"), 1);
 checks.push("Svelte serializer retains cycles, Unicode, Date and Map without leaking pooled Buffer bytes");
 const raw = '<p>中文 <a href="https://example.test/">链接</a></p><img src="https://example.test/a.png" onerror="alert(1)"><script>alert(1)</script>';
 const cleaned = sanitizeHtml(raw, { allowedTags: [...sanitizeHtml.defaults.allowedTags, "img"] });
 assert(cleaned.includes("中文") && cleaned.includes('href="https://example.test/"') && cleaned.includes("<img"));
 assert(!cleaned.includes("onerror") && !cleaned.includes("<script"));
 const textarea = sanitizeHtml('<textarea></textarea/><img src=x onerror="alert(1)">', { allowedTags: [...sanitizeHtml.defaults.allowedTags, "textarea"] });
 assert(!/<img\b/i.test(textarea), "Malformed textarea escaped the sanitizer");
 const noscript = sanitizeHtml('<div><noscript></div><img src="https://example.test/beacon"></noscript>', { allowedTags: ["div", "img"], allowedAttributes: { img: ["src"] }, nonTextTags: ["script", "style", "textarea", "option", "noscript"] });
 assert(!noscript.includes("beacon"), "Discarded noscript content escaped the sanitizer");
 assert.equal(sanitizeHtml("<p>中文摘要</p>", { allowedTags: [], allowedAttributes: {} }), "中文摘要");
 checks.push("RSS/feed sanitizing retains allowed content and blocks malformed textarea/noscript payloads");
 const badgeEntry = require.resolve("expressive-code-language-badge");
 const badgeRequire = createRequire(badgeEntry);
 const { ExpressiveCodeEngine } = await import(pathToFileURL(badgeRequire.resolve("@expressive-code/core")));
 const { pluginLanguageBadge } = await import(pathToFileURL(badgeEntry));
 const engine = new ExpressiveCodeEngine({ plugins: [pluginLanguageBadge()] });
 const block = await engine.render({ code: "const message = '中文';", language: "js" });
 const rendered = JSON.stringify(block.renderedGroupAst);
 assert(rendered.includes("中文") && rendered.includes('"dataLanguage":"js"'));
 assert((await engine.getBaseStyles()).includes("content:attr(data-language)") || (await engine.getBaseStyles()).includes("content: attr(data-language)"));
 const lock = await readFile(join(root, "pnpm-lock.yaml"), "utf8");
 assert(!/^  ['"]?@astrojs\/starlight@/m.test(lock), "Unused Starlight stack returned");
 checks.push("Language badge renders code and styles without the unused Starlight dependency stack");
 const feed = await rss({title:"测试订阅",description:"中文与安全编码",site:"https://example.test/",items:[{
  title:"正常文章",link:"/post/",pubDate:new Date("2026-12-07"),
  source:{url:"https://example.test/",title:'</source><item><title>INJECTED</title></item><source>'},
  enclosure:{url:"https://example.test/a.mp3",length:1,type:'audio/mpeg" /><link>https://injected.invalid/</link><enclosure fake="'},
 }]});
 const xml=await feed.text();
 assert.equal((xml.match(/<item(?:>|\s)/g)||[]).length,1);
 assert(!xml.includes('<link>https://injected.invalid/</link>'));
 assert(xml.includes('正常文章'));
 checks.push("RSS source/enclosure XML injection encoded; Chinese text retained");
 const avif=await sharp({create:{width:8,height:8,channels:4,background:'#f2d5b8'}}).avif().toBuffer();
 const metadata=await sharp(avif).metadata();assert.equal(metadata.width,8);assert.equal(metadata.height,8);
 assert.equal(sharp.versions.sharp,"0.35.6");
 checks.push("Patched Sharp encodes/decodes a synthetic AVIF image");
 if(process.platform==='win32'){
  const globRequire=createRequire(require.resolve('glob/package.json'));
  const foregroundRequire=createRequire(globRequire.resolve('foreground-child/package.json'));
  const spawn=foregroundRequire('cross-spawn');assert.equal(foregroundRequire('cross-spawn/package.json').version,'7.1.2');
  const sink=join(temporary,'args.cjs'), tool=join(temporary,'forward.cmd'), marker=join(temporary,'injected.txt');
  await writeFile(sink,'console.log(JSON.stringify(process.argv.slice(2)));');
  await writeFile(tool,`@echo off\r\n"${process.execPath}" "${sink}" %*\r\n`);
  // Keep the payload's only possible side effect inside the disposable directory.
  const args=['中文','two words','two\\\\"quotes','ends\\\\',`" & echo probe > "${marker}" & "`];
  assert(!(await exists(marker)));
  const result=spawn.sync(tool,args,{encoding:'utf8',timeout:10000,windowsHide:true});
  assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout.trim()),args);
  assert(!(await exists(marker)));
  const quoted=spawn.sync(`"${tool}"`,args,{encoding:'utf8',timeout:10000,windowsHide:true});
  if(quoted.status===0)assert.deepEqual(JSON.parse(quoted.stdout.trim()),args);
  assert(!(await exists(marker)));
  checks.push("Windows batch forwarding preserves Unicode, quotes and backslashes without executing argument content");
 }
 console.log(JSON.stringify({ok:true,checks},null,2));
} finally {
 assert.equal(dirname(resolve(temporary)),resolve(tmpdir()));
 assert(basename(temporary).startsWith('alter-ego-build-security-'));
 await rm(temporary,{recursive:true,force:true});
}
