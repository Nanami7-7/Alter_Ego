import { bindPageLifecycle } from "./page-lifecycle.js";
	(() => {
		const runtimeKey = "__rainztAnalyticsSnapshotRuntime";
		const runtime = window[runtimeKey] || { inFlight: false, initialized: false };
		window[runtimeKey] = runtime;
		const dayMs = 24 * 60 * 60 * 1000;
		const rangeDays = 30;

		const localHosts = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);
		const formatNumber = (value) => new Intl.NumberFormat("zh-CN").format(Math.max(0, Math.round(Number(value) || 0)));
		const visualDuration = 4500;
		const snapshotAnimationFrames = new WeakMap();
		const snapshotAnimationPending = new WeakMap();
		const snapshotOverlayTimers = new WeakMap();
		const animationClockKey = "__rainztAnalyticsAnimationClock";
		let snapshotVisibilityObserver;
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
		const getRoots = () => [...document.querySelectorAll("[data-analytics-snapshot]")];
		const getPeriodRoots = () => [...document.querySelectorAll("[data-analytics-period]")];
		const readRows = (value) => (Array.isArray(value) ? value : value?.data || []);
		const isLocalPreview = () => localHosts.has(window.location.hostname.toLowerCase()) || window.location.protocol === "file:";

		const setText = (root, selector, value) => {
			root.querySelectorAll(selector).forEach((element) => {
				element.textContent = value;
			});
		};

		const fetchJson = async (url, options = {}, timeoutMs = 7000) => {
			const controller = new AbortController();
			const sourceSignal = options.signal;
			const abort = () => controller.abort();
			if (sourceSignal?.aborted) abort();
			else sourceSignal?.addEventListener("abort", abort, { once: true });
			const timer = window.setTimeout(() => controller.abort(), timeoutMs);
			try {
				const response = await fetch(url, { cache: "no-store", ...options, signal: controller.signal });
				if (!response.ok) throw new Error(`umami ${response.status}`);
				return await response.json();
			} finally {
				window.clearTimeout(timer);
				sourceSignal?.removeEventListener("abort", abort);
			}
		};

		const readCache = (key, ttl) => {
			try {
				const cached = JSON.parse(localStorage.getItem(key) || "null");
				return cached?.timestamp && Date.now() - cached.timestamp < ttl ? cached.value : null;
			} catch {
				return null;
			}
		};

		const writeCache = (key, value) => {
			try {
				localStorage.setItem(key, JSON.stringify({ timestamp: Date.now(), value }));
			} catch {
				// 无痕模式或禁用本地存储时，继续使用本次请求的数据。
			}
		};

		const fetchShare = async (apiBase, shareId, signal) => {
			signal.throwIfAborted();
			const cached = readCache(`rainzt:umami:share:${shareId}`, dayMs);
			if (cached?.websiteId && cached?.token) return cached;
			let lastError;
			for (const path of [`/api/share/${encodeURIComponent(shareId)}`, `/api/share/id/${encodeURIComponent(shareId)}`]) {
				try {
					const share = await fetchJson(`${apiBase}${path}`, { signal });
					if (share?.websiteId && share?.token) {
						writeCache(`rainzt:umami:share:${shareId}`, share);
						return share;
					}
				} catch (error) {
					if (signal.aborted) throw error;
					lastError = error;
				}
			}
			throw lastError || new Error("public share unavailable");
		};

		const showStatus = (root, state, text) => {
			const status = root.querySelector("[data-snapshot-status]");
			if (status) status.dataset.state = state;
			setText(root, "[data-snapshot-status-text]", text);
		};

		const showMessage = (root, message) => {
			root.querySelectorAll("[data-snapshot-breakdown]").forEach((container) => {
				const donut = container.querySelector("[data-snapshot-donut]");
				const svg = container.querySelector("[data-snapshot-donut-svg]");
				const legend = container.querySelector("[data-snapshot-legend]");
				svg?.replaceChildren();
				donut?.classList.add("is-empty");
				if (!legend) return;
				const text = document.createElement("p");
				text.className = "analytics-snapshot__message";
				text.textContent = message;
				legend.replaceChildren(text);
			});
		};

		const isVisible = (element) => {
			const rect = element.getBoundingClientRect();
			return rect.bottom > 0 && rect.top < window.innerHeight;
		};

		const applySnapshotAnimationFrame = (root, values, progress) => {
			const eased = easeCountProgress(progress);
			setText(root, '[data-snapshot-stat="pageviews"]', formatNumber(values.pageviews * eased));
			setText(root, '[data-snapshot-stat="visitors"]', formatNumber(values.visitors * eased));
			setText(root, '[data-snapshot-stat="activeDays"]', `${Math.round(values.activeDays * eased)}/${rangeDays}`);
			setText(root, '[data-snapshot-stat="peak"]', formatNumber(values.peak * eased));
			root.querySelectorAll("[data-snapshot-change-target]").forEach((element) => {
				const target = Number(element.dataset.snapshotChangeTarget) || 0;
				const sign = element.dataset.snapshotChangeSign || "↑";
				element.textContent = `${sign} ${Math.round(target * eased)}% 较上周期`;
			});
			root.querySelectorAll("[data-snapshot-legend-index]").forEach((item) => {
				const target = Number(item.dataset.snapshotTargetPercent) || 0;
				const value = item.querySelector("strong");
				if (value) value.textContent = `${Math.round(target * eased)}%`;
			});
			root.querySelectorAll("[data-snapshot-donut-svg]").forEach((svg) => {
				svg.style.setProperty("--snapshot-donut-progress", `${(eased * 360).toFixed(2)}deg`);
			});
		};

		const startSnapshotAnimation = (root, values) => {
			const previousFrame = snapshotAnimationFrames.get(root);
			if (previousFrame) cancelAnimationFrame(previousFrame);
			const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
			if (reducedMotion) {
				applySnapshotAnimationFrame(root, values, 1);
				return;
			}
			const animationClock = getAnimationClock();
			const startedAt = animationClock.start();
			const tick = (timestamp) => {
				const progress = Math.min(1, (timestamp - startedAt) / animationClock.duration);
				applySnapshotAnimationFrame(root, values, progress);
				if (progress < 1) {
					const frame = requestAnimationFrame(tick);
					snapshotAnimationFrames.set(root, frame);
					return;
				}
				applySnapshotAnimationFrame(root, values, 1);
				snapshotAnimationFrames.delete(root);
			};
			const frame = requestAnimationFrame(tick);
			snapshotAnimationFrames.set(root, frame);
		};

		const queueSnapshotAnimation = (root, values) => {
			snapshotAnimationPending.set(root, values);
			applySnapshotAnimationFrame(root, values, 0);
			if (isVisible(root)) {
				startSnapshotAnimation(root, values);
				return;
			}
			if (!("IntersectionObserver" in window)) return;
			if (!snapshotVisibilityObserver) {
				snapshotVisibilityObserver = new IntersectionObserver((entries) => {
					entries.forEach((entry) => {
						if (!entry.isIntersecting) return;
						const pending = snapshotAnimationPending.get(entry.target);
						if (pending) startSnapshotAnimation(entry.target, pending);
						snapshotVisibilityObserver.unobserve(entry.target);
					});
				}, { threshold: 0.18 });
			}
			snapshotVisibilityObserver.observe(root);
		};
		if (!runtime.replayBound) {
			window.addEventListener("rainzt-analytics-animation-replay", () => {
				[...getRoots(), ...getPeriodRoots()].forEach((root) => {
					const values = snapshotAnimationPending.get(root);
					if (values) queueSnapshotAnimation(root, values);
				});
			});
			runtime.replayBound = true;
		}

		const polarPoint = (radius, angle) => {
			const radians = ((angle - 90) * Math.PI) / 180;
			return [50 + radius * Math.cos(radians), 50 + radius * Math.sin(radians)];
		};

		const describeDonutSlice = (startAngle, endAngle) => {
			const outerStart = polarPoint(46, startAngle);
			const outerEnd = polarPoint(46, endAngle);
			const innerStart = polarPoint(25, startAngle);
			const innerEnd = polarPoint(25, endAngle);
			const largeArc = endAngle - startAngle > 180 ? 1 : 0;
			return [
				`M ${outerStart[0].toFixed(3)} ${outerStart[1].toFixed(3)}`,
				`A 46 46 0 ${largeArc} 1 ${outerEnd[0].toFixed(3)} ${outerEnd[1].toFixed(3)}`,
				`L ${innerEnd[0].toFixed(3)} ${innerEnd[1].toFixed(3)}`,
				`A 25 25 0 ${largeArc} 0 ${innerStart[0].toFixed(3)} ${innerStart[1].toFixed(3)}`,
				"Z",
			].join(" ");
		};

		const setBreakdownActive = (container, index) => {
			const svg = container.querySelector("[data-snapshot-donut-svg]");
			const overlay = svg?.querySelector("[data-snapshot-active-overlay]");
			const activeKey = index === null ? "" : String(index);
			const previousTimer = snapshotOverlayTimers.get(container);
			if (previousTimer) clearTimeout(previousTimer);
			container.dataset.snapshotActiveIndex = activeKey;
			const activeSegment = index === null
				? null
				: [...container.querySelectorAll("[data-snapshot-segment-index]")]
					.find((segment) => Number(segment.dataset.snapshotSegmentIndex) === index);
			container.querySelectorAll("[data-snapshot-segment-index]").forEach((segment) => {
				segment.dataset.active = "false";
			});
			container.querySelectorAll("[data-snapshot-legend-index]").forEach((item) => {
				item.dataset.active = activeKey && item.dataset.snapshotLegendIndex === activeKey ? "true" : "false";
			});
			if (!overlay || !activeSegment) {
				if (overlay) overlay.dataset.active = "false";
				return;
			}

			const activateOverlay = () => {
				if (container.dataset.snapshotActiveIndex !== activeKey) return;
				overlay.setAttribute("d", activeSegment.getAttribute("d") || "");
				overlay.style.fill = activeSegment.style.fill;
				container.dataset.snapshotRenderedIndex = activeKey;
				requestAnimationFrame(() => requestAnimationFrame(() => {
					if (container.dataset.snapshotActiveIndex === activeKey) overlay.dataset.active = "true";
				}));
			};

			// Fade the previous foreground slice out before changing its path. If the
			// path is changed while it is active, the new slice appears instantly.
			const previousRenderedKey = container.dataset.snapshotRenderedIndex || "";
			if (previousRenderedKey && previousRenderedKey !== activeKey) {
				overlay.dataset.active = "false";
				const timer = window.setTimeout(() => {
					snapshotOverlayTimers.delete(container);
					activateOverlay();
				}, 260);
				snapshotOverlayTimers.set(container, timer);
				return;
			}
			activateOverlay();
		};

const formatBreakdownLabel = (value) => {
  const label = String(value || "未知").trim() || "未知"
  if (label.toLowerCase() === "ios") return "iOS"
  return label.replace(/^[a-z]/u, (letter) => letter.toUpperCase())
}

const normalizeBreakdown = (rows) => {
  const normalized = rows
    .map((row) => ({ label: formatBreakdownLabel(row?.x), value: Number(row?.y) || 0 }))
				.filter((row) => row.value >= 0)
				.sort((a, b) => b.value - a.value)
			const positiveRows = normalized.filter((row) => row.value > 0);
			const topRows = positiveRows.slice(0, 4);
			const otherValue = positiveRows.slice(4).reduce((sum, row) => sum + row.value, 0);
			if (otherValue > 0) topRows.push({ label: "其他", value: otherValue });
			normalized.filter((row) => row.value === 0).slice(0, Math.max(0, 4 - topRows.length)).forEach((row) => topRows.push(row));
			const total = positiveRows.reduce((sum, row) => sum + row.value, 0) || 1;
			return topRows.map((row) => ({ ...row, ratio: row.value / total }));
		};

		const renderBreakdown = (root, kind, rows) => {
			const container = root.querySelector(`[data-snapshot-breakdown="${kind}"]`);
			if (!container) return;
			if (!container.dataset.snapshotInteractionBound) {
				container.dataset.snapshotInteractionBound = "true";
				container.addEventListener("pointerleave", () => setBreakdownActive(container, null));
				container.addEventListener("focusout", (event) => {
					if (!container.contains(event.relatedTarget)) setBreakdownActive(container, null);
				});
			}
			const donut = container.querySelector("[data-snapshot-donut]");
			const svg = container.querySelector("[data-snapshot-donut-svg]");
			const legend = container.querySelector("[data-snapshot-legend]");
			if (!donut || !svg || !legend) return;
			const normalized = normalizeBreakdown(rows);
			const palette = kind === "browser"
				? ["#b89cff", "#ffd78a", "#8ddde2", "#ffb08f", "#f6a8d0"]
				: ["#8ec5ff", "#9fe4c6", "#ffd18a", "#c7b0ff", "#ffb2c0"];
			let angle = 0;
			const fragment = document.createDocumentFragment();
			const segmentFragment = document.createDocumentFragment();
			normalized.forEach((row, index) => {
				const color = palette[index % palette.length];
				const start = angle;
				angle += row.ratio * 360 || (normalized.length === 1 ? 359.999 : 0);
				if (row.ratio > 0) {
					const segment = document.createElementNS("http://www.w3.org/2000/svg", "path");
					segment.classList.add("analytics-snapshot__donut-segment");
					segment.dataset.snapshotSegmentIndex = String(index);
					segment.style.fill = color;
					segment.setAttribute("d", describeDonutSlice(start, angle));
					segment.addEventListener("pointerenter", () => setBreakdownActive(container, index));
					segment.addEventListener("pointerleave", () => setBreakdownActive(container, null));
					segmentFragment.append(segment);
				}

				const item = document.createElement("button");
				item.type = "button";
				item.className = "analytics-snapshot__legend-item";
				item.dataset.snapshotLegendIndex = String(index);
				item.dataset.snapshotTargetPercent = String(Math.round(row.ratio * 100));
				item.setAttribute("aria-label", `${row.label} ${Math.round(row.ratio * 100)}%`);
				const dot = document.createElement("i");
				dot.style.backgroundColor = color;
				const label = document.createElement("span");
				label.textContent = row.label;
				label.title = row.label;
				const value = document.createElement("strong");
				value.textContent = "0%";
				item.append(dot, label, value);
				item.addEventListener("pointerenter", () => setBreakdownActive(container, index));
				item.addEventListener("pointerleave", () => setBreakdownActive(container, null));
				item.addEventListener("focus", () => setBreakdownActive(container, index));
				item.addEventListener("blur", () => setBreakdownActive(container, null));
				fragment.append(item);
			});

			donut.classList.toggle("is-empty", normalized.length === 0 || !normalized.some((row) => row.ratio > 0));
			svg.style.setProperty("--snapshot-donut-progress", "0deg");
			const previousOverlayTimer = snapshotOverlayTimers.get(container);
			if (previousOverlayTimer) clearTimeout(previousOverlayTimer);
			snapshotOverlayTimers.delete(container);
			delete container.dataset.snapshotActiveIndex;
			delete container.dataset.snapshotRenderedIndex;
			svg.replaceChildren(segmentFragment);
			const activeOverlay = document.createElementNS("http://www.w3.org/2000/svg", "path");
			activeOverlay.classList.add("analytics-snapshot__donut-segment", "analytics-snapshot__donut-active-overlay");
			activeOverlay.dataset.snapshotActiveOverlay = "true";
			activeOverlay.dataset.active = "false";
			activeOverlay.setAttribute("aria-hidden", "true");
			activeOverlay.style.pointerEvents = "none";
			svg.append(activeOverlay);
			legend.replaceChildren(fragment);
		};

		const renderChange = (root, name, current, previous) => {
			const element = root.querySelector(`[data-snapshot-change="${name}"]`);
			if (!element) return;
			delete element.dataset.snapshotChangeTarget;
			delete element.dataset.snapshotChangeSign;
			if (previous <= 0) {
				element.textContent = current > 0 ? "本周期新增" : "暂无数据";
				return;
			}
			const change = Math.round(((current - previous) / previous) * 100);
			element.dataset.snapshotChangeTarget = String(Math.abs(change));
			element.dataset.snapshotChangeSign = change >= 0 ? "↑" : "↓";
			element.textContent = `${change >= 0 ? "↑" : "↓"} 0% 较上周期`;
			element.dataset.direction = change >= 0 ? "up" : "down";
		};

		const renderSnapshot = (root, payload) => {
			const { currentStats, previousStats, pageviews, devices, browsers } = payload;
			const currentPageviews = Math.max(0, Number(currentStats?.pageviews) || 0);
			const currentVisitors = Math.max(0, Number(currentStats?.visitors) || 0);
			const dailyRows = readRows(pageviews?.pageviews).map((row) => Number(row?.y) || 0);
			const activeDays = dailyRows.filter((value) => value > 0).length;
			const peak = Math.max(0, ...dailyRows);

			renderChange(root, "pageviews", currentPageviews, Number(previousStats?.pageviews) || 0);
			renderChange(root, "visitors", currentVisitors, Number(previousStats?.visitors) || 0);
			renderBreakdown(root, "device", readRows(devices));
			renderBreakdown(root, "browser", readRows(browsers));
			queueSnapshotAnimation(root, { pageviews: currentPageviews, visitors: currentVisitors, activeDays, peak });
			const localPreview = isLocalPreview();
			showStatus(root, localPreview ? "local" : "online", localPreview ? "本地预览 · 已更新" : "刚刚更新");
		};

		const renderPeriodSummary = (root, payload) => {
			const { currentStats, previousStats, pageviews } = payload;
			const currentPageviews = Math.max(0, Number(currentStats?.pageviews) || 0);
			const currentVisitors = Math.max(0, Number(currentStats?.visitors) || 0);
			const dailyRows = readRows(pageviews?.pageviews).map((row) => Number(row?.y) || 0);
			const activeDays = dailyRows.filter((value) => value > 0).length;
			const peak = Math.max(0, ...dailyRows);

			renderChange(root, "pageviews", currentPageviews, Number(previousStats?.pageviews) || 0);
			renderChange(root, "visitors", currentVisitors, Number(previousStats?.visitors) || 0);
			queueSnapshotAnimation(root, { pageviews: currentPageviews, visitors: currentVisitors, activeDays, peak });
			const localPreview = isLocalPreview();
			showStatus(root, localPreview ? "local" : "online", localPreview ? "本地预览 · 已更新" : "刚刚更新");
		};

		const markUnavailable = (root) => {
			setText(root, '[data-snapshot-stat="pageviews"], [data-snapshot-stat="visitors"], [data-snapshot-stat="activeDays"], [data-snapshot-stat="peak"]', "暂不可用");
			setText(root, "[data-snapshot-change]", "稍后重试");
			showMessage(root, "访问分布暂时不可用");
			showStatus(root, "offline", "暂不可用");
		};

		const markPeriodUnavailable = (root) => {
			setText(root, '[data-snapshot-stat="pageviews"], [data-snapshot-stat="visitors"], [data-snapshot-stat="activeDays"], [data-snapshot-stat="peak"]', "暂不可用");
			setText(root, "[data-snapshot-change]", "稍后重试");
			showStatus(root, "offline", "暂不可用");
		};

		let activeRoots = [];
		let requestController;
		const clearRuntime = () => {
			requestController?.abort();
			requestController = undefined;
			runtime.inFlight = false;
			for (const root of activeRoots) {
				cancelAnimationFrame(snapshotAnimationFrames.get(root));
				snapshotAnimationFrames.delete(root);
				snapshotAnimationPending.delete(root);
				root.querySelectorAll("[data-snapshot-breakdown]").forEach((container) => {
					clearTimeout(snapshotOverlayTimers.get(container));
					snapshotOverlayTimers.delete(container);
				});
			}
			snapshotVisibilityObserver?.disconnect();
			snapshotVisibilityObserver = undefined;
			activeRoots = [];
		};
		const setRetry = (root, visible) => {
			let retry = root.querySelector("[data-snapshot-retry]");
			if (!retry && visible) {
				retry = document.createElement("button");
				retry.type = "button";
				retry.dataset.snapshotRetry = "true";
				retry.className = "btn-regular rounded-lg px-4 mt-3";
				retry.style.minHeight = "44px";
				retry.textContent = "重新加载统计";
				retry.addEventListener("click", () => load(true));
				root.append(retry);
			}
			if (retry) retry.hidden = !visible;
		};
		const load = async (force = false) => {
			if (document.hidden) return;
			const roots = getRoots();
			const periodRoots = getPeriodRoots();
			const nextRoots = [...roots, ...periodRoots];
			if (!force && nextRoots.length === activeRoots.length && nextRoots.every((root, index) => root === activeRoots[index])) return;
			clearRuntime();
			activeRoots = nextRoots;
			if (!nextRoots.length) return;
			const configRoot = roots[0] || document.querySelector("[data-umami-dashboard]");
			const apiBase = String(configRoot?.dataset.apiBase || "").replace(/\/+$/, "");
			const shareId = configRoot?.dataset.shareId || "";
			if (!apiBase || !shareId || configRoot?.dataset.ready !== "true") {
				roots.forEach(markUnavailable);
				periodRoots.forEach(markPeriodUnavailable);
				return;
			}
			const controller = new AbortController();
			requestController = controller;
			const signal = controller.signal;
			const isCurrent = () => requestController === controller && !signal.aborted && nextRoots.every((root) => root.isConnected);
			runtime.inFlight = true;
			nextRoots.forEach((root) => {
				setRetry(root, false);
				showStatus(root, "loading", "读取中");
			});
			try {
				const share = await fetchShare(apiBase, shareId, signal);
				signal.throwIfAborted();
				const endAt = Date.now();
				const startAt = endAt - rangeDays * dayMs;
				const previousEndAt = startAt;
				const previousStartAt = previousEndAt - rangeDays * dayMs;
				const headers = {
					"x-umami-share-token": share.token,
					"x-umami-share-context": "1",
				};
				const buildUrl = (path, start, end, params = {}) => {
					const url = new URL(`${apiBase}/api/websites/${share.websiteId}/${path}`);
					url.searchParams.set("startAt", String(start));
					url.searchParams.set("endAt", String(end));
					Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, String(value)));
					return url;
				};
				const cacheKey = `rainzt:umami:analytics-snapshot:${share.websiteId}:30`;
				const cached = force ? null : readCache(cacheKey, 2 * 60 * 1000);
				const payload = cached || await Promise.all([
					fetchJson(buildUrl("stats", startAt, endAt), { headers, signal }),
					fetchJson(buildUrl("stats", previousStartAt, previousEndAt), { headers, signal }),
					fetchJson(buildUrl("pageviews", startAt, endAt, { unit: "day", timezone: "Asia/Shanghai" }), { headers, signal }),
					fetchJson(buildUrl("metrics", startAt, endAt, { type: "device", limit: 10 }), { headers, signal }),
					fetchJson(buildUrl("metrics", startAt, endAt, { type: "browser", limit: 10 }), { headers, signal }),
				]).then(([currentStats, previousStats, pageviews, devices, browsers]) => ({ currentStats, previousStats, pageviews, devices, browsers }));
				if (!isCurrent()) return;
				if (!cached) writeCache(cacheKey, payload);
				roots.forEach((root) => renderSnapshot(root, payload));
				periodRoots.forEach((root) => renderPeriodSummary(root, payload));
			} catch {
				if (!isCurrent()) return;
				roots.forEach(markUnavailable);
				periodRoots.forEach(markPeriodUnavailable);
				nextRoots.forEach((root) => setRetry(root, true));
			} finally {
				if (requestController === controller) runtime.inFlight = false;
			}
		};

		if (!runtime.initialized) {
			runtime.initialized = true;
			bindPageLifecycle(() => load(), clearRuntime);
			document.addEventListener("visibilitychange", () => {
				if (document.hidden) clearRuntime();
				else load();
			});
		}
		load();
	})();
