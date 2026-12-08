import fs from "node:fs";
import path from "node:path";
import type { GalleryAlbum } from "@/types/config";
import { url } from "@/utils/url-utils";

function withBase(assetPath: string): string {
	if (!assetPath) return "";
	if (/^(https?:)?\/\//i.test(assetPath) || /^(data|blob):/i.test(assetPath)) {
		return assetPath;
	}
	const normalizedPath = assetPath.startsWith("/")
		? assetPath
		: `/${assetPath}`;
	const base = import.meta.env.BASE_URL || "/";
	if (base !== "/" && normalizedPath.startsWith(base)) {
		return normalizedPath;
	}
	return url(normalizedPath);
}

export function illustrationOriginals(): Map<string, string> {
	const directory = path.join(process.cwd(), "public", "gallery-originals", "illustrations");
	const originals = new Map<string, string>();
	if (!fs.existsSync(directory)) return originals;
	for (const file of fs.readdirSync(directory, { withFileTypes: true })) {
		if (!file.isFile() || !/\.(jpe?g|png|webp|avif|gif)$/i.test(file.name)) continue;
		const stem = path.parse(file.name).name.toLowerCase();
		if (originals.has(stem)) throw new Error(`Duplicate illustration original: ${file.name}`);
		originals.set(stem, withBase(`/gallery-originals/illustrations/${encodeURIComponent(file.name)}`));
	}
	return originals;
}

/**
 * 扫描相册目录中的所有图片文件
 */
export function scanAlbumPhotos(albumId: string): string[] {
	const dir = path.join(process.cwd(), "public", "gallery", albumId);
	if (!fs.existsSync(dir)) return [];
	const files = fs
		.readdirSync(dir)
		.filter((f) => /\.(jpe?g|png|webp|avif|gif)$/i.test(f))
		.sort();
	// 将 cover.* 排到第一位
	const coverIdx = files.findIndex((f) => /^cover\./i.test(f));
	if (coverIdx > 0) {
		const [coverFile] = files.splice(coverIdx, 1);
		files.unshift(coverFile);
	}
	const localPhotos = files.map((f) => withBase(`/gallery/${albumId}/${f}`));

	// 读取 urls.txt 中的远程图片 URL
	const urlsFile = path.join(dir, "urls.txt");
	let remotePhotos: string[] = [];
	if (fs.existsSync(urlsFile)) {
		remotePhotos = fs
			.readFileSync(urlsFile, "utf-8")
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line && !line.startsWith("#"));
	}

	return [...localPhotos, ...remotePhotos];
}

/**
 * 获取相册封面图
 * 优先级：手动指定 > cover.* 文件 > 第一张图片
 */
export function getAlbumCover(album: GalleryAlbum, photos: string[]): string {
	if (album.cover) return withBase(album.cover);
	// 不自动将受密码保护相册的第一张照片暴露为公开封面。
	if (album.password) return "";
	const coverFile = photos.find((p) => /\/cover\./i.test(p));
	return coverFile || photos[0] || "";
}

// Private originals are kept outside public/ and the generated preview manifest.
export function privatePhotoFiles(albumId: string): string[] {
	const dir = path.resolve("private-gallery", albumId);
	if (!fs.existsSync(dir)) return [];
	return fs
		.readdirSync(dir)
		.filter((name) => name.endsWith(".png.enc"))
		.sort()
		.map((name) => path.join(dir, name));
}
