import { copyContact } from "@/utils/contact-clipboard";
import "@/styles/contact-copy.css";

const contactWindow = window as Window & { __nanamiContactCopyEvents?: AbortController };
contactWindow.__nanamiContactCopyEvents?.abort();
const events = new AbortController();
contactWindow.__nanamiContactCopyEvents = events;
const timers = new WeakMap<HTMLElement, number>();
document.addEventListener("click", async (event) => {
	if (!(event.target instanceof Element)) return;
	const button = event.target.closest<HTMLButtonElement>("[data-contact-copy]");
	const value = button?.dataset.contactCopy;
	if (!button || !value) return;
	const copied = await copyContact(value);
	const toast = button.closest("[data-contact-group]")?.querySelector<HTMLElement>(".contact-copy-toast");
	if (!toast) return;
	toast.textContent = copied ? `${button.dataset.contactLabel || "联系方式"}已复制` : `请手动复制：${value}`;
	toast.style.left = `${button.offsetLeft + button.offsetWidth / 2}px`;
	toast.classList.add("is-visible");
	const previous = timers.get(toast);
	if (previous) window.clearTimeout(previous);
	timers.set(toast, window.setTimeout(() => toast.classList.remove("is-visible"), 2000));
}, { signal: events.signal });
