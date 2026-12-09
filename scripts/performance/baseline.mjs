import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const origin = new URL(process.env.PERF_ORIGIN ?? "http://127.0.0.1:4391")
	.origin;
if (new URL(origin).hostname !== "127.0.0.1") {
	throw new Error("Run against the local preview or SSH tunnel on 127.0.0.1.");
}
if (!process.env.PLAYWRIGHT_MODULE)
	throw new Error("Set PLAYWRIGHT_MODULE to Playwright's index.mjs.");
const { chromium } = await import(
	pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
);
const runs = Number(process.env.PERF_RUNS ?? 3);
if (!Number.isInteger(runs) || runs < 1)
	throw new Error("PERF_RUNS must be a positive integer.");
const viewport = { width: 390, height: 844 };
const network = {
	offline: false,
	latency: 80,
	downloadThroughput: 250_000,
	uploadThroughput: 125_000,
};
const timeout = 120_000;
const homePath = "/?intro=petals&opener=subaru";
const output = resolve(
	process.env.PERF_REPORT ?? ".artifacts/performance/baseline.json",
);
const browser = await chromium.launch({
	...(process.env.BROWSER_EXECUTABLE
		? { executablePath: process.env.BROWSER_EXECUTABLE }
		: { channel: "msedge" }),
	args: [
		"--no-proxy-server",
		"--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
	],
});
const report = {
	measuredAt: new Date().toISOString(),
	origin,
	browserVersion: browser.version(),
	viewport,
	deviceScaleFactor: 2,
	network,
	homePath,
	runs: [],
};

async function measurePage(context) {
	const page = await context.newPage();
	page.setDefaultTimeout(timeout);
	const client = await context.newCDPSession(page);
	const requests = [];
	const pending = new Map();
	const errors = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await client.send("Network.enable");
	await client.send("Network.emulateNetworkConditions", network);
	client.on("Network.requestWillBeSent", ({ request, requestId, type }) => {
		if (!request.url.startsWith(`${origin}/`)) return;
		const record = { url: request.url.slice(origin.length), type, bytes: 0 };
		requests.push(record);
		pending.set(requestId, record);
	});
	client.on("Network.responseReceived", ({ requestId, response }) => {
		const record = pending.get(requestId);
		if (!record) return;
		record.status = response.status;
		record.cacheControl =
			response.headers["Cache-Control"] ?? response.headers["cache-control"];
		record.cached ||= Boolean(
			response.fromDiskCache || response.fromPrefetchCache,
		);
	});
	client.on("Network.requestServedFromCache", ({ requestId }) => {
		const record = pending.get(requestId);
		if (record) record.cached = true;
	});
	client.on("Network.dataReceived", ({ requestId, encodedDataLength }) => {
		const record = pending.get(requestId);
		if (record) record.bytes += encodedDataLength;
	});
	client.on("Network.loadingFinished", ({ requestId, encodedDataLength }) => {
		const record = pending.get(requestId);
		if (record)
			Object.assign(record, { bytes: encodedDataLength, finished: true });
	});
	client.on("Network.loadingFailed", ({ requestId, errorText }) => {
		const record = pending.get(requestId);
		if (record) record.error = errorText;
	});
	await page.addInitScript(() => {
		const trace = (window.__perfBaseline = {
			ready: null, soundClick: null, branchReady: null, click: null,
			frame: null, ended: null, complete: null, reveal: null, homepageAtReveal: null, homepageAtComplete: null, cls: 0, lcp: null, events: [],
		});
		try {
			new PerformanceObserver((list) => {
				for (const entry of list.getEntries()) if (!entry.hadRecentInput) trace.cls += entry.value;
			}).observe({ type: "layout-shift", buffered: true });
			new PerformanceObserver((list) => {
				trace.lcp = list.getEntries().at(-1)?.startTime ?? null;
			}).observe({ type: "largest-contentful-paint", buffered: true });
		} catch {}
		const watched = new WeakSet();
		const homepageState = () => {
			const decor = document.querySelector(".home-wallpaper-decor");
			const card = document.querySelector(".home-wallpaper-card");
			const backgrounds = [...document.querySelectorAll("#banner-images-container .slide-item.active")]
				.filter((slide) => slide.checkVisibility())
				.flatMap((slide) => [...slide.querySelectorAll("img")]);
			const images = [...(decor?.querySelectorAll("img[src]") ?? []), ...backgrounds];
			return {
				now: performance.now(), fonts: document.fonts.status,
				decorReady: Boolean(decor?.classList.contains("is-ready")),
				cardVisible: Boolean(card?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })),
				cardOpacity: card ? getComputedStyle(card).opacity : null,
				wallpaperReady: document.querySelector("#wallpaper-wrapper")?.classList.contains("home-wallpaper-motion-ready"),
				backgrounds: backgrounds.map((image) => ({ src: image.currentSrc || image.src, ready: image.complete && image.naturalWidth > 0 })),
				pendingImages: images.filter((image) => !image.complete).map((image) => image.currentSrc || image.src),
				failedImages: images.filter((image) => image.complete && !image.naturalWidth).map((image) => image.currentSrc || image.src),
			};
		};
		function observeReady() {
			if (location.pathname !== "/") return;
			const layer = document.querySelector(".home-portfolio-intro__petals");
			const choice = document.querySelector("[data-floral-sound-choice]");
			if (choice && !choice.hidden && layer?.dataset.openerPhase === "sound-choice" && trace.ready === null) trace.ready = performance.now();
			const enter = document.querySelector("[data-floral-enter]");
			if (enter && !enter.hidden && !enter.disabled && trace.branchReady === null) trace.branchReady = performance.now();
			const video = document.querySelector("[data-floral-video]");
			if (video && !watched.has(video)) {
				watched.add(video);
				for (const type of ["waiting", "playing", "ended", "error"]) {
					video.addEventListener(type, () => {
						const now = performance.now();
						trace.events.push({ type, now, mediaTime: video.currentTime, phase: layer?.dataset.openerPhase });
						if (type === "ended") trace.ended = now;
					});
				}
				const recordFrame = (now, metadata) => {
					if (layer?.dataset.openerPhase === "main" && trace.frame === null && metadata.mediaTime > 0) {
						trace.frame = now;
						Object.assign(trace, { width: video.videoWidth, height: video.videoHeight, capture: video.currentSrc, firstFrameMediaTime: metadata.mediaTime });
					}
					if (trace.ended === null) video.requestVideoFrameCallback(recordFrame);
				};
				video.requestVideoFrameCallback(recordFrame);
			}
			if (layer?.hasAttribute("data-reveal") && trace.reveal === null) {
				trace.reveal = performance.now();
				trace.homepageAtReveal = homepageState();
			}
			if (document.querySelector("#home-portfolio-intro.is-complete") && trace.complete === null) {
				trace.complete = performance.now();
				trace.homepageAtComplete = homepageState();
			}
			if (performance.now() < 240_000 && trace.complete === null) requestAnimationFrame(observeReady);
		}
		requestAnimationFrame(observeReady);
		window.addEventListener("click", (event) => {
			if (event.target.closest?.("[data-floral-enter]")) trace.click = performance.now();
			if (event.target.closest?.("[data-floral-sound-on]")) trace.soundClick = performance.now();
		}, { capture: true });
	});
	return { page, requests, errors };
}

function networkSummary(requests) {
	const groups = {};
	for (const record of requests) {
		const category = /\.(?:webm|mp4)(?:$|[?#])/.test(record.url)
			? "video"
			: (record.type ?? "Other");
		const group = (groups[category] ??= { requests: 0, bytes: 0, cached: 0 });
		group.requests++;
		group.bytes += record.bytes;
		group.cached += Number(record.cached ?? false);
	}
	return {
		bytes: requests.reduce((sum, record) => sum + record.bytes, 0),
		groups,
	};
}

async function captureHome(context) {
	const { page, requests, errors } = await measurePage(context);
	try {
		const response = await page.goto(`${origin}${homePath}`, {
			waitUntil: "domcontentloaded",
		});
		if (response.status() !== 200)
			throw new Error(`Home status ${response.status()}`);
		await page.waitForFunction(() => window.__perfBaseline.ready !== null);
		await page.locator("[data-floral-sound-on]:visible").click();
		const needsGesture = await page.waitForFunction(() => {
			if (!document.querySelector("[data-floral-sound-error]")?.hidden) return "retry";
			return window.__perfBaseline.branchReady !== null ? "ready" : null;
		});
		if ((await needsGesture.jsonValue()) === "retry") {
			const error = await page.locator("[data-floral-sound-error]").textContent();
			if (!error?.includes("已下载")) throw new Error(error ?? "Intro load failed");
			await page.locator("[data-floral-sound-on]:visible").click();
		}
		await page.waitForFunction(() => window.__perfBaseline.branchReady !== null);
		await page.locator("[data-floral-enter]:visible").click();
		await page.waitForFunction(
			() =>
				window.__perfBaseline.frame !== null &&
				window.__perfBaseline.ended !== null && window.__perfBaseline.complete !== null,
		);
		const trace = await page.evaluate(() => ({
			...window.__perfBaseline,
			dcl: performance.getEntriesByType("navigation")[0]
				.domContentLoadedEventEnd,
		}));
		if (trace.width !== 3840)
			throw new Error(`Unexpected intro width ${trace.width}`);
		const stalls = trace.events.flatMap((event, index) => {
			if (event.type !== "waiting" || event.now <= trace.frame) return [];
			const end = trace.events
				.slice(index + 1)
				.find((next) => ["playing", "ended"].includes(next.type));
			return end ? [end.now - event.now] : [];
		});
		await page.waitForTimeout(2000);
		trace.homepage = await page.evaluate(() => ({
			fonts: document.fonts.status,
			title: document.title,
			visibleCard: Boolean(document.querySelector(".home-wallpaper-card")?.checkVisibility()),
			failedImages: [...document.querySelectorAll("img[src]")].filter((image) => image.complete && !image.naturalWidth).map((image) => image.getAttribute("src")),
			pendingImages: [...document.querySelectorAll("img[src]")].filter((image) => !image.complete).map((image) => image.getAttribute("src")),
		}));
		return {
			trace,
			errors,
			requests,
			transfer: networkSummary(requests),
			firstFrameMs: trace.frame - trace.click,
			playTimeMs: trace.ended - trace.click,
			stallsMs: stalls,
		};
	} finally {
		await page.close();
	}
}

async function captureGallery(context) {
	const { page, requests, errors } = await measurePage(context);
	try {
		await page.goto(`${origin}/about/`, { waitUntil: "load" });
		await page.waitForFunction(
			() => typeof window.swup?.navigate === "function",
		);
		await page.waitForTimeout(1500);
		const innerPages = [];
		for (const path of ["/analytics/", "/about/", "/analytics/", "/about/"]) {
			const index = requests.length;
			const started = Date.now();
			await page.evaluate((path) => window.swup.navigate(path), path);
			await page.waitForURL(`**${path}`);
			await page.waitForTimeout(1000);
			innerPages.push({ path, elapsedMs: Date.now() - started, transfer: networkSummary(requests.slice(index)), requests: requests.slice(index) });
		}
		const navigationIndex = requests.length;
		await page.evaluate(() => {
			performance.mark("perf-gallery-navigation");
			void window.swup.navigate("/gallery/illustrations/");
		});
		await page.waitForURL("**/gallery/illustrations/");
		await page.waitForFunction(() => {
			const image = document.querySelector("gallery-photo-card img");
			return (
				image?.complete && image.naturalWidth > 0 && image.style.opacity === "1"
			);
		});
		const thumbnailMs = await page.evaluate(
			() =>
				performance.measure("perf-thumbnail", "perf-gallery-navigation")
					.duration,
		);
		const image = page.locator("[data-gallery-original]").first();
		const originalPath = await image.getAttribute("data-src");
		const originalBytes = Number(
			await image.getAttribute("data-original-bytes"),
		);
		const clickIndex = requests.length;
		await page.evaluate(() => {
			window.addEventListener(
				"click",
				(event) => {
					if (event.target.closest?.("[data-gallery-original]"))
						performance.mark("perf-gallery-click");
				},
				{ capture: true },
			);
		});
		await image.click();
		await page.waitForFunction(
			() =>
				document.querySelector(".fancybox__container")?.getBoundingClientRect()
					.width > 0,
		);
		const dialogMs = await page.evaluate(
			() => performance.measure("perf-dialog", "perf-gallery-click").duration,
		);
		await page.waitForFunction(() =>
			Array.from(
				document.querySelectorAll('img[data-gallery-full="true"]'),
			).some((image) => image.complete && image.naturalWidth > 0),
		);
		const originalMs = await page.evaluate(
			() => performance.measure("perf-original", "perf-gallery-click").duration,
		);
		const originalRequest = requests
			.slice(clickIndex)
			.find(
				(request) => request.url === originalPath && request.status === 200,
			);
		if (!originalRequest)
			throw new Error("Gallery did not fetch the measured original.");
		return {
			innerPages,
			thumbnailMs,
			dialogMs,
			originalMs,
			originalPath,
			originalBytes,
			errors,
			requests,
			beforeNavigation: networkSummary(requests.slice(0, navigationIndex)),
			beforeOriginalClick: networkSummary(
				requests.slice(navigationIndex, clickIndex),
			),
			throughOriginal: networkSummary(requests.slice(clickIndex)),
		};
	} finally {
		await page.close();
	}
}

async function createContext() {
	return browser.newContext({
		viewport,
		deviceScaleFactor: 2,
		isMobile: true,
		hasTouch: true,
		serviceWorkers: "block",
	});
}

try {
	await mkdir(resolve(output, ".."), { recursive: true });
	for (let index = 0; index < runs; index++) {
		const home = await createContext();
		const gallery = await createContext();
		try {
			const cold = await captureHome(home);
			const warm = await captureHome(home);
			const album = await captureGallery(gallery);
			report.runs.push({ cold, warm, album });
			await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
			console.log(
				JSON.stringify({
					run: index + 1,
					coldReady: cold.trace.ready,
					warmReady: warm.trace.ready,
					coldBytes: cold.transfer.bytes,
					warmBytes: warm.transfer.bytes,
					thumbnail: album.thumbnailMs,
					original: album.originalMs,
				}),
			);
		} catch (error) {
			report.runs.push({ error: error.stack });
			await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
			throw error;
		} finally {
			await home.close();
			await gallery.close();
		}
	}
} finally {
	await browser.close();
}
