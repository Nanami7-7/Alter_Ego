import { rotationCandidates } from "@/utils/image-framing";
import { applyStoredSelectedWallpaper } from "@/utils/setting-utils";

(function initBannerCarousel() {
	if (document.documentElement.dataset.siteTheme !== "aemeath") return;
	var container = document.getElementById("banner-images-container");
	if (!container || container.dataset.carouselBound === "true") return;
	container.dataset.carouselBound = "true";

	var WALLPAPER_BANNER = "banner";
	var interval = Number.parseInt(
		container.dataset.carouselInterval || "5000",
		10,
	);
	var switchable = container.dataset.carouselSwitchable === "true";
	var defaultEnabled = container.dataset.carouselEnabled === "true";
	var effect = container.dataset.carouselEffect || "fade";
	var FADE_MS = 800;
	var transitioning = false;
	var wallpaperWrapper = document.getElementById("wallpaper-wrapper");
	var qualityTask = null;
	var preparedTask = null;
	var QUALITY_TIMEOUT_MS = 60000;

	function syncOriginalWallpaperState(slide) {
		if (!wallpaperWrapper) return;
		wallpaperWrapper.dataset.originalWallpaperActive = String(
			!!(slide && slide.dataset.originalWallpaper === "true"),
		);
	}

	// 创建过渡遮罩（用于 kenburns 效果的 LQIP 桥接）
	var overlay = null;
	if (effect === "kenburns") {
		overlay = document.createElement("div");
		overlay.style.cssText =
			"position:absolute;inset:0;z-index:20;opacity:0;pointer-events:none;transition:opacity " +
			FADE_MS / 2 +
			"ms ease-in-out;background-size:cover;background-position:center;";
		container.appendChild(overlay);
	}

	// 从 slide-item 中提取 LQIP 渐变样式
	function getSlideLqipStyle(slide) {
		var ph = slide.querySelector(".lqip-placeholder");
		if (ph) {
			var bg = ph.style.background || ph.style.backgroundImage;
			if (bg) return bg;
		}
		return "#000";
	}

	function isCarouselEnabled() {
		var isNationalDay =
			document.documentElement.dataset.nationalDayTheme === "true";
		if (!switchable) return isNationalDay ? false : defaultEnabled;
		var modeKey =
			"bannerCarouselEnabledByTheme." +
			(isNationalDay ? "national-day" : "normal");
		var stored = null;
		try {
			stored = localStorage.getItem(modeKey);
			if (stored === null && !isNationalDay) {
				stored = localStorage.getItem("bannerCarouselEnabled");
			}
		} catch {
			return isNationalDay ? false : defaultEnabled;
		}
		if (stored === null) return isNationalDay ? false : defaultEnabled;
		return stored === "true";
	}

	function isBannerWallpaperMode() {
		var mode = document.documentElement.getAttribute("data-wallpaper-mode");
		return (
			mode === WALLPAPER_BANNER || mode === "fullscreen" || mode === "overlay"
		);
	}

	function isWallpaperVisible() {
		var intro = document.getElementById("home-portfolio-intro");
		var introPending =
			intro &&
			intro.classList.contains("home-portfolio-intro--boot") &&
			!document.documentElement.classList.contains(
				"home-portfolio-intro-disabled",
			) &&
			!document.documentElement.classList.contains("home-portfolio-intro-seen");
		return (
			document.documentElement.dataset.siteTheme === "aemeath" &&
			!document.documentElement.classList.contains(
				"home-portfolio-intro-active",
			) &&
			!introPending &&
			!document.hidden &&
			!wallpaperWrapper?.classList.contains("non-home-wallpaper-hidden") &&
			isBannerWallpaperMode()
		);
	}

	function isFixedWallpaperSelected() {
		var wrapper = document.getElementById("wallpaper-wrapper");
		return !!(wrapper && wrapper.hasAttribute("data-selected-wallpaper"));
	}

	// 获取当前设备可见的 slide-item
	function getVisibleSlides() {
		var all = container.querySelectorAll(".slide-item");
		var isLg = window.innerWidth >= 1024;
		var visible = [];
		for (var i = 0; i < all.length; i++) {
			var el = all[i];
			var isNationalDayWallpaper = el.dataset.originalWallpaper === "true";
			var isNationalDayTheme =
				document.documentElement.dataset.nationalDayTheme === "true";
			if (isNationalDayWallpaper !== isNationalDayTheme) continue;
			if (isLg && el.classList.contains("lg:hidden")) continue;
			if (
				!isLg &&
				el.classList.contains("hidden") &&
				!el.classList.contains("lg:hidden")
			)
				continue;
			visible.push(el);
		}
		if (visible.length === 0) {
			for (var j = 0; j < all.length; j++) {
				var isNationalDayWallpaper =
					all[j].dataset.originalWallpaper === "true";
				var isNationalDayTheme =
					document.documentElement.dataset.nationalDayTheme === "true";
				if (isNationalDayWallpaper === isNationalDayTheme) visible.push(all[j]);
			}
		}
		return visible;
	}

	function getCurrentIndex(slides) {
		for (var i = 0; i < slides.length; i++) {
			if (slides[i].classList.contains("active")) return i;
		}
		return 0;
	}

	function hasStoredWallpaperSelection(slides) {
		if (document.documentElement.dataset.nationalDayTheme !== "true")
			return false;
		try {
			if (
				localStorage.getItem("bannerCarouselEnabledByTheme.national-day") ===
				"true"
			) {
				return false;
			}
			var storedSource = localStorage.getItem(
				"selectedWallpaperSourceByTheme.national-day",
			);
			if (!storedSource) return false;
			return Array.prototype.some.call(slides, (slide) => {
				var img = slide.querySelector("img, picture img");
				return (
					img &&
					(img.getAttribute("data-src") === storedSource ||
						img.getAttribute("src") === storedSource)
				);
			});
		} catch {
			return false;
		}
	}

	function syncWallpaperFallback(slide) {
		if (!wallpaperWrapper || !slide) return;
		var img = slide.querySelector("img, picture img");
		var src = img && (img.getAttribute("data-src") || img.getAttribute("src"));
		var device = slide.dataset.wallpaperDevice;
		if (!src || !device) return;
		var theme =
			slide.dataset.originalWallpaper === "true" ? "national" : "normal";
		wallpaperWrapper.style.setProperty(
			"--wallpaper-fallback-" + theme + "-" + device,
			'url("' + src + '")',
		);
	}

	function randomizeNationalDayDesktopWallpaper() {
		if (document.documentElement.dataset.nationalDayTheme !== "true")
			return false;
		var desktopSlides = Array.prototype.filter.call(
			container.querySelectorAll(".slide-item"),
			(slide) =>
				slide.dataset.wallpaperDevice === "desktop" &&
				slide.dataset.originalWallpaper === "true",
		);
		if (desktopSlides.length <= 1 || hasStoredWallpaperSelection(desktopSlides))
			return false;
		var randomIndex = Math.floor(Math.random() * desktopSlides.length);
		desktopSlides.forEach((slide, index) => {
			slide.classList.toggle("active", index === randomIndex);
			slide.classList.remove("prev-waiting");
		});
		var selectedSlide = desktopSlides[randomIndex];
		syncWallpaperFallback(selectedSlide);
		if (window.innerWidth >= 1024) loadSlideImage(selectedSlide);
		syncOriginalWallpaperState(selectedSlide);
		return true;
	}

	var root = document.documentElement;
	var hasInitialSelection =
		root.dataset.initialWallpaperNational === root.dataset.nationalDayTheme;
	if (hasInitialSelection) {
		["desktop", "mobile"].forEach((device) => {
			var source =
				root.dataset[
					device === "desktop"
						? "initialWallpaperDesktop"
						: "initialWallpaperMobile"
				];
			var slides = Array.from(
				container.querySelectorAll(
					'.slide-item[data-wallpaper-device="' + device + '"]',
				),
			);
			var selected = slides.find((slide) => {
				var img = getSlideImage(slide);
				return (
					img &&
					(img.getAttribute("data-src") || img.getAttribute("src")) === source
				);
			});
			if (!selected) return;
			slides.forEach((slide) => {
				slide.classList.toggle("active", slide === selected);
			});
			syncWallpaperFallback(selected);
		});
	} else {
		randomizeNationalDayDesktopWallpaper();
	}
	// Restore a fixed wallpaper before any default slide starts downloading.
	applyStoredSelectedWallpaper();
	var initialSlides = getVisibleSlides();
	if (
		initialSlides.length &&
		!initialSlides.some((slide) => slide.classList.contains("active"))
	) {
		applySlideChange(initialSlides, 0);
	}
	loadSlideImage(initialSlides[getCurrentIndex(initialSlides)]);
	syncOriginalWallpaperState(initialSlides[getCurrentIndex(initialSlides)]);

	function cancelNextSlidePreparation() {
		disposeTask(preparedTask);
		preparedTask = null;
	}

	function getSlideImage(slide) {
		return slide ? slide.querySelector("img, picture img") : null;
	}

	function loadSlideImage(slide) {
		if (
			document.documentElement.dataset.siteTheme !== "aemeath" ||
			!isBannerWallpaperMode() ||
			wallpaperWrapper?.classList.contains("non-home-wallpaper-hidden")
		)
			return null;
		var img = getSlideImage(slide);
		if (!img) return null;
		var deferredSrc = img.getAttribute("data-src");
		if (deferredSrc && !img.getAttribute("src")) {
			img.setAttribute("src", deferredSrc);
			img.removeAttribute("data-src");
		}
		return img;
	}

	function disposeTask(task) {
		if (!task) return;
		task.controller.abort();
		task.image?.remove();
		if (task.objectUrl) URL.revokeObjectURL(task.objectUrl);
	}

	function cancelWallpaperQuality() {
		disposeTask(qualityTask);
		qualityTask = null;
	}

	// The character animation starts only after the video downloads finish.
	function canLoadOriginal() {
		return isWallpaperVisible() || (
			!document.hidden && root.dataset.siteTheme === "aemeath" &&
			isBannerWallpaperMode() && !wallpaperWrapper?.classList.contains("non-home-wallpaper-hidden") &&
			root.classList.contains("home-portfolio-intro-active") &&
			!!document.querySelector('#home-portfolio-intro [data-opener-phase]:not([data-opener-phase="sound-choice"])')
		);
	}

	function syncWallpaperQuality() {
		var slides = getVisibleSlides();
		var slide = slides[getCurrentIndex(slides)];
		var fixed = isFixedWallpaperSelected();
		if (!slide?.dataset.wallpaperFullSrc || !canLoadOriginal()) {
			cancelWallpaperQuality();
			return;
		}
		if (qualityTask?.slide === slide && (qualityTask.image || qualityTask.fixed === fixed))
			return qualityTask.ready;
		cancelWallpaperQuality();
		qualityTask = loadOriginal(slide, fixed);
		return qualityTask?.ready;
	}

	function loadOriginal(slide, fixed) {
		var source = slide.dataset.wallpaperFullSrc;
		var preview = loadSlideImage(slide);
		if (!source || !preview) return null;
		var controller = new AbortController();
		var task = { slide, fixed, controller, image: null, objectUrl: null, ready: null };
		task.ready = (async () => {
			var timeout;
			try {
				if (!fixed) {
					await preview.decode().catch(() => {});
					// Give the decoded thumbnail a paint before requesting the full image.
					await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
				}
				if (controller.signal.aborted || !canLoadOriginal()) return;
				if (!fixed) timeout = window.setTimeout(() => controller.abort(), QUALITY_TIMEOUT_MS);
				var response = await fetch(source, {
					signal: controller.signal,
					priority: fixed ? "high" : "low",
				});
				if (!response.ok) return;
				var blob = await response.blob();
				if (controller.signal.aborted) return;
				task.objectUrl = URL.createObjectURL(blob);
				var image = new Image();
				image.alt = "";
				image.className = "wallpaper-full-image";
				image.style.objectPosition = preview.style.objectPosition;
				image.src = task.objectUrl;
				await image.decode();
				if (controller.signal.aborted || !canLoadOriginal()) return;
				task.image = image;
				preview.after(image);
				URL.revokeObjectURL(task.objectUrl);
				task.objectUrl = null;
			} catch {
				// Keep the thumbnail visible if the full image is slow, invalid, or unavailable.
			} finally {
				window.clearTimeout(timeout);
				if (task.objectUrl) URL.revokeObjectURL(task.objectUrl);
				task.objectUrl = null;
			}
		})();
		return task;
	}

	if (wallpaperWrapper) {
		var introLayer = document.querySelector("#home-portfolio-intro .home-portfolio-intro__petals");
		if (introLayer) {
			new MutationObserver(() => {
				if (introLayer.dataset.openerPhase === "intro") syncWallpaperQuality();
			}).observe(introLayer, { attributes: true, attributeFilter: ["data-opener-phase"] });
		}
		var wasWallpaperVisible = isWallpaperVisible();
		var visibilityObserver = new MutationObserver(() => {
			var visible = isWallpaperVisible();
			var becameVisible = visible && !wasWallpaperVisible;
			wasWallpaperVisible = visible;
			if (!visible) {
				syncWallpaperQuality();
				stopAutoPlay();
				return;
			}
			if (becameVisible && !appState.isPlaying) startAutoPlay();
			else syncWallpaperQuality();
		});
		visibilityObserver.observe(wallpaperWrapper, {
			attributes: true,
			attributeFilter: ["class", "data-selected-wallpaper"],
		});
		visibilityObserver.observe(root, {
			attributes: true,
			attributeFilter: ["class", "data-site-theme"],
		});
	}

	function whenSlideImageReady(slide, callback) {
		var img = loadSlideImage(slide);
		if (!img || img.complete) {
			callback();
			return;
		}
		img.setAttribute("loading", "eager");
		var done = false;
		var finish = () => {
			if (done) return;
			done = true;
			callback();
		};
		img.addEventListener("load", finish, { once: true });
		img.addEventListener("error", finish, { once: true });
	}

	function applySlideChange(slides, nextIndex) {
		// Slide 效果需要 prev-waiting 辅助类
		if (effect === "slide") {
			for (var i = 0; i < slides.length; i++) {
				slides[i].classList.remove("prev-waiting");
				if (i < nextIndex) slides[i].classList.add("prev-waiting");
			}
		}
		for (var j = 0; j < slides.length; j++) {
			if (j === nextIndex) slides[j].classList.add("active");
			else slides[j].classList.remove("active");
		}
		loadSlideImage(slides[nextIndex]);
		syncOriginalWallpaperState(slides[nextIndex]);
	}

	function changeToSlide(targetIndex) {
		if (!isWallpaperVisible()) return;
		if (isFixedWallpaperSelected()) return;
		var slides = getVisibleSlides();
		if (slides.length <= 1) return;
		if (transitioning) return;

		var nextIndex = targetIndex;
		if (nextIndex >= slides.length) nextIndex = 0;
		else if (nextIndex < 0) nextIndex = slides.length - 1;

		var currentIndex = getCurrentIndex(slides);
		if (nextIndex === currentIndex) return;

		var nextSlide = slides[nextIndex];
		var currentSlide = slides[currentIndex];
		var switchId = ++slideSwitchId;
		if (preparedTask?.slide !== nextSlide) cancelNextSlidePreparation();
		var canSwitch = () => {
			var visibleSlides = getVisibleSlides();
			return switchId === slideSwitchId && isWallpaperVisible() &&
				!isFixedWallpaperSelected() && visibleSlides.includes(nextSlide) &&
				visibleSlides[getCurrentIndex(visibleSlides)] === currentSlide;
		};
		var finishSwitch = () => {
			if (!canSwitch()) return;
			if (preparedTask?.slide === nextSlide && preparedTask.image) {
				// Keep the outgoing original through the crossfade, then release it.
				var outgoing = qualityTask;
				qualityTask = preparedTask;
				preparedTask = null;
				setTimeout(() => disposeTask(outgoing), FADE_MS);
			}
			applySlideChange(slides, nextIndex);
			if (appState.isPlaying) startAutoPlay();
			else syncWallpaperQuality();
		};
		whenSlideImageReady(nextSlide, () => {
			if (!canSwitch()) return;
			if (effect === "kenburns" && overlay) {
				transitioning = true;
				overlay.style.background = getSlideLqipStyle(nextSlide);
				overlay.style.opacity = "1";
				setTimeout(() => {
					finishSwitch();
					setTimeout(() => {
						overlay.style.opacity = "0";
						transitioning = false;
					}, 150);
				}, FADE_MS / 2);
			} else {
				finishSwitch();
			}
		});
	}

	var slideSwitchId = 0;
	var appState = {
		isPlaying: false,
		autoPlayTimer: null,
		autoPlayGeneration: 0,
		touchStartX: 0,
		touchEndX: 0,
	};

	function startAutoPlay() {
		stopAutoPlay();
		var quality = syncWallpaperQuality();
		if (isFixedWallpaperSelected()) return;
		if (!isCarouselEnabled()) return;
		if (!isWallpaperVisible()) return;
		var slides = getVisibleSlides();
		if (slides.length <= 1) return;

		appState.isPlaying = true;
		var currentIndex = getCurrentIndex(slides);
		// Only automatic rotation is filtered; manual choices keep their stable indices.
		var options = slides.filter((_, index) => index !== currentIndex);
		var candidates = rotationCandidates(options, container.clientWidth / container.clientHeight,
			(slide) => Number(slide.dataset.imageRatio));
		var nextSlide = candidates[Math.floor(Math.random() * candidates.length)];
		var generation = appState.autoPlayGeneration;
		var image = loadSlideImage(slides[getCurrentIndex(slides)]);
		var ready = image?.decode ? image.decode().catch(() => {}) : Promise.resolve();
		// Decode only one upcoming original, in parallel with the display interval.
		var current = () => generation === appState.autoPlayGeneration && isWallpaperVisible();
		Promise.all([ready, quality]).then(() => {
			if (!current()) return;
			appState.autoPlayTimer = setTimeout(() => {
				if (!current()) return;
				var task = preparedTask = loadOriginal(nextSlide, false);
				appState.autoPlayTimer = setTimeout(async () => {
					await task?.ready;
					if (!current() || preparedTask !== task) return;
					if (task && !task.image) {
						// Do not replace a sharp wallpaper with a failed preview.
						startAutoPlay();
						return;
					}
					var visibleSlides = getVisibleSlides();
					var index = visibleSlides.indexOf(nextSlide);
					if (index >= 0) changeToSlide(index);
				}, Math.max(0, interval - 1500));
			}, Math.min(interval, 1500));
		});
	}

	function stopAutoPlay() {
		cancelNextSlidePreparation();
		appState.autoPlayGeneration += 1;
		appState.isPlaying = false;
		if (appState.autoPlayTimer) {
			clearTimeout(appState.autoPlayTimer);
			appState.autoPlayTimer = null;
		}
	}

	// 键盘控制
	document.addEventListener("keydown", (e) => {
		var target = e.target;
		if (
			target instanceof HTMLInputElement ||
			target instanceof HTMLTextAreaElement ||
			target instanceof HTMLSelectElement ||
			(target instanceof HTMLElement && target.isContentEditable)
		)
			return;
		if (isFixedWallpaperSelected()) return;
		if (!isWallpaperVisible() || !isCarouselEnabled()) return;
		if (e.key === "ArrowRight") {
			var slides = getVisibleSlides();
			changeToSlide(getCurrentIndex(slides) + 1);
		} else if (e.key === "ArrowLeft") {
			var slides2 = getVisibleSlides();
			changeToSlide(getCurrentIndex(slides2) - 1);
		} else if (e.key === " ") {
			e.preventDefault();
			appState.isPlaying ? stopAutoPlay() : startAutoPlay();
		}
	});

	// 触屏滑动
	document.addEventListener(
		"touchstart",
		(e) => {
			if (isFixedWallpaperSelected()) return;
			appState.touchStartX = e.changedTouches[0].screenX;
		},
		{ passive: true },
	);
	document.addEventListener(
		"touchend",
		(e) => {
			if (isFixedWallpaperSelected()) return;
			if (!isWallpaperVisible() || !isCarouselEnabled()) return;
			appState.touchEndX = e.changedTouches[0].screenX;
			var diff = appState.touchEndX - appState.touchStartX;
			if (Math.abs(diff) > 50) {
				var slides = getVisibleSlides();
				if (diff > 0) changeToSlide(getCurrentIndex(slides) - 1);
				else changeToSlide(getCurrentIndex(slides) + 1);
			}
		},
		{ passive: true },
	);

	// 事件监听
	document.addEventListener("visibilitychange", () => {
		if (isWallpaperVisible()) startAutoPlay();
		else {
			cancelWallpaperQuality();
			stopAutoPlay();
		}
	});
	window.addEventListener("bannerCarouselChange", (e) => {
		if (isFixedWallpaperSelected()) {
			startAutoPlay();
			return;
		}
		e.detail && e.detail.enabled ? startAutoPlay() : stopAutoPlay();
	});
	window.addEventListener("wallpaperModeChange", (e) => {
		if (
			e.detail &&
			(e.detail.mode === "banner" ||
				e.detail.mode === "fullscreen" ||
				e.detail.mode === "overlay")
		) {
			startAutoPlay();
		} else {
			cancelWallpaperQuality();
			stopAutoPlay();
		}
	});
	window.addEventListener("selectedWallpaperChange", (e) => {
		if (e.detail && e.detail.selected) {
			var selectedSlides = getVisibleSlides();
			var selectedDisplayIndex =
				typeof e.detail.displayIndex === "number"
					? e.detail.displayIndex
					: e.detail.index;
			var selectedSlide = selectedSlides.find(
				(slide) =>
					Number.parseInt(slide.dataset.index || "-1", 10) ===
					selectedDisplayIndex,
			);
			syncOriginalWallpaperState(selectedSlide);
			startAutoPlay();
			return;
		}
		var slides = getVisibleSlides();
		syncOriginalWallpaperState(slides[getCurrentIndex(slides)]);
		startAutoPlay();
	});

	window.addEventListener("nationalDayThemeChange", () => {
		randomizeNationalDayDesktopWallpaper();
		var themeSlides = getVisibleSlides();
		if (
			themeSlides.length &&
			!themeSlides.some((slide) => slide.classList.contains("active"))
		) {
			applySlideChange(themeSlides, 0);
			syncWallpaperFallback(themeSlides[0]);
		}
		loadSlideImage(themeSlides[getCurrentIndex(themeSlides)]);
		syncOriginalWallpaperState(themeSlides[getCurrentIndex(themeSlides)]);
		startAutoPlay();
	});

	window.addEventListener("resize", () => {
		var slides = getVisibleSlides();
		if (isFixedWallpaperSelected()) {
			var selectedOrdinal = Number.parseInt(
				wallpaperWrapper.getAttribute("data-selected-wallpaper-ordinal") || "0",
				10,
			);
			if (slides.length) {
				applySlideChange(
					slides,
					Math.min(Math.max(selectedOrdinal, 0), slides.length - 1),
				);
			}
		} else if (
			slides.length &&
			!slides.some((slide) => slide.classList.contains("active"))
		) {
			applySlideChange(slides, 0);
		}
		loadSlideImage(slides[getCurrentIndex(slides)]);
		syncOriginalWallpaperState(slides[getCurrentIndex(slides)]);
		startAutoPlay();
	});

	// 国庆桌面默认壁纸已在首次初始化时随机选择，后续设置恢复会保留当前图片。

	window.addEventListener("home-portfolio-intro-complete", () => {
		var slides = getVisibleSlides();
		loadSlideImage(slides[getCurrentIndex(slides)]);
		startAutoPlay();
	});
	window.addEventListener("pagehide", () => {
		cancelWallpaperQuality();
		stopAutoPlay();
	});
	window.addEventListener("pageshow", (event) => {
		if (event.persisted) startAutoPlay();
	});

	startAutoPlay();
})();
