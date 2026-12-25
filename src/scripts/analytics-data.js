import { feedback, sampleTime } from "./service-feedback.js";

// Store only successful public statistics. A stale fallback must never renew its own TTL.
const samples = new Map();
export const freshFor = 120_000;
const maxAge = 24 * 60 * 60 * 1000;

export function readSample(key, validate, tag, now = Date.now()) {
	let stored;
	try {
		stored = JSON.parse(localStorage.getItem(key));
	} catch {
		/* Storage can be disabled. */
	}
	const memory = samples.get(key);
	const sample =
		memory && (!stored || memory.timestamp > stored.timestamp)
			? memory
			: stored;
	if (!Number.isFinite(sample?.timestamp) || sample.tag !== tag) return null;
	const age = now - sample.timestamp;
	return age >= 0 && age < maxAge && validate(sample.value) ? sample : null;
}

export function saveSample(key, value, tag) {
	const sample = { timestamp: Date.now(), value, tag };
	samples.set(key, sample);
	try {
		localStorage.setItem(key, JSON.stringify(sample));
	} catch {
		/* Session-only fallback. */
	}
	return sample;
}

const count = (n) => Number.isFinite(n) && n >= 0;
export const isCounts = (data) =>
	count(data?.visitors) && count(data?.pageviews);
export const isRows = (data) => {
	const rows = Array.isArray(data) ? data : data?.data;
	return Array.isArray(rows) && rows.every((row) => count(row?.y));
};
export const isSeries = (data) =>
	isRows(data?.pageviews) &&
	(data.sessions === undefined || isRows(data.sessions));

export async function loadSample(
	key,
	validate,
	request,
	signal,
	force = false,
) {
	const previous = readSample(key, validate);
	if (!force && previous && Date.now() - previous.timestamp < freshFor)
		return { ...previous, state: "cached" };
	try {
		const value = await request();
		signal.throwIfAborted();
		if (!validate(value)) throw new Error("Invalid public statistics");
		return { ...saveSample(key, value), state: "ready" };
	} catch (error) {
		if (signal.aborted || !previous) throw error;
		return { ...previous, state: "stale" };
	}
}

// Region, activity and chart requests fail independently. A mounted panel can
// only have one read in flight and never updates after navigation.
export const panelReader = (
	panel,
	key,
	label,
	validate,
	request,
	render,
	unavailable,
	signal,
) => {
	let busy = false;
	const notice = feedback(panel, "analytics", `重试${label}`, () => load(true));
	async function load(force = false) {
		if (busy || signal.aborted) return;
		busy = true;
		if (force) notice("retrying");
		try {
			const sample = await loadSample(key, validate, request, signal, force);
			if (signal.aborted || !panel.isConnected) return;
			render(sample.value);
			const time = sampleTime(sample.timestamp);
			if (sample.state === "stale")
				notice("stale", `读取失败 · 上次更新 ${time}`);
			else notice(sample.state === "cached" ? "cached" : "", `更新于 ${time}`);
		} catch {
			if (signal.aborted || !panel.isConnected) return;
			unavailable();
			notice("error");
		} finally {
			busy = false;
		}
	}
	void load();
};
