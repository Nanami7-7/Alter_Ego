import { hasSubscription } from "../src/config/friendsConfig.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { prepareBills } from "../src/utils/bill-summary.ts";
import { publicDirectory } from "../src/utils/public-directory.ts";
const sample = () =>
	JSON.parse(
		readFileSync(
			new URL("../src/data/billsSummary.json", import.meta.url),
			"utf8",
		),
	);

test("directory never spreads internal or disabled fields", () => {
	const link = {
		title: "A",
		imgurl: "i",
		desc: "D",
		siteurl: "https://example.org",
		tags: ["x"],
	};
	assert.deepEqual(
		publicDirectory([
			{
				...link,
				enabled: true,
				applicationId: 1,
				internal: "hidden",
				weight: 1,
			},
			{ ...link, enabled: false },
		]),
		[link],
	);
});
test("input order cannot move money between dates or months", () => {
	const b = sample(),
		original = prepareBills(b);
	b.months[0].days.reverse();
	b.years[0].months.reverse();
	b.latestFlow.days.reverse();
	const sorted = prepareBills(b);
	for (const k of ["days", "yearMonths", "flowDays"])
		assert.deepEqual(sorted[k], original[k]);
	assert.equal(sorted.byDate.get("2026-11-28").expense, 71);
});
test("empty template, recorded zero and unreported dates differ", () => {
	const b = sample();
	b.templateMode = true;
	b.months = [];
	assert.equal(prepareBills(b), null);
	const c = sample();
	c.months[0].asOfDate = c.source.periodEnd = "2026-11-29";
	c.months[0].days.pop();
	const { days } = prepareBills(c);
	assert.equal(days[28].income, 0);
	assert.equal(days[29].income, null);
});
test("February has 29 days only in leap years", () => {
	const b = sample(),
		m = b.months[0],
		y = b.years[0];
	m.key = b.latestFlow.key = b.latestMonth = "2024-02";
	m.year = y.year = 2024;
	m.month = y.startMonth = y.endMonth = 2;
	m.asOfDate = b.source.periodEnd = "2024-02-29";
	b.source.periodStart = "2024-02-01";
	y.months = [
		{ month: 2, income: m.income, expense: m.expense, balance: m.balance },
	];
	Object.assign(y, y.months[0], { activeMonths: 1 });
	m.days.pop();
	for (const d of m.days) d.dateKey = m.key + d.dateKey.slice(-3);
	for (const d of b.latestFlow.days) d.key = m.key + d.key.slice(-3);
	assert.equal(prepareBills(b).days.length, 29);
	const bad = JSON.parse(JSON.stringify(b).replaceAll("2024", "2025"));
	assert.throws(() => prepareBills(bad), /截止日期/);
});
for (const [name, change, reason] of [
	["missing zero day", (b) => b.months[0].days.shift(), /缺少日期/],
	["duplicate day", (b) => b.months[0].days.push(b.months[0].days[0]), /重复/],
	["unknown latest month", (b) => (b.latestMonth = "2026-10"), /最新月份/],
	["missing month", (b) => b.years[0].months.splice(1, 1), /月数/],
	[
		"duplicate flow",
		(b) => b.latestFlow.days.push(b.latestFlow.days[0]),
		/重复/,
	],
	["year mismatch", (b) => b.years[0].income++, /年合计/],
	["daily mismatch", (b) => b.months[0].days[0].income++, /月合计/],
	["sub-cent amount", (b) => (b.months[0].days[0].income = 0.001), /到分/],
	[
		"flow mismatch",
		(b) => b.latestFlow.days[0].entries[0].amount++,
		/流水合计/,
	],
	[
		"category mismatch",
		(b) => b.months[0].categories.expense[0].amount++,
		/分类合计/,
	],
])
	test(name, () => {
		const b = sample();
		change(b);
		assert.throws(() => prepareBills(b), reason);
	});

test("moments requires an enabled directory entry with an explicit web feed", () => {
	const site = { enabled: true, siteurl: "https://example.org/" };
	for (const rss of [undefined, "", "  ", [], [" "], "file:///feed", "https://"]) {
		assert.equal(hasSubscription({ ...site, rss }), false);
	}
	assert.equal(hasSubscription({ ...site, rss: ["", "/rss.xml"] }), true);
	assert.equal(hasSubscription({ ...site, rss: "https://example.org/feed" }), true);
	assert.equal(hasSubscription({ ...site, enabled: false, rss: "/feed" }), false);
});
