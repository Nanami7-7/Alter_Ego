/** 颜色表达更新性质与影响程度，按每条记录的主要变化人工标注。 */
export type BlogChangelogTone =
	| "major"
	| "feature"
	| "minor"
	| "fix"
	| "content";

export type BlogChangelogEntry = {
	date: string;
	version: string;
	displayDate: string;
	kind: string;
	title: string;
	summary: string;
	details: string[];
	tags: string[];
	tone: BlogChangelogTone;
};

/**
 * 博客本身的建设记录。
 * 自动上架工具公告留在 /changelog/，这里仅记录本站站点的页面、内容、社区和部署变化。
 */
export const blogChangelogEntries: BlogChangelogEntry[] = [
	{
		date: "2026-12-07",
		version: "v1.0.2",
		displayDate: "2026 年 12 月 7 日",
		kind: "维护与备份",
		title: "自动备份与恢复校验",
		summary: "为站点配置、留言数据和私有相册输入建立定时备份，每次备份后自动核对文件与恢复结果。",
		details: [
			"服务器每日备份留言数据库与运行配置，每周保留一份完整站点快照；备份时检查数据库完整性。",
			"本机定时加密保存站点配置与私有相册输入，并取回服务器最新的留言和配置备份。",
			"每份备份先核对文件校验值，再解包到独立目录检查；失败时保留已有的有效备份。",
			"补充备份查看、隔离恢复和迁移说明，实际演练未覆盖的外部服务继续保留在待办中。",
		],
		tags: ["备份", "恢复", "运维"],
		tone: "fix",
	},
	{
		date: "2026-12-07",
		version: "v1.0.1",
		displayDate: "2026 年 12 月 7 日",
		kind: "修复与优化",
		title: "相册保护与页面加载优化",
		summary: "补齐隐藏相册的原图保护，减少内页图片和字体下载，保留首页 4K 欢迎动画。",
		details: [
			"隐藏相册图片在本地加密存放，构建时嵌入加密内容，不再发布可直接访问的原图或缩略图。",
			"新增公开目录检查：误将隐藏照片放进 public 时，开发与构建会停止并提示迁移位置。",
			"新增 PNG 加密导入命令，保留原文件并拒绝覆盖同名输入；更新相册使用说明。",
			"公开相册按需加载预览，点开时才请求原图；切换或关闭大图时取消过期请求。",
			"小组件采用轻量预览，中文字体按需裁剪，后台组件按需要初始化，减少重复下载与无效运行。",
			"关于菜单和个人主页接入本站更新记录，个人站点版本与上游主题版本分别维护。",
		],
		tags: ["相册", "隐私保护", "性能", "维护"],
		tone: "fix",
	},
];
