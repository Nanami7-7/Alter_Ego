import type { GalleryConfig } from "@/types/galleryConfig";

// Public images go in public/gallery/<album-id>/. Store encrypted private PNGs in private-gallery/<album-id>/.
export const galleryConfig: GalleryConfig = {
	albums: [
		{
			id: "illustrations",
			name: "插画",
			cover: "/gallery/illustrations/Carlotta2.avif",
			description: "收藏喜欢的插画与画面。",
			tags: ["插画"],
		},
		{
			id: "private",
			name: "隐藏相册",
			description: "输入密码后查看相册内容。",
			tags: ["私密"],
			get password() {
				const password = import.meta.env?.GALLERY_PRIVATE_PASSWORD;
				if (!password) {
					throw new Error(
						"请在 .env.local 中设置 GALLERY_PRIVATE_PASSWORD 后再构建隐藏相册。",
					);
				}
				return password;
			},
		},
	],
	columnWidth: 240,
};
