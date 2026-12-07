import { existsSync, lstatSync, readdirSync } from "node:fs";
import path from "node:path";
import { galleryConfig } from "../config/galleryConfig";

// Astro copies public/ as-is. Reject misplaced files before copying or deriving previews.
export function assertPrivateGalleryOutsidePublic(publicDir: string): void {
	for (const album of galleryConfig.albums) {
		// Detect the password getter without reading build-only environment variables.
		const password = Object.getOwnPropertyDescriptor(album, "password");
		if (!password?.get && !password?.value) continue;
		const directory = path.join(publicDir, "gallery", album.id);
		if (!existsSync(directory)) continue;
		if (!lstatSync(directory).isDirectory() || readdirSync(directory, { withFileTypes: true }).some(
			(entry) => entry.name !== ".gitkeep" || !entry.isFile(),
		)) {
			throw new Error(`Move files out of public/gallery/${album.id}/. Store encrypted PNGs in private-gallery/${album.id}/.`);
		}
	}
}
