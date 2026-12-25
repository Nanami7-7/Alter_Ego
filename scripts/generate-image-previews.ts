import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { assertPrivateGalleryOutsidePublic } from "../src/utils/assert-private-gallery";
import { mobileIllustrationFiles } from "../src/config/mobileIllustrationFiles";

const publicDir = path.resolve("public");
const outputDir = path.join(publicDir, "assets/previews");
const manifestFile = path.join(outputDir, "manifest.json");
const pipelineVersion = "webp-82-v1";

type Preview = { src: string; width: number; height: number };
type Entry = { width: number; height: number; bytes: number; revision: string; sourceSha256: string; previews: Preview[] };
const manifest: Record<string, Entry> = {};

async function galleryFiles(directory: string): Promise<string[]> {
	const entries = await fs.readdir(directory, { withFileTypes: true }).catch(
		(error: NodeJS.ErrnoException) => {
			if (error.code === "ENOENT") return [];
			throw error;
		},
	);
	const groups = await Promise.all(entries.map(async (entry) => {
		const file = path.join(directory, entry.name);
		return entry.isDirectory() ? galleryFiles(file) : /\.(avif|webp|png|jpe?g)$/i.test(entry.name) ? [file] : [];
	}));
	return groups.flat();
}

async function generate(file: string, widths: number[], cover = false) {
	const input = await fs.readFile(file);
	const metadata = await sharp(input).metadata();
	if (!metadata.width || !metadata.height || (metadata.pages || 1) > 1) return;
	const rotated = metadata.orientation && metadata.orientation >= 5;
	const width = rotated ? metadata.height : metadata.width;
	const height = rotated ? metadata.width : metadata.height;
	const hash = createHash("sha256").update(cover ? "post-cover-webp-82-v1" : pipelineVersion).update(input).digest("hex").slice(0, 16);
	const previews: Preview[] = [];
	for (const size of [...new Set(widths.map((size) => Math.min(size, width)))]) {
		const filename = `${hash}-${size}.webp`;
		const output = path.join(outputDir, filename);
		try {
			await fs.access(output);
		} catch {
			if (cover && size === width && metadata.format === "webp" && !rotated) {
				// Preserve the original pixels at the largest breakpoint.
				await fs.writeFile(output, input);
			} else {
				await sharp(input).rotate().resize({ width: size, withoutEnlargement: true }).webp({ quality: 82, effort: 5 }).toFile(output);
			}
		}
		previews.push({ src: `/assets/previews/${filename}`, width: size, height: Math.round(height * size / width) });
	}
	manifest[`/${path.relative(publicDir, file).split(path.sep).join("/")}`] = { width, height, bytes: input.byteLength, revision: hash, sourceSha256: createHash("sha256").update(input).digest("hex"), previews };
}

async function main() {
	assertPrivateGalleryOutsidePublic(publicDir);
	await fs.mkdir(outputDir, { recursive: true });
	sharp.concurrency(2);
	const jobs: { file: string; widths: number[]; cover?: boolean }[] = (await galleryFiles(path.join(publicDir, "gallery"))).sort().map((file) => ({ file, widths: [480, 1280] }));
	// Only raster covers go through this path. Vector art and gallery originals stay untouched.
	for (const file of (await galleryFiles(path.join(publicDir, "assets/images/post-covers"))).sort()) {
		jobs.push({ file, widths: [400, 800, 1200, 1600], cover: true });
	}
	for (const [file, widths] of [
		["assets/chengshan-avatar.png", [192]],
		["assets/images/profile-covers/profile-cover-01.webp", [640]],
		["assets/images/profile-covers/profile-cover-02.webp", [640]],
		["assets/images/analytics/analytics-hero.png", [1280]],
		["assets/images/analytics/visitor-activity-character.png", [320]],
	] as [string, number[]][]) {
		jobs.push({ file: path.join(publicDir, file), widths });
	}
	let next = 0;
	await Promise.all([0, 1].map(async () => {
		while (next < jobs.length) {
			const job = jobs[next++];
			await generate(job.file, job.widths, job.cover);
		}
	}));
	const mobilePreviews: Record<string, string> = {};
	for (const file of mobileIllustrationFiles) {
		const original = path.join(publicDir, "gallery/illustrations", file);
		const bytes = await fs.readFile(original);
		const hash = createHash("sha256").update("mobile-wallpaper-960-q82-v1").update(bytes).digest("hex").slice(0, 16);
		const name = `${hash}-960.webp`;
		const output = path.join(outputDir, name);
		try { await fs.access(output); } catch {
			await sharp(bytes).rotate().resize({ width: 960, withoutEnlargement: true }).webp({ quality: 82, effort: 5 }).toFile(output);
		}
		mobilePreviews[file] = `/assets/previews/${name}`;
	}
	await fs.writeFile("src/constants/mobile-wallpaper-previews.json", JSON.stringify(mobilePreviews, null, 2) + "\n");
	const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)));
	const temporaryManifest = `${manifestFile}.${process.pid}.tmp`;
	try {
		await fs.writeFile(temporaryManifest, `${JSON.stringify(sorted, null, 2)}\n`, { flag: "wx" });
		await fs.rename(temporaryManifest, manifestFile);
	} finally {
		await fs.rm(temporaryManifest, { force: true });
	}
	// Keep previews shared by current images, including the separate mobile wallpaper sizes.
	const activePreviews = new Set([
		...Object.values(sorted).flatMap((entry) => entry.previews.map((preview) => path.basename(preview.src))),
		...Object.values(mobilePreviews).map((src) => path.basename(src)),
	]);
	for (const entry of await fs.readdir(outputDir, { withFileTypes: true })) {
		if (entry.isFile() && /^[0-9a-f]{16}-[1-9][0-9]*\.webp$/.test(entry.name) && !activePreviews.has(entry.name)) {
			await fs.unlink(path.join(outputDir, entry.name));
		}
	}
	console.log(`Image previews: ${Object.keys(sorted).length} images; originals preserved.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
