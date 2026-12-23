const transitions = new WeakMap<HTMLDetailsElement, Animation>();

function setSection(
	section: HTMLDetailsElement,
	open: boolean,
	animate = true,
) {
	const previous = transitions.get(section);
	if (
		animate &&
		open === (section.open && !section.hasAttribute("data-closing"))
	)
		return;
	const body = section.querySelector<HTMLElement>(
		":scope > .post-section-body",
	);
	const start = section.open ? body?.getBoundingClientRect().height : 0;
	previous?.cancel();
	transitions.delete(section);
	section.removeAttribute("data-closing");
	if (
		!animate ||
		!body ||
		!body.animate ||
		matchMedia("(prefers-reduced-motion: reduce)").matches
	) {
		section.open = open;
		return;
	}

	// Keep native details open during exit so the browser can still paint the body.
	section.open = true;
	section.toggleAttribute("data-closing", !open);
	const end = open ? body.getBoundingClientRect().height : 0;
	const motion = body.animate(
		{
			height: [`${start}px`, `${end}px`],
			overflow: ["hidden", "hidden"],
		},
		{ duration: 240, fill: "forwards", easing: "cubic-bezier(.22,.7,.3,1)" },
	);
	transitions.set(section, motion);
	void motion.finished.then(
		() => {
			if (transitions.get(section) !== motion) return;
			section.open = open;
			section.removeAttribute("data-closing");
			transitions.delete(section);
			motion.cancel();
		},
		() => {
			// A repeated click or TOC navigation cancelled this transition.
		},
	);
}

export function openPostSection(target: Element): boolean {
	const section = target.closest<HTMLDetailsElement>(
		"details.post-section-fold",
	);
	if (!section) return false;
	// Resolve moving sections before the TOC reads the destination coordinates.
	const changed = !section.open || transitions.has(section);
	section
		.closest(".custom-md")
		?.querySelectorAll<HTMLDetailsElement>("details.post-section-fold")
		.forEach((item) => {
			if (transitions.has(item))
				setSection(item, !item.hasAttribute("data-closing"), false);
		});
	if (!changed) return false;
	section.open = true;
	return true;
}

class PostSectionControls extends HTMLElement {
	private controller?: AbortController;
	private frame = 0;

	connectedCallback() {
		this.controller = new AbortController();
		const { signal } = this.controller;
		this.hidden = false;
		const article = this.closest(".custom-md");
		article?.addEventListener(
			"click",
			(event) => {
				if (!(event.target instanceof Element)) return;
				const action = event.target.closest<HTMLButtonElement>(
					"button[data-fold-action]",
				);
				if (action && this.contains(action)) {
					article
						.querySelectorAll<HTMLDetailsElement>("details.post-section-fold")
						.forEach((section) =>
							setSection(section, action.dataset.foldAction === "expand"),
						);
					return;
				}
				const summary = event.target.closest(
					"details.post-section-fold > summary",
				);
				const section = summary?.parentElement;
				if (
					!(section instanceof HTMLDetailsElement) ||
					event.target.closest("a, button") ||
					event.defaultPrevented
				)
					return;
				event.preventDefault();
				setSection(
					section,
					!section.open || section.hasAttribute("data-closing"),
				);
			},
			{ signal },
		);
		window.addEventListener("hashchange", this.revealHash, { signal });
		this.frame = requestAnimationFrame(this.revealHash);
	}

	disconnectedCallback() {
		this.controller?.abort();
		cancelAnimationFrame(this.frame);
	}

	private revealHash = () => {
		let id: string;
		try {
			id = decodeURIComponent(location.hash.slice(1));
		} catch {
			return;
		}
		if (!id) return;
		const target =
			document.getElementById(id) ??
			this.closest(".custom-md")?.querySelector(
				`[data-section-alias="${CSS.escape(id)}"]`,
			);
		if (target && this.closest(".custom-md")?.contains(target)) {
			if (
				!openPostSection(target) &&
				!target.hasAttribute("data-section-alias")
			)
				return;
			target.scrollIntoView({ block: "start" });
		}
	};
}

export function registerPostSectionControls(): void {
	if (!customElements.get("post-section-controls")) {
		customElements.define("post-section-controls", PostSectionControls);
	}
}
