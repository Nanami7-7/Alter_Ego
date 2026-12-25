import { feedback, sampleTime as formatSample } from "./service-feedback.js";
import { bindPageLifecycle } from "./page-lifecycle.js";

(() => {
	const runtime = { activeRoot: null, cleanup: null };

	const clearActiveRuntime = () => {
		if (typeof runtime.cleanup === "function") runtime.cleanup();
		runtime.cleanup = null;
		runtime.activeRoot = null;
	};

	const clampPercent = (value) =>
		Math.min(100, Math.max(0, Number(value) || 0));
	const formatBytes = (bytes) => {
		const value = Number(bytes);
		if (!Number.isFinite(value) || value <= 0) return "--";
		const units = ["B", "KiB", "MiB", "GiB", "TiB"];
		let size = value;
		let unit = 0;
		while (size >= 1024 && unit < units.length - 1) {
			size /= 1024;
			unit += 1;
		}
		return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
	};

	const setupServerMetrics = () => {
		const root = document.querySelector("[data-server-metrics]");
		if (!root) {
			clearActiveRuntime();
			return;
		}
		if (runtime.activeRoot === root) return;

		clearActiveRuntime();
		runtime.activeRoot = root;

		const endpoint = root.dataset.serverEndpoint || "";
		if (!endpoint) return;
		const status = root.querySelector("[data-server-status]");
		const statusText = root.querySelector("[data-server-status-text]");
		const note = root.querySelector("[data-server-note]");
		let timer;
		let refreshInFlight = false;
		let lastSample = 0;
		const notice = feedback(root, "server", "重新读取状态", () =>
			refresh(true),
		);
		let requestController;
		let disposed = false;
		let failures = 0;
		const isActive = () =>
			!disposed && root.isConnected && runtime.activeRoot === root;
		const pause = () => {
			window.clearTimeout(timer);
			requestController?.abort();
			requestController = undefined;
			refreshInFlight = false;
		};
		const cleanups = [];
		runtime.cleanup = () => {
			disposed = true;
			for (const cleanup of cleanups.splice(0)) cleanup();
			runtime.activeRoot = null;
		};

		const setStatus = (state, text) => {
			if (status) status.dataset.state = state;
			if (statusText) statusText.textContent = text;
		};

		const setMetric = (key, value, detail, percent) => {
			const item = root.querySelector(`[data-server-stat="${key}"]`);
			if (!item) return;
			const valueElement = item.querySelector("[data-server-value]");
			const detailElement = item.querySelector("[data-server-detail]");
			const meter = item.querySelector("[data-server-meter]");
			if (valueElement) valueElement.textContent = value;
			if (detailElement) detailElement.textContent = detail;
			if (meter && percent !== null)
				meter.style.setProperty(
					"--meter-scale",
					String(clampPercent(percent) / 100),
				);
		};

		const applyMetrics = (data) => {
			const cpu = data.cpu || {};
			const memory = data.memory || {};
			const disk = data.disk || {};
			const system = data.system || {};
			const cpuUsage = Number(cpu.usage);
			const memoryUsage = Number(memory.usage);
			const diskUsage = Number(disk.usage);
			const load = Number(cpu.load1);
			const cores = Number(cpu.cores);

			setMetric(
				"cpu",
				Number.isFinite(cpuUsage) ? `${cpuUsage.toFixed(1)}%` : "--",
				`${Number.isFinite(cores) ? `${cores} vCPU` : "CPU"}${cpu.model ? ` · ${cpu.model}` : ""} · 负载 ${Number.isFinite(load) ? load.toFixed(2) : "--"}`,
				cpuUsage,
			);
			setMetric(
				"memory",
				Number.isFinite(memoryUsage) ? `${memoryUsage.toFixed(1)}%` : "--",
				`${formatBytes(memory.usedBytes)} / ${formatBytes(memory.totalBytes)} · 可用 ${formatBytes(memory.availableBytes)}`,
				memoryUsage,
			);
			setMetric(
				"disk",
				Number.isFinite(diskUsage) ? `${diskUsage.toFixed(1)}%` : "--",
				`${formatBytes(disk.usedBytes)} / ${formatBytes(disk.totalBytes)} · 可用 ${formatBytes(disk.availableBytes)}`,
				diskUsage,
			);
			setMetric(
				"system",
				system.name || "Linux",
				`${system.kernel || ""}${system.arch ? ` · ${system.arch}` : ""}`,
				null,
			);

			if (note) {
				const stamp = data.timestamp
					? new Date(data.timestamp).toLocaleTimeString("zh-CN", {
							hour: "2-digit",
							minute: "2-digit",
							second: "2-digit",
						})
					: "刚刚";
				note.textContent = `实时刷新 · 最近更新 ${stamp} · 每 5 秒检查一次`;
			}
		};

		const refresh = async (manual = false) => {
			window.clearTimeout(timer);
			if (refreshInFlight || document.hidden || !isActive()) return;
			refreshInFlight = true;
			if (!lastSample) setStatus("loading", "连接中");
			if (manual || failures) notice("retrying");
			requestController?.abort();
			const controller = new AbortController();
			requestController = controller;
			let timedOut = false;
			const timeout = window.setTimeout(() => {
				timedOut = true;
				controller.abort();
			}, 8_000);
			try {
				const separator = endpoint.includes("?") ? "&" : "?";
				const response = await fetch(`${endpoint}${separator}t=${Date.now()}`, {
					cache: "no-store",
					headers: { Accept: "application/json" },
					signal: controller.signal,
				});
				if (!response.ok) throw new Error(`server status ${response.status}`);
				const data = response.status === 204 ? null : await response.json();
				if (!isActive() || controller.signal.aborted) return;
				if (data === null || (data?.ok === true && data.data === null)) {
					failures = 0;
					lastSample = 0;
					for (const key of ["cpu", "memory", "disk", "system"])
						setMetric(key, "—", "暂无采样", 0);
					setStatus("empty", "暂无数据");
					if (note) note.textContent = "尚未收到监控采样 · 每 5 秒检查一次";
					notice("");
					return;
				}
				if (data?.ok !== true)
					throw new Error("invalid server status response");
				const sampleTime = Date.parse(data.timestamp);
				const sampleAge = Date.now() - sampleTime;
				if (!Number.isFinite(sampleTime) || sampleAge < -60_000) {
					throw new Error("stale server status");
				}
				for (const key of ["cpu", "memory", "disk"]) {
					const usage = data[key]?.usage;
					if (
						typeof usage !== "number" ||
						!Number.isFinite(usage) ||
						usage < 0 ||
						usage > 100
					) {
						throw new Error("invalid server status response");
					}
				}
				if (!isActive() || controller.signal.aborted) return;
				if (sampleAge > 30_000 || sampleTime < lastSample) {
					if (sampleTime > lastSample) {
						lastSample = sampleTime;
						applyMetrics(data);
					}
					throw new Error("stale server status");
				}
				failures = 0;
				applyMetrics(data);
				lastSample = sampleTime;
				notice("");
				setStatus("online", "在线");
			} catch (error) {
				if (!isActive() || document.hidden || requestController !== controller)
					return;
				if (error?.name === "AbortError" && !timedOut) return;
				failures += 1;
				const reason = timedOut
					? "读取超时"
					: error?.message === "stale server status"
						? "采样已过期"
						: "读取失败";
				setStatus(
					lastSample ? "stale" : "offline",
					lastSample ? "上次采样" : "暂不可用",
				);
				if (!lastSample) {
					for (const key of ["cpu", "memory", "disk", "system"])
						setMetric(key, "—", "未能读取", 0);
				}
				if (note)
					note.textContent = lastSample
						? `${reason} · 上次采样 ${formatSample(lastSample)}`
						: `${reason} · 稍后自动重试`;
				notice(lastSample ? "stale" : "error");
			} finally {
				window.clearTimeout(timeout);
				if (requestController === controller) {
					requestController = undefined;
					refreshInFlight = false;
					if (isActive() && !document.hidden) {
						const delay = Math.min(60_000, 5_000 * 2 ** Math.min(failures, 4));
						timer = window.setTimeout(refresh, delay);
					}
				}
			}
		};

		refresh();
		const onVisibilityChange = () => {
			if (document.hidden) pause();
			else refresh();
		};
		document.addEventListener("visibilitychange", onVisibilityChange);
		cleanups.push(() => {
			pause();
			document.removeEventListener("visibilitychange", onVisibilityChange);
		});
	};

	bindPageLifecycle(setupServerMetrics, clearActiveRuntime);
	setupServerMetrics();
})();
