import { type CollectionEntry, render } from "astro:content";

// Only retain the number, not rendered article bodies. Dev previews may change in place.
const counts = new Map<string, Promise<number>>();

function postWords(post: CollectionEntry<"posts">): Promise<number> {
	const cached = counts.get(post.id);
	if (cached) return cached;
	const pending = render(post).then(({ remarkPluginFrontmatter }) => {
		const words = remarkPluginFrontmatter.words;
		if (!Number.isSafeInteger(words) || words < 0) {
			throw new Error(`Missing reading metrics for ${post.id}`);
		}
		return words as number;
	});
	if (import.meta.env.PROD) counts.set(post.id, pending);
	return pending;
}

export async function getTotalPostWords(
	posts: CollectionEntry<"posts">[],
): Promise<number> {
	const words = await Promise.all(posts.map(postWords));
	return words.reduce((sum, count) => sum + count, 0);
}
