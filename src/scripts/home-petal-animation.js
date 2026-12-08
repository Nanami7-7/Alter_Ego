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
	const bridge = layer.querySelector("[data-floral-bridge]");
	const enter = stage.querySelector("[data-floral-enter]");
	const volume = layer.querySelector("[data-floral-volume]");
	const level = layer.querySelector("[data-floral-level]");
	const skip = layer.querySelector("[data-skip-petals]");
	const choice = layer.querySelector("[data-floral-sound-choice]");
	const soundOn = choice.querySelector("[data-floral-sound-on]");
	const soundOff = choice.querySelector("[data-floral-sound-off]");
	const soundError = choice.querySelector("[data-floral-sound-error]");
	const directEntry = choice.querySelector("[data-floral-direct-entry]");
	const soundPreferenceKey = "ae:intro-sound:v1";
	let preferredSound = "on";
	try {
		if (localStorage.getItem(soundPreferenceKey) === "off") preferredSound = "off";
	} catch {
		/* Storage may be blocked; every entry still works without it. */
	}
	choice.dataset.soundPreference = preferredSound;
	const focusSoundChoice = () => {
		(preferredSound === "off" ? soundOff : soundOn).focus({ preventScroll: true });
	};
	function rememberSound() {
		preferredSound = muted ? "off" : "on";
		choice.dataset.soundPreference = preferredSound;
		try {
			localStorage.setItem(soundPreferenceKey, preferredSound);
		} catch {
			/* Remembering a preference is optional, never a playback requirement. */
		}
	}
	const clip = chooseOpener();
	const lightweight =
		new URLSearchParams(location.search).get("quality") === "720p";
	const start = lightweight ? 3.2 : 0;
	const revealTime = lightweight ? 317 / 30 : (437 + 18) / 60;
	let phase = "sound-choice";
	let amount = 1;
	let muted = preferredSound === "off";
	let activated = false;
	let busy = false;
	let mainPrimed = Promise.resolve();
	let animeFrame;
	let mainFrame;
	let startupTimer;
	const transitions = new Set();
	let readinessTimer;
	const events = { signal };
	function setPhase(next) {
		phase = next;
		layer.dataset.openerPhase = next;
		if (next === "sound-choice") {
			layer.setAttribute("aria-labelledby", "floral-sound-title");
			layer.setAttribute("aria-describedby", "floral-sound-description");
		} else {
			layer.removeAttribute("aria-labelledby");
			layer.removeAttribute("aria-describedby");
		}
	}
	function audio() {
		video.volume = ["transition", "main"].includes(phase) ? amount : 0;
		anime.volume = amount;
		video.muted = !activated || muted;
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
		setPhase(activated ? "waiting" : "sound-choice");
		layer.dataset.openerFallback = "";
		enter.hidden = !activated;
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
	// Both pictures use the same gate image. Match its 2048x1152 source
	// coordinates before zooming so the branch stays in one continuous place.
	async function moveIntoBranch() {
		const bounds = layer.getBoundingClientRect();
		const frame = stage.getBoundingClientRect();
		const fit = Math.max(bounds.width / 2048, bounds.height / 1152);
		const fallbackGate = layer.hasAttribute("data-opener-fallback");
		const compositeScale = fallbackGate ? 1280 / 2048 : clip.gateScale;
		const ratio = (compositeScale * frame.width) / 1280 / fit;
		const targetX = bounds.width / 2 + 4 * fit;
		const targetY = bounds.height / 2 + 84 * fit;
		const left = frame.left - bounds.left;
		const top = frame.top - bounds.top;
		const sourceX = left + ((fallbackGate ? 643 : clip.x) * frame.width) / 1280;
		const sourceY = top + ((fallbackGate ? 412 : clip.y) * frame.height) / 720;
		const x = sourceX - ratio * targetX;
		const y = sourceY - ratio * targetY;
		const zoom = 1 / ratio;
		const dx = targetX - left - zoom * (sourceX - left);
		const dy = targetY - top - zoom * (sourceY - top);
		const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
		const options = {
			duration: reduced ? 160 : 820,
			easing: "cubic-bezier(.4,0,.2,1)",
			fill: "forwards",
		};
		bridge.hidden = false;
		const effects = [
			bridge.animate(
				[
					{
						transform: reduced
							? "none"
							: `matrix(${ratio},0,0,${ratio},${x},${y})`,
						opacity: 0,
					},
					{ opacity: 1, offset: 0.32 },
					{ transform: "none", opacity: 1 },
				],
				options,
			),
			stage.animate(
				[
					{ transform: "translate(-50%, -50%)", opacity: 1 },
					{ opacity: 1, offset: 0.18 },
					{ opacity: 0, offset: 0.78 },
					{
						transform: reduced
							? "translate(-50%, -50%)"
							: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(${zoom})`,
						opacity: 0,
					},
				],
				options,
			),
		];
		for (const effect of effects) transitions.add(effect);
		try {
			await Promise.all(effects.map((effect) => effect.finished));
		} catch {
			// Skip/route changes cancel both animations via the abort handler.
		}
	}
	function waitForMainFrame() {
		return new Promise((resolve) => {
			const readyEvents = new AbortController();
			let primed = false;
			let settled = false;
			const done = (ready) => {
				if (settled) return;
				settled = true;
				clearTimeout(readinessTimer);
				readyEvents.abort();
				resolve(ready);
			};
			const check = () => {
				if (signal.aborted || video.error) done(false);
				else if (primed && video.readyState >= 2 && !video.seeking) done(true);
			};
			for (const event of ["loadeddata", "canplay", "seeked", "error"])
				video.addEventListener(event, check, { signal: readyEvents.signal });
			signal.addEventListener("abort", () => done(false), {
				once: true,
				signal: readyEvents.signal,
			});
			readinessTimer = setTimeout(() => done(false), 15000);
			mainPrimed.then(() => {
				primed = true;
				check();
			});
			check();
		});
	}
	function waitForPresentedFrame() {
		return new Promise((resolve) => {
			const listeners = new AbortController();
			let frame;
			let paint;
			let settled = false;
			const done = (ready) => {
				if (settled) return;
				settled = true;
				clearTimeout(readinessTimer);
				listeners.abort();
				if (frame !== undefined) video.cancelVideoFrameCallback(frame);
				if (paint !== undefined) cancelAnimationFrame(paint);
				resolve(ready);
			};
			// play() can resolve before a frame reaches the compositor. Keep the
			// matching bridge over the video until its first frame is submitted.
			if (video.requestVideoFrameCallback) {
				frame = video.requestVideoFrameCallback(() => {
					paint = requestAnimationFrame(() => done(true));
				});
			} else {
				paint = requestAnimationFrame(() => {
					paint = requestAnimationFrame(() => done(video.readyState >= 2));
				});
			}
			video.addEventListener("error", () => done(false), {
				signal: listeners.signal,
			});
			signal.addEventListener("abort", () => done(false), {
				once: true,
				signal: listeners.signal,
			});
			readinessTimer = setTimeout(() => done(false), 5000);
			if (signal.aborted) done(false);
		});
	}
	async function startMain() {
		if (signal.aborted || ["preparing", "transition", "main"].includes(phase))
			return;
		setPhase("preparing");
		enter.hidden = false;
		enter.disabled = true;
		anime.pause();
		try {
			if (!(await waitForMainFrame()))
				throw new Error("Main video frame unavailable");
			if (signal.aborted) return;
			enter.hidden = true;
			setPhase("transition");
			await moveIntoBranch();
			if (signal.aborted) return;
			// The bridge is now exactly the main video's first frame at full size.
			// Start its clock only here, instead of losing the opening during a fade.
			audio();
			layer.dataset.playing = "";
			await video.play();
			if (signal.aborted) return;
			if (!(await waitForPresentedFrame()))
				throw new Error("Main video frame not presented");
			if (signal.aborted) return;
			setPhase("main");
			stage.hidden = true;
			bridge.hidden = true;
			for (const effect of transitions) effect.cancel();
			transitions.clear();
			delete layer.dataset.bufferPercent;
			if (video.requestVideoFrameCallback)
				mainFrame = video.requestVideoFrameCallback(onMainFrame);
		} catch {
			if (signal.aborted) return;
			for (const effect of transitions) effect.cancel();
			transitions.clear();
			bridge.hidden = true;
			video.pause();
			video.currentTime = start;
			delete layer.dataset.playing;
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
	function beginWithSound(useSound) {
		if (signal.aborted || phase !== "sound-choice") return;
		activated = true;
		muted = !useSound;
		rememberSound();
		choice.hidden = true;
		volume.disabled = false;
		level.disabled = false;
		setPhase("intro");
		audio();
		skip.focus({ preventScroll: true });
		if (layer.hasAttribute("data-opener-fallback")) {
			fallback();
			return;
		}
		startupTimer = setTimeout(() => {
			if (phase === "intro" && anime.readyState < 2) fallback();
		}, 20000);
		// Keep play() synchronous with this real click; consent alone cannot
		// grant autoplay permission for a future visit or a different element.
		anime.play().catch(() => {
			if (signal.aborted || phase !== "intro") return;
			if (anime.error) {
				fallback();
				return;
			}
			clearTimeout(startupTimer);
			setPhase("sound-choice");
			activated = false;
			audio();
			choice.hidden = false;
			soundError.hidden = false;
			volume.disabled = true;
			level.disabled = true;
			focusSoundChoice();
		});
	}
	soundOn.addEventListener("click", () => beginWithSound(true), events);
	soundOff.addEventListener("click", () => beginWithSound(false), events);
	// Reuse the normal completion/abort path. Skipping must not persist a
	// permanent opt-out or overwrite the sound preference.
	directEntry.addEventListener("click", onComplete, events);
	level.addEventListener(
		"input",
		() => {
			const value = Number(level.value) / 100;
			if (value > 0) amount = value;
			muted = value === 0;
			rememberSound();
			audio();
		},
		events,
	);
	volume.addEventListener(
		"click",
		() => {
			muted = !muted;
			rememberSound();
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
				// Unlock playback without leaking the main soundtrack under the character tail.
				video.volume = 0;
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
			if (["main", "transition", "preparing", "waiting-main"].includes(phase))
				onComplete();
		},
		events,
	);
	signal.addEventListener(
		"abort",
		() => {
			clearTimeout(startupTimer);
			clearTimeout(readinessTimer);
			for (const effect of transitions) effect.cancel();
			transitions.clear();
			bridge.hidden = true;
			stopAnimeFrame();
			if (mainFrame !== undefined) video.cancelVideoFrameCallback(mainFrame);
			for (const media of [video, anime]) {
				media.pause();
				media.removeAttribute("src");
				media.removeAttribute("poster");
				media.load();
			}
			stage.hidden = true;
			layer.removeAttribute("aria-labelledby");
			layer.removeAttribute("aria-describedby");
			choice.hidden = true;
			soundError.hidden = true;
			volume.disabled = false;
			level.disabled = false;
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
	setPhase("sound-choice");
	choice.hidden = false;
	soundError.hidden = true;
	volume.disabled = true;
	level.disabled = true;
	audio();
	focusSoundChoice();
	anime.poster = clip.poster;
	anime.preload = "auto";
	anime.src = clip.src;
	if (!preloaded) {
		video.preload = "auto";
		video.src = lightweight ? `${floralVideo720p}#t=3.2` : floralVideo4k;
	}
}
