import type { FooterConfig } from "../types/footerConfig";

export const footerConfig: FooterConfig = {
	// 是否启用Footer HTML注入功能
	enable: true,
	showRuntime: false,
	records: [
		{ label: "粤ICP备2026207534号-1", url: "https://beian.miit.gov.cn/" },
	],
};

// 直接编辑 config/FooterConfig.html 文件来添加备案号等自定义内容
