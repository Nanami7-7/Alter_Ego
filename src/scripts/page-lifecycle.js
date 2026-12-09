// Processed page scripts run once. Reconnect their UI on Swup/Astro navigation.
export function bindPageLifecycle(setup, cleanup) {
	let frame = 0;
	let boundSwup;
	const schedule = () => {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(() => {
			frame = 0;
			setup();
		});
	};
	const stop = () => {
		cancelAnimationFrame(frame);
		frame = 0;
		cleanup();
	};
	const bindSwup = () => {
		const swup = window.swup;
		if (!swup?.hooks || boundSwup === swup) return;
		swup.hooks.on("visit:start", stop);
		swup.hooks.on("content:replace", schedule);
		swup.hooks.on("page:view", schedule);
		boundSwup = swup;
	};
	for (const event of ["astro:page-load", "astro:after-swap", "swup:contentReplaced", "swup:page:view"]) {
		document.addEventListener(event, schedule);
	}
	document.addEventListener("astro:before-swap", stop);
	document.addEventListener("swup:visit:start", stop);
	document.addEventListener("swup:enable", bindSwup);
	bindSwup();
}
