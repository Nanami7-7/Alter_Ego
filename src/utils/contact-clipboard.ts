export async function copyContact(value: string): Promise<boolean> {
	if (navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(value);
			return true;
		} catch {
			// HTTP deployments and denied clipboard permissions use the fallback.
		}
	}
	const field = document.createElement("textarea");
	field.value = value;
	field.setAttribute("readonly", "");
	field.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
	const focused = document.activeElement;
	document.body.append(field);
	field.select();
	field.setSelectionRange(0, value.length);
	try {
		return document.execCommand("copy");
	} catch {
		return false;
	} finally {
		field.remove();
		if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
	}
}
