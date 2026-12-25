import { mountCalendar } from "./calendar.js";
import { initMusicManager } from "./music-manager.js";
import { syncMusicViews } from "./music-player.js";
import { bindPageLifecycle } from "./page-lifecycle.js";
import { mountRecommendations } from "./recommended-posts.js";

// Plain covers (including Pure's halo) have no loading overlay of their own.
function fallback(img) {
	if (!(img instanceof HTMLImageElement) || !img.dataset.coverFallback) return;
	img.src = img.dataset.coverFallback;
	delete img.dataset.coverFallback;
	img.removeAttribute("srcset");
	img.removeAttribute("sizes");
}
document.addEventListener("error", (event) => fallback(event.target), true);

// Also cover a first visit to an article through client-side navigation.
function setup() {
	for (const img of document.querySelectorAll("img[data-cover-fallback]")) {
		if (img.complete && !img.naturalWidth) fallback(img);
	}
	const config = document.querySelector("[data-music-manager]");
	if (config) initMusicManager(config.dataset.musicManager);
	syncMusicViews();
	for (const calendar of document.querySelectorAll("[data-calendar]")) {
		mountCalendar(calendar);
	}
	const list = document.getElementById("random-posts-list");
	if (list) void mountRecommendations(list);
}

bindPageLifecycle(setup, () => {
	const tooltip = document.getElementById("heatmap-tooltip");
	if (tooltip) tooltip.style.opacity = "0";
});
setup();
