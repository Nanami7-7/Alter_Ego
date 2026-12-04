export type FooterConfig = {
	enable: boolean; // 是否启用Footer HTML注入功能
	showRuntime?: boolean; // 仅在 siteStartDate 已确认时启用
	customHtml?: string; // 自定义HTML内容，用于添加备案号等信息
	records?: { label: string; url: string }[];
};
