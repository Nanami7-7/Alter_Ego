import assert from "node:assert/strict";
import test from "node:test";
import {
	publicComments,
	resolveCommentEndpoint,
} from "../src/scripts/comment-service.js";
import {
	isCounts,
	isRows,
	isSeries,
	loadSample,
	readSample,
	saveSample,
} from "../src/scripts/analytics-data.js";

const site = "https://blog.example";
const resolve = (origin, dev, url) =>
	resolveCommentEndpoint("/waline", origin, site, dev, url);

test("only the production origin can use the production default", () => {
	for (const origin of [
		"http://localhost:4321",
		"http://127.0.0.1:4394",
		"http://192.168.1.2",
		"null",
		"https://blog.example:444",
		"http://blog.example",
	]) {
		assert.equal(resolve(origin, false), null);
		assert.equal(resolve(origin, false, "https://test.example"), null);
	}
	assert.equal(resolve(site, true), null);
	assert.equal(resolve(site, false, "https://test.example"), `${site}/waline`);
});

test("preview override is explicit and development-only", () => {
	const local = "http://localhost:4321";
	for (const invalid of [
		"/waline",
		"http://example.org",
		"not a URL",
		"https://test.example/?query=1",
	]) {
		assert.equal(resolve(local, true, invalid), null);
	}
	assert.equal(
		resolve(local, true, "http://127.0.0.1:8360/"),
		"http://127.0.0.1:8360",
	);
	assert.equal(
		resolve(local, true, "https://test.example/waline"),
		"https://test.example/waline",
	);
});

test("empty results are distinguishable from failed and malformed responses", () => {
	assert.deepEqual(publicComments({ errno: 0, data: { data: [] } }), []);
	assert.equal(publicComments({ data: [{ comment: "ok" }] }).length, 1);
	for (const invalid of [null, {}, { errno: 1, data: [] }, { data: [null] }])
		assert.throws(() => publicComments(invalid));
	assert.ok(isCounts({ visitors: 0, pageviews: 0 }));
	assert.ok(isRows([]) && isSeries({ pageviews: [], sessions: [] }));
	assert.ok(
		!isCounts({}) &&
			!isCounts({ visitors: 2, pageviews: -1 }) &&
			!isSeries({ error: true }),
	);
});

test("failed reads neither replace good data nor advance its timestamp", async () => {
	const signal = new AbortController().signal;
	const good = await loadSample(
		"daily",
		isRows,
		async () => [{ y: 5 }],
		signal,
	);
	const offline = async () => {
		throw new Error("offline");
	};
	const cached = await loadSample("daily", isRows, offline, signal);
	assert.equal(cached.state, "cached");
	for (const read of [offline, async () => ({})]) {
		const stale = await loadSample("daily", isRows, read, signal, true);
		assert.equal(stale.state, "stale");
		assert.equal(stale.timestamp, good.timestamp);
		assert.deepEqual(stale.value, good.value);
	}
	await assert.rejects(loadSample("other-range", isRows, offline, signal));
	const empty = await loadSample("daily", isRows, async () => [], signal, true);
	assert.equal(empty.state, "ready");
	assert.deepEqual(empty.value, []);
});

test("isolate sites, expire old or future samples and ignore cancelled reads", async () => {
	const { timestamp } = saveSample("summary", [], "site-a");
	assert.equal(readSample("summary", isRows, "site-b"), null);
	assert.equal(
		readSample("summary", isRows, "site-a", timestamp + 86400000),
		null,
	);
	assert.equal(readSample("summary", isRows, "site-a", timestamp - 1), null);
	const controller = new AbortController();
	await assert.rejects(
		loadSample(
			"away",
			isRows,
			async () => {
				controller.abort();
				return [];
			},
			controller.signal,
		),
	);
	assert.equal(readSample("away", isRows), null);
});

test("statistics panels share a public lookup but not their cancellation", async (t) => {
	const { fetchShare } = await import("../src/scripts/analytics-data.js");
	const controller = new AbortController();
	const request = t.mock.method(globalThis, "fetch", async () =>
		Response.json({ websiteId: "test", token: "example" }),
	);
	const base = "https://stats.example";
	const aborted = fetchShare(base, "sample", controller.signal);
	const remaining = [fetchShare(base, "sample"), fetchShare(base, "sample")];
	controller.abort();
	await assert.rejects(aborted);
	await Promise.all(remaining);
	assert.equal((await fetchShare(base, "sample")).websiteId, "test");
	assert.equal(request.mock.callCount(), 1);
	request.mock.mockImplementation(
		async () => new Response(null, { status: 503 }),
	);
	await assert.rejects(fetchShare(base, "other"));
	assert.equal(request.mock.callCount(), 2);
});

test("post widgets share a single request and can recover after an error", async (t) => {
	const { loadPostMeta } = await import("../src/scripts/post-meta.js");
	const key = "/api/allPostMeta.json";
	const request = t.mock.method(
		globalThis,
		"fetch",
		async () => new Response(null, { status: 503 }),
	);
	await assert.rejects(Promise.all([loadPostMeta(key), loadPostMeta(key)]));
	assert.equal(request.mock.callCount(), 1);
	request.mock.mockImplementation(async () => Response.json({}));
	await assert.rejects(loadPostMeta(key));
	request.mock.mockImplementation(async () => Response.json([{ id: "post" }]));
	const [calendar, search] = await Promise.all([
		loadPostMeta(key),
		loadPostMeta(key),
	]);
	assert.equal(calendar, search);
	assert.equal(await loadPostMeta(key), calendar);
	assert.equal(request.mock.callCount(), 3);
});
