import { siteBuildOutput } from "./site-build-output.mjs";
/** Keep WenKai's appearance, but download only site glyphs until dynamic text needs the rest. */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { glob } from "glob";
import subsetFont from "subset-font";

const dist = path.resolve(siteBuildOutput());
const fontOutput = path.join(dist, "_astro/fonts");
type Range = [number, number];

function parseRanges(value: string): Range[] {
	return value.split(",").map((part) => {
		const match = part.trim().match(/^U\+([\da-f]+)(?:-([\da-f]+))?$/i);
		if (!match) throw new Error(`Unsupported font unicode range: ${part}`);
		return [Number.parseInt(match[1], 16), Number.parseInt(match[2] || match[1], 16)];
	});
}

function formatRanges(ranges: Range[]): string {
	return ranges.map(([start, end]) => `U+${start.toString(16)}${start === end ? "" : `-${end.toString(16)}`}`).join(",");
}

function pointRanges(points: number[]): Range[] {
	const ranges: Range[] = [];
	for (const point of points) {
		const last = ranges[ranges.length - 1];
		if (last && last[1] + 1 === point) last[1] = point;
		else ranges.push([point, point]);
	}
	return ranges;
}

function subtractPoints(ranges: Range[], points: number[]): Range[] {
	const remaining: Range[] = [];
	for (const [start, end] of ranges) {
		let cursor = start;
		for (const point of points) {
			if (point < cursor || point > end) continue;
			if (point > cursor) remaining.push([cursor, point - 1]);
			cursor = point + 1;
		}
		if (cursor <= end) remaining.push([cursor, end]);
	}
	return remaining;
}

function decodeEntities(text: string): string {
	return text.replace(/&#(x[\da-f]+|\d+);/gi, (entity, code: string) => {
		const point = code[0].toLowerCase() === "x" ? Number.parseInt(code.slice(1), 16) : Number.parseInt(code, 10);
		return point <= 0x10ffff ? String.fromCodePoint(point) : entity;
	}).replace(/&(?:nbsp|amp|lt|gt|quot|apos);/g, (entity) => ({
		"&nbsp;": "\u00a0", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'",
	})[entity] || entity);
}

async function main() {
	const htmlFiles = await glob("**/*.html", { cwd: dist, absolute: true });
	const characters = new Set<string>();
	for (let code = 32; code < 127; code++) characters.add(String.fromCodePoint(code));
	for (const file of htmlFiles) {
		const html = await fs.readFile(file, "utf8");
		const visible = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
		const labels = [...visible.matchAll(/\b(?:alt|title|aria-label|placeholder)\s*=\s*"([^"]*)"/gi)].map((match) => match[1]).join("");
		// Astro may keep client widget data inside inline scripts instead of bundled JS.
		for (const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
			const decoded = script[1].replace(/\\u(?:\{([\da-f]+)\}|([\da-f]{4}))/gi, (_, braced, plain) => String.fromCodePoint(Number.parseInt(braced || plain, 16)));
			for (const character of decoded) {
				if (character.codePointAt(0)! > 127) characters.add(character);
			}
		}
		for (const character of decodeEntities(visible.replace(/<[^>]*>/g, "") + labels)) characters.add(character);
	}
	// Include client-rendered greetings, quotes and widget labels as well as SSR text.
	const scriptFiles = await glob("_astro/**/*.js", { cwd: dist, absolute: true });
	for (const file of scriptFiles) {
		const script = await fs.readFile(file, "utf8");
		for (const character of script) {
			if (character.codePointAt(0)! > 127) characters.add(character);
		}
	}
	const points = [...characters].map((character) => character.codePointAt(0)!).sort((a, b) => a - b);
	const cssFiles = await glob("_astro/*.css", { cwd: dist, absolute: true });
	await fs.mkdir(fontOutput, { recursive: true });
	let beforeBytes = 0;
	let afterBytes = 0;
	let subsetCount = 0;
	const renamed = new Map<string, string>();
	const seenFonts = new Set<string>();
	for (const file of cssFiles) {
		const css = await fs.readFile(file, "utf8");
		const faces = [...css.matchAll(/@font-face\s*\{[^}]*\}/g)].filter((match) => /font-family:\s*["']?LXGW WenKai Screen["']?\s*;/i.test(match[0]));
		if (!faces.length) continue;
		let optimizedCss = css;
		for (const face of faces) {
			const rule = face[0];
			const range = rule.match(/unicode-range:\s*([^;}]+)/i);
			const source = rule.match(/url\(\s*["']?([^\s"')]+)["']?\s*\)/i);
			if (!range || !source || /^(?:data:|https?:|\/\/)/i.test(source[1])) continue;
			const ranges = parseRanges(range[1]);
			const selected = points.filter((point) => ranges.some(([start, end]) => start <= point && point <= end));
			if (!selected.length) continue;
			const assetPath = source[1].split(/[?#]/, 1)[0];
			const astroAt = assetPath.indexOf("/_astro/");
			const fontFile = astroAt >= 0 ? path.join(dist, assetPath.slice(astroAt + 1)) : path.resolve(path.dirname(file), assetPath);
			const input = await fs.readFile(fontFile);
			const output = await subsetFont(input, String.fromCodePoint(...selected), { targetFormat: "woff2" });
			if (output.length >= input.length) continue;
			const hash = createHash("sha256").update(output).digest("hex").slice(0, 16);
			const filename = `wenkai-${hash}.woff2`;
			await fs.writeFile(path.join(fontOutput, filename), output);
			const outputUrl = astroAt >= 0 ? `${assetPath.slice(0, astroAt)}/_astro/fonts/${filename}` : `./fonts/${filename}`;
			const compactFace = rule.replace(source[1], outputUrl).replace(range[1], formatRanges(pointRanges(selected)));
			const remaining = subtractPoints(ranges, selected);
			// Disjoint unicode ranges preserve the full font for new comments, API data and client-rendered labels.
			const fallbackFace = remaining.length ? rule.replace(range[1], formatRanges(remaining)) : "";
			optimizedCss = optimizedCss.replace(rule, compactFace + fallbackFace);
			if (!seenFonts.has(fontFile)) {
				seenFonts.add(fontFile);
				beforeBytes += input.length;
				afterBytes += output.length;
				subsetCount++;
			}
		}
		if (optimizedCss === css) continue;
		const hash = createHash("sha256").update(optimizedCss).digest("hex").slice(0, 12);
		const oldName = path.basename(file);
		const newName = `${path.basename(file, ".css")}.subset-${hash}.css`;
		await fs.writeFile(path.join(path.dirname(file), newName), optimizedCss);
		renamed.set(oldName, newName);
	}
	if (renamed.size) {
		const referenceFiles = await glob("**/*.{html,css,js,mjs,json}", { cwd: dist, absolute: true });
		for (const file of referenceFiles) {
			let text = await fs.readFile(file, "utf8");
			const original = text;
			for (const [before, after] of renamed) text = text.replaceAll(before, after);
			if (text !== original) await fs.writeFile(file, text);
		}
		for (const oldName of renamed.keys()) await fs.unlink(path.join(dist, "_astro", oldName));
	}
	console.log(`WenKai: ${subsetCount} subsets, ${(beforeBytes / 1024).toFixed(0)} → ${(afterBytes / 1024).toFixed(0)} KiB for site glyphs; dynamic glyph fallback preserved.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
