import mobileWallpaperPreviews from "../constants/mobile-wallpaper-previews.json";
import { mobileIllustrationFiles } from "./mobileIllustrationFiles";
import type { BackgroundWallpaperConfig } from "@/types/backgroundWallpaper";

// 首页轮播与插画相册共用图片。
export const illustrationWallpaperPath = "/gallery/illustrations/";

// First slide of the normal theme before automatic rotation.
const openingIllustration = "Jinxi1.avif";
export const openingDesktopWallpaper: string = `${illustrationWallpaperPath}${openingIllustration}`;
export const openingMobileWallpaper: string = (mobileWallpaperPreviews as Record<string, string>)[openingIllustration] ?? openingDesktopWallpaper;

// Distinguish seasonal selections from the same files in the regular wallpaper pool.
export const homepageWallpaper: string = `${illustrationWallpaperPath}Aemeath3.avif?theme=national-day`;
export const alternateHomepageWallpaper: string = `${illustrationWallpaperPath}Carlotta2.avif?theme=national-day`;
export const mobileHomepageWallpaper: string = `${illustrationWallpaperPath}Aemeath1.avif?theme=national-day`;

export const legacyNationalDayWallpapers: Readonly<Record<string, string>> = {
	"/assets/images/wallpaper/homepage-anniversary-fireworks-20260930.webp": homepageWallpaper,
	"/assets/images/wallpaper/homepage-anniversary-blossoms.webp": alternateHomepageWallpaper,
	"/assets/images/wallpaper/homepage-anniversary-mobile-20260930.webp": mobileHomepageWallpaper,
};
// Preserve the previous order when converting old numeric wallpaper preferences.
export const legacyDesktopWallpaperOrder: readonly string[] = [
	homepageWallpaper,
	alternateHomepageWallpaper,
	...[
		"Aemeath3.avif",
		"Aemeath4.avif",
		"Aemeath5.avif",
		"Aemeath6.avif",
		"Aemeath7.avif",
		"Aemeath8.avif",
		"Aemeath9.avif",
		"Aemeath10.webp",
		"Aemeath11.webp",
		"Aemeath12.webp",
		"Aemeath13.webp",
		"Aemeath14.webp",
		"Camellya1.avif",
		"Camellya2.avif",
		"Camellya3.avif",
		"Camellya4.avif",
		"Camellya5.avif",
		"Cantarella1.avif",
		"Cantarella2.avif",
		"Cantarella3.avif",
		"Cantarella4.avif",
		"Cantarella5.avif",
		"Cantarella6.avif",
		"Carlotta2.avif",
		"Carlotta3.avif",
		"Carlotta4.avif",
		"Carlotta5.avif",
		"Carlotta7.avif",
		"Carlotta9.avif",
		"Cartethyia1.avif",
		"Chisa1.avif",
		"Chisa2.webp",
		"Denia1.avif",
		"Denia2.avif",
		"Denia3.avif",
		"Denia5.avif",
		"Denia6.avif",
		"Hiyuki2.avif",
		"Hiyuki3.avif",
		"Hiyuki4.avif",
		"IUNO1.avif",
		"IUNO2.avif",
		"IUNO5.avif",
		"IUNO6.avif",
		"IUNO7.avif",
		"Jinxi1.avif",
		"Lily1.avif",
		"Mornye1.avif",
		"Phrolova1.avif",
		"Phrolova2.avif",
		"Phrolova3.avif",
		"Phrolova5.avif",
		"Phrolova6.avif",
		"Yangyang1.avif",
		"Carlotta6.avif",
	].map((file) => `${illustrationWallpaperPath}${file}`),
];
const desktopWallpapers = legacyDesktopWallpaperOrder.filter(
	(source) => source !== `${illustrationWallpaperPath}Carlotta3.avif` &&
		source !== `${illustrationWallpaperPath}Carlotta6.avif`,
);

const mobileIllustrationWallpapers = mobileIllustrationFiles.map((file) =>
	(mobileWallpaperPreviews as Record<string, string>)[file] ?? `${illustrationWallpaperPath}${file}`,
);

const mobileFullSources = new Map(
	mobileIllustrationFiles.flatMap((file) => {
		const preview = (mobileWallpaperPreviews as Record<string, string>)[file];
		return preview ? [[preview, `${illustrationWallpaperPath}${file}`] as const] : [];
	}),
);

export function getIllustrationWallpaperOriginal(src: string): string | undefined {
	const pathname = src.split("?", 1)[0];
	if (pathname.startsWith(illustrationWallpaperPath) && /\.(avif|webp|png|jpe?g)$/i.test(pathname)) return pathname;
	return mobileFullSources.get(src);
}

export const backgroundWallpaper: BackgroundWallpaperConfig = {
	// 壁纸模式："banner" 横幅壁纸，"fullscreen" 全屏壁纸，"overlay" 全屏透明，"none" 纯色背景无壁纸
	mode: "fullscreen",
	// 是否允许用户通过导航栏切换壁纸模式
	// 且同时维护多种壁纸模式过于复杂（已经屎山代码），在切换时有时候可能会出现一些奇怪的过渡效果或者bug
	// 推荐只选择自己喜欢的模式并关闭切换功能
	switchable: true,
	// 是否启用背景视频播放，配置后将在导航栏显示视频播放按钮
	playerEnable: true,
	/**
	 * 背景图片配置
	 * 图片路径支持三种格式：
	 * 1. public 目录（以 "/" 开头，不优化）："/assets/images/banner.avif"
	 * 2. src 目录（不以 "/" 开头，自动优化但会增加构建时间，推荐）："assets/images/banner.avif"
	 * 3. 远程 URL："https://example.com/banner.jpg"
	 * 注意：远程URL和public目录的图片不会被优化，请确保图片体积足够小以免影响加载速度
	 *
	 * 建议不要替换d1-d6，m1-m6这些默认示例图片，但你可以删除掉节省空间
	 * 因为以后可能会更换示例图片，导致你自定义的图片被覆盖
	 * 所以建议使用自己的图片的时候命名为其他名称，不要使用d1-d6，m1-m6这些名称
	 *
	 * 如果只使用一张图片或者使用随机图API，推荐直接使用字符串格式：
	 * desktop: "https://t.alcy.cc/pc",   // 随机图API
	 * desktop: "assets/images/DesktopWallpaper/d1.webp", // 单张图片
	 *
	 * mobile: "https://t.alcy.cc/mp", // 随机图API
	 * mobile: "assets/images/MobileWallpaper/m1.webp", // 单张图片
	 *
	 * 支持配置多张图片（数组），开启轮播后按顺序切换；关闭轮播时显示第一张：
	 * desktop: [
	 * "assets/images/DesktopWallpaper/d1.webp",
	 * "assets/images/DesktopWallpaper/d2.webp",
	 * ],
	 *
	 * mobile:[
	 *   "assets/images/MobileWallpaper/m1.webp",
	 *   "assets/images/MobileWallpaper/m2.webp",
	 * ],
	 */
	src: {
		// 桌面背景图片（第一张作为默认壁纸）
		desktop: desktopWallpapers,
		// 移动背景图片（第一张作为默认壁纸）
		mobile: [mobileHomepageWallpaper, ...mobileIllustrationWallpapers],
		// 背景视频播放地址
		// 支持单个视频路径（字符串）或多个视频循环（数组）
		// 支持远程视频URL，本地视频请放在 public/assets/videos/ 目录下
		// playerUrl: "/assets/videos/firefly.mp4",
		playerUrl: "/assets/videos/mingchao-home-edit.mp4",
	},
	// 横幅壁纸和全屏壁纸共享配置
	common: {
		// 壁纸遮罩暗度，让横幅文字显示更清晰，0-1之间，值越大越暗
		dimOpacity: 0.2,
		// 多视频播放模式："order" 顺序循环，"random" 随机切换（仅当 playerUrl 为数组时生效）
		playerMode: "random",
		// 主页横幅文字
		homeText: {
			// 是否启用主页横幅文字
			enable: true,
			// 是否允许用户通过控制面板切换横幅标题显示
			switchable: true,
			// 主页横幅主标题默认使用 siteConfig.title。
			// 主页横幅主标题字体大小
			titleSize: "3.8rem",
			// 主页横幅副标题
			subtitle: [
				"把踩过的坑记下来，把做成的事写清楚。",
				"记录技术笔记、动手做的项目，以及一点日常。",
			],
			// 主页横幅副标题字体大小
			subtitleSize: "1.5rem",
			typewriter: {
				// 是否启用打字机效果
				// 打字机开启 → 循环显示所有副标题
				// 打字机关闭 → 每次刷新随机显示一条副标题
				enable: true,
				// 打字速度（毫秒）
				speed: 100,
				// 删除速度（毫秒）
				deleteSpeed: 50,
				// 完全显示后的暂停时间（毫秒）
				pauseTime: 2000,
			},
		},
		// 导航栏配置
		navbar: {
			// 导航栏透明模式："semi" 半透明，"full" 完全透明，"semifull" 动态透明
			transparentMode: "semifull",
			// 是否开启毛玻璃模糊效果，开启可能会影响页面性能，如果不开启则是半透明，请根据自己的喜好开启
			enableBlur: true,
			// 毛玻璃模糊度
			blur: 5,
		},
		// 水波纹动画效果配置，开启会影响页面性能，请根据自己的喜好开启
		waves: {
			enable: {
				// 桌面端是否启用水波纹动画效果
				desktop: true,
				// 移动端是否启用水波纹动画效果
				mobile: true,
			},
			// 是否允许用户通过控制面板切换水波纹动画
			switchable: true,
		},
		// 渐变过渡效果配置，当水波纹关闭时自动启用，提供壁纸底部到背景色的平滑过渡
		gradient: {
			enable: {
				// 桌面端是否启用渐变过渡
				desktop: true,
				// 移动端是否启用渐变过渡
				mobile: true,
			},
			// 渐变高度
			height: "10%",
			// 是否允许用户通过控制面板切换渐变过渡
			switchable: true,
		},
		// 壁纸轮播配置，横幅壁纸和全屏壁纸共享，仅在配置多张图片时生效
		carousel: {
			// 默认开启轮播，访客可在外观设置中关闭
			enable: true,
			// 轮播切换间隔（毫秒）
			interval: 5000,
			// 过渡效果: 'fade' 渐变 | 'zoom' 缩放 | 'slide' 滑动 | 'kenburns' 旋转木马
			transitionEffect: "zoom",
			// 允许用户通过控制面板切换壁纸轮播
			switchable: true,
		},
	},
	// Banner模式特有配置
	banner: {
		// 图片位置
		// 支持所有CSS object-position值，如: 'top', 'center', 'bottom', 'left top', 'right bottom', '25% 75%', '10px 20px'..
		// 如果不知道怎么配置百分百之类的配置，推荐直接使用：'center'居中，'top'顶部居中，'bottom' 底部居中，'left'左侧居中，'right'右侧居中
		position: "0% 20%",
	},
	// 全屏透明覆盖模式特有配置
	overlay: {
		// 是否允许用户通过控制面板调整全屏透明模式参数
		switchable: {
			opacity: true,
			blur: true,
			cardOpacity: true,
		},
		// 层级，确保壁纸在背景层
		zIndex: -1,
		// 壁纸透明度
		opacity: 0.8,
		// 背景模糊度
		blur: 10,
		// 卡片透明度，0-1之间，值越小越透明
		cardOpacity: 0.5,
	},
	// 全屏壁纸模式特有配置
	fullscreen: {
		// 图片位置
		position: "center",
	},
};
