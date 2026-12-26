export const regionKey = "alter-ego.region-greeting.v1";
export const regionEvent = "alter-ego:region-greeting";

export function regionEnabled(): boolean {
	try {
		return localStorage.getItem(regionKey) !== "0";
	} catch {
		return false;
	}
}

export function saveRegion(enabled: boolean): boolean {
	try {
		localStorage.setItem(regionKey, enabled ? "1" : "0");
	} catch {
		return false;
	}
	window.dispatchEvent(new Event(regionEvent));
	return true;
}
