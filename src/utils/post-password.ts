import { loadEnv } from "vite";
import type { PostAccess } from "./post-access";

/** Build-only: never import into browser components or return this value as metadata. */
export function resolvePostPassword(data: PostAccess): string {
	if (data.passwordEnv) {
		if (!/^ARTICLE_PASSWORD_[A-F0-9]{24}_B64$/.test(data.passwordEnv)) throw new Error("文章密码配置名称无效");
		const value = loadEnv(import.meta.env.MODE, process.cwd(), "ARTICLE_PASSWORD_")[data.passwordEnv];
		if (!value) throw new Error(`缺少文章密码配置 ${data.passwordEnv}，已停止构建`);
		const decoded = Buffer.from(value, "base64");
		if (decoded.toString("base64") !== value || !decoded.length) throw new Error("文章密码配置格式无效");
		return decoded.toString("utf8");
	}
	if (!data.password) throw new Error("文章缺少访问密码，已停止构建");
	return data.password;
}
