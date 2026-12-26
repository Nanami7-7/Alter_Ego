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
// 只有显式填写 rss 的链接会加入朋友圈。
export const friendsConfig: FriendLink[] = [
	{
		title: "嘉立创",
		imgurl: "/assets/useful-links/jlc.webp",
		desc: "PCB 打样、贴片与电子制造服务。",
		siteurl: "https://www.jlc.com/",
		tags: ["硬件"],
		weight: 18,
		enabled: true,
	},
	{
		title: "立创开源硬件平台",
		imgurl: "/assets/useful-links/oshwhub.webp",
		desc: "浏览开源硬件项目和设计资料。",
		siteurl: "https://oshwhub.com/",
		tags: ["硬件"],
		weight: 17,
		enabled: true,
	},
	{
		title: "半导小芯",
		imgurl: "/assets/useful-links/semiee.webp",
		desc: "查询芯片型号、规格书和替代型号。",
		siteurl: "https://www.semiee.com/",
		tags: ["硬件"],
		weight: 16,
		enabled: true,
	},
	{
		title: "立创商城",
		imgurl: "/assets/useful-links/link.webp",
		desc: "查找和采购电子元器件。",
		siteurl: "https://www.szlcsc.com/",
		tags: ["硬件"],
		weight: 15,
		enabled: true,
	},
	{
		title: "GitHub",
		imgurl: "/assets/useful-links/github.webp",
		desc: "查找和托管代码仓库。",
		siteurl: "https://github.com/",
		tags: ["软件"],
		weight: 14,
		enabled: true,
	},
	{
		title: "AIZZZ API",
		imgurl: "/assets/useful-links/link.webp",
		desc: "API 服务入口。",
		siteurl: "https://api.aizzz.xyz/",
		tags: ["软件"],
		weight: 13,
		enabled: true,
	},
	{
		title: "星驰 API",
		imgurl: "/assets/useful-links/link.webp",
		desc: "API 服务入口。",
		siteurl: "https://xingchiapi.com/",
		tags: ["软件"],
		weight: 12,
		enabled: true,
	},
	{
		title: "AnyRouter",
		imgurl: "/assets/useful-links/link.webp",
		desc: "API 服务入口。",
		siteurl: "https://anyrouter.top/",
		tags: ["软件"],
		weight: 11,
		enabled: true,
	},
	{
		title: "智慧树登录",
		imgurl: "/assets/useful-links/link.webp",
		desc: "智慧树课程平台登录入口。",
		siteurl: "https://login.zhihuishu.com/",
		tags: ["学业"],
		weight: 10,
		enabled: true,
	},
	{
		title: "广工学生管理系统",
		imgurl: "/assets/useful-links/gdut-teaching.webp",
		desc: "广东工业大学学生管理系统登录入口。",
		siteurl: "https://xsgl.gdut.edu.cn/student/login",
		tags: ["学业"],
		weight: 9,
		enabled: true,
	},
	{
		title: "广工教务系统",
		imgurl: "/assets/useful-links/gdut-teaching.webp",
		desc: "广东工业大学教务系统入口。",
		siteurl: "https://jxfw.gdut.edu.cn/login!welcome.action",
		tags: ["学业"],
		weight: 8,
		enabled: true,
	},
	{
		title: "pixiv",
		imgurl: "/assets/useful-links/pixiv.webp",
		desc: "浏览插画、漫画和小说。",
		siteurl: "https://www.pixiv.net/",
		tags: ["ACG"],
		weight: 7,
		enabled: true,
	},
	{
		title: "Pinterest",
		imgurl: "/assets/useful-links/pinterest.webp",
		desc: "收集图片、参考资料和创作灵感。",
		siteurl: "https://www.pinterest.com/",
		tags: ["ACG"],
		weight: 6,
		enabled: true,
	},
	{
		title: "Gamers520",
		imgurl: "/assets/useful-links/link.webp",
		desc: "游戏站点入口。",
		siteurl: "https://vip.gamers520.com/",
		tags: ["ACG"],
		weight: 5,
		enabled: true,
	},
	{
		title: "66jc",
		imgurl: "/assets/useful-links/link.webp",
		desc: "登录入口。",
		siteurl: "https://6.66jc.top/#/login",
		tags: ["杂项"],
		weight: 4,
		enabled: true,
	},
	{
		title: "套餐页面",
		imgurl: "/assets/useful-links/link.webp",
		desc: "查看套餐。",
		siteurl: "https://xn--1-q07a56pdss.org/#/plan",
		tags: ["杂项"],
		weight: 3,
		enabled: true,
	},
	{
		title: "魔戒",
		imgurl: "/assets/useful-links/link.webp",
		desc: "登录入口。",
		siteurl: "https://mojie.2gou.ren/login",
		tags: ["杂项"],
		weight: 2,
		enabled: true,
	},
	{
		title: "XFLTD",
		imgurl: "/assets/useful-links/link.webp",
		desc: "商店入口。",
		siteurl: "https://www.xfltd.org/#/shop",
		tags: ["杂项"],
		weight: 1,
		enabled: true,
	},
];

export const getEnabledFriends = (): FriendLink[] => {
	const friends = friendsConfig.filter((friend) => friend.enabled);
	return friendsPageConfig.randomizeSort
		? friends.sort(() => Math.random() - 0.5)
		: friends.sort((a, b) => b.weight - a.weight);
};

// A directory entry alone is not permission to discover or fetch its feeds.
export function hasSubscription(friend: FriendLink): boolean {
	if (!friend.enabled) return false;
	const feeds = Array.isArray(friend.rss) ? friend.rss : [friend.rss];
	return feeds.some((value) => {
		if (!value?.trim()) return false;
		try {
			const { protocol } = new URL(value.trim(), friend.siteurl);
			return protocol === "https:" || protocol === "http:";
		} catch {
			return false;
		}
	});
}

export function hasSubscriptions(): boolean {
	return friendsConfig.some(hasSubscription);
}
