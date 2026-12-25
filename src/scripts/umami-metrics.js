import { feedback, sampleTime } from "./service-feedback.js";
import { isCounts, isRows, readSample, saveSample } from "./analytics-data.js";

(() => {
	const config = document.querySelector('meta[name="site-umami-metrics"]');
	if (!config?.content) return;
	const { shareId, shareApiBase, historicalVisitors, historicalPageviews, localPreview } = JSON.parse(config.content);
	const namespace = "__rainztUmamiMetrics";
	const shareCacheKey = "rainzt:umami:share";
	const metricsCacheKey = "rainzt:umami:metrics";
	const statsCacheKey = "rainzt:umami:stats";
	const friendClickCacheKey = "rainzt:umami:friend-clicks:v2";
	const friendClickEventName = "friend-link-click";
	const legacyFriendClickEventName = "outbound-link-click";
	const friendClickPreviewStorageKey = "rainzt:umami:friend-click-preview";
	const shareCacheTtl = 24 * 60 * 60 * 1000;
	const metricsCacheTtl = 60 * 1000;
	const getJson = async (url, options = {}) => {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 8000);
		try {
			const response = await fetch(url, { ...options, signal: controller.signal, cache: "no-store" });
			if (!response.ok) throw new Error(`Statistics ${response.status}`);
			return await response.json();
		} finally { clearTimeout(timer); }
	};
	const pendingRequests = new Map();
	const requestOnce = (key, factory) => {
		const pending = pendingRequests.get(key);
		if (pending) return pending;

		const request = Promise.resolve()
			.then(factory)
			.finally(() => {
				if (pendingRequests.get(key) === request) pendingRequests.delete(key);
			});
		pendingRequests.set(key, request);
		return request;
	};
	const apiBase = String(shareApiBase || "").replace(/\/+$/, "");
	const historicalVisitorCount = Math.max(0, Math.floor(Number(historicalVisitors) || 0));
	const historicalPageviewCount = Math.max(0, Math.floor(Number(historicalPageviews) || 0));
	const localPreviewHosts = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);
	const numberAnimationFrames = new WeakMap();
	const animationClockKey = "__rainztAnalyticsAnimationClock";
	let summaryCounterObserver;
	const isLocalHost = localPreviewHosts.has(window.location.hostname.toLowerCase()) || window.location.protocol === "file:";
	const isLocalAnalytics = localPreview || isLocalHost;
	if (window[namespace]) {
		window[namespace]();
		return;
	}
	const getAnimationClock = () => {
		const root = document.querySelector("[data-umami-dashboard]");
		const current = window[animationClockKey];
		if (current?.root === root) return current;
		const clock = {
			root,
			duration: 4500,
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

	const markLocalPreview = () => {
		if (!isLocalAnalytics) return;
		// 本地只展示线上已有的数据；访问上报仍由 UmamiAnalytics 禁用。
		document.documentElement.dataset.analyticsMode = "local";
		document.querySelectorAll(".waline-pageview-count").forEach((element) => {
			element.parentElement?.setAttribute("hidden", "true");
		});
	};

	if (isLocalAnalytics) {
		markLocalPreview();
		const localPreviewObserver = new MutationObserver(() => {
			if (!document.querySelector(".waline-pageview-count")) return;
			markLocalPreview();
			localPreviewObserver.disconnect();
		});
		localPreviewObserver.observe(document.documentElement, { childList: true, subtree: true });
		if (document.readyState === "loading") {
			document.addEventListener("DOMContentLoaded", markLocalPreview, { once: true });
		}
		document.addEventListener("astro:page-load", markLocalPreview);
		document.addEventListener("swup:contentReplaced", markLocalPreview);
	}

	if (!shareId || !apiBase) return;

	function readCache(key, tag, ttl) {
		try {
			const raw = localStorage.getItem(key);
			if (!raw) return null;
			const cached = JSON.parse(raw);
			if (
				cached?.tag === tag &&
				typeof cached.timestamp === "number" &&
				Date.now() - cached.timestamp < ttl
			) {
				return cached.value;
			}
		} catch {
			// 本地缓存不可用时直接请求 Umami，不影响页面阅读。
		}
		return null;
	}

	function writeCache(key, tag, value) {
		try {
			localStorage.setItem(
				key,
				JSON.stringify({ tag, timestamp: Date.now(), value }),
			);
		} catch {
			// Safari 无痕等场景可能禁用本地缓存，无需额外提示。
		}
	}

	function normalizePath(value) {
		const path = String(value || "").split(/[?#]/, 1)[0].replace(/\/+$/, "");
		return (path || "/").toLowerCase();
	}

	function normalizeSiteUrl(value) {
		return String(value || "")
			.trim()
			.replace(/\/+$/, "")
			.toLowerCase();
	}

	const friendClickCountsBySite = new Map();
	const localFriendClickCountsBySite = new Map();
	let localFriendClickCountsLoaded = false;

	function getLocalFriendClickCounts() {
		if (localFriendClickCountsLoaded) return localFriendClickCountsBySite;
		localFriendClickCountsLoaded = true;
		if (!isLocalAnalytics) return localFriendClickCountsBySite;

		try {
			const cached = JSON.parse(sessionStorage.getItem(friendClickPreviewStorageKey) || "null");
			if (cached && typeof cached === "object") {
				Object.entries(cached).forEach(([site, value]) => {
					const normalizedSite = normalizeSiteUrl(site);
					const count = Math.max(0, Math.floor(Number(value) || 0));
					if (normalizedSite && count > 0) localFriendClickCountsBySite.set(normalizedSite, count);
				});
			}
		} catch {
			// 本地预览存储不可用时仍保留当前页面内的即时计数。
		}
		return localFriendClickCountsBySite;
	}

	function saveLocalFriendClickCounts() {
		try {
			const values = Object.fromEntries(localFriendClickCountsBySite);
			sessionStorage.setItem(friendClickPreviewStorageKey, JSON.stringify(values));
		} catch {
			// 本地预览存储不可用时不影响徽标即时更新。
		}
	}

	function formatNumber(value) {
		return new Intl.NumberFormat("zh-CN").format(Number(value) || 0);
	}

	function formatFriendCount(value) {
		const count = Math.max(0, Math.floor(Number(value) || 0));
		return count >= 10000 ? `${(count / 10000).toFixed(1)}w` : formatNumber(count);
	}

	function flushPendingSummaryCounts(summary) {
		summary.querySelectorAll("[data-analytics-pending-count]").forEach((element) => {
			const target = Number(element.dataset.analyticsPendingCount);
			delete element.dataset.analyticsPendingCount;
			if (Number.isFinite(target)) renderStatValue(element, target, true);
		});
	}

	function observeSummaryCounters(summary) {
		if (!summary) return;
		if ("IntersectionObserver" in window) {
			if (!summaryCounterObserver) {
				summaryCounterObserver = new IntersectionObserver((entries) => {
					entries.forEach((entry) => {
						if (entry.isIntersecting) flushPendingSummaryCounts(entry.target);
					});
				}, { threshold: 0.18 });
			}
			summaryCounterObserver.observe(summary);
			return;
		}
		const rect = summary.getBoundingClientRect();
		if (rect.bottom > 0 && rect.top < window.innerHeight) flushPendingSummaryCounts(summary);
	}

	function renderStatValue(element, value, force = false) {
		const target = Math.max(0, Math.round(Number(value) || 0));
		element.dataset.analyticsTarget = String(target);
		element.dataset.umamiLoaded = "true";
		const summary = element.closest(".analytics-summary");
		if (summary && !force) {
			const rect = summary.getBoundingClientRect();
			const isVisible = rect.bottom > 0 && rect.top < window.innerHeight;
			if (!isVisible) {
				element.dataset.analyticsPendingCount = String(target);
				element.dataset.analyticsCount = "0";
				element.textContent = formatNumber(0);
				observeSummaryCounters(summary);
				return;
			}
		}
		if (!summary) {
			element.textContent = formatNumber(target);
			return;
		}
		delete element.dataset.analyticsPendingCount;

		const previousFrame = numberAnimationFrames.get(element);
		if (previousFrame) cancelAnimationFrame(previousFrame);
		if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
			element.dataset.analyticsCount = String(target);
			element.textContent = formatNumber(target);
			return;
		}
		const storedValue = Number(element.dataset.analyticsCount);
		const start = Number.isFinite(storedValue) ? storedValue : 0;
		const animationClock = getAnimationClock();
		const duration = animationClock.duration;
		const startedAt = animationClock.start();
		const liveRegion = element.getAttribute("aria-live");
		if (liveRegion) element.removeAttribute("aria-live");
		const easeCountProgress = (progress) => progress < 0.18
			? 0.08 * Math.pow(progress / 0.18, 2)
			: progress < 0.9
				? 0.08 + 0.82 * ((progress - 0.18) / 0.72)
				: 0.9 + 0.1 * (1 - Math.pow(1 - ((progress - 0.9) / 0.1), 3));

		const tick = (timestamp) => {
			const progress = Math.min(1, (timestamp - startedAt) / duration);
			const current = Math.round(start + (target - start) * easeCountProgress(progress));
			element.dataset.analyticsCount = String(current);
			element.textContent = formatNumber(current);
			if (progress < 1) {
				const frame = requestAnimationFrame(tick);
				numberAnimationFrames.set(element, frame);
				return;
			}
			element.dataset.analyticsCount = String(target);
			element.textContent = formatNumber(target);
			if (liveRegion) element.setAttribute("aria-live", liveRegion);
			numberAnimationFrames.delete(element);
		};

		const frame = requestAnimationFrame(tick);
		numberAnimationFrames.set(element, frame);
	}

	async function getShare() {
		const cached = readCache(shareCacheKey, shareId, shareCacheTtl);
		if (cached) return cached;

		return requestOnce(`share:${shareId}`, async () => {
			const freshCached = readCache(shareCacheKey, shareId, shareCacheTtl);
			if (freshCached) return freshCached;

			const result = await getJson(`${apiBase}/api/share/${encodeURIComponent(shareId)}`);
			if (!result?.websiteId || !result?.token) throw new Error("invalid share response");
			writeCache(shareCacheKey, shareId, result);
			return result;
		});
	}

	function query(share, path, params) {
		const url = new URL(`${apiBase}/api/websites/${share.websiteId}/${path}`);
		url.search = new URLSearchParams(params);
		return getJson(url, { headers: {
			"x-umami-share-token": share.token, "x-umami-share-context": "1",
		} });
	}

	async function getClicks(share, endAt) {
		const values = (event, propertyName) => query(share, "event-data/values", {
			startAt: 0, endAt, event, propertyName, limit: 1000,
		});
		const [friendClicks, legacyOutboundClicks] = await Promise.all([
			values(friendClickEventName, "site"), values(legacyFriendClickEventName, "url"),
		]);
		return { friendClicks, legacyOutboundClicks };
	}

	function getBeijingDayStart(timestamp = Date.now()) {
		const beijingOffset = 8 * 60 * 60 * 1000;
		const date = new Date(timestamp + beijingOffset);
		date.setUTCHours(0, 0, 0, 0);
		return date.getTime() - beijingOffset;
	}

	function renderPageViews(metrics) {
		const rows = Array.isArray(metrics) ? metrics : metrics?.data || [];
		const viewsByPath = new Map();
		for (const row of rows) {
			const path = normalizePath(row?.x);
			viewsByPath.set(path, (viewsByPath.get(path) || 0) + (Number(row?.y) || 0));
		}

		document.querySelectorAll("[data-umami-pageviews]").forEach((element) => {
			const value = viewsByPath.get(normalizePath(element.getAttribute("data-umami-pageviews"))) || 0;
			element.dataset.umamiLoaded = "true";
			element.textContent = formatNumber(value);
		});
	}

	function renderSiteStats(stats, todayStats) {
		document.querySelectorAll('[data-umami-stat="todayVisitors"]').forEach((element) => {
			if (todayStats) renderStatValue(element, todayStats.visitors);
		});
		document.querySelectorAll('[data-umami-stat="todayPageviews"]').forEach((element) => {
			if (todayStats) renderStatValue(element, todayStats.pageviews);
		});
		document.querySelectorAll('[data-umami-stat="visitors"]').forEach((element) => {
			if (stats) renderStatValue(element, (Number(stats.visitors) || 0) + historicalVisitorCount);
		});
		document.querySelectorAll('[data-umami-stat="pageviews"]').forEach((element) => {
			if (stats) renderStatValue(element, (Number(stats.pageviews) || 0) + historicalPageviewCount);
		});
	}

	function renderFriendClickCounts(values) {
		const countsBySite = new Map();
		const addRows = (result) => {
			const rows = Array.isArray(result) ? result : result?.data || [];
			for (const row of rows) {
				const site = normalizeSiteUrl(row?.value);
				if (!site) continue;
				countsBySite.set(site, (countsBySite.get(site) || 0) + (Number(row?.total) || 0));
			}
		};

		addRows(values?.friendClicks);
		addRows(values?.legacyOutboundClicks);
		friendClickCountsBySite.clear();
		countsBySite.forEach((count, site) => friendClickCountsBySite.set(site, count));

		renderFriendClickBadges();
	}

	function renderFriendSitePageviews(stats) {
		if (!stats) return;
		const count = (Number(stats.pageviews) || 0) + historicalPageviewCount;
		document.querySelectorAll("[data-friend-site-pageviews]").forEach((element) => {
			element.dataset.umamiLoaded = "true";
			element.textContent = formatFriendCount(count);
			const badge = element.closest(".friend-click-count");
			const label = `本站总访问 ${formatNumber(count)} 次`;
			badge?.setAttribute("title", label);
			badge?.setAttribute("aria-label", label);
		});
	}

	function renderFriendClickBadges() {
		const localCounts = getLocalFriendClickCounts();
		document.querySelectorAll("[data-friend-clicks-for]").forEach((element) => {
			const site = normalizeSiteUrl(element.getAttribute("data-friend-clicks-for"));
			const count = (friendClickCountsBySite.get(site) || 0) + (localCounts.get(site) || 0);
			const valueElement = element.querySelector("[data-friend-clicks-value]");
			if (valueElement) {
				valueElement.dataset.umamiLoaded = "true";
				valueElement.textContent = formatFriendCount(count);
			}
			element.setAttribute("title", `从本站点击 ${formatNumber(count)} 次`);
			element.setAttribute("aria-label", `从本站点击 ${formatNumber(count)} 次`);
		});
	}

	const replaySummaryAnimations = () => {
		document.querySelectorAll(".analytics-summary [data-umami-stat]").forEach((element) => {
			const target = Number(element.dataset.analyticsTarget);
			if (!Number.isFinite(target)) return;
			element.dataset.analyticsCount = "0";
			element.textContent = formatNumber(0);
			renderStatValue(element, target);
		});
	};
	if (!window.__rainztAnalyticsReplayBound) {
		window.addEventListener("rainzt-analytics-animation-replay", replaySummaryAnimations);
		window.__rainztAnalyticsReplayBound = true;
	}

	function handleLocalFriendClick(event) {
		if (!isLocalAnalytics || !(event.target instanceof Element)) return;
		const link = event.target.closest('a[data-umami-event="friend-link-click"][data-umami-event-site]');
		if (!link) return;

		const site = normalizeSiteUrl(link.getAttribute("data-umami-event-site"));
		if (!site) return;
		const localCounts = getLocalFriendClickCounts();
		localCounts.set(site, (localCounts.get(site) || 0) + 1);
		saveLocalFriendClickCounts();
		renderFriendClickBadges();
	}

	let revision = 0;
	let retrying = false;
	let lastReadFailed = false;
	async function refresh(force = false) {
		if (document.hidden) return;
		const current = ++revision;
		const endAt = Date.now();
		const dayStart = getBeijingDayStart(endAt);
		const counters = [
			{
				key: `${statsCacheKey}:all`, label: "累计",
				selector: '[data-umami-stat="visitors"], [data-umami-stat="pageviews"], [data-friend-site-pageviews]',
				validate: isCounts, load: (share) => query(share, "stats", { startAt: 0, endAt }),
				render: (data) => { renderSiteStats(data, null); renderFriendSitePageviews(data); },
			},
			{
				key: `${statsCacheKey}:today:${dayStart}`, label: "今日",
				selector: '[data-umami-stat="todayVisitors"], [data-umami-stat="todayPageviews"]',
				validate: isCounts, load: (share) => query(share, "stats", { startAt: dayStart, endAt }),
				render: (data) => renderSiteStats(null, data),
			},
			{
				key: metricsCacheKey, label: "阅读量", selector: "[data-umami-pageviews]",
				validate: isRows, load: (share) => query(share, "metrics", { startAt: 0, endAt, type: "path", limit: 1000 }),
				render: renderPageViews,
			},
			{
				key: friendClickCacheKey, label: "友链点击", selector: "[data-friend-clicks-value]",
				validate: (data) => [data?.friendClicks, data?.legacyOutboundClicks].every((group) => Array.isArray(group) || Array.isArray(group?.data)),
				load: (share) => getClicks(share, endAt), render: renderFriendClickCounts,
			},
		].filter((item) => document.querySelector(item.selector));
		if (!counters.length) return;
		const areas = new Map();
		const oldShare = readCache(shareCacheKey, shareId, Infinity);
		for (const item of counters) {
			item.elements = [...document.querySelectorAll(item.selector)];
			item.sample = oldShare && readSample(item.key, item.validate, oldShare.websiteId);
			if (item.sample) item.render(item.sample.value);
			for (const element of item.elements) {
				const area = element.closest(".profile-stats, .site-footer__traffic, .pure-footer__stats, .analytics-summary, [data-visitor-activity], .friends-grid") || element.parentElement;
				if (!areas.has(area)) areas.set(area, new Set());
				areas.get(area).add(item);
			}
		}
		const updateNotes = () => {
			for (const [area, items] of areas) {
				const issues = [...items].filter((item) => item.failed || (item.pending && item.sample && endAt - item.sample.timestamp >= metricsCacheTtl));
				if (!issues.length && !area.querySelector('[data-feedback="counters"]')) continue;
				const notice = feedback(area, "counters", "重试统计", retry);
				const message = issues.map(({ label, sample }) => sample ? `${label}上次更新 ${sampleTime(sample.timestamp)}` : `${label}读取失败`).join(" · ");
				const stale = issues.some((item) => item.sample);
				const failed = issues.some((item) => item.failed);
				notice(failed ? (stale ? "stale" : "error") : issues.length ? "loading" : "", failed && stale ? `更新失败 · ${message}` : message);
			}
		};
		for (const item of counters) item.pending = true;
		if (!force) updateNotes();
		let shareRequest;
		await Promise.all(counters.map(async (item) => {
			try {
				if (!force && item.sample && endAt - item.sample.timestamp < metricsCacheTtl) return;
				shareRequest ??= getShare();
				const share = await shareRequest;
				if (current !== revision) return;
				if (oldShare?.websiteId !== share.websiteId) item.sample = null;
				const sample = await requestOnce(`${item.key}:${share.websiteId}`, async () => {
					const value = await item.load(share);
					if (!item.validate(value)) throw new Error("Invalid counts");
					return saveSample(item.key, value, share.websiteId);
				});
				if (current !== revision) return;
				item.sample = sample;
				item.render(sample.value);
			} catch {
				if (current !== revision) return;
				item.failed = true;
				if (!item.sample) {
					for (const element of item.elements) {
						cancelAnimationFrame(numberAnimationFrames.get(element));
						delete element.dataset.analyticsTarget;
						delete element.dataset.analyticsPendingCount;
						element.textContent = "—";
					}
				}
			} finally { item.pending = false; }
		}));
		if (current !== revision) return;
		lastReadFailed = counters.some((item) => item.failed);
		updateNotes();
	}

	async function retry() {
		if (retrying) return;
		retrying = true;
		clearTimeout(delayedRefreshTimer);
		for (const button of document.querySelectorAll('[data-feedback="counters"] button')) {
			button.disabled = true;
			button.textContent = "读取中…";
		}
		try { await refresh(true); } finally { retrying = false; }
	}

	if (isLocalAnalytics) {
		document.addEventListener("click", handleLocalFriendClick, true);
	}

	let scheduled = false;
	let delayedRefreshTimer;
	const scheduleRefresh = () => {
		if (scheduled) return;
		scheduled = true;
		requestAnimationFrame(() => {
			scheduled = false;
			refresh();
		});
		if (delayedRefreshTimer) window.clearTimeout(delayedRefreshTimer);
		delayedRefreshTimer = window.setTimeout(() => {
			if (!lastReadFailed && !retrying && !pendingRequests.size) void refresh(true);
		}, 4000);
	};

	document.addEventListener("visibilitychange", () => {
		if (document.hidden) clearTimeout(delayedRefreshTimer);
		else scheduleRefresh();
	});
	window[namespace] = scheduleRefresh;
	document.addEventListener("astro:page-load", scheduleRefresh);
	document.addEventListener("swup:contentReplaced", scheduleRefresh);
	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", scheduleRefresh, { once: true });
	} else {
		scheduleRefresh();
	}
})();
