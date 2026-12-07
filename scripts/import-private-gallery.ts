import { createCipheriv, pbkdf2Sync, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseEnv } from "node:util";
import sharp from "sharp";
import { galleryConfig } from "../src/config/galleryConfig";

async function main(): Promise<void> {
	const args = process.argv.slice(2);
	if (args.length === 1 && args[0] === "--help") {
		console.log('用法：pnpm gallery:private "图片.png"');
		console.log("将 PNG 原文件加密存入隐藏相册，不修改原图。密码读取 .env.local。");
		return;
	}
	if (args.length !== 1) {
		throw new Error('用法：pnpm gallery:private "图片.png"');
	}

	const album = galleryConfig.albums.find((item) => item.id === "private");
	const descriptor = album && Object.getOwnPropertyDescriptor(album, "password");
	if (!descriptor?.get && !descriptor?.value) {
		throw new Error("请先在 galleryConfig.ts 中启用 private 隐藏相册的密码保护。");
	}
	const localEnv = existsSync(".env.local")
		? parseEnv(readFileSync(".env.local", "utf8"))
		: {};
	const password = process.env.GALLERY_PRIVATE_PASSWORD ?? localEnv.GALLERY_PRIVATE_PASSWORD;
	if (!password) {
		throw new Error("请在 .env.local 中设置 GALLERY_PRIVATE_PASSWORD。");
	}

	const source = path.resolve(args[0]);
	const png = await readFile(source);
	const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
	if (!png.subarray(0, 8).equals(signature)) {
		throw new Error("目前仅支持 PNG 原文件，请先将其他格式另存为 PNG。");
	}
	const metadata = await sharp(png).metadata();
	if (metadata.format !== "png" || !metadata.width || !metadata.height) {
		throw new Error("无法读取这张 PNG，请检查图片是否完整。");
	}

	const salt = randomBytes(16);
	const iv = randomBytes(12);
	const key = pbkdf2Sync(password, salt, 100000, 32, "sha256");
	const cipher = createCipheriv("aes-256-gcm", key, iv);
	const encrypted = Buffer.concat([cipher.update(png), cipher.final()]);
	const envelope = Buffer.concat([salt, iv, cipher.getAuthTag(), encrypted]);
	const directory = path.resolve("private-gallery", "private");
	await mkdir(directory, { recursive: true, mode: 0o700 });
	const name = path.basename(source, path.extname(source));
	const target = path.join(directory, name + ".png.enc");
	try {
		await writeFile(target, envelope, { flag: "wx", mode: 0o600 });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "EEXIST") {
			throw new Error("相册中已有同名图片，请重命名待导入的文件后重试；原文件未覆盖。");
		}
		throw error;
	}
	console.log("已加密导入：" + path.relative(process.cwd(), target));
	console.log("原图保持不变。重新构建并部署后，访客输入密码即可查看。");
}

main().catch((error: unknown) => {
	console.error(error instanceof Error ? error.message : "导入失败。");
	process.exitCode = 1;
});
