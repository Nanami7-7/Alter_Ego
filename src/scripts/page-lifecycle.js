// Callers mount once on first load. Swup and Astro can signal the same swap
// through both hooks and DOM events, sometimes on different animation frames.
export function bindPageLifecycle(setup, cleanup) {
	const page = () => document.getElementById("swup-container") ?? document.body;
	let mounted = page();
	let active = true;
	let frame = null;
	let hooks;
	const controller = new AbortController();
	const { signal } = controller;
	function stop() {
		if (frame !== null) cancelAnimationFrame(frame);
		frame = null;
		if (!active) return;
		active = false;
		mounted = null;
		cleanup();
	}
	function schedule() {
		if (signal.aborted || frame !== null) return;
		frame = requestAnimationFrame(() => {
			frame = null;
			const next = page();
			if (active && mounted === next) return;
			stop();
			mounted = next;
			active = true;
			setup();
		});
	}
	const handlers = [
		["visit:start", stop],
		["content:replace", schedule],
		["page:view", schedule],
	];
	function detach() {
		for (const [name, handler] of handlers) hooks?.off(name, handler);
		hooks = undefined;
	}
	function bindSwup() {
		const next = window.swup?.hooks;
		if (hooks === next) return;
		detach();
		hooks = next;
		for (const [name, handler] of handlers) hooks?.on(name, handler);
	}
	for (const event of ["astro:page-load", "astro:after-swap", "swup:contentReplaced", "swup:page:view"]) {
		document.addEventListener(event, schedule, { signal });
	}
	document.addEventListener("astro:before-swap", stop, { signal });
	document.addEventListener("swup:visit:start", stop, { signal });
	document.addEventListener("swup:enable", bindSwup, { signal });
	bindSwup();
	return () => {
		controller.abort();
		detach();
		stop();
	};
}
