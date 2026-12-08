import floralVideo4k from "@/assets/home-intro/floral-playback-4k.webm?url";
import floralVideo720p from "@/assets/home-intro/floral-petals-clean.webm?url";
import { homeAnimeOpeners } from "@/config/homeAnimeOpenersConfig";

function chooseOpener() {
	const forced = new URLSearchParams(location.search).get("opener");
	const selected = homeAnimeOpeners.find((clip) => clip.id === forced);
	if (selected) return selected;
	const key = "ae:anime-opener-bag:v1";
	let bag = [];
	try {
		const saved = JSON.parse(sessionStorage.getItem(key) || "[]");
		if (Array.isArray(saved))
			bag = [...new Set(saved)].filter((id) =>
				homeAnimeOpeners.some((clip) => clip.id === id),
			);
	} catch {
		/* Storage is optional in private/restricted browsing. */
	}
	if (!bag.length) {
		bag = homeAnimeOpeners.map((clip) => clip.id);
		for (let i = bag.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[bag[i], bag[j]] = [bag[j], bag[i]];
		}
	}
	const id = bag.pop();
	try {
		sessionStorage.setItem(key, JSON.stringify(bag));
	} catch {
		/* No persistent state required. */
	}
	return homeAnimeOpeners.find((clip) => clip.id === id) || homeAnimeOpeners[0];
}

export function playPetalAnimation(video, { signal, onComplete }) {
	const layer = video.parentElement;
	const preloaded = window.__floralPreload;
	if (preloaded) {
		for (const { name, value } of video.attributes) {
			if (name !== "preload") preloaded.setAttribute(name, value);
		}
		video.replaceWith(preloaded);
		video = preloaded;
		delete window.__floralPreload;
	}
	const stage = layer.querySelector("[data-floral-opener]");
	const anime = stage.querySelector("[data-anime-video]");
	const enter = stage.querySelector("[data-floral-enter]");
	const volume = layer.querySelector("[data-floral-volume]");
	const level = layer.querySelector("[data-floral-level]");
	const skip = layer.querySelector("[data-skip-petals]");
	const clip = chooseOpener();
	const lightweight =
		new URLSearchParams(location.search).get("quality") === "720p";
	const start = lightweight ? 3.2 : 0;
	const revealTime = lightweight ? 317 / 30 : (437 + 18) / 60;
	let phase = "intro";
	let amount = 1;
	let muted = false;
	let activated = false;
	let busy = false;
	let mainPrimed = Promise.resolve();
	let animeFrame;
	let mainFrame;
	let startupTimer;
	let transitionTimer;
	const events = { signal };
	function setPhase(next) {
		phase = next;
		layer.dataset.openerPhase = next;
	}
	function audio() {
		video.volume = anime.volume = amount;
		video.muted = muted;
		anime.muted = !activated || muted;
		level.value = String(muted ? 0 : Math.round(amount * 100));
		level.setAttribute("aria-valuetext", `${level.value}%`);
		volume.setAttribute("aria-pressed", String(muted));
		volume.setAttribute("aria-label", muted ? "开启声音" : "静音");
	}
	function hotspot(x, y, size) {
		stage.style.setProperty("--branch-x", `${x / 12.8}%`);
		stage.style.setProperty("--branch-y", `${y / 7.2}%`);
		stage.style.setProperty("--branch-size", `${size / 12.8}%`);
	}
	function stopAnimeFrame() {
		if (animeFrame !== undefined) anime.cancelVideoFrameCallback(animeFrame);
		animeFrame = undefined;
	}
	function waitForClick() {
		if (signal.aborted || phase !== "intro") return;
		clearTimeout(startupTimer);
		stopAnimeFrame();
		anime.pause();
		setPhase("waiting");
		delete layer.dataset.bufferPercent;
		enter.hidden = false;
		enter.disabled = false;
	}
	function fallback() {
		if (signal.aborted || phase === "main") return;
		clearTimeout(startupTimer);
		stopAnimeFrame();
		anime.pause();
		anime.removeAttribute("src");
		anime.poster = "/assets/images/home-truncated/floral-gate.webp";
		hotspot(643, 412, 294);
		setPhase("waiting");
		layer.dataset.openerFallback = "";
		enter.hidden = false;
		enter.disabled = false;
		delete layer.dataset.bufferPercent;
	}
	function reveal(time) {
		if (
			phase !== "main" ||
			time < revealTime ||
			layer.hasAttribute("data-reveal")
		)
			return;
		layer.dataset.reveal = "";
		document.documentElement.removeAttribute("data-floral-loading");
	}
	function onMainFrame(_, metadata) {
		reveal(metadata.mediaTime);
		if (
			!signal.aborted &&
			phase === "main" &&
			!layer.hasAttribute("data-reveal")
		)
			mainFrame = video.requestVideoFrameCallback(onMainFrame);
	}
	async function startMain() {
		if (signal.aborted) return;
		setPhase("transition");
		if (video.error) {
			onComplete();
			return;
		}
		enter.hidden = true;
		anime.pause();
		try {
			await mainPrimed;
			if (signal.aborted) return;
			audio();
			await video.play();
			if (signal.aborted) return;
			setPhase("main");
			layer.dataset.playing = "";
			stage.style.transition = "opacity 180ms ease-out";
			stage.style.opacity = "0";
			transitionTimer = setTimeout(() => {
				stage.hidden = true;
			}, 180);
			delete layer.dataset.bufferPercent;
			if (video.requestVideoFrameCallback)
				mainFrame = video.requestVideoFrameCallback(onMainFrame);
		} catch {
			if (signal.aborted) return;
			busy = false;
			setPhase("waiting-main");
			enter.hidden = false;
			enter.disabled = false;
		}
	}
	function checkPause() {
		if (
			phase === "intro" &&
			clip.pause !== null &&
			anime.currentTime >= clip.pause
		)
			waitForClick();
	}
	function onAnimeFrame(_, metadata) {
		if (phase !== "intro" || signal.aborted) return;
		if (clip.pause !== null && metadata.mediaTime >= clip.pause - 1 / 60) {
			waitForClick();
			return;
		}
		animeFrame = anime.requestVideoFrameCallback(onAnimeFrame);
	}
	level.addEventListener(
		"input",
		() => {
			const value = Number(level.value) / 100;
			if (value > 0) amount = value;
			muted = value === 0;
			audio();
		},
		events,
	);
	volume.addEventListener(
		"click",
		() => {
			muted = !muted;
			audio();
		},
		events,
	);
	enter.addEventListener(
		"click",
		async () => {
			if (
				busy ||
				signal.aborted ||
				!["waiting", "waiting-main"].includes(phase)
			)
				return;
			busy = true;
			activated = true;
			audio();
			enter.hidden = true;
			skip.focus({ preventScroll: true });
			// Prime the main media inside the actual user gesture (also needed on iOS).
			if (phase !== "waiting-main") {
				mainPrimed = video
					.play()
					.then(() => {
						if (signal.aborted) return;
						video.pause();
						video.currentTime = start;
					})
					.catch(() => {
						/* startMain retries; a rejected play never blocks the character tail. */
					});
			}
			if (
				phase === "waiting-main" ||
				!clip.resume ||
				layer.hasAttribute("data-opener-fallback")
			) {
				startMain();
				return;
			}
			setPhase("tail");
			try {
				await anime.play();
			} catch {
				startMain();
			}
		},
		events,
	);
	anime.addEventListener("timeupdate", checkPause, events);
	anime.addEventListener(
		"ended",
		() => {
			if (phase === "intro") waitForClick();
			else if (phase === "tail") startMain();
		},
		events,
	);
	anime.addEventListener(
		"error",
		() => {
			if (phase === "tail") startMain();
			else fallback();
		},
		events,
	);
	anime.addEventListener(
		"playing",
		() => {
			clearTimeout(startupTimer);
			delete layer.dataset.bufferPercent;
			if (
				phase === "intro" &&
				anime.requestVideoFrameCallback &&
				animeFrame === undefined
			)
				animeFrame = anime.requestVideoFrameCallback(onAnimeFrame);
		},
		events,
	);
	video.addEventListener("timeupdate", () => reveal(video.currentTime), events);
	video.addEventListener(
		"ended",
		() => {
			if (phase === "main") onComplete();
		},
		events,
	);
	video.addEventListener(
		"error",
		() => {
			if (["main", "transition", "waiting-main"].includes(phase)) onComplete();
		},
		events,
	);
	signal.addEventListener(
		"abort",
		() => {
			clearTimeout(startupTimer);
			clearTimeout(transitionTimer);
			stopAnimeFrame();
			if (mainFrame !== undefined) video.cancelVideoFrameCallback(mainFrame);
			for (const media of [video, anime]) {
				media.pause();
				media.removeAttribute("src");
				media.removeAttribute("poster");
				media.load();
			}
			stage.hidden = true;
			stage.style.removeProperty("opacity");
			stage.style.removeProperty("transition");
			enter.hidden = true;
			busy = false;
			for (const key of [
				"bufferPercent",
				"playing",
				"reveal",
				"opener",
				"openerPhase",
				"openerFallback",
			])
				delete layer.dataset[key];
		},
		{ once: true },
	);

	hotspot(clip.x, clip.y, clip.size);
	stage.hidden = false;
	enter.hidden = true;
	enter.disabled = false;
	layer.dataset.opener = clip.id;
	setPhase("intro");
	audio();
	anime.poster = clip.poster;
	anime.preload = "auto";
	anime.src = clip.src;
	if (!preloaded) {
		video.preload = "auto";
		video.src = lightweight ? `${floralVideo720p}#t=3.2` : floralVideo4k;
	}
	startupTimer = setTimeout(() => {
		if (phase === "intro" && anime.readyState < 2) fallback();
	}, 20000);
	anime.play().catch(() => {
		if (!signal.aborted && phase === "intro") waitForClick();
	});
}
