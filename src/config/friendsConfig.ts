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
		weight: 110,
		enabled: true,
	},
	{
		title: "立创 Datasheet",
		imgurl: "/assets/useful-links/lcsc.webp",
		desc: "按器件型号查询电子元件的规格书。",
		siteurl: "https://datasheet.lcsc.com/",
		tags: ["硬件"],
		weight: 100,
		enabled: true,
	},
	{
		title: "KiCad",
		imgurl: "/assets/useful-links/kicad.webp",
		desc: "开源电路原理图绘制和 PCB 设计软件。",
		siteurl: "https://www.kicad.org/",
		tags: ["硬件", "软件"],
		weight: 90,
		enabled: true,
	},
	{
		title: "Visual Studio Code",
		imgurl: "/assets/useful-links/vscode.webp",
		desc: "代码编辑器的官方下载与使用文档。",
		siteurl: "https://code.visualstudio.com/",
		tags: ["软件"],
		weight: 80,
		enabled: true,
	},
	{
		title: "GitHub Blog",
		imgurl: "/assets/useful-links/github-blog.webp",
		desc: "GitHub 的产品动态、开源案例和工程实践。",
		siteurl: "https://github.blog/",
		rss: "https://github.blog/feed/",
		tags: ["软件"],
		weight: 70,
		enabled: true,
	},
	{
		title: "MIT OpenCourseWare",
		imgurl: "/assets/useful-links/mit-ocw.webp",
		desc: "麻省理工学院公开课，提供讲义、作业和课程视频。",
		siteurl: "https://ocw.mit.edu/",
		tags: ["学业"],
		weight: 60,
		enabled: true,
	},
	{
		title: "MDN Web Docs",
		imgurl: "/assets/useful-links/mdn.webp",
		desc: "查询 HTML、CSS、JavaScript 和 Web API 的技术文档。",
		siteurl: "https://developer.mozilla.org/zh-CN/",
		rss: "https://developer.mozilla.org/en-US/blog/rss.xml",
		tags: ["学业", "软件"],
		weight: 50,
		enabled: true,
	},
	{
		title: "Bangumi 番组计划",
		imgurl: "/assets/useful-links/bangumi.webp",
		desc: "查询动画、漫画与游戏条目，记录观看和游玩进度。",
		siteurl: "https://bgm.tv/",
		tags: ["ACG"],
		weight: 40,
		enabled: true,
	},
	{
		title: "哔哩哔哩",
		imgurl: "/assets/useful-links/bilibili.webp",
		desc: "观看番剧、游戏内容和创作者视频。",
		siteurl: "https://www.bilibili.com/",
		tags: ["ACG"],
		weight: 30,
		enabled: true,
	},
	{
		title: "Photopea",
		imgurl: "/assets/useful-links/photopea.webp",
		desc: "在浏览器里处理图片，也能打开 PSD 文件。",
		siteurl: "https://www.photopea.com/",
		tags: ["杂项"],
		weight: 20,
		enabled: true,
	},
	{
		title: "朝朝听雨",
		imgurl: "/assets/useful-links/rainzt.webp",
		desc: "记录开发实践、项目更新和日常思考的个人博客。",
		siteurl: "https://rainzt.cn/",
		rss: "https://rainzt.cn/rss.xml",
		tags: ["杂项"],
		weight: 10,
		enabled: true,
	},
];

export const getEnabledFriends = (): FriendLink[] => {
	const friends = friendsConfig.filter((friend) => friend.enabled);
	return friendsPageConfig.randomizeSort
		? friends.sort(() => Math.random() - 0.5)
		: friends.sort((a, b) => b.weight - a.weight);
};
