import floralVideo4k from "@/assets/home-intro/floral-playback-4k.webm?url";
import floralVideo720p from "@/assets/home-intro/floral-petals-clean.webm?url";

export function playPetalAnimation(video, { signal, onComplete }) {
	const layer = video.parentElement;
	const preloaded = window.__floralPreload;
	if (preloaded) {
		// Reuse the same media element and its buffer, including Astro's scoped attributes.
		for (const {name, value} of video.attributes) {
			if (name !== "preload") preloaded.setAttribute(name, value);
		}
		video.replaceWith(preloaded);
		video = preloaded;
		delete window.__floralPreload;
	}
	const enter = layer.querySelector("[data-floral-enter]");
	const volume = layer.querySelector("[data-floral-volume]");
	const level = layer.querySelector("[data-floral-level]");
	const skip = layer.querySelector("[data-skip-petals]");
	let starting = false;
	const lightweight = new URLSearchParams(location.search).get("quality") === "720p";
	// The 4K cut joins the revised tail at frame 437. Its first 18 frames cover the page.
	const revealTime = lightweight ? 317 / 30 : (437 + 18) / 60;
	let frame;
	function reveal(time) {
		if (time < revealTime || layer.hasAttribute("data-reveal")) return;
		layer.dataset.reveal = "";
		document.documentElement.removeAttribute("data-floral-loading");
	}
	function onFrame(_, metadata) {
		reveal(metadata.mediaTime);
		if (!signal.aborted && !layer.hasAttribute("data-reveal")) frame = video.requestVideoFrameCallback(onFrame);
	}
	function setMuted(muted) {
		video.muted = muted;
		level.value = String(muted ? 0 : Math.round(video.volume * 100));
		level.setAttribute("aria-valuetext", `${level.value}%`);
		volume.setAttribute("aria-pressed", String(muted));
		volume.setAttribute("aria-label", muted ? "开启声音" : "静音");
		enter.setAttribute("aria-label", muted ? "静音继续播放" : "开启声音并继续播放");
	}
	enter.hidden = false;
	video.volume = 1;
	setMuted(false);
	level.addEventListener("input", () => {
		const amount = Number(level.value) / 100;
		if (amount > 0) video.volume = amount;
		setMuted(amount === 0);
	}, { signal });
	volume.addEventListener("click", () => setMuted(!video.muted), { signal });
	enter.addEventListener("click", async () => {
		if (starting) return;
		starting = true;
		try {
			await video.play();
			if (signal.aborted) return;
			layer.dataset.playing = "";
			if (document.activeElement === enter) skip.focus({ preventScroll: true });
			enter.hidden = true;
			if (video.requestVideoFrameCallback) frame = video.requestVideoFrameCallback(onFrame);
		} catch {
			starting = false;
		}
	}, { signal });
	video.addEventListener("timeupdate", () => reveal(video.currentTime), { signal });
	video.addEventListener("ended", onComplete, { signal });
	video.addEventListener("error", onComplete, { signal });
	signal.addEventListener("abort", () => {
		if (frame !== undefined) video.cancelVideoFrameCallback(frame);
		video.pause();
		video.removeAttribute("src");
		video.load();
		enter.disabled = false;
		delete layer.dataset.bufferPercent;
		delete layer.dataset.playing;
		delete layer.dataset.reveal;
	}, { once: true });
	enter.disabled = true;
	const start = lightweight ? 3.2 : 0;
	function checkBuffer() {
		if (!enter.disabled) return;
		let ahead = 0;
		for (let i = 0; i < video.buffered.length; i++) {
			if (video.buffered.start(i) <= start + 0.1 && video.buffered.end(i) > start) {
				ahead = video.buffered.end(i) - start;
				break;
			}
		}
		if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA && (ahead >= 0.75 || video.readyState === HTMLMediaElement.HAVE_ENOUGH_DATA)) {
			enter.disabled = false;
			delete layer.dataset.bufferPercent;
		} else {
			layer.dataset.bufferPercent = `${Math.min(99, Math.floor(ahead / 0.75 * 100))}%`;
		}
	}
	for (const event of ["loadeddata", "canplay", "canplaythrough", "progress", "seeked"]) {
		video.addEventListener(event, checkBuffer, { signal });
	}
	if (!preloaded) {
		video.preload = "auto";
		video.src = lightweight ? `${floralVideo720p}#t=3.2` : floralVideo4k;
	}
	if (video.error) onComplete();
	else checkBuffer();
}
