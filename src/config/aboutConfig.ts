import type { AboutConfig } from "@/types/aboutConfig";

// 关于我页面的卡片配置；长篇介绍请编辑 src/content/spec/about.md。
// 头像、名字、签名仍然读取 profileConfig.ts，这里不必重复填写。
export const aboutConfig: AboutConfig = {
	role: "个人博客 / 记录与分享",
	description: "把学到的知识、做过的事情和日常片段，慢慢整理在这里。",
	status: "博客建设中，内容持续更新",
	// 以下关注标签是初始示例，可以直接换成自己的兴趣。
	interestsDescription: "记录值得留下的想法，也在文章和开源项目里寻找新的灵感。",
	interests: ["技术笔记", "效率工具", "开源项目", "日常记录"],
	technologies: ["Astro", "Svelte", "TypeScript", "Tailwind CSS"],
	technologyNote: "从这个博客开始，慢慢积累自己的技术轨迹。",
	// 先展示本站已有的页面；有自己的项目后替换名称、说明和地址即可。
	projects: [
		{
			name: "个人博客",
			description: "整理技术笔记、项目记录与生活片段，让做过的事情有迹可循。",
			url: "/",
			icon: "material-symbols:menu-book-rounded",
			tags: ["Astro", "写作", "持续更新"],
		},
		{
			name: "插画相册",
			description: "把喜欢的画面收进相册，在这里留下一份自己的收藏。",
			url: "/gallery/illustrations/",
			icon: "material-symbols:photo-library-rounded",
			tags: ["插画", "相册"],
		},
		{
			name: "实用工具",
			description: "把常用的小工具整理在一起，需要时可以随手找到。",
			url: "/tools/",
			icon: "material-symbols:construction-rounded",
			tags: ["效率工具", "实用"],
		},
		{
			name: "RSS 订阅",
			description: "通过自己喜欢的阅读器订阅博客，慢慢阅读之后的每一次更新。",
			url: "/rss/",
			icon: "material-symbols:rss-feed-rounded",
			tags: ["RSS", "内容订阅"],
		},
	],
	// profileConfig.links 有内容时优先使用它；为空时使用下面的联系方式。
	contacts: [
		{
			name: "GitHub",
			url: "https://github.com/Nanami7-7",
			icon: "simple-icons:github",
		},
		{
			name: "Bilibili",
			url: "https://space.bilibili.com/1316347624",
			icon: "simple-icons:bilibili",
		},
	],
	// 这里是本站本次搭建中已完成的事项，后续可以继续追加。
	milestones: [
		{
			date: "2026.12",
			title: "博客开始搭建",
			description: "基于 Aemeath 搭建博客，开始整理自己的个人空间。",
		},
		{
			date: "2026.12",
			title: "完善导航与个人形象",
			description: "调整导航、头像、标题和签名，加入站点统计与常用页面。",
		},
		{
			date: "2026.12",
			title: "加入相册与个人主页",
			description: "整理插画和隐藏相册，继续完善关于我页面。",
		},
	],
	footerTitle: "如果你也有想分享的事情，欢迎来坐坐。",
};
