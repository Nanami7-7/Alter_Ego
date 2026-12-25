export const sampleTime = (timestamp) =>
	new Date(timestamp).toLocaleString("zh-CN", {
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hour12: false,
	});

// Keep a single live region and a keyboard-accessible retry button per data source.
export function feedback(root, key, label, retry) {
	let box = root.querySelector(`:scope > [data-feedback="${key}"]`);
	if (!box) {
		box = document.createElement("div");
		box.dataset.feedback = key;
		box.className = "service-feedback";
		box.hidden = true;
		const status = document.createElement("span");
		status.setAttribute("role", "status");
		const button = document.createElement("button");
		button.type = "button";
		button.className = "service-retry";
		box.append(status, button);
		root.append(box);
	}
	const button = box.lastElementChild;
	button.onclick = retry;
	return (state, message = "") => {
		box.hidden = !state;
		box.dataset.state = state;
		box.firstElementChild.textContent = message;
		button.hidden = !retry || !["error", "stale", "retrying"].includes(state);
		button.disabled = state === "retrying";
		button.textContent = button.disabled ? "读取中…" : label;
	};
}
