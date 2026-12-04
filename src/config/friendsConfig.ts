import type { FriendLink, FriendsPageConfig } from "../types/friendsConfig";

export const friendsPageConfig: FriendsPageConfig = {
	title: "实用链接",
	description: "在这里收录实用工具、参考资料和常用网站。",
	showCustomContent: false,
	showComment: true,
	randomizeSort: false,
};

export const friendsProjects: FriendLink[] = [];
export const friendsConfig: FriendLink[] = [];

export const getEnabledFriends = (): FriendLink[] => {
	const friends = friendsConfig.filter((friend) => friend.enabled);
	return friendsPageConfig.randomizeSort
		? friends.sort(() => Math.random() - 0.5)
		: friends.sort((a, b) => b.weight - a.weight);
};
