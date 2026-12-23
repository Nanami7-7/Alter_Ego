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
	const start =
		animate && section.open ? body?.getBoundingClientRect().height : 0;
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

const loads = new WeakMap<
	HTMLDetailsElement,
	{ controller: AbortController; ready: Promise<boolean> }
>();

function loadSection(section: HTMLDetailsElement): Promise<boolean> {
	const body = section.querySelector<HTMLElement>(
		":scope > [data-section-src]",
	);
	const url = body?.dataset.sectionSrc;
	if (!body || !url) return Promise.resolve(true);
	const active = loads.get(section);
	if (active) return active.ready;
	const controller = new AbortController();
	const { signal } = controller;
	const status = document.createElement("p");
	status.setAttribute("role", "status");
	status.textContent = "正在加载本节…";
	body.querySelector("[role=status]")?.remove();
	body.prepend(status);
	body.setAttribute("aria-busy", "true");
	const timeout = window.setTimeout(() => controller.abort("timeout"), 30000);
	const ready = (async () => {
		try {
			if (!/^\/_astro\/post-section-[a-f0-9]{24}\.html$/.test(url))
				throw new Error();
			const response = await fetch(url, {
				signal,
				mode: "same-origin",
				redirect: "error",
			});
			if (!response.ok) throw new Error();
			const text = await response.text();
			if (signal.aborted || !section.isConnected) return false;
			const page = new DOMParser().parseFromString(text, "text/html");
			const main = page.querySelector("body > main[data-post-section]");
			if (!main || main.querySelector("script")) throw new Error();
			// Insert a single subtree so code-copy and highlighting observers can
			// initialize their descendants without rescanning the document.
			const article = document.createElement("div");
			article.append(...Array.from(main.childNodes));
			body.replaceChildren(article);
			delete body.dataset.sectionSrc;
			body.dispatchEvent(new Event("post-section-loaded", { bubbles: true }));
			return true;
		} catch {
			if (!signal.aborted || signal.reason === "timeout") {
				status.textContent = "本节加载失败。";
				const retry = document.createElement("button");
				retry.type = "button";
				retry.textContent = "重试";
				retry.onclick = () => void loadSection(section);
				status.append(retry);
			}
			return false;
		} finally {
			clearTimeout(timeout);
			if (loads.get(section)?.controller === controller) {
				loads.delete(section);
				body.removeAttribute("aria-busy");
			}
		}
	})();
	loads.set(section, { controller, ready });
	return ready;
}

function cancelLoad(section: HTMLDetailsElement) {
	loads.get(section)?.controller.abort();
	loads.delete(section);
	section.querySelector("[data-section-src]")?.removeAttribute("aria-busy");
}

// A deep link initially points to a lightweight heading in the outline.
// After loading, return the real heading, never the detached placeholder.
export async function openPostSection(
	target: HTMLElement,
): Promise<HTMLElement | null> {
	const section = target.closest<HTMLDetailsElement>(
		"details.post-section-fold",
	);
	if (!section) return target;
	section
		.closest(".custom-md")
		?.querySelectorAll<HTMLDetailsElement>("details.post-section-fold")
		.forEach((item) => {
			if (transitions.has(item))
				setSection(item, !item.hasAttribute("data-closing"), false);
		});
	section.open = true;
	const loaded = await loadSection(section);
	if (!section.open || !section.isConnected) return null;
	if (!loaded) return section;
	return target.isConnected
		? target
		: section.querySelector<HTMLElement>(`#${CSS.escape(target.id)}`);
}

class PostSectionControls extends HTMLElement {
	private controller?: AbortController;
	private frame = 0;
	private batch = 0;
	private article: Element | null = null;

	private get sections() {
		return (
			this.article?.querySelectorAll<HTMLDetailsElement>(
				"details.post-section-fold",
			) ?? []
		);
	}

	connectedCallback() {
		this.controller = new AbortController();
		const { signal } = this.controller;
		this.hidden = false;
		const article = this.closest(".custom-md");
		if (!article) return;
		this.article = article;
		article.addEventListener(
			"click",
			(event) => {
				if (!(event.target instanceof Element)) return;
				const action = event.target.closest<HTMLButtonElement>(
					"button[data-fold-action]",
				);
				if (action && this.contains(action)) {
					void this.toggleAll(action.dataset.foldAction === "expand");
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
				this.batch++;
				const open = !section.open || section.hasAttribute("data-closing");
				if (!open) cancelLoad(section);
				setSection(section, open, !section.querySelector("[data-section-src]"));
				if (open) void loadSection(section);
			},
			{ signal },
		);
		window.addEventListener("hashchange", this.revealHash, { signal });
		this.frame = requestAnimationFrame(this.revealHash);
	}

	private async toggleAll(open: boolean) {
		const batch = ++this.batch;
		if (!open) {
			for (const section of this.sections) {
				cancelLoad(section);
				setSection(section, false, false);
			}
			return;
		}
		for (const section of this.sections) {
			if (batch !== this.batch) return;
			setSection(section, true, false);
			if (!section.querySelector(":scope > [data-section-src]")) continue;
			await loadSection(section);
			await new Promise<void>((resolve) =>
				requestAnimationFrame(() => resolve()),
			);
		}
	}

	disconnectedCallback() {
		this.batch++;
		this.controller?.abort();
		this.sections.forEach(cancelLoad);
		this.article = null;
		cancelAnimationFrame(this.frame);
	}

	private revealHash = async () => {
		const hash = location.hash;
		let id: string;
		try {
			id = decodeURIComponent(hash.slice(1));
		} catch {
			return;
		}
		if (!id) return;
		const article = this.closest(".custom-md");
		const target = article?.querySelector<HTMLElement>(
			`#${CSS.escape(id)}, [data-section-alias="${CSS.escape(id)}"]`,
		);
		if (!target?.closest(".post-section-fold")) return;
		const heading = await openPostSection(target);
		if (this.isConnected && location.hash === hash)
			heading?.scrollIntoView({ block: "start" });
	};
}

export function registerPostSectionControls(): void {
	if (!customElements.get("post-section-controls")) {
		customElements.define("post-section-controls", PostSectionControls);
	}
}
