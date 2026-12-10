import { getCollection } from "astro:content";
import type { APIRoute } from "astro";
import { getPostUrlBySlug } from "@utils/url-utils";

export const prerender = false;

export const GET: APIRoute = async ({ request, url }) => {
	const token = process.env.ALTER_EGO_STUDIO_PREVIEW_TOKEN;
	if (!import.meta.env.DEV || !token || request.headers.get("x-studio-preview") !== token) {
		return new Response(null, { status: 404 });
	}
	const file = `src/content/posts/${url.searchParams.get("file")}`;
	const [post] = await getCollection("posts", (entry) => entry.filePath?.replaceAll("\\", "/") === file);
	if (!post) return new Response(null, { status: 404 });
	return Response.json({ path: getPostUrlBySlug(post.id) }, { headers: { "Cache-Control": "no-store" } });
};
