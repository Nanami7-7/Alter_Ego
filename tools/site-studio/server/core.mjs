import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
export const hash = (data) => createHash("sha256").update(data).digest("hex");
export class StudioError extends Error {
	constructor(message, status = 400, details) { super(message); this.status = status; this.details = details; }
}
const canonical = (p) => process.platform === "win32" ? p.toLowerCase() : p;
export async function safePath(root, relative, { missing = false } = {}) {
	if (typeof relative !== "string" || !relative || relative.includes("\\") || relative.includes(":") || relative.includes("\0") || relative.split("/").some((p) => !p || p === "." || p === ".." || /[. ]$/.test(p) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(p))) throw new StudioError("文件路径不合法");
	const base = path.resolve(root);
	const target = path.resolve(base, relative);
	if (!target.startsWith(base + path.sep)) throw new StudioError("文件超出允许目录", 403);
	// Check every existing parent; realpath catches Windows junctions as well as symlinks.
	if (canonical(path.resolve(await fs.realpath(base))) !== canonical(base)) throw new StudioError("根目录不能是链接", 403);
	let current = base;
	for (const part of relative.split("/")) {
		current = path.join(current, part);
		try {
			const stat = await fs.lstat(current);
			if (stat.isSymbolicLink() || canonical(path.resolve(await fs.realpath(current))) !== canonical(current)) throw new StudioError("拒绝链接或目录联接", 403);
		} catch (e) { if (e.code !== "ENOENT" || !missing) throw e; }
	}
	return target;
}
export async function walk(root, prefix = "") {
	let entries;
	try { entries = await fs.readdir(root, { withFileTypes: true }); } catch (e) { if (e.code === "ENOENT") return []; throw e; }
	const result = [];
	for (const item of entries.sort((a,b) => a.name.localeCompare(b.name))) {
		if (item.isSymbolicLink()) throw new StudioError("目录包含链接，先在编辑器中检查：" + prefix + item.name);
		const rel = prefix + item.name;
		if (item.isDirectory()) result.push(...await walk(path.join(root,item.name), rel + "/"));
		else if (item.isFile()) result.push(rel);
	}
	return result;
}
export async function readRevision(file) {
	try { const bytes = await fs.readFile(file); return { text: bytes.toString("utf8"), revision: hash(bytes) }; }
	catch (e) { if (e.code === "ENOENT") return { text: "", revision: null }; throw e; }
}
const locks = new Map();
export async function serial(key, action) {
	const before = locks.get(key) ?? Promise.resolve();
	const next = before.catch(() => {}).then(action); locks.set(key,next);
	try { return await next; } finally { if (locks.get(key) === next) locks.delete(key); }
}
export async function atomicSave(file, bytes, expected, { createOnly = false } = {}) {
	return serial(file, async () => {
		const old = await readRevision(file);
		if (old.revision !== expected) throw new StudioError("文件已被其他编辑器修改，请比较后重新载入",409,{ revision:old.revision });
		await fs.mkdir(path.dirname(file),{recursive:true});
		const temporary = path.join(path.dirname(file), ".studio-" + randomUUID() + ".tmp");
		try {
			await fs.writeFile(temporary, bytes, {flag:"wx",mode:0o600});
			if ((await readRevision(file)).revision !== expected) throw new StudioError("保存期间文件发生变化",409);
			if (createOnly) { await fs.link(temporary,file); await fs.unlink(temporary); }
			else await fs.rename(temporary,file);
		} finally { await fs.rm(temporary,{force:true}); }
		return {revision:hash(bytes)};
	});
}
export async function sourceSnapshot(root = ROOT) {
	const parts = [];
	for (const dir of ["src","public","private-gallery","scripts","patches","tools/site-studio"]) {
		for (const name of await walk(path.join(root,dir))) {
			if ((dir === "public" && name.startsWith("assets/previews/")) || (dir === "src" && /^(constants\/(icons\.ts|lqips\.json|mobile-wallpaper-previews\.json|friend-avatar-colors\.json)|assets\/generated\/)/.test(name)) || /(^|\/)(__pycache__|node_modules)\//.test(name)) continue;
			parts.push([dir+"/"+name, hash(await fs.readFile(path.join(root,dir,name)))]);
		}
	}
	for (const name of ["package.json","pnpm-lock.yaml","astro.config.mjs","tsconfig.json","svelte.config.js","postcss.config.mjs","pagefind.yml",".npmrc",".pnpmfile.cjs",".env.local",".env"]) {
		const rev = await readRevision(path.join(root,name)); parts.push([name,rev.revision]);
	}
	return parts;
}
export async function sourceFingerprint(root = ROOT) {
	return hash(JSON.stringify(await sourceSnapshot(root)));
}
export async function jsonSave(file,data) {
	return serial("json:"+file, async () => { const old = await readRevision(file); return atomicSave(file,JSON.stringify(data,null,2)+"\n",old.revision); });
}
export function redact(text) {
	return String(text).replace(/((?:password|passwd|secret|token|authorization|smtp_pass|private_key)[\w-]*\s*[=:]\s*)[^\s,;]+/gi,"$1[已隐藏]").replace(/-----BEGIN [\s\S]*?PRIVATE KEY-----[\s\S]*?-----END [\s\S]*?PRIVATE KEY-----/g,"[密钥已隐藏]");
}
