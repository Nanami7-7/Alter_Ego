const triggerSelector = ".about-card-trigger";
const cardSelector = ".about-inline-card";
let hoveredCard: HTMLElement | null = null;
let closeTimer: number | undefined;

function positionCard(card: HTMLElement, trigger: HTMLElement): void {
	const anchor = trigger.getBoundingClientRect();
	const { height, width } = card.getBoundingClientRect();
	const viewportWidth = document.documentElement.clientWidth;
	const padding = 12;
	const gap = 8;
	const below = anchor.bottom + gap;
	const above = anchor.top - gap - height;
	const left = Math.max(padding, Math.min(anchor.left, viewportWidth - width - padding));
	const triggers = trigger.closest(".about-markdown")?.querySelectorAll(triggerSelector) ?? [];
	const otherAnchors = Array.from(triggers)
		.filter((other) => other !== trigger)
		.map((other) => other.getBoundingClientRect());
	const overlapsTrigger = (top: number): boolean => otherAnchors.some((other) =>
		other.right > left && other.left < left + width &&
		other.bottom > top && other.top < top + height,
	);
	const placeAbove = above >= padding && (
		below + height > window.innerHeight - padding ||
		(overlapsTrigger(below) && !overlapsTrigger(above))
	);
	const top = placeAbove ? above : Math.max(padding, Math.min(below, window.innerHeight - height - padding));

	card.style.left = `${left}px`;
	card.style.top = `${top}px`;
	card.style.setProperty("--about-card-pointer", `${Math.min(width - 20, Math.max(20, anchor.left + anchor.width / 2 - left))}px`);
	card.classList.toggle("about-inline-card--above", placeAbove);
}

function positionOpenCard(): void {
	const card = document.querySelector<HTMLElement>(`${cardSelector}:popover-open`);
	if (!card) return;
	const trigger = document.querySelector<HTMLElement>(`${triggerSelector}[popovertarget="${CSS.escape(card.id)}"]`);
	if (trigger) positionCard(card, trigger);
}

function hoverPart(target: EventTarget | null): HTMLElement | null {
	return target instanceof Element ? target.closest<HTMLElement>(`${triggerSelector}, ${cardSelector}`) : null;
}

document.addEventListener("pointerover", (event) => {
	if (event.pointerType !== "mouse") return;
	const part = hoverPart(event.target);
	if (!part || part === hoverPart(event.relatedTarget)) return;
	window.clearTimeout(closeTimer);
	if (!part.matches(triggerSelector)) return;
	const card = document.getElementById(part.getAttribute("popovertarget") ?? "");
	if (card?.showPopover && !card.matches(":popover-open")) {
		card.showPopover();
		hoveredCard = card;
		positionCard(card, part);
	}
});

document.addEventListener("pointerout", (event) => {
	if (event.pointerType !== "mouse" || !hoveredCard) return;
	const part = hoverPart(event.target);
	const nextPart = hoverPart(event.relatedTarget);
	if (!part || part === nextPart || nextPart === hoveredCard) return;
	const card = hoveredCard;
	window.clearTimeout(closeTimer);
	closeTimer = window.setTimeout(() => {
		if (card.matches(":popover-open")) card.hidePopover();
		if (hoveredCard === card) hoveredCard = null;
	}, 180);
});

document.addEventListener("click", (event) => {
	const trigger = hoverPart(event.target);
	if (!hoveredCard || trigger?.getAttribute("popovertarget") !== hoveredCard.id) return;
	// A click keeps a card that the mouse already opened visible.
	event.preventDefault();
	window.clearTimeout(closeTimer);
	hoveredCard = null;
});

document.addEventListener("toggle", (event) => {
	const card = event.target;
	if (!(card instanceof HTMLElement) || !card.matches(cardSelector)) return;
	if (card.matches(":popover-open")) positionOpenCard();
	else if (hoveredCard === card) hoveredCard = null;
}, true);

window.addEventListener("resize", positionOpenCard);
window.addEventListener("scroll", positionOpenCard, { passive: true });
