import { floralVideoSources } from "./floral-video-sources";
import { createFloralVideoRenderer } from "./floral-video-renderer";
import { homeAnimeOpeners, openerPreferenceKey } from "@/config/homeAnimeOpenersConfig";
import { createIntroCharacterRenderer } from "./intro-character-renderer";
import { createAnyaRoomCompositor } from "./home-anya-compositor";

function chooseOpener() {
	const forced = new URLSearchParams(location.search).get("opener");
	const selected = homeAnimeOpeners.find((clip) => clip.id === forced);
	if (selected) return selected;
	try {
		const preferred = localStorage.getItem(openerPreferenceKey);
		const clip = homeAnimeOpeners.find(({ id }) => id === preferred);
		if (clip) return clip;
	} catch {
		/* Restricted storage still permits random rotation. */
	}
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
	const stage = layer.querySelector("[data-floral-opener]");
	const anime = stage.querySelector("[data-anime-video]");
	const character = stage.querySelector("[data-intro-character]");
	const characterPoster = character.querySelector("img");
	const characterCanvas = character.querySelector("canvas");
	const bridge = layer.querySelector("[data-floral-bridge]");
	const enter = stage.querySelector("[data-floral-enter]");
	const volume = layer.querySelector("[data-floral-volume]");
	const level = layer.querySelector("[data-floral-level]");
	const skip = layer.querySelector("[data-skip-petals]");
	const choice = layer.querySelector("[data-floral-sound-choice]");
	const soundActions = choice.querySelector("[data-floral-sound-actions]");
	const download = choice.querySelector("[data-floral-download]");
	const progress = download.querySelector("progress");
	const percent = download.querySelector("[data-floral-download-percent]");
	const downloadStatus = download.querySelector("[data-floral-download-status]");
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
	const mobileComposition = matchMedia("(max-width: 767px)").matches;
	const anya = clip.composition === "anya-room";
	const stationaryRoom = anya && !mobileComposition;
	const characterOnly = clip.composition === "character" || (anya && mobileComposition);
	let anyaRoom;
	let characterRenderer;
	let gateObserver;
	const lightweight =
		new URLSearchParams(location.search).get("quality") === "720p";
	const start = lightweight ? 3.2 : 0;
	let mainRenderer;
	let alpha;
	let downloadController;
	let mediaPrepared = false;
	const objectURLs = [];
	const splitPlayback = !lightweight && new URLSearchParams(location.search).get("renderer") !== "original"
		&& typeof WebGLRenderingContext !== "undefined" && !!video.requestVideoFrameCallback;

	function configureMainRenderer() {
		if (!splitPlayback || mainRenderer) return;
		alpha = document.createElement("video");
		alpha.preload = "auto";
		alpha.playsInline = true;
		alpha.muted = true;
		try {
			mainRenderer = createFloralVideoRenderer(video, layer.querySelector("[data-floral-canvas]"), alpha, {
				signal, original: floralVideoSources.original,
			});
		} catch {
			/* Use the native transparent video when GPU compositing is unavailable. */
		}
	}

	async function prepareMedia(downloadSignal) {
		// CSS and the room compositor reuse this same static frame only after opt-in.
		layer.dataset.mediaRequested = "";
		configureMainRenderer();
		const mainSource = lightweight ? floralVideoSources.lightweight
			: mainRenderer ? floralVideoSources.color : floralVideoSources.original;
		const characterSource = (mobileComposition && clip.mobileSrc) || clip.src;
		const sources = [
			{ media: anime, url: characterSource, mime: "video/mp4", received: 0, size: 0 },
			{ media: video, url: mainSource, mime: "video/webm", received: 0, size: 0 },
		];
		if (mainRenderer)
			sources.push({ media: alpha, url: floralVideoSources.alpha, mime: "video/webm", received: 0, size: 0 });

		function showProgress() {
			if (downloadSignal.aborted || !sources.every(({ size }) => size > 0)) return;
			const size = sources.reduce((sum, source) => sum + source.size, 0);
			const received = sources.reduce((sum, source) => sum + source.received, 0);
			progress.value = Math.min(99, Math.floor(received / size * 100));
			percent.textContent = `${progress.value}%`;
		}

		const files = await Promise.all(sources.map(async (source) => {
			const response = await fetch(source.url, { signal: downloadSignal, priority: "low" });
			if (!response.ok || !response.body)
				throw new Error(`Intro download failed (${response.status})`);
			if (!response.headers.get("content-encoding"))
				source.size = Number(response.headers.get("content-length"));
			showProgress();
			const reader = response.body.getReader();
			const chunks = [];
			try {
				while (true) {
					const { done, value } = await reader.read();
					if (done) break;
					chunks.push(value);
					source.received += value.byteLength;
					showProgress();
				}
			} finally {
				reader.releaseLock();
			}
			if (!source.received) throw new Error("Empty intro media response");
			return new Blob(chunks, { type: source.mime });
		}));
		downloadSignal.throwIfAborted();
		const readiness = sources.map(({ media }) => new Promise((resolve, reject) => {
			const listeners = new AbortController();
			const options = { signal: listeners.signal };
			const finish = (error) => {
				listeners.abort();
				if (error) reject(error);
				else resolve();
			};
			media.addEventListener("loadeddata", () => finish(), options);
			media.addEventListener("error", () => finish(new Error("Intro media decode failed")), options);
			downloadSignal.addEventListener("abort", () => finish(downloadSignal.reason), options);
		}));
		for (const [index, { media }] of sources.entries()) {
			const url = URL.createObjectURL(files[index]);
			objectURLs.push(url);
			media.preload = "auto";
			media.src = media === video && lightweight ? `${url}#t=3.2` : url;
		}
		progress.value = 100;
		percent.textContent = "100%";
		downloadStatus.textContent = "下载完成，正在准备播放…";
		await Promise.all(readiness);
		downloadSignal.throwIfAborted();
		mediaPrepared = true;
	}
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
			layer.setAttribute("aria-describedby", "floral-sound-description floral-settings-hint");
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
	function fullScreenHotspot() {
		const { width, height } = layer.getBoundingClientRect();
		const fit = Math.max(width / 2048, height / 1152);
		// Same centre/cover geometry as the original gate, including portrait crops.
		stage.style.setProperty("--branch-x", `${width / 2 + 4 * fit}px`);
		stage.style.setProperty("--branch-y", `${height / 2 + 84 * fit}px`);
		stage.style.setProperty("--branch-size", `${470.4 * fit}px`);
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
		// Prepare the hidden homepage while the character is stationary. Avoid
		// starting font/layout work at the first transparent 4K video frame.
		document.documentElement.removeAttribute("data-floral-loading");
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
		anime.load();
		characterRenderer?.dispose();
		anyaRoom?.dispose();
		anyaRoom = undefined;
		delete layer.dataset.anyaRoomPlaying;
		delete layer.dataset.roomReleased;
		character.hidden = true;
		stage.dataset.composition = "character";
		fullScreenHotspot();
		gateObserver ??= new ResizeObserver(fullScreenHotspot);
		gateObserver.observe(layer);
		if (activated) document.documentElement.removeAttribute("data-floral-loading");
		setPhase(activated ? "waiting" : "sound-choice");
		layer.dataset.openerFallback = "";
		enter.hidden = !activated;
		enter.disabled = false;
		delete layer.dataset.bufferPercent;
	}
	function releaseRoom() {
		if (!anyaRoom || layer.hasAttribute("data-room-released")) return;
		layer.dataset.roomReleased = "";
		const effect = stage.animate([{ opacity: 1 }, { opacity: 0 }], {
			duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 120 : 550,
			easing: "ease-in-out",
			fill: "forwards",
		});
		transitions.add(effect);
		effect.finished.then(() => {
			if (signal.aborted) return;
			anyaRoom?.dispose();
			anyaRoom = undefined;
			stage.hidden = true;
			effect.cancel();
			transitions.delete(effect);
		}).catch(() => { /* Shared skip/abort cleanup cancels this fade. */ });
	}
	function reveal(time) {
		// Flowers cover the camera change. Until this point the room never zooms.
		if (phase === "main" && stationaryRoom && time >= revealTime - 0.55)
			releaseRoom();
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
	// Character layers keep the original camera. Legacy composites match the
	// same 2048x1152 gate coordinates during their transition.
	async function moveIntoBranch() {
		if (layer.hasAttribute("data-opener-fallback")) {
			bridge.hidden = false;
			return;
		}
		if (anya) {
			// Desktop plays inside the stationary TV. Mobile keeps its character
			// until a real main frame is underneath; neither path scales the gate.
			if (!stationaryRoom || !anyaRoom) bridge.hidden = false;
			return;
		}
		if (clip.composition === "fixed-gate") {
			// The clip and bridge share the main video's centred cover projection.
			// Only the character fades away: no camera movement at the handoff.
			bridge.hidden = false;
			const effect = stage.animate([{ opacity: 1 }, { opacity: 0 }], {
				duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 120 : 380,
				easing: "ease-out",
				fill: "forwards",
			});
			transitions.add(effect);
			try {
				await effect.finished;
			} catch {
				// Skip or route change uses the shared abort cleanup.
			}
			return;
		}
		if (characterOnly) {
			// Only the character fades. The gate stays at the main video's framing.
			bridge.hidden = false;
			if (character.hidden) return;
			const effect = character.animate([{ opacity: 1 }, { opacity: 0 }], {
				duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 120 : 420,
				easing: "ease-out",
				fill: "forwards",
			});
			transitions.add(effect);
			try {
				await effect.finished;
			} catch {
				// Skip/route changes use the shared abort cleanup.
			}
			return;
		}
		const bounds = layer.getBoundingClientRect();
		const frame = stage.getBoundingClientRect();
		const fit = Math.max(bounds.width / 2048, bounds.height / 1152);
		const compositeScale = clip.gateScale;
		const ratio = (compositeScale * frame.width) / 1280 / fit;
		const targetX = bounds.width / 2 + 4 * fit;
		const targetY = bounds.height / 2 + 84 * fit;
		const left = frame.left - bounds.left;
		const top = frame.top - bounds.top;
		const sourceX = left + (clip.x * frame.width) / 1280;
		const sourceY = top + (clip.y * frame.height) / 720;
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
				else if (primed && video.readyState >= 2 && !video.seeking && (!mainRenderer || mainRenderer.ready())) done(true);
			};
			for (const event of ["loadeddata", "canplay", "seeked", "error"])
				{
					video.addEventListener(event, check, { signal: readyEvents.signal });
					alpha?.addEventListener(event, check, { signal: readyEvents.signal });
				}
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
			if (stationaryRoom && anyaRoom) {
				layer.dataset.anyaRoomPlaying = "";
				anyaRoom.playMain();
			}
			await (mainRenderer ? mainRenderer.play() : video.play());
			if (signal.aborted) return;
			if (!(await waitForPresentedFrame()))
				throw new Error("Main video frame not presented");
			if (signal.aborted) return;
			setPhase("main");
			bridge.hidden = true;
			for (const effect of transitions) effect.cancel();
			transitions.clear();
			delete layer.dataset.bufferPercent;
			if (video.requestVideoFrameCallback)
				mainFrame = video.requestVideoFrameCallback(onMainFrame);
			if (stationaryRoom && anyaRoom) return;
			if (anya && characterOnly && !character.hidden) {
				stage.dataset.mainUnderlay = "";
				const effect = character.animate([{ opacity: 1 }, { opacity: 0 }], {
					duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 120 : 350,
					easing: "ease-out",
					fill: "forwards",
				});
				transitions.add(effect);
				try { await effect.finished; } catch { return; }
				if (signal.aborted) return;
				effect.cancel();
				transitions.delete(effect);
			}
			characterRenderer?.dispose();
			character.hidden = true;
			stage.hidden = true;
		} catch {
			if (signal.aborted) return;
			for (const effect of transitions) effect.cancel();
			transitions.clear();
			bridge.hidden = true;
			if (mainRenderer) mainRenderer.reset(start);
			else { video.pause(); video.currentTime = start; }
			delete layer.dataset.playing;
			delete layer.dataset.anyaRoomPlaying;
			delete layer.dataset.roomReleased;
			delete stage.dataset.mainUnderlay;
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
	async function chooseSound(useSound) {
		if (signal.aborted || phase !== "sound-choice" || downloadController) return;
		if (mediaPrepared) {
			beginWithSound(useSound);
			return;
		}
		const controller = new AbortController();
		downloadController = controller;
		const timeout = setTimeout(() => controller.abort(), 90_000);
		soundError.hidden = true;
		progress.removeAttribute("value");
		percent.textContent = "";
		downloadStatus.textContent = "正在下载开场动画…";
		soundActions.hidden = true;
		download.hidden = false;
		directEntry.focus({ preventScroll: true });
		try {
			await prepareMedia(controller.signal);
		} catch {
			controller.abort();
			if (signal.aborted) return;
			for (const media of [video, anime, alpha].filter(Boolean)) {
				media.pause();
				media.removeAttribute("src");
				media.load();
			}
			for (const url of objectURLs.splice(0)) URL.revokeObjectURL(url);
			soundError.textContent = "动画加载失败，请重试，或直接进入。";
			soundError.hidden = false;
		} finally {
			clearTimeout(timeout);
			downloadController = undefined;
			if (!signal.aborted) {
				download.hidden = true;
				soundActions.hidden = false;
				if (!mediaPrepared) focusSoundChoice();
			}
		}
		if (mediaPrepared) beginWithSound(useSound);
	}
	function beginWithSound(useSound) {
		if (signal.aborted || phase !== "sound-choice") return;
		activated = true;
		muted = !useSound;
		soundError.hidden = true;
		rememberSound();
		choice.hidden = true;
		volume.disabled = false;
		level.disabled = false;
		setPhase("intro");
		audio();
		skip.focus({ preventScroll: true });
		if (!openerPrepared) prepareOpener();
		if (layer.hasAttribute("data-opener-fallback")) {
			fallback();
			return;
		}
		startupTimer = setTimeout(() => {
			if (phase === "intro") fallback();
		}, 20000);
		// A retry calls play() directly from the click with the downloaded media.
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
			soundError.textContent = "动画已下载，请再点一次播放，或选择静音进入。";
			soundError.hidden = false;
			volume.disabled = true;
			level.disabled = true;
			focusSoundChoice();
		});
	}
	soundOn.addEventListener("click", () => chooseSound(true), events);
	soundOff.addEventListener("click", () => chooseSound(false), events);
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
				mainPrimed = (mainRenderer ? mainRenderer.prime(start) : video.play())
					.then(() => {
						if (signal.aborted) return;
						if (!mainRenderer) { video.pause(); video.currentTime = start; }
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
			else if (phase === "intro" || phase === "waiting") fallback();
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
			downloadController?.abort();
			clearTimeout(startupTimer);
			clearTimeout(readinessTimer);
			for (const effect of transitions) effect.cancel();
			transitions.clear();
			bridge.hidden = true;
			mainRenderer?.dispose();
			characterRenderer?.dispose();
			anyaRoom?.dispose();
			anyaRoom = undefined;
			gateObserver?.disconnect();
			character.hidden = true;
			characterPoster.removeAttribute("src");
			delete character.dataset.ready;
			delete stage.dataset.composition;
			delete stage.dataset.mainUnderlay;
			stage.style.removeProperty("--anya-room-poster");
			stopAnimeFrame();
			if (mainFrame !== undefined) video.cancelVideoFrameCallback(mainFrame);
			for (const media of [video, anime]) {
				media.pause();
				media.removeAttribute("src");
				media.removeAttribute("poster");
				media.load();
			}
			for (const url of objectURLs) URL.revokeObjectURL(url);
			download.hidden = true;
			soundActions.hidden = false;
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
				"mediaRequested",
				"playing",
				"reveal",
				"opener",
				"openerPhase",
				"openerFallback",
				"anyaRoomPlaying",
				"roomReleased",
			])
				delete layer.dataset[key];
		},
		{ once: true },
	);

	stage.dataset.composition = characterOnly ? "character" : clip.composition || "composite";
	stage.hidden = false;
	if (characterOnly) {
		fullScreenHotspot();
		gateObserver = new ResizeObserver(fullScreenHotspot);
		gateObserver.observe(layer);
	} else hotspot(clip.x, clip.y, clip.size);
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
	let openerPrepared = false;
	function prepareOpener() {
		openerPrepared = true;
		if (characterOnly) {
			character.hidden = false;
			characterPoster.src = (mobileComposition && clip.mobilePoster) || clip.poster;
			try {
				characterRenderer = createIntroCharacterRenderer(anime, characterCanvas, {
					layout: anya ? "vertical" : "horizontal",
					onFrame: () => {
						if (!character.hasAttribute("data-ready")) character.dataset.ready = "";
					},
					onError: fallback,
				});
			} catch {
				fallback();
			}
		}
		if (stationaryRoom) {
			stage.style.setProperty("--anya-room-poster", `url("${clip.poster}")`);
			try {
				anyaRoom = createAnyaRoomCompositor(anime, video, stage, {
					...clip,
					onReady: () => {},
					onError: () => { if (phase === "main") releaseRoom(); else fallback(); },
				});
			} catch {
				fallback();
			}
		}
	}
}
