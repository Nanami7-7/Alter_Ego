import type { AnnouncementConfig } from "../types/announcementConfig";
import { profileConfig } from "./profileConfig";
import { siteConfig } from "./siteConfig";

export const announcementConfig: AnnouncementConfig = {
	title: "欢迎来访者",
	icon: "material-symbols:campaign-rounded",
	content: `👋 Hi，我是${profileConfig.name}，欢迎来到${siteConfig.title}！这里分享项目笔记、实用工具、插画和日常。希望你能找到感兴趣的内容！\n本站已开源`,
	links: [
		{ enable: true, text: "了解更多", url: "/about/", external: false },
		{ enable: true, text: "开源地址", url: "https://github.com/Nanami7-7/Alter_Ego", external: true },
	],
};
