import type {
	CarouselSlide,
	FancyboxInstance,
	FancyboxOptions,
} from "@fancyapps/ui";

const PREFETCH_LIMIT = 1024 * 1024;
const PREFETCH_DELAY = 1500;
const DOWNLOAD_IDLE_TIMEOUT = 30_000;
type Sources = { original: string; preview: string; bytes: number };
type GallerySlide = Partial<CarouselSlide> & {
	originalBytes?: string | number;
};
type Connection = { saveData?: boolean; effectiveType?: string };

function canPrefetch() {
	const connection = (navigator as Navigator & { connection?: Connection })
		.connection;
	return (
		!document.hidden &&
		navigator.onLine &&
		!connection?.saveData &&
		!connection?.effectiveType?.endsWith("2g")
	);
}

async function download(
	src: string,
	signal: AbortSignal,
	onProgress?: (percent: number) => void,
) {
	const timeout = new AbortController();
	const downloadSignal = AbortSignal.any([signal, timeout.signal]);
	let timer: number | undefined;
	const resetIdleTimeout = () => {
		window.clearTimeout(timer);
		timer = window.setTimeout(() => timeout.abort(), DOWNLOAD_IDLE_TIMEOUT);
	};
	resetIdleTimeout();
	try {
		const response = await fetch(src, {
			signal: downloadSignal,
			priority: onProgress ? "high" : "low",
		});
		const size = Number(response.headers.get("content-length"));
		if (!response.ok || !response.body)
			throw new Error("Image response unavailable");
		if (!onProgress && (!size || size > PREFETCH_LIMIT)) {
			await response.body.cancel();
			return;
		}
		const chunks: Uint8Array<ArrayBuffer>[] = [];
		let received = 0;
		const reader = response.body.getReader();
		try {
			resetIdleTimeout();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				resetIdleTimeout();
				// Prefetch only consumes the response for the HTTP cache.
				if (!onProgress) continue;
				chunks.push(new Uint8Array(value));
				received += value.byteLength;
				if (size > 0)
					onProgress(Math.min(99, Math.floor((received * 100) / size)));
			}
		} finally {
			reader.releaseLock();
		}
		if (onProgress)
			return new Blob(chunks, { type: response.headers.get("content-type") || "" });
	} finally {
		window.clearTimeout(timer);
	}
}

class GalleryImages {
	private sources = new Map<number, Sources>();
	private displayed = new Map<CarouselSlide, string>();
	private current?: { slide: CarouselSlide; controller: AbortController };
	private prefetch?: AbortController;
	private timer?: number;
	private completedPrefetch = new Set<string>();
	private closed = false;
	private status = document.createElement("div");
	private message = document.createElement("span");
	private progress = document.createElement("progress");
	private percent = document.createElement("span");
	private retry = document.createElement("button");

	constructor(
		private instance: FancyboxInstance,
		slides: GallerySlide[],
	) {
		for (const [index, slide] of slides.entries()) {
			const original = slide.src;
			const thumbnail = slide.triggerEl?.querySelector("img");
			const preview =
				thumbnail?.complete && thumbnail.naturalWidth && thumbnail.currentSrc
					? thumbnail.currentSrc
					: typeof slide.thumbSrc === "string"
						? slide.thumbSrc
						: undefined;
			if (
				!original ||
				!preview ||
				new URL(original, location.href).origin !== location.origin ||
				new URL(original, location.href).pathname ===
					new URL(preview, location.href).pathname
			)
				continue;
			this.sources.set(index, {
				original,
				preview,
				bytes: Number(slide.originalBytes),
			});
			slide.downloadSrc = original;
			slide.src = preview;
		}

		this.status.className = "gallery-image-status";
		this.status.hidden = true;
		this.message.setAttribute("role", "status");
		this.progress.setAttribute("aria-label", "原图加载进度");
		this.progress.max = 100;
		this.retry.type = "button";
		this.retry.textContent = "重试";
		this.retry.addEventListener("click", (event) => {
			event.stopPropagation();
			this.sync();
		});
		this.percent.setAttribute("aria-hidden", "true");
		this.status.append(this.message, this.progress, this.percent, this.retry);
		document.addEventListener("visibilitychange", this.visibilityChanged);
	}

	sync() {
		if (this.closed) return;
		const slide = this.instance.getSlide();
		if (this.current && this.current.slide === slide) return;
		this.current?.controller.abort();
		this.current = undefined;
		this.stopPrefetch();
		this.status.hidden = true;
		if (!slide) return;
		if (this.displayed.has(slide)) {
			this.schedulePrefetch(slide);
			return;
		}
		const sources = this.sources.get(slide.index);
		if (sources) void this.showOriginal(slide, sources);
	}

	private async showOriginal(slide: CarouselSlide, sources: Sources) {
		const controller = new AbortController();
		const { signal } = controller;
		this.current = { slide, controller };
		this.instance.getContainer()?.append(this.status);
		this.message.textContent = "正在加载原图";
		this.progress.hidden = false;
		this.progress.removeAttribute("value");
		this.retry.hidden = true;
		this.percent.textContent = "";
		this.status.hidden = false;
		let objectUrl: string | undefined;
		try {
			const blob = await download(sources.original, signal, (percent) => {
				if (!signal.aborted && this.progress.value !== percent) {
					this.progress.value = percent;
					this.percent.textContent = `${percent}%`;
				}
			});
			if (!blob || signal.aborted) return;
			objectUrl = URL.createObjectURL(blob);
			const decoded = new Image();
			decoded.src = objectUrl;
			await decoded.decode();
			if (signal.aborted || !this.instance.isCurrentSlide(slide)) return;
			const image =
				slide.panzoomRef?.getContent() ??
				slide.el?.querySelector(".f-panzoom__content");
			if (!(image instanceof HTMLImageElement))
				throw new Error("Gallery slide unavailable");
			image.removeAttribute("data-lazy-src");
			image.removeAttribute("srcset");
			image.src = objectUrl;
			image.dataset.galleryFull = "true";
			// Panzoom also shows a clone during its transitions.
			const clone = slide.el?.querySelector<HTMLImageElement>(
				"img.f-panzoom__content.is-clone",
			);
			if (clone) {
				clone.removeAttribute("data-lazy-src");
				clone.src = objectUrl;
			}
			this.displayed.set(slide, objectUrl);
			objectUrl = undefined;
			this.status.hidden = true;
			this.schedulePrefetch(slide);
		} catch {
			if (!signal.aborted) {
				this.message.textContent = "原图加载失败";
				this.progress.hidden = true;
				this.percent.textContent = "";
				this.retry.hidden = false;
			}
		} finally {
			if (objectUrl) URL.revokeObjectURL(objectUrl);
			if (this.current?.controller === controller) this.current = undefined;
		}
	}

	private stopPrefetch() {
		window.clearTimeout(this.timer);
		this.prefetch?.abort();
		this.prefetch = undefined;
	}

	private schedulePrefetch(slide: CarouselSlide) {
		if (this.prefetch || !canPrefetch()) return;
		window.clearTimeout(this.timer);
		const slides = this.instance.getCarousel()?.getSlides();
		if (!slides || slides.length < 2) return;
		const next = this.sources.get((slide.index + 1) % slides.length);
		if (
			!next ||
			!next.bytes ||
			next.bytes > PREFETCH_LIMIT ||
			this.completedPrefetch.has(next.original) ||
			this.displayed.has(slides[(slide.index + 1) % slides.length])
		)
			return;
		this.timer = window.setTimeout(async () => {
			if (
				this.closed ||
				this.current ||
				!canPrefetch() ||
				!this.instance.isCurrentSlide(slide)
			)
				return;
			const controller = new AbortController();
			this.prefetch = controller;
			try {
				await download(next.original, controller.signal);
				this.completedPrefetch.add(next.original);
			} catch {
				// The foreground request can still load a canceled or failed prefetch.
			} finally {
				if (this.prefetch === controller) this.prefetch = undefined;
			}
		}, PREFETCH_DELAY);
	}

	release(slide: CarouselSlide) {
		const objectUrl = this.displayed.get(slide);
		if (!objectUrl) return;
		const images = slide.el?.querySelectorAll<HTMLImageElement>(
			"img.f-panzoom__content",
		);
		const sources = this.sources.get(slide.index);
		if (sources)
			for (const image of images ?? []) {
				image.src = sources.preview;
				delete image.dataset.galleryFull;
			}
		URL.revokeObjectURL(objectUrl);
		this.displayed.delete(slide);
	}

	close() {
		this.closed = true;
		this.current?.controller.abort();
		this.stopPrefetch();
		this.status.hidden = true;
		document.removeEventListener("visibilitychange", this.visibilityChanged);
	}

	destroy() {
		this.close();
		for (const objectUrl of this.displayed.values())
			URL.revokeObjectURL(objectUrl);
		this.displayed.clear();
	}

	private visibilityChanged = () => {
		if (document.hidden) this.stopPrefetch();
		else {
			const slide = this.instance.getSlide();
			if (slide && this.displayed.has(slide)) this.schedulePrefetch(slide);
		}
	};
}

const galleries = new WeakMap<FancyboxInstance, GalleryImages>();

export const galleryImageOptions: Partial<FancyboxOptions> = {
	Carousel: { Lazyload: { preload: 0 } },
	placeFocusBack: false,
	on: {
		initSlides: (instance, slides) =>
			galleries.set(instance, new GalleryImages(instance, slides)),
		ready: (instance) => galleries.get(instance)?.sync(),
		"Carousel.change": (instance) => galleries.get(instance)?.sync(),
		"Carousel.detachSlideEl": (instance, _carousel, slide) =>
			galleries.get(instance)?.release(slide),
		close: (instance) => galleries.get(instance)?.close(),
		destroy: (instance) => {
			galleries.get(instance)?.destroy();
			galleries.delete(instance);
			instance.getOptions().triggerEl?.focus({ preventScroll: true });
		},
	},
};
