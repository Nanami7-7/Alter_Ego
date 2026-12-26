type Totals = { income: number; expense: number; balance: number };
type Category = { category: string; amount: number; count: number };
type Month = Totals & {
	key: string;
	year: number;
	month: number;
	label: string;
	asOfDate: string;
	incomeCount: number;
	expenseCount: number;
	categories: { income: Category[]; expense: Category[] };
	days: { day: number; dateKey: string; income: number; expense: number }[];
};
type Year = Totals & {
	year: number;
	startMonth: number;
	endMonth: number;
	activeMonths: number;
	months: (Totals & { month: number })[];
};
type Summary = {
	templateMode: boolean;
	latestMonth: string;
	source: { periodStart: string; periodEnd: string };
	months: Month[];
	years: Year[];
	latestFlow: {
		key: string;
		days: {
			key: string;
			label: string;
			income: number;
			expense: number;
			entries: {
				type: string;
				category: string;
				subcategory: string;
				amount: number;
				time?: string;
			}[];
		}[];
	};
};
const sides = ["income", "expense"] as const;

function check(valid: boolean, context: string): asserts valid {
	if (!valid) throw new Error(`账单校验失败：${context}`);
}

function cents(amount: number): number {
	const value = Math.round(amount * 100);
	check(
		Number.isSafeInteger(value) && value / 100 === amount,
		`金额须精确到分：${amount}`,
	);
	return value;
}

function indexBy<T, K>(rows: T[], key: (row: T) => K, context: string) {
	const index = new Map<K, T>();
	for (const row of rows) {
		const id = key(row);
		check(!index.has(id), `${context} 重复：${id}`);
		index.set(id, row);
	}
	return index;
}

function checkBalance(
	row: Pick<Month, "income" | "expense" | "balance">,
	context: string,
) {
	check(
		cents(row.income) - cents(row.expense) === cents(row.balance),
		`${context} 结余`,
	);
}

function checkYear(year: Year) {
	const { startMonth, endMonth, activeMonths, months } = year;
	check(
		Number.isInteger(year.year) && year.year >= 1000 && year.year <= 9999,
		"年份",
	);
	check(
		Number.isInteger(startMonth) &&
			Number.isInteger(endMonth) &&
			startMonth >= 1 &&
			endMonth <= 12 &&
			startMonth <= endMonth,
		`${year.year} 月份范围`,
	);
	const index = indexBy(months, (m) => m.month, `${year.year} 月份`);
	check(
		index.size === endMonth - startMonth + 1 && index.size === activeMonths,
		`${year.year} 月数`,
	);
	for (let i = startMonth; i <= endMonth; i++) {
		const row = index.get(i);
		check(!!row, `${year.year} 缺少月份 ${i}`);
		checkBalance(row, `${year.year}-${i}`);
	}
	for (const side of sides) {
		check(
			months.reduce((sum, m) => sum + cents(m[side]), 0) === cents(year[side]),
			`${year.year} 年合计 ${side}`,
		);
	}
	checkBalance(year, String(year.year));
	return index;
}

const pad = (value: number) => String(value).padStart(2, "0");

function checkMonth(row: Month, yearRow: Year["months"][number] | undefined) {
	const { year, month, key, asOfDate } = row;
	check(!!yearRow && key === `${year}-${pad(month)}`, `年月不匹配 ${key}`);
	const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
	const cutoff = Number(asOfDate.slice(-2));
	check(
		Number.isInteger(cutoff) &&
			cutoff >= 1 &&
			cutoff <= length &&
			asOfDate === `${key}-${pad(cutoff)}`,
		`截止日期 ${asOfDate}`,
	);
	const byDate = indexBy(row.days, (d) => d.dateKey, key);
	for (const day of row.days) {
		check(
			Number.isInteger(day.day) &&
				day.day >= 1 &&
				day.day <= length &&
				day.dateKey === `${key}-${pad(day.day)}`,
			`无效日期 ${day.dateKey}`,
		);
		if (day.day > cutoff)
			check(
				day.income === 0 && day.expense === 0,
				`截止日后有金额 ${day.dateKey}`,
			);
	}
	const days = Array.from({ length }, (_, i) => {
		const day = i + 1;
		const dateKey = `${key}-${pad(day)}`;
		if (day > cutoff) return { day, dateKey, income: null, expense: null };
		const record = byDate.get(dateKey);
		check(!!record, `缺少日期 ${dateKey}`);
		return {
			day,
			dateKey,
			income: record.income,
			expense: record.expense,
		};
	});
	checkBalance(row, key);
	for (const side of sides) {
		const total = cents(row[side]);
		check(
			total === cents(yearRow[side]) &&
				row.days.reduce((sum, d) => sum + cents(d[side]), 0) === total,
			`${key} 月合计 ${side}`,
		);
		const categories = row.categories[side];
		indexBy(categories, (c) => c.category, `${key} ${side} 分类`);
		check(
			categories.every((c) => Number.isSafeInteger(c.count) && c.count >= 0) &&
				categories.reduce((n, c) => n + c.count, 0) === row[`${side}Count`] &&
				categories.reduce((n, c) => n + cents(c.amount), 0) === total,
			`${key} 分类合计 ${side}`,
		);
	}
	return { byDate, days, cutoff };
}

type PreparedBills = {
	current: Month;
	year: Year;
	byDate: Map<string, Month["days"][number]>;
	days: {
		day: number;
		dateKey: string;
		income: number | null;
		expense: number | null;
	}[];
	cutoff: number;
	yearMonths: Year["months"];
	flowDays: Summary["latestFlow"]["days"];
};

export function prepareBills(input: Summary): PreparedBills | null {
	if (input.templateMode || (!input.months.length && !input.latestMonth))
		return null;
	const start = input.source.periodStart;
	check(
		/^\d{4}-\d{2}-\d{2}$/.test(start) &&
			Number.isFinite(Date.parse(start)) &&
			new Date(start).toISOString().slice(0, 10) === start &&
			start <= input.source.periodEnd,
		"起始日期",
	);
	const years = indexBy(input.years, (y) => y.year, "年份");
	const annual = new Map(input.years.map((y) => [y.year, checkYear(y)]));
	const months = indexBy(input.months, (m) => m.key, "月份");
	const current = months.get(input.latestMonth);
	check(
		!!current && [...months.keys()].every((k) => k <= current.key),
		`最新月份 ${input.latestMonth}`,
	);
	const year = years.get(current.year);
	check(
		!!year &&
			year.endMonth === current.month &&
			input.source.periodEnd === current.asOfDate,
		`统计截止月 ${current.key}`,
	);
	const validate = (row: Month) =>
		checkMonth(row, annual.get(row.year)?.get(row.month));
	for (const row of months.values()) if (row !== current) validate(row);
	const { byDate, days, cutoff } = validate(current);
	check(input.latestFlow.key === current.key, "流水月份");
	const flow = indexBy(input.latestFlow.days, (d) => d.key, "流水日期");
	for (const d of flow.values()) {
		const record = byDate.get(d.key);
		check(
			!!record &&
				record.day <= cutoff &&
				d.entries.every((e) => e.type === "income" || e.type === "expense"),
			`流水日期或类型 ${d.key}`,
		);
		for (const side of sides) {
			const total = d.entries
				.filter((e) => e.type === side)
				.reduce((n, e) => n + cents(e.amount), 0);
			check(
				total === cents(d[side]) && total === cents(record[side]),
				`流水合计 ${d.key} ${side}`,
			);
		}
	}
	for (const d of byDate.values())
		check(
			flow.has(d.dateKey) || (d.income === 0 && d.expense === 0),
			`缺少流水 ${d.dateKey}`,
		);
	const entries = input.latestFlow.days.flatMap((d) => d.entries);
	for (const side of sides) {
		const rows = entries.filter((e) => e.type === side);
		check(rows.length === current[`${side}Count`], `流水笔数 ${side}`);
		for (const c of current.categories[side]) {
			const group = rows.filter((e) => e.category === c.category);
			check(
				group.length === c.count &&
					group.reduce((n, e) => n + cents(e.amount), 0) === cents(c.amount),
				`流水分类 ${c.category}`,
			);
		}
	}
	return {
		current,
		year,
		days,
		byDate,
		cutoff,
		yearMonths: [...year.months].sort((a, b) => a.month - b.month),
		flowDays: [...flow.values()].sort((a, b) => b.key.localeCompare(a.key)),
	};
}
