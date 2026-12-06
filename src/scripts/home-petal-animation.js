const clipDirectory = "/assets/images/home-truncated/";

export function playPetalAnimation(video, { signal, onComplete }) {
	const layer = video.parentElement;
	const enter = layer.querySelector("[data-floral-enter]");
	const volume = layer.querySelector("[data-floral-volume]");
	const level = layer.querySelector("[data-floral-level]");
	const skip = layer.querySelector("[data-skip-petals]");
	let starting = false;
	let timeout;
	let frame;
	const resetTimeout = () => {
		clearTimeout(timeout);
		if (starting) timeout = setTimeout(onComplete, 15000);
	};
	function reveal(time) {
		if (time >= 317 / 30) layer.dataset.reveal = "";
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
		resetTimeout();
		try {
			await video.play();
			if (signal.aborted) return;
			layer.dataset.playing = "";
			if (document.activeElement === enter) skip.focus({ preventScroll: true });
			enter.hidden = true;
			if (video.requestVideoFrameCallback) frame = video.requestVideoFrameCallback(onFrame);
		} catch {
			starting = false;
			clearTimeout(timeout);
		}
	}, { signal });
	video.addEventListener("timeupdate", () => { reveal(video.currentTime); resetTimeout(); }, { signal });
	video.addEventListener("ended", onComplete, { signal });
	video.addEventListener("error", onComplete, { signal });
	signal.addEventListener("abort", () => {
		clearTimeout(timeout);
		if (frame !== undefined) video.cancelVideoFrameCallback(frame);
		video.pause();
		video.removeAttribute("src");
		video.load();
		delete layer.dataset.playing;
		delete layer.dataset.reveal;
	}, { once: true });
	video.preload = "metadata";
	const force4k = new URLSearchParams(location.search).get("quality") === "4k";
	const largeDisplay = Math.max(innerWidth, innerHeight) * devicePixelRatio > 1920;
	const highResolution = force4k || (largeDisplay && !navigator.connection?.saveData);
	const filename = highResolution ? "floral-petals-4k.webm" : "floral-petals-clean.webm";
	video.src = `${clipDirectory}${filename}#t=3.2`;
}
