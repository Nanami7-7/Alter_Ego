import type { FriendLink, FriendsPageConfig } from "../types/friendsConfig";

export const friendsPageConfig: FriendsPageConfig = {
	title: "实用链接",
	description: "在这里收录实用工具、参考资料和常用网站。",
	showCustomContent: false,
	showComment: true,
	randomizeSort: false,
	categories: ["硬件", "软件", "学业", "ACG", "杂项"],
};

export const friendsProjects: FriendLink[] = [];
// 在每条链接的 tags 中填写一个或多个上面的分类，例如 tags: ["硬件", "学业"]。
export const friendsConfig: FriendLink[] = [];

export const getEnabledFriends = (): FriendLink[] => {
	const friends = friendsConfig.filter((friend) => friend.enabled);
	return friendsPageConfig.randomizeSort
		? friends.sort(() => Math.random() - 0.5)
		: friends.sort((a, b) => b.weight - a.weight);
};
