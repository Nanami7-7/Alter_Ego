import assert from "node:assert/strict";
import test from "node:test";
import { splitPost } from "./split-long-posts.mjs";

const url = "/posts/example/";
const source = (id) => `<article>
<post-section-controls data-defer-sections></post-section-controls>
<details class="post-section-fold"><summary><h2 id="one">第一节</h2></summary><div class="post-section-body"><h3 id="part" data-section-alias="old">小节</h3><p>分节正文</p><img src="/figure.png">
<script type="module" src="/_astro/ec.abc.js"></script><link rel="stylesheet" href="/_astro/ec.abc.css">
<div class="ec-collapse" id="collapse-${id}"><code>collapse-original</code><button class="ec-collapse__toggle" aria-controls="collapse-${id}"></button></div></div></details>
<details class="post-section-fold"><summary><h2 id="two">第二节</h2></summary><div class="post-section-body"><p>下一节</p></div></details></article>`;

test("only explicit opt-in posts are split", async () => {
	const plain = source("abc").replace(" data-defer-sections", "");
	assert.equal(await splitPost(plain, url, assert.fail), plain);
});

test("keeps title anchors, aliases, highlighter and standalone chapters", async () => {
	const files = new Map();
	const html = await splitPost(source("abc"), url, (src, text) =>
		files.set(src, text),
	);
	assert.equal(files.size, 2);
	assert.doesNotMatch(html, /分节正文|下一节/);
	assert.match(
		html,
		/<h3 data-fold-index hidden id="part" data-section-alias="old">小节/,
	);
	assert.match(html, /src="\/_astro\/ec.abc.js"/);
	assert.match(html, /href="\/_astro\/ec.abc.css"/);
	for (const [src, text] of files) {
		assert.match(src, /^\/_astro\/post-section-[0-9a-f]{24}\.html$/);
		assert.ok(html.includes(`data-section-src="${src}"`));
		assert.ok(html.includes(`href="${src}"`));
		assert.match(text, /<main data-post-section>/);
		assert.doesNotMatch(text, /<script|<link /);
	}
	const [first, second] = files.values();
	assert.match(first, /分节正文/);
	assert.match(first, /src="\/figure.png"/);
	assert.match(
		first,
		/id="(collapse-[^"]+)".*<code>collapse-original<\/code>.*aria-controls="\1"/,
	);
	assert.match(second, /下一节/);
	assert.equal(await splitPost(html, url, assert.fail), html);
	assert.equal(await splitPost(source("xyz"), url, () => {}), html);
});

test("does not silently drop unsupported interactive resources", async () => {
	const invalid = source("abc").replace("/_astro/ec.abc.js", "/custom.js");
	await assert.rejects(
		splitPost(invalid, url, assert.fail),
		/Unsupported embedded resource/,
	);
});
