import type { ProfileConfig } from "../types/profileConfig";

export const profileConfig: ProfileConfig = {
	avatar: "/assets/chengshan-avatar.png",
	name: "Nanami",
	bio: "零落成泥碾作尘，只有香如故",
	links: [
		{ name: "GitHub", url: "https://github.com/Nanami7-7", icon: "simple-icons:github" },
		{ name: "Bilibili", url: "https://space.bilibili.com/1316347624", icon: "simple-icons:bilibili" },
		// 地址留空表示暂未开放，补齐后即可启用；不会生成空链接。
		{ name: "微信", url: "copy:Nanami7-7", icon: "simple-icons:wechat" },
		{ name: "邮箱", url: "copy:597458410@qq.com", icon: "material-symbols:mail-rounded" },
	],
};
