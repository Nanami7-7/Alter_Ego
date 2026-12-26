import type { APIRoute } from "astro";
import { friendsConfig, friendsProjects } from "../../config/friendsConfig";

import { publicDirectory } from "../../utils/public-directory";

export const prerender = true;

export const GET: APIRoute = () =>
	new Response(
		JSON.stringify(publicDirectory([...friendsConfig, ...friendsProjects])),
		{ headers: { "Content-Type": "application/json; charset=utf-8" } },
	);
