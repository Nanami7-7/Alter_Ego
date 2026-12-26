import { HOME_CARD_OPACITY_KEY } from "@/constants/home-card";

type AppearanceKeys = { opacity: string; decoration: string; navbar: string };

export const appearanceKeys: AppearanceKeys = {
	opacity: HOME_CARD_OPACITY_KEY,
	decoration: "cardDecorationMode",
	navbar: "navbarBehaviorV2",
} as const;

// Also serialized into the pre-paint script. Keep this factory self-contained.
export function appearance(
	keys: AppearanceKeys,
	defaultOpacity: number,
): {
	read: (key: string) => string | null;
	theme: () => "dark" | "light" | "system" | null;
	navbar: () => "auto" | "static";
	decoration: () => "soft" | "flat";
	opacity: () => number;
	hue: (fallback: number) => number;
} {
	function read(key: string): string | null {
		try {
			return window.localStorage.getItem(key);
		} catch {
			return null;
		}
	}
	return {
		read,
		theme() {
			const mode = read("theme");
			return mode === "dark" || mode === "light" || mode === "system"
				? mode
				: null;
		},
		navbar: () => (read(keys.navbar) === "auto" ? "auto" : "static"),
		decoration: () => (read(keys.decoration) === "soft" ? "soft" : "flat"),
		opacity() {
			const raw = read(keys.opacity)?.trim();
			return raw && Number.isFinite(Number(raw))
				? Math.min(100, Math.max(0, Number(raw)))
				: defaultOpacity;
		},
		hue(fallback) {
			const preset = read("themeColorPreset");
			let raw = read("hue");
			if (preset !== null) {
				try {
					if (
						preset === "china-red" &&
						raw === "5" &&
						read("nationalDayThemeEnabled") === null
					) {
						raw = String(fallback);
						window.localStorage.setItem("hue", raw);
					}
					window.localStorage.removeItem("themeColorPreset");
				} catch {
					/* Retry migration on the next visit if storage is read-only. */
				}
			}
			return raw?.trim() && Number.isFinite(Number(raw))
				? Number(raw)
				: fallback;
		},
	};
}
