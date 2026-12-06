import type { AnnouncementConfig } from "../types/announcementConfig";
import { siteConfig } from "./siteConfig";

export const announcementConfig: AnnouncementConfig = {
	title: `欢迎来到${siteConfig.title}`,
	content: "这里用来记录学到的东西、做过的项目，以及解决问题时走过的弯路。",
	closable: true,
	links: [{ enable: true, text: "关于我", url: "/about/", external: false }],
};
