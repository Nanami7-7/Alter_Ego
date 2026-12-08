import { createIntroCharacterRenderer } from "./intro-character-renderer";

// Keep the room camera fixed. Only the image behind the keyed TV screen changes;
// the original hand, bezel and furniture remain in front of the main animation.
export function createAnyaRoomCompositor(
	anime,
	main,
	stage,
	{ x, y, gateScale, onReady, onError },
) {
	const room = stage.querySelector("[data-anya-room]");
	const screen = room.querySelector("[data-anya-screen]");
	const foreground = room.querySelector("[data-anya-foreground]");
	const context = screen.getContext("2d", { alpha: false });
	if (!context) throw new Error("TV compositing unavailable");
	const listeners = new AbortController();
	const gate = new Image();
	let renderer;
	let disposed = false;
	let foregroundReady = false;
	let backgroundReady = false;
	let presented = false;
	let playingMain = false;
	let videoFrame;
	let animationFrame;
	const left = x - 1028 * gateScale;
	const top = y - 660 * gateScale;
	const width = 2048 * gateScale;
	const height = 1152 * gateScale;
	function stopFrames() {
		if (videoFrame !== undefined) main.cancelVideoFrameCallback(videoFrame);
		if (animationFrame !== undefined) cancelAnimationFrame(animationFrame);
		videoFrame = undefined;
		animationFrame = undefined;
	}
	function dispose() {
		if (disposed) return;
		disposed = true;
		stopFrames();
		listeners.abort();
		renderer?.dispose();
		room.hidden = true;
		delete stage.dataset.roomReady;
		screen.width = screen.height = 1;
	}
	function fail() {
		if (disposed) return;
		dispose();
		onError();
	}
	function ready() {
		if (disposed || presented || !foregroundReady || !backgroundReady) return;
		presented = true;
		room.hidden = false;
		stage.dataset.roomReady = "";
		onReady();
	}
	function draw() {
		if (disposed) return;
		const source = playingMain && main.readyState >= 2 && !main.seeking
			? main
			: backgroundReady ? gate : null;
		if (!source) return;
		try {
			context.fillStyle = "#103839";
			context.fillRect(0, 0, 1280, 720);
			context.drawImage(source, left, top, width, height);
		} catch {
			fail();
		}
	}
	function schedule() {
		if (disposed || !playingMain || main.paused || main.ended) return;
		if (main.requestVideoFrameCallback) {
			if (videoFrame !== undefined) return;
			videoFrame = main.requestVideoFrameCallback(() => {
				videoFrame = undefined;
				draw();
				schedule();
			});
		} else if (animationFrame === undefined) {
			animationFrame = requestAnimationFrame(() => {
				animationFrame = undefined;
				draw();
				schedule();
			});
		}
	}
	const events = { signal: listeners.signal };
	gate.addEventListener("load", () => {
		backgroundReady = true;
		draw();
		ready();
	}, events);
	gate.addEventListener("error", fail, events);
	main.addEventListener("playing", () => {
		if (!playingMain) return;
		draw();
		schedule();
	}, events);
	for (const name of ["seeked", "pause", "ended"])
		main.addEventListener(name, () => { if (playingMain) draw(); }, events);
	try {
		renderer = createIntroCharacterRenderer(anime, foreground, {
			layout: "room",
			onFrame: () => {
				foregroundReady = true;
				ready();
			},
			onError: fail,
		});
		gate.src = "/assets/images/home-truncated/floral-gate.webp";
	} catch (error) {
		dispose();
		throw error;
	}
	return {
		dispose,
		playMain() {
			playingMain = true;
			draw();
			schedule();
		},
	};
}
