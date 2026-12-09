import { COMMENT_AVATAR_PROVIDERS as commentAvatarProviders, DEFAULT_COMMENT_AVATAR as defaultCommentAvatar } from "@/utils/comment-avatars";
import { bindPageLifecycle } from "./page-lifecycle.js";
(() => {
	const runtimeKey = "__rainztAnalyticsPageRuntime";
	const runtime = window[runtimeKey] || {
		activeRoot: null,
		cleanup: null,
		bound: false,
	};
	const timeZone = "Asia/Shanghai";
	const defaultActionRunsPerDay = 2;
	const numberFormatter = new Intl.NumberFormat("zh-CN");
	const animationClockKey = "__rainztAnalyticsAnimationClock";
	const datePartsFormatter = new Intl.DateTimeFormat("zh-CN", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	});
	const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
	});

	const clearRuntime = () => {
		if (typeof runtime.cleanup === "function") runtime.cleanup();
		runtime.cleanup = null;
		runtime.activeRoot = null;
	};

	const formatNumber = (value) => numberFormatter.format(Math.max(0, Math.round(Number(value) || 0)));
	const visualDuration = 4500;
	const easeCountProgress = (progress) => progress < 0.18
		? 0.08 * Math.pow(progress / 0.18, 2)
		: progress < 0.9
			? 0.08 + 0.82 * ((progress - 0.18) / 0.72)
			: 0.9 + 0.1 * (1 - Math.pow(1 - ((progress - 0.9) / 0.1), 3));
	const getAnimationClock = () => {
		const root = document.querySelector("[data-umami-dashboard]");
		const current = window[animationClockKey];
		if (current?.root === root) return current;
		const clock = {
			root,
			duration: visualDuration,
			startedAt: null,
			start() {
				if (this.startedAt === null) this.startedAt = performance.now();
				return this.startedAt;
			},
			replay() {
				this.startedAt = null;
				window.dispatchEvent(new CustomEvent("rainzt-analytics-animation-replay"));
			},
		};
		window[animationClockKey] = clock;
		return clock;
	};
	const formatDeploymentDuration = (seconds) => {
		const totalMinutes = Math.max(1, Math.round(Number(seconds) / 60));
		if (totalMinutes < 60) return `约 ${totalMinutes} 分钟`;
		const totalHours = Math.round(totalMinutes / 60);
		if (totalHours < 24) return `约 ${totalHours} 小时`;
		const days = Math.floor(totalHours / 24);
		const hours = totalHours % 24;
		return hours ? `约 ${days} 天 ${hours} 小时` : `约 ${days} 天`;
	};
	const readRows = (value) => (Array.isArray(value) ? value : value?.data || []);
	const cleanCommentText = (value, fallback = "留下了一条评论") => {
		const text = String(value || "")
			.replace(/<[^>]*>/gu, " ")
			.replace(/\s+/gu, " ")
			.trim();
		return text || fallback;
	};
	const formatCommentTime = (value) => {
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return "时间未知";
		const elapsed = Date.now() - date.getTime();
		if (elapsed < 60 * 1000) return "刚刚";
		if (elapsed < 60 * 60 * 1000) return `${Math.floor(elapsed / (60 * 1000))} 分钟前`;
		if (elapsed < 24 * 60 * 60 * 1000) return `${Math.floor(elapsed / (60 * 60 * 1000))} 小时前`;
		if (elapsed < 7 * 24 * 60 * 60 * 1000) return `${Math.floor(elapsed / (24 * 60 * 60 * 1000))} 天前`;
		return dateTimeFormatter.format(date);
	};
	const getRecentCommentRows = (payload) => {
		if (Array.isArray(payload)) return payload;
		if (Array.isArray(payload?.data)) return payload.data;
		if (Array.isArray(payload?.data?.data)) return payload.data.data;
		return [];
	};
	const isSafeHttpUrl = (value) => {
		if (typeof value !== "string" || !value.trim()) return false;
		try {
			return ["http:", "https:"].includes(new URL(value, window.location.origin).protocol);
		} catch {
			return false;
		}
	};
	const getCommentPage = (value) => {
		const rawPath = String(value || "").trim();
		if (!rawPath) return { label: "留言板", href: "/guestbook/" };
		try {
			const url = new URL(rawPath, window.location.origin);
			if (url.origin !== window.location.origin) return { label: "站点页面", href: "/" };
			const path = url.pathname || "/";
			return {
				label: path === "/" ? "首页" : path.length > 34 ? `${path.slice(0, 33)}…` : path,
				href: `${path}${url.search}${url.hash}`,
			};
		} catch {
			return { label: "站点页面", href: "/" };
		}
	};
	const getCommentHref = (href, objectId) => {
		const commentId = String(objectId ?? "").trim();
		if (!commentId) return href;
		try {
			const url = new URL(href, window.location.origin);
			url.hash = commentId;
			return `${url.pathname}${url.search}${url.hash}`;
		} catch {
			return href;
		}
	};
	const dateKey = (value) => {
		const parts = datePartsFormatter.formatToParts(new Date(value));
		const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
		return `${map.year}-${map.month}-${map.day}`;
	};
	const getActionAdjustedDailyCounts = (timestamps) => {
		const rawCounts = new Map();
		for (const timestamp of timestamps) {
			const key = dateKey(timestamp);
			rawCounts.set(key, (rawCounts.get(key) || 0) + 1);
		}
		return new Map([...rawCounts.entries()].map(([key, value]) => [key, Math.max(0, value - defaultActionRunsPerDay)]));
	};
	const getActionAdjustedTotal = (timestamps) => [...getActionAdjustedDailyCounts(timestamps).values()]
		.reduce((sum, value) => sum + value, 0);
	const dateLabel = (key) => String(key || "").slice(5).replace("-", ".");
	const getLocalDayStart = () => {
		const now = new Date();
		now.setHours(0, 0, 0, 0);
		return now.getTime();
	};

	const fetchJson = async (url, options = {}, timeoutMs = 8000) => {
		const timeoutController = new AbortController();
		let didTimeout = false;
		const timeoutId = window.setTimeout(() => {
			didTimeout = true;
			timeoutController.abort();
		}, timeoutMs);
		const sourceSignal = options.signal;
		const abortFromSource = () => timeoutController.abort();
		if (sourceSignal?.aborted) timeoutController.abort();
		else sourceSignal?.addEventListener("abort", abortFromSource, { once: true });

		try {
			const response = await fetch(url, {
				cache: "no-store",
				...options,
				signal: timeoutController.signal,
			});
			if (!response.ok) throw new Error(`umami ${response.status}`);
			return await response.json();
		} catch (error) {
			if (didTimeout) {
				const timeoutError = new Error(`request timeout after ${timeoutMs}ms`);
				timeoutError.name = "TimeoutError";
				throw timeoutError;
			}
			throw error;
		} finally {
			window.clearTimeout(timeoutId);
			sourceSignal?.removeEventListener("abort", abortFromSource);
		}
	};

	const readSharedShare = (shareId) => {
		try {
			const cached = JSON.parse(localStorage.getItem("rainzt:umami:share") || "null");
			if (
				cached?.tag === shareId &&
				cached?.value?.websiteId &&
				cached?.value?.token &&
				typeof cached.timestamp === "number" &&
				Date.now() - cached.timestamp < 24 * 60 * 60 * 1000
			) {
				return cached.value;
			}
		} catch {
			// The metrics widget may be unable to use localStorage; keep the live request path.
		}
		return null;
	};

	const fetchShare = async (apiBase, shareId, signal) => {
		const sharedShare = readSharedShare(shareId);
		if (sharedShare) return sharedShare;

		const encodedId = encodeURIComponent(shareId);
		const urls = [
			`${apiBase}/api/share/${encodedId}`,
			`${apiBase}/api/share/id/${encodedId}`,
		];
		let lastError;
		for (const url of urls) {
			try {
				const share = await fetchJson(url, { signal }, 6000);
				if (share?.websiteId && share?.token) return share;
				lastError = new Error("invalid public share");
			} catch (error) {
				if (error?.name === "AbortError" && signal?.aborted) throw error;
				lastError = error;
			}
		}
		throw lastError || new Error("public share unavailable");
	};

	const getCacheKey = (websiteId, range) => `rainzt:umami:dashboard:${websiteId}:${range}`;
	const readCache = (key) => {
		try {
			const cached = JSON.parse(localStorage.getItem(key) || "null");
			if (cached?.timestamp && Date.now() - cached.timestamp < 2 * 60 * 1000) return cached.value;
		} catch {
			// Private browsing may disable localStorage; the live request still works.
		}
		return null;
	};
	const writeCache = (key, value) => {
		try {
			localStorage.setItem(key, JSON.stringify({ timestamp: Date.now(), value }));
		} catch {
			// Ignore unavailable local storage.
		}
	};

	const drawChart = (root, pageviewRows, sessionRows, range) => {
		const chart = root.querySelector("[data-traffic-chart]");
		const area = root.querySelector("[data-chart-area]");
		const viewLine = root.querySelector('[data-chart-line="views"]');
		const sessionLine = root.querySelector('[data-chart-line="sessions"]');
		const pointLayer = root.querySelector("[data-chart-points]");
		const endpointLayer = root.querySelector("[data-chart-endpoints]");
		if (!chart || !area || !viewLine || !sessionLine || !pointLayer) return;
		const isInitialRender = chart.dataset.chartReady !== "true";
		if (isInitialRender) chart.classList.add("is-chart-initializing");

		const makeMap = (rows) => {
			const map = new Map();
			for (const row of rows) map.set(dateKey(row?.x || row?.t), Number(row?.y) || 0);
			return map;
		};
		const views = makeMap(pageviewRows);
		const sessions = makeMap(sessionRows);
		const lastDay = getLocalDayStart();
		const points = Array.from({ length: range }, (_, index) => {
			const date = new Date(lastDay - (range - 1 - index) * 24 * 60 * 60 * 1000);
			const key = dateKey(date);
			return { key, views: views.get(key) || 0, sessions: sessions.get(key) || 0 };
		});

		const width = 960;
		const left = 42;
		const right = 16;
		const top = 24;
		const bottom = 230;
		const step = points.length > 1 ? (width - left - right) / (points.length - 1) : 0;
		const maxValue = Math.max(1, ...points.flatMap((point) => [point.views, point.sessions]));
		const chartMax = Math.max(4, Math.ceil(maxValue / 4) * 4);
		const makeCoordinates = (key) => points.map((point, index) => ({
			x: left + step * index,
			y: bottom - (point[key] / chartMax) * (bottom - top),
		}));
		const makePath = (coordinates) => {
			if (!coordinates.length) return "";
			if (coordinates.length === 1) {
				const point = coordinates[0];
				return `M ${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
			}

			const tension = 1.05;
			const clampToChart = (value) => Math.max(top, Math.min(bottom, value));
			let path = `M ${coordinates[0].x.toFixed(2)} ${coordinates[0].y.toFixed(2)}`;

			for (let index = 0; index < coordinates.length - 1; index += 1) {
				const start = coordinates[index];
				const end = coordinates[index + 1];
				const previous = coordinates[Math.max(0, index - 1)];
				const next = coordinates[Math.min(coordinates.length - 1, index + 2)];
				const controlStart = {
					x: start.x + ((end.x - previous.x) * tension) / 6,
					y: clampToChart(start.y + ((end.y - previous.y) * tension) / 6),
				};
				const controlEnd = {
					x: end.x - ((next.x - start.x) * tension) / 6,
					y: clampToChart(end.y - ((next.y - start.y) * tension) / 6),
				};
				path += ` C ${controlStart.x.toFixed(2)} ${controlStart.y.toFixed(2)}, ${controlEnd.x.toFixed(2)} ${controlEnd.y.toFixed(2)}, ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
			}

			return path;
		};
		const viewCoordinates = makeCoordinates("views");
		const sessionCoordinates = makeCoordinates("sessions");
		const viewPath = makePath(viewCoordinates);
		const sessionPath = makePath(sessionCoordinates);
		viewLine.setAttribute("d", viewPath);
		sessionLine.setAttribute("d", sessionPath);
		area.setAttribute("d", `${viewPath} L ${viewCoordinates.at(-1).x.toFixed(2)} ${bottom} L ${viewCoordinates[0].x.toFixed(2)} ${bottom} Z`);
		pointLayer.innerHTML = viewCoordinates.map((point, index) => `<circle class="analytics-chart__point" data-chart-index="${index}" cx="${point.x.toFixed(2)}" cy="${point.y.toFixed(2)}" r="${points.length > 45 ? "2.4" : "3.2"}"></circle>`).join("");
		if (endpointLayer) {
			const endpoints = [
				{ point: viewCoordinates[0], type: "views", edge: "start" },
				{ point: viewCoordinates.at(-1), type: "views", edge: "end" },
				{ point: sessionCoordinates.at(-1), type: "sessions", edge: "end" },
			];
			endpointLayer.innerHTML = endpoints
				.filter(({ point }) => point)
				.map(({ point, type, edge }) => `<circle class="analytics-chart__endpoint analytics-chart__endpoint--${type} analytics-chart__endpoint--${edge}" cx="${point.x.toFixed(2)}" cy="${point.y.toFixed(2)}" r="${type === "views" ? "3.6" : "2.8"}"></circle>`)
				.join("");
		}

		root.querySelector('[data-chart-y-label="max"]').textContent = formatNumber(chartMax);
		root.querySelector('[data-chart-y-label="mid"]').textContent = formatNumber(Math.round(chartMax / 2));
		root.querySelector('[data-chart-y-label="min"]').textContent = "0";
		root.querySelector('[data-chart-x-label="start"]').textContent = dateLabel(points[0].key);
		root.querySelector('[data-chart-x-label="middle"]').textContent = dateLabel(points[Math.floor((points.length - 1) / 2)].key);
		root.querySelector('[data-chart-x-label="end"]').textContent = dateLabel(points.at(-1).key);

		const total = points.reduce((sum, point) => sum + point.views, 0);
		const peak = Math.max(...points.map((point) => point.views), 0);
		const activeDays = points.filter((point) => point.views > 0).length;
		const chartTotal = root.querySelector("[data-chart-total]");
		const chartPeak = root.querySelector("[data-chart-peak]");
		const chartActive = root.querySelector("[data-chart-active]");
		if (chartTotal) chartTotal.textContent = formatNumber(total);
		if (chartPeak) chartPeak.textContent = formatNumber(peak);
		if (chartActive) chartActive.textContent = `${activeDays}/${range}`;
		chart.setAttribute("aria-label", `最近 ${range} 天的浏览量与访客趋势，区间浏览 ${formatNumber(total)}`);
		root.querySelector("[data-chart-empty]").hidden = total > 0;
		chart.classList.toggle("is-empty", total === 0);

		let chartAnimationFrame;
		let chartAnimationStarted = false;
		const animatedPaths = [viewLine, sessionLine];
		const shouldAnimate = total > 0;
		animatedPaths.forEach((path) => {
			path.style.clipPath = shouldAnimate ? "inset(0 100% 0 0)" : "";
		});
		area.style.opacity = shouldAnimate ? "0" : "";
		const finishChartAnimation = () => {
			animatedPaths.forEach((path) => {
				path.style.clipPath = "";
			});
			area.style.opacity = "";
		};
		const startChartAnimation = () => {
			if (chartAnimationStarted || total <= 0) return;
			chartAnimationStarted = true;
			const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
			if (reducedMotion) {
				finishChartAnimation();
				return;
			}
			const animationClock = getAnimationClock();
			if (isInitialRender && animationClock.startedAt !== null) animationClock.replay();
			const startedAt = animationClock.start();
			const tick = (timestamp) => {
				const progress = Math.min(1, (timestamp - startedAt) / animationClock.duration);
				const eased = easeCountProgress(progress);
				animatedPaths.forEach((path) => {
					path.style.clipPath = `inset(0 ${(100 - eased * 100).toFixed(2)}% 0 0)`;
				});
				area.style.opacity = String(eased);
				if (progress < 1) {
					chartAnimationFrame = requestAnimationFrame(tick);
					return;
				}
				finishChartAnimation();
			};
			chartAnimationFrame = requestAnimationFrame(tick);
		};
		if (shouldAnimate) {
			startChartAnimation();
		}
		chart.dataset.chartReady = "true";
		if (isInitialRender) requestAnimationFrame(() => chart.classList.remove("is-chart-initializing"));

		const tooltip = root.querySelector("[data-chart-tooltip]");
		const guide = root.querySelector("[data-chart-guide]");
		const updateTooltip = (index) => {
			const point = points[Math.max(0, Math.min(points.length - 1, index))];
			if (!point || !tooltip || !guide) return;
			const coordinate = viewCoordinates[Math.max(0, Math.min(viewCoordinates.length - 1, index))];
			guide.setAttribute("x1", coordinate.x.toFixed(2));
			guide.setAttribute("x2", coordinate.x.toFixed(2));
			guide.style.display = "block";
			tooltip.hidden = false;
			tooltip.querySelector("[data-chart-tooltip-date]").textContent = point.key.replaceAll("-", ".");
			tooltip.querySelector("[data-chart-tooltip-views]").textContent = formatNumber(point.views);
			tooltip.querySelector("[data-chart-tooltip-sessions]").textContent = formatNumber(point.sessions);
			tooltip.style.left = `${Math.max(4, Math.min(78, (coordinate.x / width) * 100 - 8))}%`;
		};
		const onPointerMove = (event) => {
			// SVG 在容器中可能留白，按实际渲染矩阵换算鼠标位置。
			const screenMatrix = chart.getScreenCTM();
			if (!screenMatrix) return;
			const svgPoint = new DOMPoint(event.clientX, event.clientY).matrixTransform(screenMatrix.inverse());
			updateTooltip(Math.round((svgPoint.x - left) / step));
		};
		const onPointerLeave = () => {
			if (tooltip) tooltip.hidden = true;
			if (guide) guide.style.display = "none";
		};
		chart.addEventListener("pointermove", onPointerMove);
		chart.addEventListener("pointerleave", onPointerLeave);
		return (preserveAnimationStart = false) => {
			if (chartAnimationFrame) cancelAnimationFrame(chartAnimationFrame);
			if (preserveAnimationStart && shouldAnimate) {
				animatedPaths.forEach((path) => {
					path.style.clipPath = "inset(0 100% 0 0)";
				});
				area.style.opacity = "0";
			} else {
				finishChartAnimation();
			}
			chart.removeEventListener("pointermove", onPointerMove);
			chart.removeEventListener("pointerleave", onPointerLeave);
		};
	};
	const replayAnalyticsAnimations = () => {
		getAnimationClock().replay();
	};
	const footerAnimationFrames = new WeakMap();
	const animateAnalyticsFooter = (root) => {
		const footer = root.querySelector("[data-analytics-footer]");
		if (!footer) return;
		const previousFrame = footerAnimationFrames.get(footer);
		if (previousFrame) cancelAnimationFrame(previousFrame);
		const link = footer.querySelector(".analytics-footer__link");
		const animationClock = getAnimationClock();
		const startedAt = animationClock.start();
		const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
		const clamp = (value) => Math.max(0, Math.min(1, value));
		const setProgress = (progress) => {
			const sheenProgress = clamp((progress - 0.08) / 0.64);
			const sheen = Math.sin(sheenProgress * Math.PI);
			const linkSettle = easeCountProgress(clamp((progress - 0.5) / 0.3));
			footer.style.setProperty("--footer-sheen-opacity", (sheen * 0.42).toFixed(3));
			footer.style.setProperty("--footer-sheen-offset", `${((sheenProgress * 2 - 1) * 145).toFixed(2)}%`);
			link?.style.setProperty("--footer-link-offset", `${((1 - linkSettle) * 0.12).toFixed(3)}rem`);
			footer.dataset.footerAnimationPhase = progress < 0.5 ? "revealing" : progress < 0.8 ? "settling" : "complete";
		};
		const finish = () => {
			footer.style.setProperty("--footer-sheen-opacity", "0");
			footer.style.setProperty("--footer-sheen-offset", "145%");
			link?.style.setProperty("--footer-link-offset", "0rem");
			footer.dataset.footerAnimationPhase = "complete";
			footerAnimationFrames.delete(footer);
		};

		if (reducedMotion) {
			finish();
			return;
		}

		footer.dataset.footerAnimationPhase = "revealing";
		const tick = (timestamp) => {
			const progress = clamp((timestamp - startedAt) / animationClock.duration);
			setProgress(progress);
			if (progress < 1) {
				const frame = requestAnimationFrame(tick);
				footerAnimationFrames.set(footer, frame);
				return;
			}
			finish();
		};
		footerAnimationFrames.set(footer, requestAnimationFrame(tick));
	};
	const setupAnalyticsFooter = (root) => {
		const footer = root.querySelector("[data-analytics-footer]");
		if (!footer) return () => {};
		const handleAnimationReplay = () => animateAnalyticsFooter(root);
		window.addEventListener("rainzt-analytics-animation-replay", handleAnimationReplay);
		animateAnalyticsFooter(root);
		return () => {
			window.removeEventListener("rainzt-analytics-animation-replay", handleAnimationReplay);
			const frame = footerAnimationFrames.get(footer);
			if (frame) cancelAnimationFrame(frame);
			footerAnimationFrames.delete(footer);
		};
	};
	const rankingAnimationFrames = new WeakMap();
	const animateRankingValues = (root) => {
		const values = [...root.querySelectorAll("[data-ranking-target]")];
		if (!values.length) return;
		const animationClock = getAnimationClock();
		const startedAt = animationClock.start();
		const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
		values.forEach((element) => {
			const previousFrame = rankingAnimationFrames.get(element);
			if (previousFrame) cancelAnimationFrame(previousFrame);
			const target = Math.max(0, Math.round(Number(element.dataset.rankingTarget) || 0));
			const line = element.closest("[data-ranking-scale-target]");
			const lineTarget = Math.max(0, Math.min(1, Number(line?.dataset.rankingScaleTarget) || 0));
			const applyFrame = (progress) => {
				const eased = easeCountProgress(progress);
				element.textContent = formatNumber(target * eased);
				if (line) line.style.setProperty("--ranking-scale", String(lineTarget * eased));
			};
			if (reducedMotion) {
				element.textContent = formatNumber(target);
				if (line) {
					line.dataset.rankingAnimating = "false";
					line.style.setProperty("--ranking-scale", String(lineTarget));
				}
				return;
			}
			if (line) {
				line.dataset.rankingAnimating = "true";
				line.style.setProperty("--ranking-scale", "0");
			}
			applyFrame(0);
			const tick = (timestamp) => {
				const progress = Math.min(1, (timestamp - startedAt) / animationClock.duration);
				applyFrame(progress);
				if (progress < 1) {
					const frame = requestAnimationFrame(tick);
					rankingAnimationFrames.set(element, frame);
					return;
				}
				element.textContent = formatNumber(target);
				if (line) {
					line.dataset.rankingAnimating = "false";
					line.style.setProperty("--ranking-scale", String(lineTarget));
				}
				rankingAnimationFrames.delete(element);
			};
			const frame = requestAnimationFrame(tick);
			rankingAnimationFrames.set(element, frame);
		});
	};

	const labelValue = (value) => {
		const text = String(value || "").trim();
		if (!text) return "未知";
		if (text === "/") return "首页";
		try {
			const decoded = decodeURIComponent(text);
			return decoded.length > 30 ? `${decoded.slice(0, 29)}…` : decoded;
		} catch {
			return text.length > 30 ? `${text.slice(0, 29)}…` : text;
		}
	};
	const trafficSourceCategories = [
		{ key: "direct", label: "直接", color: "#6d9ff4" },
		{ key: "referral", label: "来源", color: "#f1b557" },
		{ key: "organic", label: "自然搜索", color: "#49c9a1" },
		{ key: "social", label: "社交媒体", color: "#ef7f9e" },
		{ key: "other", label: "其他", color: "#aa83f3" },
	];
	const getTrafficSourceCategory = (value) => {
		const text = String(value || "").trim().toLowerCase();
		if (!text || /direct|none|no referrer|直接访问|直接|无来源/u.test(text)) return "direct";
		if (/organic search|paid search|search|google|bing|baidu|duckduckgo|yahoo|sogou|so\.com|yandex|自然搜索/u.test(text)) return "organic";
		if (/social|facebook|twitter|t\.co|x\.com|weibo|zhihu|reddit|youtube|bilibili|instagram|douban|telegram|discord|linkedin|社交/u.test(text)) return "social";
		if (/email|display|affiliate|unknown|未知|其他/u.test(text)) return "other";
		if (/referral|refer|external|referrer|来源|外部/u.test(text)) return "referral";
		return "referral";
	};
	const sourcePolarPoint = (radius, angle) => {
		const radians = ((angle - 90) * Math.PI) / 180;
		return [50 + radius * Math.cos(radians), 50 + radius * Math.sin(radians)];
	};
	const describeSourceDonutSlice = (startAngle, endAngle) => {
		const outerStart = sourcePolarPoint(46, startAngle);
		const outerEnd = sourcePolarPoint(46, endAngle);
		const innerStart = sourcePolarPoint(25, startAngle);
		const innerEnd = sourcePolarPoint(25, endAngle);
		const largeArc = endAngle - startAngle > 180 ? 1 : 0;
		return [
			`M ${outerStart[0].toFixed(3)} ${outerStart[1].toFixed(3)}`,
			`A 46 46 0 ${largeArc} 1 ${outerEnd[0].toFixed(3)} ${outerEnd[1].toFixed(3)}`,
			`L ${innerEnd[0].toFixed(3)} ${innerEnd[1].toFixed(3)}`,
			`A 25 25 0 ${largeArc} 0 ${innerStart[0].toFixed(3)} ${innerStart[1].toFixed(3)}`,
			"Z",
		].join(" ");
	};
	const sourceAnimationFrames = new WeakMap();
	const sourceOverlayTimers = new WeakMap();
	const setTrafficSourceActive = (card, index) => {
		const svg = card.querySelector("[data-source-donut] svg");
		const overlay = svg?.querySelector("[data-source-active-overlay]");
		const activeKey = index === null ? "" : String(index);
		const previousTimer = sourceOverlayTimers.get(card);
		if (previousTimer) clearTimeout(previousTimer);
		card.dataset.sourceActiveIndex = activeKey;
		const activeSegment = index === null
			? null
			: [...card.querySelectorAll("[data-source-segment-index]")]
				.find((segment) => Number(segment.dataset.sourceSegmentIndex) === index);
		card.querySelectorAll("[data-source-segment-index]").forEach((segment) => {
			segment.dataset.active = "false";
		});
		card.querySelectorAll("[data-source-legend-index]").forEach((item) => {
			item.dataset.active = activeKey && item.dataset.sourceLegendIndex === activeKey ? "true" : "false";
		});
		if (!overlay || !activeSegment) {
			if (overlay) overlay.dataset.active = "false";
			return;
		}
		const activateOverlay = () => {
			if (card.dataset.sourceActiveIndex !== activeKey) return;
			overlay.setAttribute("d", activeSegment.getAttribute("d") || "");
			overlay.style.fill = activeSegment.style.fill;
			card.dataset.sourceRenderedIndex = activeKey;
			requestAnimationFrame(() => requestAnimationFrame(() => {
				if (card.dataset.sourceActiveIndex === activeKey) overlay.dataset.active = "true";
			}));
		};
		const previousRenderedKey = card.dataset.sourceRenderedIndex || "";
		if (previousRenderedKey && previousRenderedKey !== activeKey) {
			overlay.dataset.active = "false";
			const timer = window.setTimeout(() => {
				sourceOverlayTimers.delete(card);
				activateOverlay();
			}, 260);
			sourceOverlayTimers.set(card, timer);
			return;
		}
		activateOverlay();
	};
	const animateTrafficSources = (card, total) => {
		const previousFrame = sourceAnimationFrames.get(card);
		if (previousFrame) cancelAnimationFrame(previousFrame);
		const animationClock = getAnimationClock();
		const startedAt = animationClock.start();
		const applyFrame = (progress) => {
			const eased = easeCountProgress(progress);
			const totalElement = card.querySelector("[data-source-total]");
			if (totalElement) totalElement.textContent = formatNumber(total * eased);
			card.querySelectorAll("[data-source-target-percent]").forEach((item) => {
				const target = Number(item.dataset.sourceTargetPercent) || 0;
				const value = item.querySelector("b");
				if (value) value.textContent = `${Math.round(target * eased)}%`;
			});
			const svg = card.querySelector("[data-source-donut] svg");
			if (svg) svg.style.setProperty("--source-donut-progress", `${(eased * 360).toFixed(2)}deg`);
		};
		const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
		if (reducedMotion) {
			applyFrame(1);
			return;
		}
		applyFrame(0);
		const tick = (timestamp) => {
			const progress = Math.min(1, (timestamp - startedAt) / animationClock.duration);
			applyFrame(progress);
			if (progress < 1) {
				const frame = requestAnimationFrame(tick);
				sourceAnimationFrames.set(card, frame);
				return;
			}
			applyFrame(1);
			sourceAnimationFrames.delete(card);
		};
		const frame = requestAnimationFrame(tick);
		sourceAnimationFrames.set(card, frame);
	};
	const renderTrafficSources = (root, rows, range, emptyMessage = "暂无来源数据") => {
		const card = root.querySelector("[data-traffic-sources]");
		const list = card?.querySelector("[data-source-list]");
		const svg = card?.querySelector("[data-source-donut] svg");
		const donut = card?.querySelector("[data-source-donut]");
		const totalElement = card?.querySelector("[data-source-total]");
		const rangeElement = card?.querySelector("[data-source-range]");
		if (!card || !list || !svg || !totalElement) return;

		if (rangeElement) rangeElement.textContent = `近 ${range} 天`;
		const values = new Map(trafficSourceCategories.map((category) => [category.key, 0]));
		rows.forEach((row) => {
			const value = Math.max(0, Number(row?.y) || 0);
			if (value <= 0) return;
			const key = getTrafficSourceCategory(row?.x);
			values.set(key, (values.get(key) || 0) + value);
		});
		const normalized = trafficSourceCategories
			.map((category) => ({ ...category, value: values.get(category.key) || 0 }))
			.filter((category) => category.value > 0);
		const total = normalized.reduce((sum, category) => sum + category.value, 0);
		const namespace = "http://www.w3.org/2000/svg";
		svg.replaceChildren();
		donut.classList.toggle("is-empty", !total);

		if (!total) {
			totalElement.textContent = "—";
			card.querySelector("[data-source-donut]")?.setAttribute("aria-label", `流量来源分布，近 ${range} 天：${emptyMessage}`);
			const empty = document.createElement("li");
			empty.className = "analytics-sources__empty";
			empty.textContent = emptyMessage;
			list.replaceChildren(empty);
			return;
		}

		totalElement.textContent = formatNumber(total);
		card.querySelector("[data-source-donut]")?.setAttribute("aria-label", `流量来源分布，近 ${range} 天共 ${formatNumber(total)} 位访客`);
		let angle = 0;
		normalized.filter((category) => category.value > 0).forEach((category) => {
			const start = angle;
			angle += (category.value / total) * 360;
			const segment = document.createElementNS(namespace, "path");
			segment.classList.add("analytics-sources__donut-segment");
			segment.dataset.sourceSegmentIndex = String(trafficSourceCategories.findIndex((entry) => entry.key === category.key));
			segment.dataset.active = "false";
			segment.style.fill = category.color;
			segment.setAttribute("d", describeSourceDonutSlice(start, angle));
			const sourceIndex = trafficSourceCategories.findIndex((entry) => entry.key === category.key);
			segment.addEventListener("pointerenter", () => setTrafficSourceActive(card, sourceIndex));
			segment.addEventListener("pointerleave", () => setTrafficSourceActive(card, null));
			svg.append(segment);
		});
		const overlay = document.createElementNS(namespace, "path");
		overlay.classList.add("analytics-sources__donut-segment", "analytics-sources__donut-active-overlay");
		overlay.dataset.sourceActiveOverlay = "true";
		overlay.dataset.active = "false";
		overlay.setAttribute("aria-hidden", "true");
		svg.append(overlay);

		const fragment = document.createDocumentFragment();
		normalized.forEach((category) => {
			const item = document.createElement("li");
			item.className = "analytics-sources__item";
			item.dataset.sourceLegendIndex = String(trafficSourceCategories.findIndex((entry) => entry.key === category.key));
			item.dataset.sourceTargetPercent = String(Math.round((category.value / total) * 100));
			item.tabIndex = 0;
			item.setAttribute("role", "button");
			item.setAttribute("aria-label", `${category.label} ${item.dataset.sourceTargetPercent}%`);
			const swatch = document.createElement("span");
			swatch.className = "analytics-sources__swatch";
			swatch.style.backgroundColor = category.color;
			swatch.setAttribute("aria-hidden", "true");
			const label = document.createElement("span");
			label.textContent = category.label;
			const percentage = document.createElement("b");
			percentage.textContent = "0%";
			item.append(swatch, label, percentage);
			const sourceIndex = Number(item.dataset.sourceLegendIndex);
			item.addEventListener("pointerenter", () => setTrafficSourceActive(card, sourceIndex));
			item.addEventListener("pointerleave", () => setTrafficSourceActive(card, null));
			item.addEventListener("focus", () => setTrafficSourceActive(card, sourceIndex));
			item.addEventListener("blur", () => setTrafficSourceActive(card, null));
			fragment.append(item);
		});
		list.replaceChildren(fragment);
		animateTrafficSources(card, total);
	};

	const renderRanking = (root, rows) => {
		const list = root.querySelector("[data-ranking-list]");
		if (!list) return;
		const normalized = rows
			.map((row) => ({ label: labelValue(row?.x), value: Number(row?.y) || 0, raw: row?.x }))
			.filter((row) => row.value > 0)
			.sort((a, b) => b.value - a.value)
			.slice(0, 4);
		if (!normalized.length) {
			list.innerHTML = `<li class="analytics-empty-row"><span>暂无页面数据</span><small>统计接口没有返回可展示的路径</small></li>`;
			return;
		}

		const fragment = document.createDocumentFragment();
		const maxValue = normalized[0]?.value || 1;
		const rankingAccents = [
			"var(--analytics-blue)",
			"var(--analytics-mint)",
			"var(--analytics-gold)",
			"var(--analytics-violet)",
		];
		normalized.forEach((row, index) => {
			const item = document.createElement("li");
			item.className = "analytics-ranking__item";

			const link = document.createElement("a");
			link.className = "analytics-ranking__link";
			const rawPath = String(row.raw || "/").trim();
			link.href = rawPath.startsWith("/") && !rawPath.startsWith("//") ? rawPath : `/${rawPath.replace(/^\/+/, "")}`;
			link.setAttribute("aria-label", `${row.label}，${formatNumber(row.value)} 位访客`);
			link.style.setProperty("--ranking-accent", rankingAccents[index] || rankingAccents.at(-1));
			link.dataset.rankingScaleTarget = String(row.value / maxValue);
			link.dataset.rankingAnimating = "false";
			link.style.setProperty("--ranking-scale", "0");

			const rank = document.createElement("span");
			rank.className = "analytics-ranking__index";
			rank.textContent = String(index + 1).padStart(2, "0");

			const copy = document.createElement("span");
			copy.className = "analytics-ranking__copy";
			const label = document.createElement("strong");
			label.textContent = row.label;
			label.title = row.label;
			const type = document.createElement("small");
			type.textContent = row.raw === "/" ? "站点入口" : "页面路径";
			copy.append(label, type);

			const value = document.createElement("strong");
			value.dataset.rankingTarget = String(row.value);
			value.textContent = formatNumber(0);

			link.append(rank, copy, value);
			item.append(link);
			fragment.append(item);
		});
		list.replaceChildren(fragment);
		animateRankingValues(root);
	};
	if (!window.__rainztAnalyticsRankingReplayBound) {
		window.addEventListener("rainzt-analytics-animation-replay", () => {
			document.querySelectorAll("[data-umami-dashboard]").forEach(animateRankingValues);
		});
		window.__rainztAnalyticsRankingReplayBound = true;
	}

	const domesticRegionAliases = new Map([
		["cn-ah", "安徽"], ["cn-bj", "北京"], ["cn-cq", "重庆"], ["cn-fj", "福建"],
		["cn-gd", "广东"], ["cn-gs", "甘肃"], ["cn-gx", "广西"], ["cn-gz", "贵州"],
		["cn-ha", "河南"], ["cn-hb", "湖北"], ["cn-he", "河北"], ["cn-hi", "海南"],
		["cn-hl", "黑龙江"], ["cn-hn", "湖南"], ["cn-jl", "吉林"], ["cn-js", "江苏"],
		["cn-jx", "江西"], ["cn-ln", "辽宁"], ["cn-nm", "内蒙古"], ["cn-nx", "宁夏"],
		["cn-qh", "青海"], ["cn-sc", "四川"], ["cn-sd", "山东"], ["cn-sh", "上海"],
		["cn-sn", "陕西"], ["cn-sx", "山西"], ["cn-tj", "天津"], ["cn-xj", "新疆"],
		["cn-xz", "西藏"], ["cn-yn", "云南"], ["cn-zj", "浙江"], ["cn-tw", "台湾"],
		["beijing", "北京"], ["北京", "北京"],
		["tianjin", "天津"], ["天津", "天津"],
		["hebei", "河北"], ["河北", "河北"],
		["shanxi", "山西"], ["山西", "山西"],
		["inner mongolia", "内蒙古"], ["内蒙古", "内蒙古"],
		["liaoning", "辽宁"], ["辽宁", "辽宁"],
		["jilin", "吉林"], ["吉林", "吉林"],
		["heilongjiang", "黑龙江"], ["黑龙江", "黑龙江"],
		["shanghai", "上海"], ["上海", "上海"],
		["jiangsu", "江苏"], ["江苏", "江苏"],
		["zhejiang", "浙江"], ["浙江", "浙江"],
		["anhui", "安徽"], ["安徽", "安徽"],
		["fujian", "福建"], ["福建", "福建"],
		["jiangxi", "江西"], ["江西", "江西"],
		["shandong", "山东"], ["山东", "山东"],
		["henan", "河南"], ["河南", "河南"],
		["hubei", "湖北"], ["湖北", "湖北"],
		["hunan", "湖南"], ["湖南", "湖南"],
		["guangdong", "广东"], ["广东", "广东"],
		["guangxi zhuang", "广西"], ["guangxi", "广西"], ["广西壮族", "广西"], ["广西", "广西"],
		["hainan", "海南"], ["海南", "海南"],
		["chongqing", "重庆"], ["重庆", "重庆"],
		["sichuan", "四川"], ["四川", "四川"],
		["guizhou", "贵州"], ["贵州", "贵州"],
		["yunnan", "云南"], ["云南", "云南"],
		["tibet", "西藏"], ["xizang", "西藏"], ["西藏自治区", "西藏"], ["西藏", "西藏"],
		["shaanxi", "陕西"], ["陕西", "陕西"],
		["gansu", "甘肃"], ["甘肃", "甘肃"],
		["qinghai", "青海"], ["青海", "青海"],
		["ningxia hui", "宁夏"], ["ningxia", "宁夏"], ["宁夏回族", "宁夏"], ["宁夏", "宁夏"],
		["xinjiang uyghur", "新疆"], ["xinjiang", "新疆"], ["新疆维吾尔", "新疆"], ["新疆", "新疆"],
		["hong kong", "香港"], ["香港", "香港"],
		["macau", "澳门"], ["macao", "澳门"], ["澳门", "澳门"],
		["taiwan", "台湾"], ["tw", "台湾"], ["台湾", "台湾"],
	]);
	const domesticRegionCoordinates = {
		新疆: [108, 328], 西藏: [302, 522], 青海: [424, 424], 甘肃: [518, 380],
		宁夏: [593, 387], 内蒙古: [662, 246], 黑龙江: [870, 158], 吉林: [850, 218],
		辽宁: [807, 278], 北京: [751, 309], 天津: [776, 328], 河北: [721, 356],
		山西: [651, 400], 山东: [805, 413], 陕西: [616, 470], 河南: [701, 508],
		江苏: [824, 531], 上海: [864, 565], 安徽: [770, 564], 湖北: [689, 597],
		四川: [526, 561], 重庆: [652, 625], 浙江: [842, 650], 湖南: [672, 685],
		江西: [763, 694], 福建: [830, 741], 贵州: [579, 666], 云南: [428, 705],
		广西: [576, 750], 广东: [724, 768], 海南: [661, 828], 香港: [761, 796],
		澳门: [742, 802], 台湾: [932, 709],
	};
	const domesticRegionShapeCodes = new Map([
		["安徽", "AH"], ["北京", "BJ"], ["重庆", "CQ"], ["福建", "FJ"],
		["甘肃", "GS"], ["广东", "GD"], ["广西", "GX"], ["贵州", "GZ"],
		["海南", "HI"], ["河北", "HE"], ["河南", "HA"], ["黑龙江", "HL"],
		["湖北", "HB"], ["湖南", "HN"], ["吉林", "JL"], ["江苏", "JS"],
		["江西", "JX"], ["辽宁", "LN"], ["内蒙古", "NM"], ["宁夏", "NX"],
		["青海", "QH"], ["山东", "SD"], ["山西", "SX"], ["陕西", "SN"],
		["上海", "SH"], ["四川", "SC"], ["天津", "TJ"], ["西藏", "XZ"],
		["新疆", "XJ"], ["云南", "YN"], ["浙江", "ZJ"], ["台湾", "TW"],
	]);
	const domesticRegionMapSource = "/images/china-blank-province-map.svg";
	const domesticTaiwanPath = "m883.26,721.47 2.33,-0.71 0.53,-4.82 -1.07,-4.47 1.25,-5.89 3.57,-5.71 1.97,-6.79 1.07,-6.43 0.71,-18.39 0.72,-5.54 0.89,-1.42 v-3.75 l-1.25,-1.43 -1.07,-2.86 1.78,-2.86 0.72,-1.6 -1.25,-1.43 -3.57,-0.9 h-1.61 l-1.79,-2.14 h-2.5 l-1.25,1.97 0.54,2.14 -4.29,1.61 -3.03,2.5 -1.43,3.21 -0.54,3.93 -2.32,2.5 -1.61,5.89 -1.78,5.18 -2.68,6.25 -1.43,5.18 -0.53,5.53 0.35,5.18 1.43,2.32 2.14,3.22 1.97,5.71 2.5,3.4 3.03,1.25 2.86,0.71 2.32,3.04 1.43,3.75 v2.14z";
	const domesticChinaOutlinePaths = [
		"M 795 16 L 831 24 L 842 35 L 876 92 L 890 88 L 896 92 L 902 90 L 915 98 L 922 97 L 929 109 L 928 114 L 934 120 L 955 114 L 962 102 L 968 101 L 978 90 L 985 91 L 985 99 L 990 103 L 989 111 L 985 114 L 987 142 L 982 159 L 983 170 L 963 170 L 954 182 L 963 197 L 966 221 L 958 230 L 960 234 L 954 234 L 948 228 L 947 241 L 940 245 L 940 250 L 924 258 L 929 270 L 902 270 L 899 284 L 876 308 L 874 317 L 849 329 L 826 354 L 822 351 L 831 339 L 822 334 L 831 323 L 835 311 L 825 304 L 814 308 L 808 324 L 789 339 L 786 352 L 771 353 L 764 360 L 767 372 L 773 377 L 780 374 L 789 378 L 792 391 L 796 393 L 804 394 L 813 378 L 821 373 L 835 380 L 843 376 L 855 377 L 853 391 L 844 390 L 828 402 L 825 414 L 817 413 L 820 417 L 811 427 L 805 444 L 825 451 L 843 478 L 844 486 L 855 489 L 856 494 L 869 503 L 864 510 L 869 515 L 867 523 L 854 532 L 854 536 L 843 539 L 852 541 L 860 535 L 870 541 L 874 536 L 883 538 L 883 542 L 875 546 L 878 555 L 872 570 L 875 579 L 869 585 L 865 581 L 860 603 L 854 614 L 849 616 L 852 622 L 844 619 L 848 625 L 845 632 L 847 649 L 840 648 L 842 654 L 836 658 L 836 663 L 831 663 L 833 669 L 819 675 L 822 680 L 815 685 L 815 690 L 811 689 L 809 696 L 804 697 L 805 701 L 798 702 L 795 713 L 781 719 L 776 717 L 775 723 L 767 720 L 758 726 L 757 722 L 755 728 L 750 727 L 749 735 L 746 732 L 740 735 L 743 729 L 734 724 L 736 739 L 732 737 L 733 742 L 724 739 L 725 746 L 717 748 L 721 748 L 721 752 L 715 752 L 714 748 L 704 750 L 696 757 L 679 761 L 673 766 L 675 770 L 668 770 L 676 782 L 672 788 L 663 788 L 659 782 L 656 772 L 660 761 L 653 758 L 653 761 L 644 764 L 643 759 L 636 759 L 631 753 L 628 761 L 610 762 L 593 754 L 590 745 L 594 738 L 592 734 L 576 734 L 565 725 L 555 730 L 555 736 L 539 738 L 537 745 L 531 739 L 528 743 L 523 739 L 516 746 L 506 739 L 499 747 L 489 746 L 491 775 L 480 774 L 476 762 L 458 769 L 452 760 L 453 754 L 437 751 L 444 731 L 431 726 L 429 707 L 415 706 L 406 711 L 408 701 L 405 691 L 411 679 L 417 678 L 418 673 L 428 667 L 431 650 L 431 630 L 423 629 L 419 614 L 413 609 L 406 612 L 406 619 L 399 624 L 383 612 L 366 613 L 365 617 L 342 625 L 334 635 L 327 637 L 312 634 L 301 636 L 301 625 L 293 622 L 292 613 L 275 609 L 264 600 L 253 604 L 238 618 L 236 611 L 239 604 L 236 601 L 208 605 L 198 596 L 193 599 L 188 595 L 183 597 L 181 591 L 169 586 L 169 579 L 164 580 L 151 572 L 150 560 L 143 565 L 138 553 L 126 540 L 112 529 L 100 535 L 99 529 L 83 516 L 82 509 L 65 502 L 62 494 L 64 483 L 60 476 L 63 467 L 70 467 L 71 472 L 76 472 L 79 467 L 74 446 L 75 436 L 81 431 L 70 423 L 70 403 L 59 401 L 41 389 L 37 381 L 39 368 L 33 366 L 30 359 L 18 355 L 18 349 L 30 349 L 29 330 L 32 326 L 25 319 L 17 320 L 18 298 L 23 298 L 25 288 L 43 285 L 44 281 L 50 284 L 58 282 L 59 290 L 69 290 L 79 279 L 101 283 L 108 276 L 140 269 L 142 255 L 148 252 L 148 248 L 154 247 L 151 224 L 155 212 L 148 206 L 179 202 L 182 207 L 191 209 L 193 204 L 189 199 L 207 165 L 219 172 L 230 173 L 234 178 L 244 175 L 252 145 L 267 143 L 269 133 L 287 133 L 285 142 L 288 148 L 295 152 L 300 163 L 307 162 L 317 168 L 328 193 L 326 212 L 319 226 L 340 235 L 361 237 L 380 253 L 391 256 L 398 279 L 406 291 L 448 298 L 468 295 L 492 299 L 502 308 L 524 314 L 540 314 L 541 318 L 547 319 L 557 310 L 584 298 L 618 296 L 632 289 L 644 273 L 657 265 L 647 252 L 653 235 L 682 238 L 695 222 L 711 220 L 719 212 L 720 203 L 726 195 L 734 194 L 748 184 L 768 184 L 772 181 L 766 170 L 748 158 L 736 159 L 732 167 L 722 164 L 713 166 L 711 170 L 703 166 L 701 159 L 705 156 L 713 119 L 733 122 L 751 106 L 748 96 L 755 71 L 763 59 L 760 48 L 751 49 L 751 42 L 767 26 L 795 16 Z",
		"M 884 644 L 896 648 L 896 662 L 893 693 L 886 708 L 886 721 L 882 722 L 880 714 L 872 711 L 864 696 L 864 684 L 875 654 L 884 644 Z",
		"M 681 788 L 686 789 L 687 801 L 680 810 L 678 823 L 672 825 L 670 831 L 664 831 L 662 836 L 640 831 L 636 812 L 649 803 L 647 798 L 681 788 Z",
		"M 848 643 L 852 644 L 851 648 L 848 643 Z",
		"M 846 502 L 847 505 L 855 505 L 846 502 Z",
		"M 845 336 L 849 336 L 848 339 L 845 336 Z",
		"M 826 673 L 829 673 L 828 676 L 825 676 L 826 673 Z",
		"M 840 500 L 837 502 L 844 501 L 840 500 Z",
		"M 702 752 L 701 756 L 702 752 Z",
		"M 803 761 L 806 762 L 803 761 Z",
		"M 860 509 L 863 511 L 860 509 Z",
	];
	const normalizeDomesticRegion = (value) => {
		const input = String(value || "")
			.normalize("NFKC")
			.trim()
			.split(/[,，]/u)[0]
			.toLowerCase()
			.trim();
		const directInput = domesticRegionAliases.get(input);
		if (directInput) return directInput;
		const raw = input
			.replace(/\b(province|autonomous region|special administrative region|municipality|city)\b/gu, "")
			.replace(/\b(china|cn)\b/gu, "")
			.replace(/自治区$/u, "")
			.replace(/特别行政区$/u, "")
			.replace(/[省市]$/u, "")
			.replace(/\s+/gu, " ")
			.trim();
		const direct = domesticRegionAliases.get(raw.toLowerCase().trim());
		return direct || domesticRegionAliases.get(raw) || "";
	};
	const formatRegionPercent = (ratio) => `${(Math.max(0, Number(ratio) || 0) * 100).toFixed(1)}%`;
	const domesticRegionAnimationFrames = new WeakMap();
	const setDomesticRegionActive = (panel, label = "") => {
		const activeLabel = String(label || "");
		panel.dataset.activeRegion = activeLabel;
		panel.querySelectorAll("[data-region-item], [data-region-label]").forEach((element) => {
			element.dataset.active = activeLabel && element.dataset.regionLabel === activeLabel ? "true" : "false";
		});
	};
	const bindDomesticRegionHover = (panel, element, label) => {
		if (!element || !label) return;
		const activate = () => setDomesticRegionActive(panel, label);
		const deactivate = () => {
			if (panel.dataset.activeRegion === label) setDomesticRegionActive(panel);
		};
		element.addEventListener("pointerenter", activate);
		element.addEventListener("pointerleave", deactivate);
		element.addEventListener("focus", activate);
		element.addEventListener("blur", deactivate);
	};
	const ensureDomesticRegionMapGeometry = (panel) => {
		const baseFills = panel.querySelector("[data-region-map-base-fills]");
		const outline = panel.querySelector("[data-region-map-outline]");
		const provinceLines = panel.querySelector("[data-region-map-province-lines]");
		if (baseFills && !baseFills.childElementCount) {
			const fragment = document.createDocumentFragment();
			for (const [label, shapeCode] of domesticRegionShapeCodes) {
				const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
				use.classList.add("analytics-region-card__map-base-fill");
				use.dataset.regionLabel = label;
				use.setAttribute("href", `${domesticRegionMapSource}#p${shapeCode}`);
				use.setAttribute("aria-hidden", "true");
				fragment.append(use);
			}
			baseFills.replaceChildren(fragment);
		}
		if (outline && !outline.childElementCount) {
			const fragment = document.createDocumentFragment();
			domesticChinaOutlinePaths.forEach((pathData, index) => {
				const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
				path.classList.add("analytics-region-card__map-outline");
				path.dataset.regionOutline = "true";
				path.dataset.regionOutlineOrder = String(index);
				path.setAttribute("d", pathData);
				path.setAttribute("pathLength", "1");
				path.setAttribute("aria-hidden", "true");
				fragment.append(path);
			});
			outline.replaceChildren(fragment);
		}
		if (provinceLines && !provinceLines.childElementCount) {
			const fragment = document.createDocumentFragment();
			[...domesticRegionShapeCodes.entries()]
				.filter(([, shapeCode]) => shapeCode !== "TW")
				.forEach(([label, shapeCode], index) => {
					const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
					use.classList.add("analytics-region-card__map-province-line");
					use.dataset.regionLabel = label;
					use.dataset.regionLineOrder = String(index);
					use.setAttribute("href", `${domesticRegionMapSource}#p${shapeCode}`);
					use.setAttribute("pathLength", "1");
					use.setAttribute("aria-hidden", "true");
					fragment.append(use);
				});
			provinceLines.replaceChildren(fragment);
		}
	};
	const finishDomesticRegionAnimation = (panel) => {
		const frame = domesticRegionAnimationFrames.get(panel);
		if (frame) cancelAnimationFrame(frame);
		domesticRegionAnimationFrames.delete(panel);
		const image = panel.querySelector("[data-region-map-image]");
		if (image) image.style.opacity = "0.23";
		panel.querySelectorAll("[data-region-outline]").forEach((element) => {
			element.style.opacity = "0.96";
			element.style.strokeDasharray = "1";
			element.style.strokeDashoffset = "0";
		});
		panel.querySelectorAll("[data-region-map-province-lines] use").forEach((element) => {
			element.style.opacity = "0.84";
			element.style.strokeDasharray = "1";
			element.style.strokeDashoffset = "0";
		});
		const taiwan = panel.querySelector("[data-region-map-taiwan] path");
		if (taiwan) taiwan.style.opacity = "0.96";
		panel.querySelectorAll("[data-region-fill]").forEach((element) => {
			element.style.opacity = "0.92";
			element.style.transform = "scale(1)";
		});
	};
	const animateDomesticRegion = (panel) => {
		ensureDomesticRegionMapGeometry(panel);
		const previousFrame = domesticRegionAnimationFrames.get(panel);
		if (previousFrame) cancelAnimationFrame(previousFrame);
		const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
		if (reducedMotion) {
			finishDomesticRegionAnimation(panel);
			return;
		}
		const outlinePaths = [...panel.querySelectorAll("[data-region-outline]")];
		const provinceLines = [...panel.querySelectorAll("[data-region-map-province-lines] use")];
		const image = panel.querySelector("[data-region-map-image]");
		const fills = [...panel.querySelectorAll("[data-region-fill]")]
			.sort((a, b) => Number(a.dataset.regionRevealOrder || 0) - Number(b.dataset.regionRevealOrder || 0));
		const taiwan = panel.querySelector("[data-region-map-taiwan] path");
		const animationClock = getAnimationClock();
		const startedAt = animationClock.start();
		const outlineEnd = 0.34;
		const provinceEnd = 0.66;
		outlinePaths.forEach((element) => {
			element.style.opacity = "0.96";
			element.style.strokeDasharray = "1";
			element.style.strokeDashoffset = "1";
		});
		provinceLines.forEach((element) => {
			element.style.opacity = "0";
			element.style.strokeDasharray = "1";
			element.style.strokeDashoffset = "1";
		});
		fills.forEach((element) => {
			element.style.opacity = "0";
			element.style.transform = "scale(0.84)";
		});
		if (taiwan && !taiwan.hasAttribute("data-region-fill")) taiwan.style.opacity = "0";
		const tick = (timestamp) => {
			const progress = Math.min(1, Math.max(0, (timestamp - startedAt) / animationClock.duration));
			const outlineProgress = easeCountProgress(Math.min(1, progress / outlineEnd));
			outlinePaths.forEach((element, index) => {
				const islandDelay = index === 0 ? 0 : 0.08;
				const reveal = easeCountProgress(Math.max(0, Math.min(1, (outlineProgress - islandDelay) / (1 - islandDelay))));
				element.style.strokeDashoffset = String(1 - reveal);
			});
			const provinceProgress = easeCountProgress(Math.max(0, Math.min(1, (progress - outlineEnd) / (provinceEnd - outlineEnd))));
			if (image) image.style.opacity = String(0.23 * provinceProgress);
			provinceLines.forEach((element, index) => {
				const reveal = Math.max(0, Math.min(1, provinceProgress * provinceLines.length - index));
				const easedReveal = reveal <= 0 ? 0 : 0.5 - Math.cos(reveal * Math.PI) / 2;
				element.style.opacity = String(0.84 * easedReveal);
				element.style.strokeDashoffset = String(1 - easedReveal);
			});
			if (taiwan && !taiwan.hasAttribute("data-region-fill")) taiwan.style.opacity = "0.96";
			const regionProgress = easeCountProgress(Math.max(0, Math.min(1, (progress - provinceEnd) / (1 - provinceEnd))));
			fills.forEach((element, index) => {
				const reveal = Math.max(0, Math.min(1, regionProgress * fills.length - index));
				const easedReveal = reveal <= 0 ? 0 : 0.5 - Math.cos(reveal * Math.PI) / 2;
				element.style.opacity = String(0.92 * easedReveal);
				element.style.transform = `scale(${(0.84 + easedReveal * 0.16).toFixed(3)})`;
			});
			if (progress < 1) {
				const frame = requestAnimationFrame(tick);
				domesticRegionAnimationFrames.set(panel, frame);
				return;
			}
			finishDomesticRegionAnimation(panel);
		};
		domesticRegionAnimationFrames.set(panel, requestAnimationFrame(tick));
	};
	if (!window.__rainztAnalyticsRegionReplayBound) {
		window.addEventListener("rainzt-analytics-animation-replay", () => {
			document.querySelectorAll("[data-domestic-region-map][data-region-ready='true']").forEach(animateDomesticRegion);
		});
		window.__rainztAnalyticsRegionReplayBound = true;
	}
	const renderDomesticRegion = (panel, payload) => {
		ensureDomesticRegionMapGeometry(panel);
		const list = panel.querySelector("[data-region-list]");
		const fills = panel.querySelector("[data-region-map-fills]");
		const taiwan = panel.querySelector("[data-region-map-taiwan]");
		const points = panel.querySelector("[data-region-map-points]");
		const status = panel.querySelector("[data-region-status]");
		if (!list || !fills || !points) return;

		const regionRows = readRows(payload);
		const totals = new Map();
		regionRows.forEach((row) => {
			const country = String(row?.country || "").trim().toUpperCase();
			if (country && country !== "CN") return;
			const label = normalizeDomesticRegion(row?.x ?? row?.name);
			const value = Math.max(0, Number(row?.y ?? row?.value) || 0);
			if (label && value > 0) totals.set(label, (totals.get(label) || 0) + value);
		});
		const rows = [...totals.entries()]
			.map(([label, value]) => ({ label, value }))
			.sort((a, b) => b.value - a.value);
		const total = rows.reduce((sum, row) => sum + row.value, 0);
		const normalizedRows = rows.map((row) => ({ ...row, ratio: total ? row.value / total : 0 }));
		const topRows = normalizedRows.slice(0, 5);
		if (!topRows.length) {
			const empty = document.createElement("li");
			empty.className = "analytics-region-card__empty";
			empty.textContent = "暂无国内地域数据";
			list.replaceChildren(empty);
			fills.replaceChildren();
			if (taiwan) taiwan.replaceChildren();
			points.replaceChildren();
			setDomesticRegionActive(panel);
			animateDomesticRegion(panel);
			if (status) status.textContent = "暂未返回国内省区数据 · 国外暂不展示";
			return;
		}

		const listFragment = document.createDocumentFragment();
		const fillFragment = document.createDocumentFragment();
		const pointFragment = document.createDocumentFragment();
		const fillColors = ["#d7ebff", "#c2dfff", "#a9d1ff", "#8ebfff", "#6eabf0"];
		const maxRegionValue = normalizedRows[0]?.value || 1;
		normalizedRows.forEach((row) => {
			const shapeCode = domesticRegionShapeCodes.get(row.label);
			if (shapeCode && row.label !== "台湾") {
				const fill = document.createElementNS("http://www.w3.org/2000/svg", "use");
				fill.classList.add("analytics-region-card__map-fill");
				fill.dataset.regionFill = "true";
				fill.dataset.regionLabel = row.label;
				fill.dataset.regionRevealOrder = String(normalizedRows.length - normalizedRows.indexOf(row));
				fill.setAttribute("href", `${domesticRegionMapSource}#p${shapeCode}`);
				const fillLevel = Math.min(fillColors.length - 1, Math.max(0, Math.round((row.value / maxRegionValue) * (fillColors.length - 1))));
				fill.style.fill = fillColors[fillLevel];
				fill.style.opacity = "0";
				fill.style.transform = "scale(0.84)";
				fill.setAttribute("aria-label", `${row.label} ${formatRegionPercent(row.ratio)}`);
				fill.setAttribute("role", "img");
				fill.setAttribute("tabindex", "0");
				bindDomesticRegionHover(panel, fill, row.label);
				fillFragment.append(fill);
			}
		});
		if (taiwan) {
			const taiwanRow = normalizedRows.find((row) => row.label === "台湾");
			const island = document.createElementNS("http://www.w3.org/2000/svg", "path");
			island.classList.add("analytics-region-card__map-taiwan");
			island.dataset.regionLabel = "台湾";
			island.setAttribute("d", domesticTaiwanPath);
			island.setAttribute("aria-label", "台湾");
			island.setAttribute("role", "img");
			island.setAttribute("tabindex", "0");
			if (taiwanRow) {
				island.dataset.regionFill = "true";
				island.dataset.regionRevealOrder = String(normalizedRows.length - normalizedRows.indexOf(taiwanRow));
				const fillLevel = Math.min(fillColors.length - 1, Math.max(0, Math.round((taiwanRow.value / maxRegionValue) * (fillColors.length - 1))));
				island.style.fill = fillColors[fillLevel];
				island.setAttribute("aria-label", `台湾 ${formatRegionPercent(taiwanRow.ratio)}`);
			} else {
				island.style.fill = "#dfeaf6";
			}
			island.style.opacity = "0";
			bindDomesticRegionHover(panel, island, "台湾");
			taiwan.replaceChildren(island);
		}
		topRows.forEach((row, index) => {
			const item = document.createElement("li");
			item.className = "analytics-region-card__item";
			item.dataset.regionItem = "true";
			item.dataset.regionLabel = row.label;
			item.tabIndex = 0;
			item.setAttribute("aria-label", `${row.label} ${formatRegionPercent(row.ratio)}`);
			const rank = document.createElement("i");
			rank.textContent = String(index + 1).padStart(2, "0");
			const label = document.createElement("span");
			label.textContent = row.label;
			const value = document.createElement("strong");
			value.textContent = formatRegionPercent(row.ratio);
			item.append(rank, label, value);
			bindDomesticRegionHover(panel, item, row.label);
			listFragment.append(item);

			const coordinate = domesticRegionCoordinates[row.label];
			if (!coordinate) return;
			const point = document.createElementNS("http://www.w3.org/2000/svg", "circle");
			point.classList.add("analytics-region-card__map-point", `is-rank-${index + 1}`);
			point.dataset.regionLabel = row.label;
			point.setAttribute("cx", String(coordinate[0]));
			point.setAttribute("cy", String(coordinate[1]));
			point.setAttribute("r", String(2.4 + Math.min(3.8, row.ratio * 12)));
			point.setAttribute("aria-label", `${row.label} ${formatRegionPercent(row.ratio)}`);
			point.setAttribute("role", "img");
			const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
			title.textContent = `${row.label} ${formatRegionPercent(row.ratio)}`;
			point.append(title);
			pointFragment.append(point);
		});
		list.replaceChildren(listFragment);
		fills.replaceChildren(fillFragment);
		points.replaceChildren(pointFragment);
		setDomesticRegionActive(panel);
		panel.dataset.regionReady = "true";
		animateDomesticRegion(panel);
		if (status) status.textContent = "按近 30 天国内访客统计 · 国外暂不展示";
	};
	const showDomesticRegionMessage = (panel, message) => {
		ensureDomesticRegionMapGeometry(panel);
		const list = panel.querySelector("[data-region-list]");
		const fills = panel.querySelector("[data-region-map-fills]");
		const taiwan = panel.querySelector("[data-region-map-taiwan]");
		const points = panel.querySelector("[data-region-map-points]");
		const status = panel.querySelector("[data-region-status]");
		if (list) {
			const item = document.createElement("li");
			item.className = "analytics-region-card__empty";
			item.textContent = message;
			list.replaceChildren(item);
		}
		fills?.replaceChildren();
		taiwan?.replaceChildren();
		points?.replaceChildren();
		if (status) status.textContent = "国内地域数据暂不可用 · 国外暂不展示";
	};
	const setupDomesticRegion = (root, apiBase, shareId) => {
		const panel = root.querySelector("[data-domestic-region-map]");
		if (!panel) return () => {};
		if (!apiBase || !shareId) {
			showDomesticRegionMessage(panel, "尚未配置公开地域数据");
			return () => {};
		}

		const controller = new AbortController();
		const load = async () => {
			try {
				const share = await fetchShare(apiBase, shareId, controller.signal);
				const endAt = Date.now();
				const startAt = endAt - 30 * 24 * 60 * 60 * 1000;
				const url = new URL(`${apiBase}/api/websites/${share.websiteId}/metrics`);
				url.searchParams.set("startAt", String(startAt));
				url.searchParams.set("endAt", String(endAt));
				url.searchParams.set("type", "region");
				url.searchParams.set("limit", "100");
				const payload = await fetchJson(url.toString(), {
					headers: {
						Accept: "application/json",
						"x-umami-share-token": share.token,
						"x-umami-share-context": "1",
					},
					signal: controller.signal,
				});
				if (!controller.signal.aborted) renderDomesticRegion(panel, payload);
			} catch (error) {
				if (error?.name !== "AbortError") showDomesticRegionMessage(panel, "暂时没有可展示的国内地域数据");
			}
		};
		load();
		return () => controller.abort();
	};

	const recentCommentsAnimationFrames = new WeakMap();
	const animateRecentComments = (root) => {
		const list = root.querySelector("[data-comments-list]");
		if (!list) return;
		const items = [...list.querySelectorAll(".analytics-comment:not(.analytics-comment--skeleton)")];
		if (!items.length) return;
		const previousFrame = recentCommentsAnimationFrames.get(list);
		if (previousFrame) cancelAnimationFrame(previousFrame);

		const animationClock = getAnimationClock();
		const startedAt = animationClock.start();
		const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
		const generationEnd = 0.42;
		const rhythmEnd = 0.82;
		const clamp = (value) => Math.max(0, Math.min(1, value));
		const setItemProgress = (item, progress, index) => {
			const rowStart = (index / Math.max(items.length, 1)) * 0.58;
			const rowProgress = clamp((progress - rowStart) / 0.28);
			const eased = easeCountProgress(rowProgress);
			item.style.setProperty("--comment-opacity", eased.toFixed(3));
			item.style.setProperty("--comment-offset", `${((1 - eased) * 0.72).toFixed(3)}rem`);
			item.style.setProperty("--comment-scale", (0.98 + eased * 0.02).toFixed(3));
			item.dataset.commentsAnimationState = rowProgress >= 1 ? "visible" : "pending";
			return eased;
		};
		const finish = () => {
			items.forEach((item) => {
				item.style.setProperty("--comment-opacity", "1");
				item.style.setProperty("--comment-offset", "0rem");
				item.style.setProperty("--comment-scale", "1");
				item.style.setProperty("--comment-ring", "0");
				item.dataset.commentsAnimationState = "visible";
			});
			list.dataset.commentsAnimationPhase = "complete";
			recentCommentsAnimationFrames.delete(list);
		};

		if (reducedMotion) {
			finish();
			return;
		}

		list.dataset.commentsAnimationPhase = "generating";
		items.forEach((item) => {
			item.style.setProperty("--comment-opacity", "0");
			item.style.setProperty("--comment-offset", "0.72rem");
			item.style.setProperty("--comment-scale", "0.98");
			item.style.setProperty("--comment-ring", "0");
			item.dataset.commentsAnimationState = "pending";
		});

		const tick = (timestamp) => {
			const progress = clamp((timestamp - startedAt) / animationClock.duration);
			items.forEach((item, index) => setItemProgress(item, progress, index));
			const rhythmProgress = easeCountProgress(clamp((progress - generationEnd) / (rhythmEnd - generationEnd)));
			const pulse = progress >= generationEnd && progress < rhythmEnd ? Math.sin(rhythmProgress * Math.PI) : 0;
			items[0]?.style.setProperty("--comment-ring", (pulse * 0.9).toFixed(3));
			list.dataset.commentsAnimationPhase = progress < generationEnd ? "generating" : progress < rhythmEnd ? "rhythm" : "complete";
			if (progress < 1) {
				const frame = requestAnimationFrame(tick);
				recentCommentsAnimationFrames.set(list, frame);
				return;
			}
			finish();
		};

		recentCommentsAnimationFrames.set(list, requestAnimationFrame(tick));
	};

	const showCommentsMessage = (root, title, description) => {
		const list = root.querySelector("[data-comments-list]");
		if (!list) return;
		const item = document.createElement("li");
		item.className = "analytics-comments__empty";
		const titleElement = document.createElement("strong");
		titleElement.textContent = title;
		const descriptionElement = document.createElement("small");
		descriptionElement.textContent = description;
		item.append(titleElement, descriptionElement);
		list.replaceChildren(item);
		list.dataset.commentsState = "empty";
		list.dataset.commentsAnimationPhase = "idle";
	};

	const renderRecentComments = (root, payload) => {
		const list = root.querySelector("[data-comments-list]");
		const status = root.querySelector("[data-comments-status]");
		const aiAvatarSrc = "/assets/ai-xiaoai-avatar.png?v=20261028";
		if (!list) return;

		const comments = getRecentCommentRows(payload)
			.filter((comment) => comment && typeof comment === "object")
			.map((comment) => {
				const record = comment;
				const nick = cleanCommentText(record.nick || record.display_name, "访客")
					.replace(/^小爱(?:客服)?$/u, "小爱");
				const text = cleanCommentText(record.comment || record.content)
					.replace(/小爱(?:客服)/gu, "小爱");
				const insertedAt = record.insertedAt || record.createdAt || record.time;
				const page = getCommentPage(record.url || record.path);
				const commentHref = getCommentHref(page.href, record.objectId);
				return { record, nick, text, insertedAt, page, commentHref, isAi: nick === "小爱" };
			})
			.filter(({ text }) => Boolean(text))
				.slice(0, 8);

		if (!comments.length) {
			showCommentsMessage(root, "暂时还没有公开评论", "有新的留言后，它会出现在这里。\u00a0");
			if (status) status.textContent = "Waline 暂无可展示的公开留言";
			return;
		}

		const items = comments.map(({ record, nick, text, insertedAt, page, commentHref, isAi }, index) => {
			const item = document.createElement("li");
			item.className = `analytics-comment${index === 0 ? " analytics-comment--latest" : ""}`;
			item.style.setProperty("--comment-index", String(index));
			const link = document.createElement("a");
			link.className = "analytics-comment__link";
			link.href = commentHref;
			link.title = `查看 ${nick} 在 ${page.label} 的评论`;

			const avatar = document.createElement("span");
			avatar.className = "analytics-comment__avatar";
			const initial = document.createElement("span");
			initial.textContent = nick.slice(0, 1).toUpperCase();
			avatar.append(initial);
			let avatarUrl = isAi ? aiAvatarSrc : record.avatar;
			if (!isSafeHttpUrl(avatarUrl)) avatarUrl = defaultCommentAvatar;
			const providerUrl = new URL(avatarUrl, window.location.origin);
			if (!isAi && commentAvatarProviders.some((host) => providerUrl.hostname === host || providerUrl.hostname.endsWith(`.${host}`))) {
				for (const key of ["default", "f", "forcedefault"]) providerUrl.searchParams.delete(key);
				providerUrl.searchParams.set("d", "404");
				avatarUrl = providerUrl.href;
			}
			if (isSafeHttpUrl(avatarUrl)) {
				const image = document.createElement("img");
				image.src = avatarUrl;
				image.alt = `${nick} 的头像`;
				image.loading = "lazy";
				image.decoding = "async";
				image.referrerPolicy = "no-referrer";
				image.addEventListener("error", () => {
					image.src = defaultCommentAvatar;
				}, { once: true });
				avatar.replaceChildren(image);
			}

			const body = document.createElement("div");
			body.className = "analytics-comment__body";
			const topline = document.createElement("div");
			topline.className = "analytics-comment__topline";
			const identity = document.createElement("div");
			identity.className = "analytics-comment__identity";
			const name = document.createElement("strong");
			name.textContent = nick;
			const time = document.createElement("time");
			time.textContent = formatCommentTime(insertedAt);
			if (insertedAt) time.dateTime = String(insertedAt);
			identity.append(name, time);

			const pageLabel = document.createElement("span");
			pageLabel.className = "analytics-comment__page";
			pageLabel.textContent = `评论于 ${page.label}`;
			topline.append(identity, pageLabel);

			const content = document.createElement("p");
			content.className = "analytics-comment__text";
			content.textContent = text;
			body.append(topline, content);
			link.append(avatar, body);
			item.append(link);
			return item;
		});

		list.replaceChildren(...items);
		list.dataset.commentsState = "ready";
		animateRecentComments(root);
		if (status) status.textContent = `已展示 ${comments.length} 条公开评论 · 内容来自 Waline`;
	};

	const setupRecentComments = (root) => {
		const panel = root.querySelector("[data-recent-comments]");
		const status = root.querySelector("[data-comments-status]");
		if (!panel) return () => {};
		const serverURL = String(panel.dataset.commentServer || "").replace(/\/+$/u, "");
		if (!serverURL) {
			showCommentsMessage(root, "评论系统尚未配置", "在 commentConfig.ts 启用 Waline 后，这里会自动显示最新评论。");
			if (status) status.textContent = "Waline 未启用";
			return () => {};
		}

		const controller = new AbortController();
		const load = async () => {
			try {
				const url = new URL(`${serverURL}/api/comment`, window.location.origin);
				url.searchParams.set("type", "recent");
				url.searchParams.set("count", "8");
				url.searchParams.set("lang", "zh-CN");
				const payload = await fetchJson(url.toString(), {
					headers: { Accept: "application/json" },
					signal: controller.signal,
				});
				if (Number(payload?.errno) > 0) throw new Error(payload.errmsg || "waline comments unavailable");
				renderRecentComments(root, payload);
			} catch (error) {
				if (error?.name === "AbortError") return;
				showCommentsMessage(root, "最近评论暂时不可用", "可以稍后重试，或直接打开留言板查看完整讨论。");
				if (status) status.textContent = "Waline 公共接口暂时没有响应";
			}
		};
		const handleAnimationReplay = () => {
			if (root.querySelector("[data-comments-list]")?.dataset.commentsState === "ready") animateRecentComments(root);
		};
		window.addEventListener("rainzt-analytics-animation-replay", handleAnimationReplay);
		load();
		return () => {
			controller.abort();
			window.removeEventListener("rainzt-analytics-animation-replay", handleAnimationReplay);
			const list = root.querySelector("[data-comments-list]");
			const frame = list && recentCommentsAnimationFrames.get(list);
			if (frame) cancelAnimationFrame(frame);
			if (list) recentCommentsAnimationFrames.delete(list);
		};
	};

	const setStatus = (root, state, text) => {
		const status = root.querySelector("[data-analytics-status]");
		const label = root.querySelector("[data-analytics-status-text]");
		if (status) status.dataset.state = state;
		if (label) label.textContent = text;
	};

	const showChartMessage = (root, title, description) => {
		const chart = root.querySelector("[data-traffic-chart]");
		const empty = root.querySelector("[data-chart-empty]");
		if (chart) chart.classList.add("is-empty");
		if (empty) {
			empty.hidden = false;
			const titleElement = empty.querySelector("strong");
			const descriptionElement = empty.querySelector("span");
			if (titleElement) titleElement.textContent = title;
			if (descriptionElement) descriptionElement.textContent = description;
		}
	};

	const showRankingMessage = (root, title, description) => {
		const list = root.querySelector("[data-ranking-list]");
		if (!list) return;
		const item = document.createElement("li");
		item.className = "analytics-empty-row";
		const titleElement = document.createElement("span");
		titleElement.textContent = title;
		const descriptionElement = document.createElement("small");
		descriptionElement.textContent = description;
		item.append(titleElement, descriptionElement);
		list.replaceChildren(item);
	};

	const showUnavailableSections = (root, description) => {
		showChartMessage(root, "趋势暂时不可用", description);
		showRankingMessage(root, "热门页面暂时不可用", description);
	};

	const setupPushSnake = (panel) => {
		const grid = panel.querySelector("[data-push-heatmap-grid]");
		if (!grid) return { refresh: () => {}, destroy: () => {} };

		const rows = 7;
		const maxFood = 10;
		const initialLength = 3;
		const baseMoveInterval = 820;
		let cells = [];
		let emptyCells = new Set();
		let snake = [];
		let food = new Set();
		let targetFood = null;
		let speedMultiplier = 1;
		let foodGrowthMultiplier = 1;
		let timer = 0;
		let resetTimer = 0;
		let round = 0;
		let started = false;

		const randomItem = (items) => items[Math.floor(Math.random() * items.length)];
		const clearVisuals = () => {
			cells.forEach((cell) => {
				cell.classList.remove("is-push-snake", "is-push-snake-head", "is-push-snake-food", "is-push-snake-food-target");
				cell.style.removeProperty("--push-snake-fade");
				const baseLabel = cell.dataset.snakeBaseAriaLabel || cell.getAttribute("aria-label") || "";
				cell.setAttribute("aria-label", baseLabel);
				cell.title = baseLabel;
			});
		};
		const setRevealProgress = (value) => {
			const progress = Math.max(0, Math.min(1, Number(value) || 0));
			grid.style.setProperty("--push-snake-opacity", progress.toFixed(3));
		};
		const renderSnake = () => {
			clearVisuals();
			const snakeSet = new Set(snake);
			cells.forEach((cell, index) => {
				const baseLabel = cell.dataset.snakeBaseAriaLabel || "";
				const isEmptyCell = !cell.disabled && cell.dataset.level === "0";
				const isFood = isEmptyCell && food.has(index);
				const isSnake = isEmptyCell && snakeSet.has(index);
				const snakeSegment = isSnake ? snake.indexOf(index) : -1;
				if (isFood) {
					cell.classList.add("is-push-snake-food");
					if (targetFood === index) cell.classList.add("is-push-snake-food-target");
				}
				if (isSnake) {
					cell.classList.add("is-push-snake");
					const fade = snake.length > 1 ? Math.round((snakeSegment / (snake.length - 1)) * 68) : 0;
					cell.style.setProperty("--push-snake-fade", `${fade}%`);
				}
				if (snake[0] === index) cell.classList.add("is-push-snake-head");
				const decoration = isFood ? targetFood === index ? "，已锁定的贪吃蛇食物" : "，贪吃蛇食物" : isSnake ? "，贪吃蛇经过" : "";
				cell.setAttribute("aria-label", `${baseLabel}${decoration}`);
				cell.title = `${baseLabel}${decoration}`;
			});
			grid.dataset.snakeFoodCount = String(food.size);
			grid.dataset.snakeLength = String(snake.length);
		};
		const spawnFood = () => {
			const available = [...emptyCells].filter((index) => !food.has(index) && !snake.includes(index));
			if (!available.length) return false;
			food.add(randomItem(available));
			return true;
		};
		const getNeighbours = (index) => {
			const column = Math.floor(index / rows);
			const row = index % rows;
			const columnCount = Math.max(1, Math.ceil(cells.length / rows));
			return [
				[column - 1, row],
				[column + 1, row],
				[column, row - 1],
				[column, row + 1],
			]
				.filter(([nextColumn, nextRow]) => nextColumn >= 0 && nextColumn < columnCount && nextRow >= 0 && nextRow < rows)
				.map(([nextColumn, nextRow]) => nextColumn * rows + nextRow)
				.filter((nextIndex) => emptyCells.has(nextIndex));
		};
		const createInitialSnake = () => {
			const heads = [...emptyCells].sort(() => Math.random() - 0.5);
			for (const head of heads) {
				const necks = getNeighbours(head).sort(() => Math.random() - 0.5);
				for (const neck of necks) {
					const tails = getNeighbours(neck).filter((index) => index !== head).sort(() => Math.random() - 0.5);
					if (tails.length) return [head, neck, tails[0]];
				}
			}
			return heads.length ? [heads[0]] : [];
		};
		const fillFood = () => {
			while (food.size < maxFood && spawnFood()) {}
		};
		const startTimer = () => {
			window.clearInterval(timer);
			if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
			timer = window.setInterval(tick, baseMoveInterval / speedMultiplier);
		};
		const startRound = () => {
			if (!emptyCells.size) {
				snake = [];
				food = new Set();
				renderSnake();
				return;
			}
			snake = createInitialSnake().slice(0, initialLength);
			food = new Set();
			targetFood = null;
			fillFood();
			renderSnake();
		};
		const endRound = () => {
			const currentRound = round;
			snake = [];
			food = new Set();
			targetFood = null;
			renderSnake();
			window.clearTimeout(resetTimer);
			resetTimer = window.setTimeout(() => {
				if (currentRound === round) startRound();
			}, 420);
		};
		const nextCell = () => {
			if (!snake.length) return null;
			const head = snake[0];
			const blocked = new Set(snake);
			const queue = [{ index: head, firstStep: null }];
			const visited = new Set([head]);
			const targets = targetFood !== null && food.has(targetFood) ? new Set([targetFood]) : food;
			while (queue.length) {
				const current = queue.shift();
				for (const neighbour of getNeighbours(current.index)) {
					if (visited.has(neighbour) || blocked.has(neighbour)) continue;
					const firstStep = current.firstStep ?? neighbour;
					if (targets.has(neighbour)) return firstStep;
					visited.add(neighbour);
					queue.push({ index: neighbour, firstStep });
				}
			}
			if (targetFood !== null && food.has(targetFood)) {
				targetFood = null;
				return nextCell();
			}

			const fallback = getNeighbours(head);
			const safeFallback = fallback.filter((index) => !blocked.has(index));
			if (safeFallback.length) return randomItem(safeFallback);
			return fallback.length ? randomItem(fallback) : null;
		};
		const extendSnake = (amount) => {
			for (let segment = 1; segment < amount; segment += 1) {
				const tail = snake[snake.length - 1];
				const neck = snake[snake.length - 2];
				const available = getNeighbours(tail).filter((index) => !snake.includes(index) && !food.has(index));
				if (!available.length) return false;
				const tailColumn = Math.floor(tail / rows);
				const tailRow = tail % rows;
				const neckColumn = Math.floor(neck / rows);
				const neckRow = neck % rows;
				const preferredColumn = tailColumn + (tailColumn - neckColumn);
				const preferredRow = tailRow + (tailRow - neckRow);
				const preferred = preferredColumn * rows + preferredRow;
				snake.push(available.includes(preferred) ? preferred : randomItem(available));
			}
			return true;
		};
		const tick = () => {
			if (!snake.length) return;
			const next = nextCell();
			if (next === null || snake.includes(next)) {
				endRound();
				return;
			}
			const ateFood = food.has(next);
			snake.unshift(next);
			if (ateFood) {
				food.delete(next);
				targetFood = null;
				if (!extendSnake(foodGrowthMultiplier)) {
					endRound();
					return;
				}
				spawnFood();
			} else {
				snake.pop();
			}
			renderSnake();
		};
		const start = () => {
			if (started) return;
			started = true;
			startRound();
			startTimer();
		};
		const refresh = ({ deferStart = false } = {}) => {
			window.clearInterval(timer);
			window.clearTimeout(resetTimer);
			round += 1;
			started = false;
			cells = [...grid.querySelectorAll(".analytics-deployment__cell")];
			cells.forEach((cell, index) => {
				cell.dataset.snakeIndex = String(index);
				cell.dataset.snakeBaseAriaLabel = cell.getAttribute("aria-label") || "";
				cell.addEventListener("click", () => {
					if (!food.has(index)) return;
					targetFood = index;
					renderSnake();
				});
			});
			emptyCells = new Set(cells.filter((cell) => !cell.disabled && cell.dataset.level === "0").map((cell) => Number(cell.dataset.snakeIndex)));
			snake = [];
			food = new Set();
			targetFood = null;
			setRevealProgress(deferStart ? 0 : 1);
			renderSnake();
			if (!deferStart) start();
		};
		const setSpeedMultiplier = (value) => {
			speedMultiplier = Number(value) || 1;
			if (timer) startTimer();
		};
		const setFoodGrowthMultiplier = (value) => {
			foodGrowthMultiplier = Number(value) || 1;
			grid.dataset.snakeGrowthMultiplier = String(foodGrowthMultiplier);
		};
		const destroy = () => {
			window.clearInterval(timer);
			window.clearTimeout(resetTimer);
			cells = [];
			emptyCells = new Set();
			snake = [];
			food = new Set();
			targetFood = null;
			started = false;
			grid.style.removeProperty("--push-snake-opacity");
		};

		return { refresh, start, destroy, setRevealProgress, setSpeedMultiplier, setFoodGrowthMultiplier };
	};

	const renderPushHeatmap = (panel, timestamps, noun = "推送", mode = "daily", heatmapWeeks = 53) => {
		const grid = panel.querySelector("[data-push-heatmap-grid]");
		const months = panel.querySelector("[data-push-heatmap-months]");
		const heatmapScroll = panel.querySelector("[data-push-heatmap-scroll]");
		const detail = panel.querySelector("[data-push-heatmap-detail]");
		if (!grid || !months) return;

		const todayParts = Object.fromEntries(datePartsFormatter.formatToParts(new Date()).map((part) => [part.type, part.value]));
		const today = new Date(Date.UTC(Number(todayParts.year), Number(todayParts.month) - 1, Number(todayParts.day), 12));
		const todayKey = dateKey(today);
		const currentWeekStart = new Date(today);
		currentWeekStart.setUTCDate(currentWeekStart.getUTCDate() - currentWeekStart.getUTCDay());
		const gridStyles = getComputedStyle(grid);
		const scrollStyles = heatmapScroll ? getComputedStyle(heatmapScroll) : null;
		const rootFontSize = parseFloat(gridStyles.fontSize) || 16;
		const heatmapGap = parseFloat(gridStyles.columnGap) || rootFontSize * 0.16;
		const minimumCellSize = rootFontSize * 0.56;
		const availableWidth = Math.max(
			0,
			(heatmapScroll?.clientWidth || grid.clientWidth || panel.clientWidth) -
				(parseFloat(scrollStyles?.paddingLeft) || 0) -
				(parseFloat(scrollStyles?.paddingRight) || 0),
		);
		const minimumGridWidth = minimumCellSize * heatmapWeeks + heatmapGap * (heatmapWeeks - 1);
		const gridWidth = Math.max(availableWidth, minimumGridWidth);
		const cellSize = (gridWidth - heatmapGap * (heatmapWeeks - 1)) / heatmapWeeks;
		const firstDay = new Date(currentWeekStart);
		firstDay.setUTCDate(firstDay.getUTCDate() - (heatmapWeeks - 1) * 7);
		const heatmapRangeLabel = heatmapWeeks <= 26 ? "近半年" : "近一年";
		const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
			timeZone,
			year: "numeric",
			month: "numeric",
			day: "numeric",
		});
		const monthFormatter = new Intl.DateTimeFormat("zh-CN", { timeZone, month: "numeric" });
		const counts = new Map();
		const weekCounts = new Map();
		const adjustedDailyCounts = getActionAdjustedDailyCounts(timestamps);
		const toLocalDay = (value) => {
			const [year, month, day] = dateKey(value).split("-").map(Number);
			return new Date(Date.UTC(year, month - 1, day, 12));
		};
		for (const [dayKey, adjustedCount] of adjustedDailyCounts) {
			const localDay = toLocalDay(`${dayKey}T12:00:00Z`);
			counts.set(dayKey, adjustedCount);
			localDay.setUTCDate(localDay.getUTCDate() - localDay.getUTCDay());
			const weekKey = dateKey(localDay);
			weekCounts.set(weekKey, (weekCounts.get(weekKey) || 0) + adjustedCount);
		}

		const setDetail = (date, count, detailMode = mode) => {
			if (!detail) return;
			const label = dateFormatter.format(date);
			if (detailMode === "weekly") {
				detail.textContent = count ? `${label} 起这一周 · ${count} 次${noun}` : `${label} 起这一周 · 没有${noun}记录`;
				return;
			}
			if (detailMode === "cumulative") {
				detail.textContent = `${label} · 累计 ${count} 次${noun}`;
				return;
			}
			detail.textContent = count ? `${label} · ${count} 次${noun}` : `${label} · 没有${noun}记录`;
		};

		grid.dataset.mode = mode;
		grid.dataset.weeks = String(heatmapWeeks);
		grid.style.gridTemplateColumns = `repeat(${heatmapWeeks}, ${cellSize}px)`;
		months.style.gridTemplateColumns = `repeat(${heatmapWeeks}, ${cellSize}px)`;
		grid.style.gridTemplateRows = `repeat(7, ${cellSize}px)`;
		grid.style.width = `${gridWidth}px`;
		months.style.width = `${gridWidth}px`;
		grid.setAttribute("aria-label", mode === "daily" ? `${heatmapRangeLabel} GitHub 推送活动，每格代表一天，颜色越深表示当天推送越多` : mode === "weekly" ? `${heatmapRangeLabel} GitHub 每周推送活动，每列从下向上表示当周推送量` : `${heatmapRangeLabel} GitHub 累计推送活动，每列从下向上表示累计推送量`);
		grid.replaceChildren();
		months.replaceChildren();
		const maxWeeklyCount = Math.max(0, ...weekCounts.values());
		const totalCount = [...weekCounts.values()].reduce((sum, count) => sum + count, 0);
		let cumulativeCount = 0;
		const appendCell = (date, count, isFuture, isCurrentPeriod = false, level = null, stateLabel = "", rhythmOrder = 0) => {
			const label = dateFormatter.format(date);
			const cell = document.createElement("button");
			cell.type = "button";
			cell.className = "analytics-deployment__cell";
			const finalLevel = isFuture ? "future" : String(level ?? Math.min(count, 4));
			cell.dataset.level = finalLevel;
			cell.dataset.pushAnimationIndex = String(grid.childElementCount);
			cell.dataset.pushRhythmOrder = String(rhythmOrder);
			cell.dataset.pushCount = String(Math.max(0, Number(count) || 0));
			cell.dataset.pushActive = finalLevel !== "0" && finalLevel !== "future" ? "true" : "false";
			cell.setAttribute("aria-label", `${label}${mode === "daily" ? "" : " 这一周"}：${isFuture ? "尚未到达" : count ? `${count} 次${noun}` : `没有${noun}记录`}${stateLabel}`);
			cell.title = cell.getAttribute("aria-label");
			cell.disabled = isFuture;
			if (isCurrentPeriod) cell.classList.add("is-today");
			cell.addEventListener("pointerenter", () => setDetail(date, count));
			cell.addEventListener("focus", () => setDetail(date, count));
			grid.append(cell);
		};

		for (let week = 0; week < heatmapWeeks; week += 1) {
			const weekStart = new Date(firstDay);
			weekStart.setUTCDate(firstDay.getUTCDate() + week * 7);
			const previousWeekStart = week > 0 ? new Date(firstDay) : null;
			if (previousWeekStart) previousWeekStart.setUTCDate(firstDay.getUTCDate() + (week - 1) * 7);
			if (week === 0 || monthFormatter.format(weekStart) !== monthFormatter.format(previousWeekStart)) {
				const monthLabel = document.createElement("span");
				monthLabel.textContent = monthFormatter.format(weekStart);
				monthLabel.style.gridColumn = String(week + 1);
				if (week === heatmapWeeks - 1) {
					monthLabel.style.transform = "translateX(-100%)";
					monthLabel.style.textAlign = "right";
				}
				months.append(monthLabel);
			}

			if (mode === "daily") {
				for (let weekday = 0; weekday < 7; weekday += 1) {
					const date = new Date(weekStart);
					date.setUTCDate(weekStart.getUTCDate() + weekday);
					const count = counts.get(dateKey(date)) || 0;
					appendCell(date, count, date > today, dateKey(date) === todayKey, null, "", week * 7 + weekday);
				}
				continue;
			}

			const weeklyCount = weekCounts.get(dateKey(weekStart)) || 0;
			cumulativeCount += weeklyCount;
			const periodCount = mode === "cumulative" ? cumulativeCount : weeklyCount;
			const activeRows = mode === "weekly"
				? maxWeeklyCount ? Math.ceil((weeklyCount / maxWeeklyCount) * 7) : 0
				: totalCount ? Math.ceil((cumulativeCount / totalCount) * 7) : 0;
			for (let row = 0; row < 7; row += 1) {
				const isFilled = row >= 7 - activeRows;
				appendCell(weekStart, isFilled ? periodCount : 0, false, week === heatmapWeeks - 1, isFilled ? 4 : 0, isFilled ? "，有推送" : "，无推送", week * 7 + (6 - row));
			}
		}

		const currentWeekKey = dateKey(currentWeekStart);
		const currentWeekCount = weekCounts.get(currentWeekKey) || 0;
		const currentCumulativeCount = [...weekCounts.entries()]
			.filter(([key]) => key <= currentWeekKey)
			.reduce((sum, [, count]) => sum + count, 0);
		setDetail(mode === "daily" ? today : currentWeekStart, mode === "daily" ? counts.get(todayKey) || 0 : mode === "weekly" ? currentWeekCount : currentCumulativeCount);
	};

	const setupPushRhythm = (root) => {
		const panel = root.querySelector("[data-push-rhythm]");
		if (!panel) return () => {};
		const status = panel.querySelector("[data-push-status]");
		const latest = panel.querySelector("[data-push-latest]");
		const latestBadge = panel.querySelector("[data-push-latest-badge]");
		const interval = panel.querySelector("[data-push-interval]");
		const average = panel.querySelector("[data-push-average]");
		const streak = panel.querySelector("[data-push-streak]");
		const streakNote = panel.querySelector("[data-push-streak-note]");
		const note = panel.querySelector("[data-push-note]");
		const count = panel.querySelector("[data-push-count]");
		const heatmapGrid = panel.querySelector("[data-push-heatmap-grid]");
		const heatmapScroll = panel.querySelector("[data-push-heatmap-scroll]");
		const heatmapDetail = panel.querySelector("[data-push-heatmap-detail]");
		const defaultHeatmapDetail = "快来和小蛇蛇交互一下。";
		const modeButtons = [...panel.querySelectorAll("[data-push-heatmap-mode]")];
		const snakeSpeedButtons = [...panel.querySelectorAll("[data-push-snake-speed]")];
		const snakeFoodCapacityButtons = [...panel.querySelectorAll("[data-push-snake-food-capacity]")];
		const snake = setupPushSnake(panel);
		const selectedSnakeSpeed = snakeSpeedButtons.find((button) => button.getAttribute("aria-pressed") === "true")?.dataset.pushSnakeSpeed || "1";
		const selectedFoodGrowth = snakeFoodCapacityButtons.find((button) => button.getAttribute("aria-pressed") === "true")?.dataset.pushSnakeFoodCapacity || "1";
		let selectedMode = modeButtons.find((button) => button.getAttribute("aria-pressed") === "true")?.dataset.pushHeatmapMode || "daily";
		let pushTimestamps = [];
		let renderedHeatmapWeeks = 0;
		let renderedHeatmapWidth = 0;
		let pushAnimationFrame = 0;
		const getHeatmapWeeks = () => {
			const width = heatmapScroll?.clientWidth || panel.clientWidth || window.innerWidth;
			const scrollStyles = heatmapScroll ? getComputedStyle(heatmapScroll) : null;
			const gridStyles = heatmapGrid ? getComputedStyle(heatmapGrid) : null;
			const fontSize = parseFloat(gridStyles?.fontSize) || 16;
			const minimumCellSize = fontSize * 0.56;
			const gap = parseFloat(gridStyles?.columnGap) || fontSize * 0.16;
			const availableWidth = Math.max(
				0,
				width - (parseFloat(scrollStyles?.paddingLeft) || 0) - (parseFloat(scrollStyles?.paddingRight) || 0),
			);
			const weeksByMonth = [26, 30, 35, 39, 44, 48, 53];
			return weeksByMonth.reduce(
				(weeks, candidate) => availableWidth >= candidate * minimumCellSize + gap * (candidate - 1) ? candidate : weeks,
				26,
			);
		};
		const setText = (element, value) => {
			if (element) element.textContent = value;
		};
		const getPushDayStreak = (timestamps) => {
			const dayKeys = [...getActionAdjustedDailyCounts(timestamps).entries()]
				.filter(([, count]) => count > 0)
				.map(([key]) => key)
				.sort();
			if (!dayKeys.length) return 0;
			const activeDays = new Set(dayKeys);
			const cursor = new Date(`${dayKeys[dayKeys.length - 1]}T12:00:00Z`);
			let days = 0;
			while (activeDays.has(dateKey(cursor))) {
				days += 1;
				cursor.setUTCDate(cursor.getUTCDate() - 1);
			}
			return days;
		};
		const animatePushHeatmap = () => {
			if (!heatmapGrid) return;
			if (pushAnimationFrame) cancelAnimationFrame(pushAnimationFrame);
			const cells = [...heatmapGrid.querySelectorAll(".analytics-deployment__cell")];
			const activeCells = cells
				.filter((cell) => cell.dataset.pushActive === "true")
				.sort((a, b) => Number(a.dataset.pushRhythmOrder || 0) - Number(b.dataset.pushRhythmOrder || 0));
			const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
			const animationClock = getAnimationClock();
			const startedAt = animationClock.start();
			const generationEnd = 0.38;
			const rhythmEnd = 0.76;
			let snakeStarted = false;
			const setCellReveal = (cell, reveal) => {
				const easedReveal = reveal <= 0 ? 0 : 0.5 - Math.cos(reveal * Math.PI) / 2;
				cell.style.setProperty("--push-cell-reveal", easedReveal.toFixed(3));
				cell.style.setProperty("--push-cell-scale", (0.72 + easedReveal * 0.28).toFixed(3));
			};
			const finish = () => {
				cells.forEach((cell) => {
					setCellReveal(cell, 1);
					cell.dataset.pushRhythmState = cell.dataset.pushActive === "true" ? "lit" : "idle";
					cell.classList.remove("is-push-rhythm-active");
					cell.style.removeProperty("--push-rhythm-pulse");
				});
				heatmapGrid.dataset.pushAnimationPhase = "complete";
				snake.setRevealProgress(1);
				snake.start();
				pushAnimationFrame = 0;
			};

			heatmapGrid.dataset.pushAnimationPhase = reducedMotion ? "complete" : "generating";
			cells.forEach((cell) => {
				cell.dataset.pushRhythmState = cell.dataset.pushActive === "true" ? "pending" : "idle";
				cell.style.setProperty("--push-cell-base-opacity", cell.dataset.level === "future" ? "0.22" : "1");
				cell.style.removeProperty("--push-rhythm-pulse");
				cell.classList.remove("is-push-rhythm-active");
				setCellReveal(cell, reducedMotion ? 1 : 0);
			});
			snake.setRevealProgress(reducedMotion ? 1 : 0);
			if (reducedMotion) {
				finish();
				return;
			}

			const tick = (timestamp) => {
				const progress = Math.min(1, Math.max(0, (timestamp - startedAt) / animationClock.duration));
				const generationProgress = easeCountProgress(Math.min(1, progress / generationEnd));
				cells.forEach((cell, index) => {
					const reveal = Math.max(0, Math.min(1, generationProgress * (cells.length + 1) - index));
					setCellReveal(cell, reveal);
				});

				const rhythmProgress = easeCountProgress(Math.max(0, Math.min(1, (progress - generationEnd) / (rhythmEnd - generationEnd))));
				const rhythmIndex = activeCells.length && progress >= generationEnd
					? Math.min(activeCells.length - 1, Math.floor(rhythmProgress * activeCells.length))
					: -1;
				activeCells.forEach((cell, index) => {
					const isCurrent = index === rhythmIndex && progress < rhythmEnd;
					cell.dataset.pushRhythmState = index <= rhythmIndex ? "lit" : "pending";
					cell.classList.toggle("is-push-rhythm-active", isCurrent);
					if (isCurrent) {
						const cellStart = rhythmIndex / activeCells.length;
						const localProgress = Math.max(0, Math.min(1, (rhythmProgress - cellStart) * activeCells.length));
						const pulse = localProgress <= 0.5 ? localProgress * 2 : 2 - localProgress * 2;
						cell.style.setProperty("--push-rhythm-pulse", pulse.toFixed(3));
					} else {
						cell.style.removeProperty("--push-rhythm-pulse");
					}
				});

				if (progress < generationEnd) heatmapGrid.dataset.pushAnimationPhase = "generating";
				else if (progress < rhythmEnd) heatmapGrid.dataset.pushAnimationPhase = "rhythm";
				else {
					heatmapGrid.dataset.pushAnimationPhase = "snake";
					if (!snakeStarted) {
						snakeStarted = true;
						snake.start();
					}
					snake.setRevealProgress(easeCountProgress(Math.max(0, Math.min(1, (progress - rhythmEnd) / (1 - rhythmEnd)))));
				}

				if (progress < 1) {
					pushAnimationFrame = requestAnimationFrame(tick);
					return;
				}
				finish();
			};
			pushAnimationFrame = requestAnimationFrame(tick);
		};
		const renderCurrentHeatmap = () => {
			renderedHeatmapWeeks = getHeatmapWeeks();
			renderedHeatmapWidth = Math.round(heatmapScroll?.getBoundingClientRect().width || panel.getBoundingClientRect().width || window.innerWidth);
			renderPushHeatmap(panel, pushTimestamps, "推送", selectedMode, renderedHeatmapWeeks);
			snake.refresh({ deferStart: true });
			animatePushHeatmap();
			if (heatmapDetail) heatmapDetail.textContent = defaultHeatmapDetail;
		};
		const resetHeatmapDetail = () => {
			if (heatmapDetail) heatmapDetail.textContent = defaultHeatmapDetail;
		};
		const handleHeatmapFocusout = (event) => {
			if (!heatmapGrid?.contains(event.relatedTarget)) resetHeatmapDetail();
		};
		const handleAnimationReplay = () => renderCurrentHeatmap();
		window.addEventListener("rainzt-analytics-animation-replay", handleAnimationReplay);
		heatmapGrid?.addEventListener("pointerleave", resetHeatmapDetail);
		heatmapGrid?.addEventListener("focusout", handleHeatmapFocusout);
		const heatmapResizeObserver = typeof ResizeObserver === "function" && heatmapScroll
			? new ResizeObserver(() => {
				const width = Math.round(heatmapScroll.getBoundingClientRect().width);
				if (getHeatmapWeeks() !== renderedHeatmapWeeks || width !== renderedHeatmapWidth) renderCurrentHeatmap();
			})
			: null;
		heatmapResizeObserver?.observe(heatmapScroll);
		const selectMode = (mode) => {
			selectedMode = mode;
			modeButtons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.pushHeatmapMode === selectedMode)));
			renderCurrentHeatmap();
		};
		const selectSnakeSpeed = (value) => {
			snakeSpeedButtons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.pushSnakeSpeed === value)));
			snake.setSpeedMultiplier(value);
		};
		const selectFoodGrowth = (value) => {
			snakeFoodCapacityButtons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.pushSnakeFoodCapacity === value)));
			snake.setFoodGrowthMultiplier(value);
		};
		selectSnakeSpeed(selectedSnakeSpeed);
		selectFoodGrowth(selectedFoodGrowth);
		const modeHandlers = modeButtons.map((button) => {
			const handler = () => selectMode(button.dataset.pushHeatmapMode || "daily");
			button.addEventListener("click", handler);
			return [button, handler];
		});
		const snakeSpeedHandlers = snakeSpeedButtons.map((button) => {
			const handler = () => selectSnakeSpeed(button.dataset.pushSnakeSpeed || "1");
			button.addEventListener("click", handler);
			return [button, handler];
		});
		const snakeFoodCapacityHandlers = snakeFoodCapacityButtons.map((button) => {
			const handler = () => selectFoodGrowth(button.dataset.pushSnakeFoodCapacity || "1");
			button.addEventListener("click", handler);
			return [button, handler];
		});

		const controller = new AbortController();
		const load = async () => {
			try {
				const pushesPayload = await fetchJson(`/api/github-pushes.json?t=${Date.now()}`, {
					headers: { Accept: "application/json" },
					signal: controller.signal,
				}, 5000);
				if (controller.signal.aborted) return;

				pushTimestamps = (Array.isArray(pushesPayload?.commits) ? pushesPayload.commits : [])
					.map((value) => new Date(value).getTime())
					.filter((value) => Number.isFinite(value))
					.sort((a, b) => b - a);
				renderCurrentHeatmap();
				if (!pushTimestamps.length) {
					setText(status, "待记录");
					setText(latest, "—");
					setText(latestBadge, "—");
					setText(interval, "—");
					setText(average, "—");
					setText(streak, "—");
					setText(streakNote, "等待第一次推送");
					setText(count, "—");
					setText(note, "等待 GitHub main 分支的下一次推送");
					return;
				}

				setText(status, "已记录");
				setText(latest, dateTimeFormatter.format(new Date(pushTimestamps[0])));
				const latestAgeSeconds = Math.max(0, (Date.now() - pushTimestamps[0]) / 1000);
				setText(latestBadge, latestAgeSeconds < 60 ? "刚刚" : `${formatDeploymentDuration(latestAgeSeconds)}前`);
				const streakDays = getPushDayStreak(pushTimestamps);
				setText(streak, streakDays ? `${streakDays} 天` : "—");
				setText(streakNote, streakDays > 1 ? "保持连续更新" : "从今天开始");
				setText(count, `最近 ${getActionAdjustedTotal(pushTimestamps)} 次`);
				if (pushTimestamps.length < 2) {
					setText(interval, "首次推送");
					setText(average, "等待下一次");
					setText(note, "按 GitHub main 分支推送时间统计 · 已扣除每日 2 次固定 Actions");
					return;
				}

				const intervals = pushTimestamps.slice(0, -1).map((value, index) => value - pushTimestamps[index + 1]);
				const latestInterval = intervals[0] / 1000;
				const averageInterval = intervals.reduce((sum, value) => sum + value, 0) / intervals.length / 1000;
				setText(interval, formatDeploymentDuration(latestInterval));
				setText(average, formatDeploymentDuration(averageInterval));
				setText(note, "按 GitHub main 分支推送时间统计 · 已扣除每日 2 次固定 Actions");
			} catch (error) {
				if (error?.name === "AbortError") return;
				setText(status, "暂不可用");
				setText(latest, "—");
				setText(latestBadge, "—");
				setText(interval, "—");
				setText(average, "—");
				setText(streak, "—");
				setText(streakNote, "等待接口恢复");
				setText(count, "—");
				setText(note, "GitHub 推送记录接口暂时没有响应");
				pushTimestamps = [];
				renderCurrentHeatmap();
			}
		};

		load();
		return () => {
			controller.abort();
			if (pushAnimationFrame) cancelAnimationFrame(pushAnimationFrame);
			heatmapResizeObserver?.disconnect();
			snake.destroy();
			window.removeEventListener("rainzt-analytics-animation-replay", handleAnimationReplay);
			heatmapGrid?.removeEventListener("pointerleave", resetHeatmapDetail);
			heatmapGrid?.removeEventListener("focusout", handleHeatmapFocusout);
			modeHandlers.forEach(([button, handler]) => button.removeEventListener("click", handler));
			snakeSpeedHandlers.forEach(([button, handler]) => button.removeEventListener("click", handler));
			snakeFoodCapacityHandlers.forEach(([button, handler]) => button.removeEventListener("click", handler));
		};
	};

	const setupVisitorActivity = (root, apiBase, shareId) => {
		const card = root.querySelector("[data-visitor-activity]");
		const grid = card?.querySelector("[data-activity-grid]");
		if (!card || !grid) return () => {};

		const cells = [...grid.querySelectorAll("[data-activity-cell]")];
		const note = card.querySelector("[data-activity-note]");
		const statElements = {
			time: card.querySelector('[data-activity-stat="time"]'),
			day: card.querySelector('[data-activity-stat="day"]'),
			night: card.querySelector('[data-activity-stat="night"]'),
		};
		const weekdayLabels = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
		const weekdayIndex = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
		const activityPartsFormatter = new Intl.DateTimeFormat("en-US", {
			timeZone,
			weekday: "short",
			hour: "2-digit",
			hourCycle: "h23",
		});
		const controller = new AbortController();
		let activeValues = [];
		let activityAnimationFrame;
		const setText = (element, value) => {
			if (element) element.textContent = value;
		};
		const animateActivity = () => {
			if (activityAnimationFrame) cancelAnimationFrame(activityAnimationFrame);
			const activeCells = cells.filter((cell) => Number(cell.dataset.activityTargetLevel) > 0);
			if (!activeCells.length) return;
			const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
			if (reducedMotion) {
				activeCells.forEach((cell) => { cell.dataset.level = cell.dataset.activityTargetLevel; });
				return;
			}
			activeCells.forEach((cell) => { cell.dataset.level = "0"; });
			const animationClock = getAnimationClock();
			const clockStart = animationClock.start();
			const startedAt = performance.now() - clockStart >= animationClock.duration ? performance.now() : clockStart;
			const tick = (timestamp) => {
				const progress = Math.min(1, Math.max(0, (timestamp - startedAt) / animationClock.duration));
				activeCells.forEach((cell) => {
					if (cell.dataset.level !== "0") return;
					const hour = Number(cell.dataset.hour);
					const weekday = Number(cell.dataset.weekday);
					if (progress >= 0.08 + 0.74 * (hour / 23) + 0.1 * (weekday / 6)) {
						cell.dataset.level = cell.dataset.activityTargetLevel;
					}
				});
				if (progress < 1) activityAnimationFrame = requestAnimationFrame(tick);
			};
			activityAnimationFrame = requestAnimationFrame(tick);
		};

		const getActivityParts = (value) => {
			const date = new Date(value);
			if (Number.isNaN(date.getTime())) return null;
			const parts = Object.fromEntries(activityPartsFormatter.formatToParts(date).map((part) => [part.type, part.value]));
			const weekday = weekdayIndex[parts.weekday];
			const hour = Number(parts.hour);
			return Number.isInteger(weekday) && Number.isInteger(hour) ? { weekday, hour } : null;
		};

		const renderActivity = (rows, statusText) => {
			const matrix = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
			for (const row of rows) {
				const parsed = getActivityParts(row?.x ?? row?.t);
				const value = Math.max(0, Number(row?.y) || 0);
				if (!parsed || value <= 0) continue;
				matrix[parsed.weekday][parsed.hour] += value;
			}

			activeValues = matrix.flat();
			const maxValue = Math.max(0, ...activeValues);
			const totalValue = activeValues.reduce((sum, value) => sum + value, 0);
			const maxCellIndex = activeValues.indexOf(maxValue);
			const maxHour = maxCellIndex >= 0 ? maxCellIndex % 24 : -1;
			const dayTotals = matrix.map((day) => day.reduce((sum, value) => sum + value, 0));
			const peakDay = dayTotals.indexOf(Math.max(0, ...dayTotals));
			const nightValue = matrix.flatMap((day) => day.filter((_, hour) => hour >= 22 || hour <= 5)).reduce((sum, value) => sum + value, 0);
			cells.forEach((cell) => {
				const weekday = Number(cell.dataset.weekday);
				const hour = Number(cell.dataset.hour);
				const value = matrix[weekday]?.[hour] || 0;
				const ratio = maxValue ? value / maxValue : 0;
				const level = value > 0 ? Math.max(1, Math.ceil(ratio * 5)) : 0;
				cell.dataset.activityTargetLevel = String(level);
				cell.dataset.level = String(level);
				cell.dataset.activityValue = String(value);
				cell.setAttribute("aria-label", `${weekdayLabels[weekday]} ${String(hour).padStart(2, "0")}:00 · ${formatNumber(value)} 次访问`);
				cell.title = cell.getAttribute("aria-label");
			});

			setText(statElements.time, maxHour >= 0 && maxValue > 0 ? `${String(maxHour).padStart(2, "0")}:00` : "—");
			setText(statElements.day, peakDay >= 0 && dayTotals[peakDay] > 0 ? weekdayLabels[peakDay] : "—");
			setText(statElements.night, totalValue > 0 ? `${Math.round((nightValue / totalValue) * 100)}%` : "—");
			if (note) note.textContent = statusText;
			animateActivity();
		};

		const resetDetail = () => {
			if (note) note.textContent = "按北京时间聚合近 30 天访问记录 · 鼠标移入查看具体时段";
		};
		cells.forEach((cell) => {
			const showDetail = () => {
				const value = Number(cell.dataset.activityValue) || 0;
				const weekday = Number(cell.dataset.weekday);
				const hour = Number(cell.dataset.hour);
				if (note) note.textContent = `${weekdayLabels[weekday]} ${String(hour).padStart(2, "0")}:00 · ${formatNumber(value)} 次访问`;
			};
			cell.addEventListener("pointerenter", showDetail);
			cell.addEventListener("focus", showDetail);
			cell.addEventListener("pointerleave", resetDetail);
			cell.addEventListener("blur", resetDetail);
		});

		const load = async () => {
			if (!apiBase || !shareId) {
				renderActivity([], "尚未配置公开分享数据");
				return;
			}
			try {
				const share = await fetchShare(apiBase, shareId, controller.signal);
				const endAt = Date.now();
				const startAt = endAt - 30 * 24 * 60 * 60 * 1000;
				const url = new URL(`${apiBase}/api/websites/${share.websiteId}/pageviews`);
				url.searchParams.set("startAt", String(startAt));
				url.searchParams.set("endAt", String(endAt));
				url.searchParams.set("unit", "hour");
				// Convert UTC hour buckets to Beijing time once when rendering.
				url.searchParams.set("timezone", "UTC");
				const payload = await fetchJson(url, {
					headers: {
						"x-umami-share-token": share.token,
						"x-umami-share-context": "1",
					},
					signal: controller.signal,
				}, 7000);
				const sessions = readRows(payload?.sessions);
				const pageviews = readRows(payload?.pageviews);
				renderActivity(sessions.length ? sessions : pageviews, sessions.length ? "按北京时间聚合近 30 天访客记录 · 鼠标移入查看具体时段" : "按北京时间聚合近 30 天访问记录 · 鼠标移入查看具体时段");
			} catch (error) {
				if (error?.name === "AbortError") return;
				renderActivity([], "小时级公开数据暂时不可用 · 可稍后刷新");
			}
		};

		const handleAnimationReplay = () => animateActivity();
		window.addEventListener("rainzt-analytics-animation-replay", handleAnimationReplay);
		load();
		return () => {
			controller.abort();
			if (activityAnimationFrame) cancelAnimationFrame(activityAnimationFrame);
			window.removeEventListener("rainzt-analytics-animation-replay", handleAnimationReplay);
			cells.forEach((cell) => {
				cell.replaceWith(cell.cloneNode(true));
			});
		};
	};

	const setup = () => {
		const root = document.querySelector("[data-umami-dashboard]");
		if (!root) {
			clearRuntime();
			return;
		}
		if (runtime.activeRoot === root) return;
		clearRuntime();
		runtime.activeRoot = root;

		const apiBase = String(root.dataset.apiBase || "").replace(/\/+$/, "");
		const shareId = root.dataset.shareId || "";
		const rangeButtons = [...root.querySelectorAll("[data-range]")];
		const refreshButton = root.querySelector("[data-analytics-refresh]");
		const cleanups = [];
		let range = 30;
		let controller;
		let refreshInFlight = false;
		let disposed = false;
		let chartCleanup;
		runtime.cleanup = () => {
			disposed = true;
			controller?.abort();
			chartCleanup?.();
			for (const cleanup of cleanups.splice(0)) cleanup();
			runtime.activeRoot = null;
		};

		const localHost = ["localhost", "127.0.0.1", "::1", "0.0.0.0"].includes(window.location.hostname.toLowerCase());
		const isLocal = localHost || window.location.protocol === "file:" || document.documentElement.dataset.analyticsMode === "local";
		cleanups.push(setupAnalyticsFooter(root));
		cleanups.push(setupPushRhythm(root));
		cleanups.push(setupDomesticRegion(root, apiBase, shareId));
		root.classList.toggle("is-local-preview", isLocal);
		if (root.dataset.ready !== "true" || !apiBase || !shareId) {
			setStatus(root, "offline", "未配置");
			root.querySelector("[data-analytics-last-update]").textContent = "尚未配置公开分享数据";
			renderTrafficSources(root, [], range);
			cleanups.push(setupVisitorActivity(root, apiBase, shareId));
			cleanups.push(setupRecentComments(root));
			return;
		}
		cleanups.push(setupVisitorActivity(root, apiBase, shareId));
		cleanups.push(setupRecentComments(root));

		const updateRangeButtons = () => rangeButtons.forEach((button) => button.setAttribute("aria-pressed", String(Number(button.dataset.range) === range)));
		const refresh = async (forceRefresh = false) => {
			if (refreshInFlight || disposed) return;
			refreshInFlight = true;
			chartCleanup?.(!forceRefresh);
			chartCleanup = undefined;
			controller?.abort();
			controller = new AbortController();
			const isCurrent = () => !disposed && !controller.signal.aborted && root.isConnected && runtime.activeRoot === root;
			root.classList.add("is-loading");
			setStatus(root, "loading", "读取中");
			if (refreshButton) refreshButton.disabled = true;
			const endAt = Date.now();
			const startAt = endAt - range * 24 * 60 * 60 * 1000;
			const cacheKey = getCacheKey(shareId, range);
			try {
				const cached = forceRefresh ? null : readCache(cacheKey);
				let requests;
				if (cached) {
					requests = {
						traffic: Promise.resolve(cached.pageviews),
						ranking: Promise.resolve(cached.paths),
					};
					if (cached.sources !== undefined) requests.sources = Promise.resolve(cached.sources);
				} else {
					const share = await fetchShare(apiBase, shareId, controller.signal);
					const headers = {
						"x-umami-share-token": share.token,
						"x-umami-share-context": "1",
					};
					const buildUrl = (path, params = {}) => {
						const url = new URL(`${apiBase}/api/websites/${share.websiteId}/${path}`);
						url.searchParams.set("startAt", String(startAt));
						url.searchParams.set("endAt", String(endAt));
						Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, String(value)));
						return url;
					};
					requests = {
						traffic: fetchJson(buildUrl("pageviews", { unit: "day", timezone: timeZone }), { headers, signal: controller.signal }),
						ranking: fetchJson(buildUrl("metrics", { type: "path", limit: 20 }), { headers, signal: controller.signal }),
						sources: fetchJson(buildUrl("metrics", { type: "channel", limit: 500 }), { headers, signal: controller.signal }),
					};
				}
				if (!requests.sources) {
					const share = await fetchShare(apiBase, shareId, controller.signal);
					const headers = {
						"x-umami-share-token": share.token,
						"x-umami-share-context": "1",
					};
					const url = new URL(`${apiBase}/api/websites/${share.websiteId}/metrics`);
					url.searchParams.set("startAt", String(startAt));
					url.searchParams.set("endAt", String(endAt));
					url.searchParams.set("type", "channel");
					url.searchParams.set("limit", "500");
					requests.sources = fetchJson(url, { headers, signal: controller.signal });
				}

				const sections = [
					{
						key: "traffic",
						request: requests.traffic,
						render: (payload) => {
							const pageviews = readRows(payload?.pageviews);
							const sessions = readRows(payload?.sessions);
							chartCleanup?.();
							chartCleanup = drawChart(root, pageviews, sessions, range);
						},
						fallback: () => showChartMessage(root, "趋势暂时不可用", "这块公开数据响应较慢，其他统计仍会继续显示。"),
					},
					{
						key: "ranking",
						request: requests.ranking,
						render: (payload) => renderRanking(root, readRows(payload)),
						fallback: () => showRankingMessage(root, "热门页面暂时不可用", "这块公开数据响应较慢，其他统计仍会继续显示。"),
					},
					{
						key: "sources",
						request: requests.sources,
						render: (payload) => renderTrafficSources(root, readRows(payload), range),
						fallback: () => renderTrafficSources(root, [], range, "流量来源暂不可用"),
					},
				];
				const successful = new Set();
				const failed = new Set();
				const updateProgress = () => {
					if (!isCurrent()) return;
					if (successful.size > 0 && failed.size === 0 && successful.size === sections.length) {
						setStatus(root, isLocal ? "local" : "online", isLocal ? "本地预览 · 已更新" : "在线");
						root.querySelector("[data-analytics-last-update]").textContent = `${isLocal ? "本地预览刚刚更新" : "刚刚更新"} · ${range} 天区间`;
					} else if (successful.size > 0) {
						setStatus(root, isLocal ? "local" : "online", isLocal ? "本地预览 · 部分更新" : "部分在线");
						root.querySelector("[data-analytics-last-update]").textContent = `已更新 ${successful.size}/${sections.length} 个模块`;
					}
				};
				const settleSection = async (section) => {
					try {
						return { status: "fulfilled", payload: await section.request };
					} catch (error) {
						return { status: "rejected", error };
					}
				};
				const applySectionResult = (section, result) => {
					if (!isCurrent()) return;
					if (result.status === "fulfilled") {
						section.render(result.payload);
						successful.add(section.key);
					} else {
						if (result.error?.name === "AbortError") return;
						failed.add(section.key);
						section.fallback();
					}
					updateProgress();
				};

				if (forceRefresh) {
					const results = await Promise.all(sections.map(settleSection));
					if (isCurrent() && results.some((result) => result.status === "fulfilled" || result.error?.name !== "AbortError")) {
						replayAnalyticsAnimations();
						results.forEach((result, index) => applySectionResult(sections[index], result));
					}
				} else {
					await Promise.all(sections.map(async (section) => {
						applySectionResult(section, await settleSection(section));
					}));
				}

				if (isCurrent() && !cached && successful.size === sections.length) {
					writeCache(cacheKey, {
						pageviews: await requests.traffic,
						paths: await requests.ranking,
						sources: await requests.sources,
					});
				}
				if (isCurrent() && successful.size === 0 && failed.size > 0) {
					setStatus(root, "offline", "暂不可用");
					root.querySelector("[data-analytics-last-update]").textContent = "公开接口暂时没有响应 · 可稍后重试";
					renderTrafficSources(root, [], range, "流量来源暂不可用");
				}
			} catch (error) {
				if (isCurrent() && error?.name !== "AbortError") {
					setStatus(root, "offline", "暂不可用");
					root.querySelector("[data-analytics-last-update]").textContent = "公开接口暂时没有响应 · 可稍后重试";
					showUnavailableSections(root, "公开数据接口响应较慢，请稍后刷新重试。");
					renderTrafficSources(root, [], range, "流量来源暂不可用");
				}
			} finally {
				refreshInFlight = false;
				root.classList.remove("is-loading");
				if (refreshButton) refreshButton.disabled = false;
			}
		};

		for (const button of rangeButtons) {
			const onClick = () => {
				range = Number(button.dataset.range) || 30;
				updateRangeButtons();
				refresh();
			};
			button.addEventListener("click", onClick);
			cleanups.push(() => button.removeEventListener("click", onClick));
		}
		if (refreshButton) {
			const onRefresh = () => refresh(true);
			refreshButton.addEventListener("click", onRefresh);
			cleanups.push(() => refreshButton.removeEventListener("click", onRefresh));
		}
		updateRangeButtons();
		refresh();
	};

	if (!runtime.bound) {
		bindPageLifecycle(setup, clearRuntime);
		runtime.bound = true;
	}
	window[runtimeKey] = runtime;
	setup();
})();
