import { execFileSync } from "node:child_process";
import type { APIRoute } from "astro";

export const prerender = true;

// The legacy URL is kept for compatibility. HEAD is not a GitHub push log.
function readCommitDates() {
	const git = (...args: string[]) =>
		execFileSync("git", args, {
			cwd: process.cwd(),
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
		}).trim();
	try {
		if (git("rev-parse", "--is-shallow-repository") !== "false") return null;
		const history = git("log", "HEAD", "--since=53 weeks ago", "--format=%cI");
		return history ? history.split(/\r?\n/) : [];
	} catch {
		return null;
	}
}

export const GET: APIRoute = () => {
	const commits = readCommitDates();
	return Response.json({
		ok: commits !== null,
		source: "git-head-commits",
		generatedAt: new Date().toISOString(),
		commits,
	});
};
