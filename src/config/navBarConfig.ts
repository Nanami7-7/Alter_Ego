import { hasSubscriptions } from "./friendsConfig";
import {
	type NavBarConfig,
	type NavBarLink,
	type NavBarSearchConfig,
	NavBarSearchMethod,
} from "../types/navBarConfig";

// ============================================================================
// 导航栏配置 - 根据顺序动态生成导航栏链接
// NavBar Configuration - Dynamically generate navigation bar links based on order
// ============================================================================
const getDynamicNavBarConfig = (showMoments: boolean): NavBarConfig => ({
	links: [
		LinkPresets.Home,
		{
			name: "文章",
			url: "/archive/",
			icon: "material-symbols:article",
			activePaths: ["/posts/"],
			children: [LinkPresets.Archive, LinkPresets.Categories, LinkPresets.Tags],
		},
		LinkPresets.Analytics,
		LinkPresets.Friends,
		LinkPresets.Guestbook,
		...(showMoments ? [LinkPresets.Moments] : []),
		{
			name: "我的",
			url: "#",
			icon: "material-symbols:person",
			children: [
				LinkPresets.Gallery,
				LinkPresets.Bills,
				LinkPresets.Anime,
				LinkPresets.Bangumi,
				LinkPresets.Tools,
			],
		},
		{
			name: "关于",
			url: "#",
			icon: "material-symbols:info-rounded",
			children: [
				LinkPresets.About,
				LinkPresets.BlogChangelog,
				...(showMoments ? [] : [LinkPresets.Moments]),
				LinkPresets.Rss,
			],
		},
	],
});

// 导航搜索配置
export const navBarSearchConfig: NavBarSearchConfig = {
	method: NavBarSearchMethod.PageFind,
};

// ============================================================================
// 链接预设 - 可自由自定义导航栏链接的名称、图标和URL
// Link Presets - Allows free customization of the name, icon, and URL of navigation bar links
// ============================================================================
export const LinkPresets: Record<string, NavBarLink> = {
	Home: {
		name: "主页",
		url: "/",
		icon: "material-symbols:home",
	},
	Travellings: {
		name: "开往",
		url: "https://www.travellings.cn/go.html",
		external: true,
		iconImage: "https://www.travellings.cn/assets/travelling.png",
	},
	Archive: {
		name: "归档",
		url: "/archive/",
		icon: "material-symbols:archive",
	},
	Categories: {
		name: "分类",
		url: "/categories/",
		icon: "material-symbols:folder-open-rounded",
	},
	Tags: {
		name: "标签",
		url: "/tags/",
		icon: "material-symbols:tag-rounded",
	},
	Tools: {
		name: "工具",
		url: "/tools/",
		icon: "material-symbols:construction-rounded",
	},
	Changelog: {
		name: "项目更新日志",
		url: "/changelog/",
		icon: "material-symbols:history-edu-rounded",
	},
	Friends: {
		name: "实用链接",
		url: "/friends/",
		icon: "material-symbols:link-rounded",
		pageKey: "friends",
	},
	Moments: {
		name: "朋友圈",
		url: "/moments/",
		icon: "material-symbols:rss-feed-rounded",
	},
	Sponsor: {
		name: "打赏",
		url: "/sponsor/",
		icon: "material-symbols:favorite",
		pageKey: "sponsor",
	},
	Guestbook: {
		name: "留言板",
		url: "/guestbook/",
		icon: "material-symbols:chat",
		pageKey: "guestbook",
	},
	About: {
		name: "关于我",
		url: "/about/",
		icon: "material-symbols:person",
	},
	Rss: {
		name: "RSS 订阅",
		url: "/rss/",
		icon: "material-symbols:rss-feed-rounded",
	},
	Lottie: {
		name: "动态表情",
		url: "/lottie/",
		icon: "material-symbols:auto-awesome-rounded",
	},
	Analytics: {
		name: "站点统计",
		url: "/analytics/",
		icon: "material-symbols:monitoring-rounded",
	},
	BlogChangelog: {
		name: "博客日志",
		url: "/blog-changelog/",
		icon: "material-symbols:history-rounded",
	},
	Bangumi: {
		name: "番组计划",
		url: "/bangumi/",
		icon: "material-symbols:movie",
		pageKey: "bangumi",
	},
	Gallery: {
		name: "相册",
		url: "/gallery/",
		icon: "material-symbols:photo-library",
		pageKey: "gallery",
	},
	Bills: {
		name: "账单",
		url: "/bills/",
		icon: "material-symbols:receipt-long-rounded",
	},
	Anime: {
		name: "追番",
		url: "/anime/",
		icon: "material-symbols:live-tv",
		pageKey: "anime",
	},
};

export const navBarConfig: NavBarConfig = /* @__PURE__ */ getDynamicNavBarConfig(
	/* @__PURE__ */ hasSubscriptions(),
);
