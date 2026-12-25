import fs from "node:fs";
import path from "node:path";
import { url } from "./url-utils";

type Preview = { src: string; width: number; height: number };
type PreviewEntry = { width: number; height: number; bytes?: number; revision?: string; previews: Preview[] };
const manifestFile = path.resolve("public/assets/previews/manifest.json");
function readManifest(): Record<string, PreviewEntry> {
	return fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, "utf8")) : {};
}
let previews = readManifest();
let manifestStamp = fs.statSync(manifestFile, { throwIfNoEntry: false })?.mtimeMs;

function refreshDevManifest(): void {
	if (!import.meta.env.DEV) return;
	const stamp = fs.statSync(manifestFile, { throwIfNoEntry: false })?.mtimeMs;
	if (stamp === manifestStamp) return;
	previews = readManifest();
	manifestStamp = stamp;
}

/** Build-time only: use small display images while lightboxes keep original URLs. */
export function getImagePreview(src: string, targetWidth = 1280): {
	src: string;
	srcset?: string;
	width?: number;
	height?: number;
	bytes?: number;
	revision?: string;
} {
	if (!src.startsWith("/") || src.startsWith("//")) return { src };
	let pathname = src.split(/[?#]/, 1)[0];
	const base = import.meta.env.BASE_URL.replace(/\/$/, "");
	if (base && pathname.startsWith(`${base}/`)) pathname = pathname.slice(base.length);
	try { pathname = decodeURIComponent(pathname); } catch { return { src }; }
	refreshDevManifest();
	const entry = previews[pathname];
	if (!entry?.previews.length) return { src };
	const selected = entry.previews.find((image) => image.width >= targetWidth) || entry.previews[entry.previews.length - 1];
	return {
		src: url(selected.src),
		srcset: entry.previews.length > 1 ? entry.previews.map((image) => `${url(image.src)} ${image.width}w`).join(", ") : undefined,
		width: entry.width,
		height: entry.height,
		bytes: entry.bytes,
		revision: entry.revision,
	};
}

// Both themes are present in the HTML. Match their candidate sizes so the
// preload scanner and the visible cover never compete for different variants.
export function postCoverProps(src: string, card: boolean): {
	src: string;
	srcset?: string;
	sizes?: string;
	width?: number;
	height?: number;
} | undefined {
	if (!src.includes("/assets/images/post-covers/")) return;
	const image = getImagePreview(src, card ? 400 : 800);
	if (!image.revision) return;
	return {
		src: image.src,
		srcset: image.srcset,
		sizes: image.srcset
			? card
				? "(max-width: 767px) calc(100vw - 16px), (max-width: 1023px) 65vw, (max-width: 1480px) 400px, 520px"
				: "(max-width: 767px) calc(100vw - 32px), (max-width: 1535px) 800px, 960px"
			: undefined,
		width: image.width,
		height: image.height,
	};
}
