import { feedback } from "./service-feedback.js";

// Static preview, LAN preview and SSH forwarding use the same compiled assets as
// production. Fail closed on any other origin, including a different port.
export function resolveCommentEndpoint(server, origin, site, dev, override) {
	if (!server) return null;
	try {
		if (dev) {
			if (!override) return null;
			const url = new URL(override);
			const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
			if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
				return null;
			if (url.username || url.password || url.search || url.hash) return null;
			return url.href.replace(/\/+$/u, "");
		}
		if (!site || new URL(site).origin !== origin || origin === "null")
			return null;
		return new URL(server, origin).href.replace(/\/+$/u, "");
	} catch {
		return null;
	}
}

export function commentEndpoint(server) {
	return resolveCommentEndpoint(
		server,
		location.origin,
		import.meta.env.SITE,
		import.meta.env.DEV,
		import.meta.env.DEV ? import.meta.env.PUBLIC_WALINE_PREVIEW_URL : undefined,
	);
}

const example = {
	nick: "访客示例",
	comment: "谢谢分享，期待下一篇笔记！",
	url: "/guestbook/",
};

export function renderCommentPreview(root) {
	const preview = document.createElement("section");
	preview.className = "comment-preview";
	preview.dataset.commentPreview = "readonly";
	const note = document.createElement("p");
	note.textContent =
		"本地预览 · 以下是示例留言，不连接正式留言板，也不会发送内容。";
	const list = document.createElement("div");
	list.setAttribute("aria-live", "polite");
	const line = (text) => {
		const row = document.createElement("p");
		row.textContent = text;
		return row;
	};
	const published = line(`${example.nick} · 已公开　${example.comment}`);
	preview.append(note, list);
	list.append(published);
	if (import.meta.env.DEV) {
		// This switch affects only the synthetic examples. It is absent from production.
		const label = document.createElement("label");
		label.textContent = "示例视角";
		const select = document.createElement("select");
		select.append(
			new Option("访客", "guest"),
			new Option("待审作者", "author"),
			new Option("管理员", "admin"),
		);
		select.onchange = () => {
			list.replaceChildren(published);
			if (select.value !== "guest")
				list.append(line("作者示例 · 待审核　补充一条学习心得。"));
			if (select.value === "admin")
				list.append(
					line("其他访客 · 待审核　另一条待处理留言。"),
					line("其他访客 · 垃圾评论　示例广告。"),
				);
		};
		label.append(select);
		list.before(label);
	}
	root.replaceChildren(preview);
}

export function publicComments(payload) {
	const data = payload?.data ?? payload;
	const rows = Array.isArray(data) ? data : data?.data;
	if (
		(payload?.errno != null && Number(payload.errno) !== 0) ||
		!Array.isArray(rows) ||
		rows.some((row) => !row || typeof (row.comment ?? row.content) !== "string")
	) {
		throw new Error("Invalid recent comments response");
	}
	return rows;
}

export function connectRecentComments(panel, count, render, showError) {
	const endpoint = commentEndpoint(panel.dataset.commentServer);
	const status = panel.querySelector(
		"[data-comments-status], [data-pure-comments-status]",
	);
	if (!endpoint) {
		render([{ ...example, insertedAt: new Date().toISOString() }]);
		status.textContent = "本地预览 · 示例留言";
		return () => {};
	}
	const url = new URL(`${endpoint}/api/comment`);
	url.search = new URLSearchParams({
		type: "recent",
		count: String(count),
		lang: "zh-CN",
	});
	let pending;
	let disposed = false;
	const notify = feedback(panel, "comments", "重新读取评论", () => load(true));
	async function load(retry = false) {
		if (pending || disposed) return;
		const controller = new AbortController();
		pending = controller;
		const timer = setTimeout(() => controller.abort(), 8000);
		notify(retry ? "retrying" : "");
		status.textContent = "正在读取最近评论…";
		try {
			const response = await fetch(url, {
				headers: { Accept: "application/json" },
				signal: controller.signal,
				cache: "no-store",
			});
			if (!response.ok) throw new Error("Comments unavailable");
			const rows = publicComments(await response.json());
			if (disposed || !panel.isConnected) return;
			render(rows);
			notify("");
		} catch {
			if (disposed || !panel.isConnected) return;
			showError("最近评论读取失败", "请检查网络后重试，或前往留言板查看讨论。");
			status.textContent = controller.signal.aborted
				? "读取超时"
				: "暂时无法连接留言服务";
			notify("error");
		} finally {
			clearTimeout(timer);
			pending = undefined;
		}
	}
	void load();
	return () => {
		disposed = true;
		pending?.abort();
	};
}
