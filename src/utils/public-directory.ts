import type { FriendLink } from "../types/friendsConfig";

type PublicLink = Pick<
	FriendLink,
	"title" | "imgurl" | "desc" | "siteurl" | "tags"
>;

export function publicDirectory(links: FriendLink[]): PublicLink[] {
	return links
		.filter((link) => link.enabled === true)
		.map(({ title, imgurl, desc, siteurl, tags }) => ({
			title,
			imgurl,
			desc,
			siteurl,
			tags: tags?.filter((tag) => typeof tag === "string") ?? [],
		}));
}
