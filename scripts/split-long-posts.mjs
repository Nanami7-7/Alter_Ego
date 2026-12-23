import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { parse } from "parse5";

const attr = (node, name) => node.attrs?.find((a) => a.name === name)?.value;
const hasClass = (node, name) =>
	attr(node, "class")?.split(/\s+/).includes(name);
function* descendants(node) {
	for (const child of node.childNodes ?? []) {
		if (!child.tagName) continue;
		yield child;
		yield* descendants(child);
	}
}

// Keep the exact highlighted HTML. Serializing the whole page would rewrite
// inline scripts, code samples and unrelated island attributes.
export async function splitPost(html, postUrl, save) {
	if (!html.includes("data-defer-sections")) return html;
	const document = parse(html, { sourceCodeLocationInfo: true });
	const controls = Array.from(descendants(document)).find(
		(node) =>
			node.tagName === "post-section-controls" &&
			attr(node, "data-defer-sections") !== undefined,
	);
	if (!controls) return html;
	const blocks = controls.parentNode.childNodes.filter((node) =>
		hasClass(node, "post-section-fold"),
	);
	const assets = new Set();
	const edits = [];
	for (const [index, block] of blocks.entries()) {
		const body = block.childNodes.find((node) =>
			hasClass(node, "post-section-body"),
		);
		if (attr(body, "data-section-src") !== undefined) continue;
		const { startTag, endTag } = body.sourceCodeLocation;
		const collapseIds = new Map();
		let cursor = startTag.endOffset;
		let content = "";
		let outline = "";
		for (const node of descendants(body)) {
			const loc = node.sourceCodeLocation;
			// Only remap generated attributes, never source text in code samples.
			if (
				hasClass(node, "ec-collapse") ||
				hasClass(node, "ec-collapse__toggle")
			) {
				const name = hasClass(node, "ec-collapse") ? "id" : "aria-controls";
				const id = attr(node, name);
				if (!/^collapse-[a-z0-9]+$/.test(id ?? "")) continue;
				if (!collapseIds.has(id))
					collapseIds.set(id, `collapse-s${index}-${collapseIds.size}`);
				const range = loc.attrs[name];
				content +=
					html.slice(cursor, range.startOffset) +
					`${name}="${collapseIds.get(id)}"`;
				cursor = range.endOffset;
			} else if (node.tagName === "script" || node.tagName === "link") {
				// Expressive Code emits its shared assets inside the first sample.
				const url = attr(node, "src") || attr(node, "href");
				if (!/^\/[_a-zA-Z0-9/-]+\/ec\.[\w.-]+\.(js|css)$/.test(url ?? "")) {
					throw new Error(`Unsupported embedded resource in ${postUrl}`);
				}
				assets.add(html.slice(loc.startOffset, loc.endOffset));
				content += html.slice(cursor, loc.startOffset);
				cursor = loc.endOffset;
			} else if (/^h[2-6]$/.test(node.tagName) && attr(node, "id")) {
				// Preserve nested IDs, aliases and heading text for both TOCs.
				outline +=
					`<${node.tagName} data-fold-index hidden ` +
					html.slice(loc.startOffset + node.tagName.length + 2, loc.endOffset);
			}
		}
		content += html.slice(cursor, endTag.startOffset);
		const heading = Array.from(descendants(block)).find(
			(node) => node.tagName === "h2",
		);
		const back = `${postUrl}#${encodeURIComponent(attr(heading, "id"))}`;
		const page = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><base href="${postUrl}"><title>章节阅读 · Alter Ego</title><style>body{max-width:72ch;margin:2em auto;padding:0 1rem;line-height:1.8;overflow-wrap:anywhere}pre,table{display:block;overflow:auto}pre{background:#f1f5f9;padding:1em}img{max-width:100%}.copy,.ec-collapse__toggle{display:none}</style></head><body><a href="${back}">← 返回文章目录</a><main data-post-section>${content}</main></body></html>`;
		const key = createHash("sha256").update(page).digest("hex").slice(0, 24);
		const url = `/_astro/post-section-${key}.html`;
		await save(url, page);
		edits.push([
			startTag.startOffset,
			endTag.endOffset,
			`<div class="post-section-body" data-section-src="${url}">${outline}<a class="section-fallback" data-no-swup href="${url}">单独阅读本节</a></div>`,
		]);
	}
	const at = controls.sourceCodeLocation.startOffset;
	edits.unshift([at, at, [...assets].join("")]);
	let result = "";
	let from = 0;
	for (const [start, end, replacement] of edits) {
		result += html.slice(from, start) + replacement;
		from = end;
	}
	return result + html.slice(from);
}

export async function splitLongPosts(root) {
	const posts = join(root, "posts");
	const entries = await readdir(posts, {
		recursive: true,
		withFileTypes: true,
	}).catch((error) => {
		if (error.code === "ENOENT") return [];
		throw error;
	});
	for (const entry of entries) {
		if (!entry.isFile() || entry.name !== "index.html") continue;
		const file = join(entry.parentPath, entry.name);
		const html = await readFile(file, "utf8");
		const path = relative(root, entry.parentPath)
			.split(sep)
			.map(encodeURIComponent)
			.join("/");
		const result = await splitPost(html, `/${path}/`, async (url, page) => {
			await mkdir(join(root, "_astro"), { recursive: true });
			await writeFile(join(root, url), page);
		});
		if (html !== result) await writeFile(file, result);
	}
}
