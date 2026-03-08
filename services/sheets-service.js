const { google } = require("googleapis");
const path = require("path");
const {
	SHEET_NAMES,
	TRANSACTION_HEADERS,
	MONTHLY_SUMMARY_HEADERS,
	CATEGORIES_HEADERS,
	INSIGHTS_HEADERS,
	MONTH_LABELS,
} = require("../config/sheets-config");
const { ALL_CATEGORIES } = require("../config/categories");

const SHEET_ID = process.env.GOOGLE_SHEET_ID;
console.log("sheets-service initialized with SHEET_ID:", SHEET_ID);

// In-memory store of custom categories (group|category|type)
// Loaded lazily from the Categories sheet and augmented when users add new pairs.
const customCategorySet = new Set();

function inferTypeFromGroup(group) {
	if (group === "Income") return "income";
	if (group === "Savings") return "transfer";
	return "expense";
}

function addCustomCategories(pairs) {
	pairs.forEach(({ group, category, type }) => {
		if (!group || !category) return;
		const resolvedType = type || inferTypeFromGroup(group);
		customCategorySet.add(`${group}|${category}|${resolvedType}`);
	});
}

function mergedCategoriesObject() {
	const merged = {};
	Object.entries(ALL_CATEGORIES).forEach(([group, cats]) => {
		merged[group] = [...cats];
	});
	customCategorySet.forEach((entry) => {
		const [group, category] = entry.split("|");
		if (!merged[group]) merged[group] = [];
		if (!merged[group].includes(category)) merged[group].push(category);
	});
	return merged;
}

async function loadCustomCategoriesFromSheet() {
	try {
		const sheets = await getSheets();
		const result = await sheets.spreadsheets.values.get({
			spreadsheetId: SHEET_ID,
			range: `${SHEET_NAMES.CATEGORIES}!A2:C`,
		});
		const rows = result.data.values || [];
		rows.forEach((r) => {
			const [group, category, type] = r;
			// Skip ones already in ALL_CATEGORIES
			if (
				group &&
				category &&
				(!ALL_CATEGORIES[group] || !ALL_CATEGORIES[group].includes(category))
			) {
				addCustomCategories([{ group, category, type }]);
			}
		});
		if (rows.length > 0) {
			console.log(
				`Loaded ${customCategorySet.size} custom categories from sheet.`,
			);
		}
	} catch (err) {
		console.warn("loadCustomCategoriesFromSheet failed:", err.message);
	}
}

// ── Auth ──

async function authorize() {
	const keyFile = path.resolve(process.env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE);
	const auth = new google.auth.GoogleAuth({
		keyFile,
		scopes: ["https://www.googleapis.com/auth/spreadsheets"],
	});
	return auth;
}

async function getSheets() {
	const auth = await authorize();
	return google.sheets({ version: "v4", auth });
}

// ── Sheet Management ──

/**
 * Ensure all required sheets/tabs exist. Create any that are missing.
 */
async function ensureSheetsExist() {
	const sheets = await getSheets();
	const spreadsheet = await sheets.spreadsheets.get({
		spreadsheetId: SHEET_ID,
	});
	const existingSheets = spreadsheet.data.sheets.map((s) => s.properties.title);

	const requiredSheets = Object.values(SHEET_NAMES);
	const missing = requiredSheets.filter(
		(name) => !existingSheets.includes(name),
	);

	if (missing.length > 0) {
		await sheets.spreadsheets.batchUpdate({
			spreadsheetId: SHEET_ID,
			requestBody: {
				requests: missing.map((title) => ({
					addSheet: { properties: { title } },
				})),
			},
		});
		console.log("Created sheets:", missing.join(", "));
	}

	// Write headers to Transactions sheet if it's empty
	const transData = await sheets.spreadsheets.values.get({
		spreadsheetId: SHEET_ID,
		range: `${SHEET_NAMES.TRANSACTIONS}!A1:K1`,
	});
	if (!transData.data.values || transData.data.values.length === 0) {
		await sheets.spreadsheets.values.update({
			spreadsheetId: SHEET_ID,
			range: `${SHEET_NAMES.TRANSACTIONS}!A1`,
			valueInputOption: "RAW",
			requestBody: { values: [TRANSACTION_HEADERS] },
		});
	}

	return true;
}

// ── Duplicate Detection ──

/**
 * Get existing transactions to check for duplicates.
 * Returns a Set of "date|amount|counterparty" keys.
 */
async function getExistingTransactionKeys() {
	const sheets = await getSheets();
	const result = await sheets.spreadsheets.values.get({
		spreadsheetId: SHEET_ID,
		range: `${SHEET_NAMES.TRANSACTIONS}!A:E`,
	});

	const keys = new Set();
	const rows = result.data.values || [];
	// Skip header row
	for (let i = 1; i < rows.length; i++) {
		const [date, , counterparty, , amount] = rows[i];
		keys.add(`${date}|${amount}|${counterparty}`);
	}
	return keys;
}

// ── Write Transactions ──

/**
 * Append new transactions to the Transactions sheet, skipping duplicates.
 * Returns the count of newly added rows.
 */
async function appendTransactions(transactions) {
	const sheets = await getSheets();
	const existingKeys = await getExistingTransactionKeys();

	// Filter out duplicates
	const newTransactions = transactions.filter((t) => {
		const key = `${t.date}|${t.amount}|${t.counterparty}`;
		return !existingKeys.has(key);
	});

	if (newTransactions.length === 0) {
		console.log("No new transactions to add (all duplicates).");
		return 0;
	}

	// Convert to row arrays
	const rows = newTransactions.map((t) => [
		t.date,
		t.month,
		t.counterparty,
		t.description,
		t.amount,
		t.balanceAfter,
		t.group,
		t.category,
		t.categorizedBy,
		t.type,
		t.importDate,
	]);

	await sheets.spreadsheets.values.append({
		spreadsheetId: SHEET_ID,
		range: `${SHEET_NAMES.TRANSACTIONS}!A:K`,
		valueInputOption: "RAW",
		requestBody: { values: rows },
	});

	console.log(`Added ${newTransactions.length} new transactions.`);
	return newTransactions.length;
}

// ── Update Existing Rows ──

/**
 * Update the Group, Category, Categorized By, and Type columns for
 * existing transactions identified by their dedup key (date|amount|counterparty).
 * Returns the number of rows updated.
 */
async function updateTransactionRows(updates) {
	const sheets = await getSheets();

	// Read all existing rows to find row numbers
	const result = await sheets.spreadsheets.values.get({
		spreadsheetId: SHEET_ID,
		range: `${SHEET_NAMES.TRANSACTIONS}!A:K`,
	});

	const rows = result.data.values || [];
	const updatesByKey = new Map();
	updates.forEach((u) => {
		const key = `${u.date}|${u.amount}|${u.counterparty}`;
		updatesByKey.set(key, u);
	});

	const batchData = [];
	const matchedKeys = new Set();
	for (let i = 1; i < rows.length; i++) {
		// skip header
		const [date, , counterparty, , amount] = rows[i];
		const key = `${date}|${amount}|${counterparty}`;
		if (updatesByKey.has(key)) {
			const update = updatesByKey.get(key);
			const rowNum = i + 1; // 1-indexed for Sheets API
			// Columns G, H, I, J = Group, Category, Categorized By, Type
			batchData.push({
				range: `${SHEET_NAMES.TRANSACTIONS}!G${rowNum}:J${rowNum}`,
				values: [
					[
						update.group,
						update.category,
						update.categorizedBy || "manual",
						update.type,
					],
				],
			});
			matchedKeys.add(key);
		}
	}

	if (updates.length > 0) {
		const unmatched = updates.filter(
			(u) => !matchedKeys.has(`${u.date}|${u.amount}|${u.counterparty}`),
		);
		if (unmatched.length > 0) {
			console.warn(
				"updateTransactionRows: unmatched updates (first 5 shown):",
				unmatched.slice(0, 5),
			);
		}
		console.log(
			`updateTransactionRows: matched ${batchData.length} / ${updates.length} updates`,
		);
	}

	if (batchData.length > 0) {
		await sheets.spreadsheets.values.batchUpdate({
			spreadsheetId: SHEET_ID,
			requestBody: {
				valueInputOption: "RAW",
				data: batchData,
			},
		});
	}

	console.log(`Updated ${batchData.length} transaction rows in Sheets.`);
	return batchData.length;
}

// ── Monthly Summary ──

/**
 * Regenerate the Monthly Summary sheet from all transactions in the Transactions sheet.
 */
async function writeMonthlySummary(transactions) {
	const sheets = await getSheets();

	// Aggregate by month + group + category
	const summary = {};
	const monthTotals = {};
	transactions.forEach((t) => {
		const key = `${t.month}|${t.group}|${t.category}|${t.type}`;
		if (!summary[key]) {
			summary[key] = {
				month: t.month,
				group: t.group,
				category: t.category,
				total: 0,
				count: 0,
				type: t.type,
			};
		}
		summary[key].total += t.amount;
		summary[key].count++;

		if (!monthTotals[t.month]) {
			monthTotals[t.month] = {
				income: 0,
				expense: 0,
				net: 0,
				count: 0,
			};
		}
		if (t.type === "income") monthTotals[t.month].income += t.amount;
		if (t.type === "expense") monthTotals[t.month].expense += t.amount;
		monthTotals[t.month].net += t.amount;
		monthTotals[t.month].count++;
	});

	const rows = [MONTHLY_SUMMARY_HEADERS];
	const summaryRows = Object.values(summary).sort((a, b) => {
		const [mA, yA] = a.month.split(" ");
		const [mB, yB] = b.month.split(" ");
		const yearDiff = parseInt(yA) - parseInt(yB);
		if (yearDiff !== 0) return yearDiff;
		return (
			MONTH_LABELS.indexOf(mA) - MONTH_LABELS.indexOf(mB) ||
			a.group.localeCompare(b.group)
		);
	});

	let currentMonth = null;
	summaryRows.forEach((s) => {
		if (s.month !== currentMonth) {
			// Add a spacer between months (except before the first)
			if (currentMonth !== null) {
				rows.push([]);
			}
			currentMonth = s.month;

			// Month totals row for quick visual grouping
			const totals = monthTotals[currentMonth];
			rows.push([
				currentMonth,
				"TOTAL",
				"",
				round2(totals.net),
				totals.count,
				"net",
			]);
		}

		rows.push([s.month, s.group, s.category, round2(s.total), s.count, s.type]);
	});

	// Clear and rewrite
	await sheets.spreadsheets.values.clear({
		spreadsheetId: SHEET_ID,
		range: SHEET_NAMES.MONTHLY_SUMMARY,
	});
	await sheets.spreadsheets.values.update({
		spreadsheetId: SHEET_ID,
		range: `${SHEET_NAMES.MONTHLY_SUMMARY}!A1`,
		valueInputOption: "RAW",
		requestBody: { values: rows },
	});
}

// ── Annual Budget ──

/**
 * Generate the hierarchical Annual Budget view.
 * Rows: Group headers with totals, subcategory detail rows.
 * Columns: Group | Category | Jan | Feb | ... | Dec | Total | Avg/Month | Budget
 */
async function writeAnnualBudget(transactions) {
	const sheets = await getSheets();

	// Determine which year we're working with (from the most recent transaction)
	const sortedDates = transactions.map((t) => t.date).sort();
	const year = sortedDates[sortedDates.length - 1].substring(0, 4);

	// Aggregate: group -> category -> month -> total
	const data = {};
	transactions.forEach((t) => {
		if (t.type === "transfer") return; // Exclude transfers from budget view

		if (!data[t.group]) data[t.group] = {};
		if (!data[t.group][t.category]) data[t.group][t.category] = {};

		const monthIdx = parseInt(t.date.substring(5, 7)) - 1; // 0-based month
		const monthLabel = MONTH_LABELS[monthIdx];
		if (!data[t.group][t.category][monthLabel]) {
			data[t.group][t.category][monthLabel] = 0;
		}
		data[t.group][t.category][monthLabel] += t.amount;
	});

	// Build the rows
	const headerRow = [
		"Group",
		"Category",
		...MONTH_LABELS,
		"Total",
		"Avg/Month",
		"Budget",
	];
	const rows = [headerRow];

	// Sort groups: Income first, then expense groups alphabetically
	const groups = Object.keys(data).sort((a, b) => {
		if (a === "Income") return -1;
		if (b === "Income") return 1;
		return a.localeCompare(b);
	});

	groups.forEach((group) => {
		const categories = Object.keys(data[group]).sort();

		// If a group only has one category, avoid the redundant group total row
		if (categories.length === 1) {
			const cat = categories[0];
			const catTotalsByMonth = MONTH_LABELS.map(
				(m) => data[group][cat][m] || 0,
			);
			const catTotal = catTotalsByMonth.reduce((sum, v) => sum + v, 0);
			const catMonths = catTotalsByMonth.filter((v) => v !== 0).length;
			const catAvg = catMonths > 0 ? catTotal / catMonths : 0;

			rows.push([
				group,
				cat,
				...MONTH_LABELS.map((m) =>
					data[group][cat][m] ? round2(data[group][cat][m]) : "",
				),
				round2(catTotal),
				round2(catAvg),
				"",
			]);
			rows.push(Array(headerRow.length).fill(""));
			return;
		}

		// Calculate group totals per month
		const groupMonthTotals = {};
		MONTH_LABELS.forEach((m) => {
			groupMonthTotals[m] = 0;
		});
		categories.forEach((cat) => {
			MONTH_LABELS.forEach((m) => {
				groupMonthTotals[m] += data[group][cat][m] || 0;
			});
		});

		const groupTotal = MONTH_LABELS.reduce(
			(sum, m) => sum + groupMonthTotals[m],
			0,
		);
		const monthsWithData = MONTH_LABELS.filter(
			(m) => groupMonthTotals[m] !== 0,
		).length;
		const groupAvg = monthsWithData > 0 ? groupTotal / monthsWithData : 0;

		// Group header row (bold totals)
		const groupRow = [
			group,
			"",
			...MONTH_LABELS.map((m) =>
				groupMonthTotals[m] !== 0 ? round2(groupMonthTotals[m]) : "",
			),
			round2(groupTotal),
			round2(groupAvg),
			"", // Budget target at group level (optional)
		];
		rows.push(groupRow);

		// Subcategory detail rows
		categories.forEach((cat) => {
			const catTotal = MONTH_LABELS.reduce(
				(sum, m) => sum + (data[group][cat][m] || 0),
				0,
			);
			const catMonths = MONTH_LABELS.filter((m) => data[group][cat][m]).length;
			const catAvg = catMonths > 0 ? catTotal / catMonths : 0;

			const catRow = [
				"", // Empty group column for subcategory rows
				cat,
				...MONTH_LABELS.map((m) =>
					data[group][cat][m] ? round2(data[group][cat][m]) : "",
				),
				round2(catTotal),
				round2(catAvg),
				"", // Budget target per subcategory
			];
			rows.push(catRow);
		});

		// Empty separator row between groups
		rows.push(Array(headerRow.length).fill(""));
	});

	// Clear and rewrite
	await sheets.spreadsheets.values.clear({
		spreadsheetId: SHEET_ID,
		range: SHEET_NAMES.ANNUAL_BUDGET,
	});
	await sheets.spreadsheets.values.update({
		spreadsheetId: SHEET_ID,
		range: `${SHEET_NAMES.ANNUAL_BUDGET}!A1`,
		valueInputOption: "RAW",
		requestBody: { values: rows },
	});
}

// ── Dashboard ──

/**
 * Write the Dashboard overview for the most recent month.
 */
async function writeDashboard(transactions) {
	const sheets = await getSheets();

	// Sort months chronologically
	const months = [...new Set(transactions.map((t) => t.month))].sort((a, b) => {
		const [mA, yA] = a.split(" ");
		const [mB, yB] = b.split(" ");
		const yearDiff = parseInt(yA) - parseInt(yB);
		if (yearDiff !== 0) return yearDiff;
		return MONTH_LABELS.indexOf(mA) - MONTH_LABELS.indexOf(mB);
	});
	if (months.length === 0) return;

	const currentMonth = months[months.length - 1];
	const monthTransactions = transactions.filter(
		(t) => t.month === currentMonth,
	);
	const income = monthTransactions.filter((t) => t.type === "income");
	const expenses = monthTransactions.filter((t) => t.type === "expense");
	const transfers = monthTransactions.filter((t) => t.type === "transfer");

	const totalIncome = income.reduce((sum, t) => sum + t.amount, 0);
	const totalExpenses = Math.abs(
		expenses.reduce((sum, t) => sum + t.amount, 0),
	);
	const net = totalIncome - totalExpenses;

	// Category breakdown for expenses (all time)
	const catTotals = {};
	transactions
		.filter((t) => t.type === "expense")
		.forEach((t) => {
			const key = `${t.group} > ${t.category}`;
			if (!catTotals[key])
				catTotals[key] = {
					group: t.group,
					category: t.category,
					total: 0,
					count: 0,
				};
			catTotals[key].total += Math.abs(t.amount);
			catTotals[key].count++;
		});
	const topCats = Object.values(catTotals)
		.sort((a, b) => b.total - a.total)
		.slice(0, 10)
		.map((c) => ({
			label: `${c.group} – ${c.category}`,
			total: round2(c.total),
			count: c.count,
		}));

	// Top 10 largest expenses (all time)
	const topExpenses = transactions
		.filter((t) => t.type === "expense")
		.sort((a, b) => a.amount - b.amount)
		.slice(0, 10);

	// Monthly trend data (last 12 months if there are more)
	const monthsForTrend = months.slice(-12);
	const monthlyRows = monthsForTrend.map((month) => {
		const monthTxns = transactions.filter((t) => t.month === month);
		const inc = monthTxns
			.filter((t) => t.type === "income")
			.reduce((s, t) => s + t.amount, 0);
		const exp = Math.abs(
			monthTxns
				.filter((t) => t.type === "expense")
				.reduce((s, t) => s + t.amount, 0),
		);
		const savOut = Math.abs(
			monthTxns
				.filter((t) => t.type === "transfer" && t.amount < 0)
				.reduce((s, t) => s + t.amount, 0),
		);
		const txCount = monthTxns.length;
		return [
			month,
			round2(inc),
			round2(exp),
			round2(inc - exp),
			round2(savOut),
			txCount,
		];
	});

	// Build dashboard rows with anchors for chart ranges
	const rows = [];
	rows.push(["Budget Dashboard", "", "", ""]);
	rows.push([
		`Last updated: ${new Date().toISOString().split("T")[0]}`,
		"",
		"",
		"",
	]);
	rows.push([]);

	rows.push(["Monthly Trends (last 12 months)"]);
	rows.push([
		"Month",
		"Income",
		"Expenses",
		"Net",
		"Savings Out",
		"Transactions",
	]);
	monthlyRows.forEach((r) => rows.push(r));

	rows.push([]);
	const overviewRow = rows.length + 1;
	rows.push(["Current Month Overview", currentMonth]);
	rows.push(["Total Income", round2(totalIncome)]);
	rows.push(["Total Expenses", round2(totalExpenses)]);
	rows.push(["Net", round2(net)]);
	rows.push([
		"Savings Out",
		round2(
			Math.abs(
				transfers.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0),
			),
		),
	]);
	rows.push([
		"Savings In",
		round2(
			transfers.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0),
		),
	]);
	rows.push(["Transactions", monthTransactions.length]);

	rows.push([]);
	rows.push(["Top Expense Categories (all time)"]);
	rows.push(["Group > Category", "Amount", "Count"]);
	topCats.forEach((c) => rows.push([c.label, c.total, c.count]));

	rows.push([]);
	rows.push(["Top 10 Largest Expenses (all time)"]);
	rows.push(["Date", "Counterparty", "Amount", "Category"]);
	topExpenses.forEach((t) =>
		rows.push([
			t.date,
			t.counterparty,
			round2(t.amount),
			`${t.group} > ${t.category}`,
		]),
	);

	// Clear and rewrite
	await sheets.spreadsheets.values.clear({
		spreadsheetId: SHEET_ID,
		range: SHEET_NAMES.DASHBOARD,
	});
	await sheets.spreadsheets.values.update({
		spreadsheetId: SHEET_ID,
		range: `${SHEET_NAMES.DASHBOARD}!A1`,
		valueInputOption: "RAW",
		requestBody: { values: rows },
	});

	// Add charts for trends and top categories
	const spreadsheet = await sheets.spreadsheets.get({
		spreadsheetId: SHEET_ID,
	});
	const sheetId =
		spreadsheet.data.sheets.find(
			(s) => s.properties.title === SHEET_NAMES.DASHBOARD,
		)?.properties.sheetId || 0;

	const requests = [];

	// Remove existing charts on the Dashboard sheet so we don't stack duplicates
	const dashboardSheet = spreadsheet.data.sheets.find(
		(s) => s.properties.title === SHEET_NAMES.DASHBOARD,
	);
	if (dashboardSheet?.charts?.length) {
		dashboardSheet.charts.forEach((chart) => {
			if (chart.chartId !== undefined) {
				requests.push({ deleteEmbeddedObject: { objectId: chart.chartId } });
			}
		});
	}

	// Locate table ranges (0-based indexes for the chart ranges)
	const monthlyHeaderIdx = rows.findIndex(
		(r) =>
			r[0] === "Month" &&
			r[1] === "Income" &&
			r[2] === "Expenses" &&
			r[3] === "Net",
	);
	const monthlyStartIdx = monthlyHeaderIdx + 1;
	const monthlyEndIdx = monthlyStartIdx + monthlyRows.length;

	const topCatHeaderIdx = rows.findIndex(
		(r) => r[0] === "Group > Category" && r[1] === "Amount",
	);
	const topCatStartIdx = topCatHeaderIdx + 1;
	const topCatEndIdx = topCatStartIdx + topCats.length;

	if (monthlyRows.length > 1 && monthlyHeaderIdx !== -1) {
		// Line chart for Income vs Expenses vs Net
		requests.push({
			addChart: {
				chart: {
					spec: {
						title: "Income vs Expenses vs Net (last 12 months)",
						basicChart: {
							chartType: "LINE",
							legendPosition: "BOTTOM_LEGEND",
							axis: [
								{ position: "BOTTOM_AXIS", title: "Month" },
								{ position: "LEFT_AXIS", title: "EUR" },
							],
							domains: [
								{
									domain: {
										sourceRange: {
											sources: [
												{
													sheetId,
													startRowIndex: monthlyHeaderIdx,
													endRowIndex: monthlyEndIdx,
													startColumnIndex: 0,
													endColumnIndex: 1,
												},
											],
										},
									},
								},
							],
							series: [1, 2, 3].map((col) => ({
								series: {
									sourceRange: {
										sources: [
											{
												sheetId,
												startRowIndex: monthlyHeaderIdx,
												endRowIndex: monthlyEndIdx,
												startColumnIndex: col,
												endColumnIndex: col + 1,
											},
										],
									},
								},
								targetAxis: "LEFT_AXIS",
							})),
							headerCount: 1,
						},
					},
					position: {
						overlayPosition: {
							anchorCell: { sheetId, rowIndex: 1, columnIndex: 6 },
							offsetXPixels: 0,
							offsetYPixels: 0,
						},
					},
				},
			},
		});
	}

	if (topCats.length > 0) {
		requests.push({
			addChart: {
				chart: {
					spec: {
						title: "Top Expense Categories",
						basicChart: {
							chartType: "BAR",
							legendPosition: "BOTTOM_LEGEND",
							axis: [{ position: "BOTTOM_AXIS", title: "EUR" }],
							domains: [
								{
									domain: {
										sourceRange: {
											sources: [
												{
													sheetId,
													startRowIndex: topCatHeaderIdx,
													endRowIndex: topCatEndIdx,
													startColumnIndex: 0,
													endColumnIndex: 1,
												},
											],
										},
									},
								},
							],
							series: [
								{
									series: {
										sourceRange: {
											sources: [
												{
													sheetId,
													startRowIndex: topCatHeaderIdx,
													endRowIndex: topCatEndIdx,
													startColumnIndex: 1,
													endColumnIndex: 2,
												},
											],
										},
									},
									// For BAR charts the value axis must be BOTTOM_AXIS
									targetAxis: "BOTTOM_AXIS",
								},
							],
							headerCount: 1,
						},
					},
					position: {
						overlayPosition: {
							anchorCell: { sheetId, rowIndex: 18, columnIndex: 6 },
						},
					},
				},
			},
		});
	}

	if (requests.length > 0) {
		await sheets.spreadsheets.batchUpdate({
			spreadsheetId: SHEET_ID,
			requestBody: { requests },
		});
	}
}

// ── Categories Reference ──

/**
 * Write the Categories reference sheet with all known groups and subcategories.
 */
async function writeCategories() {
	const sheets = await getSheets();

	// Merge built-ins with custom categories
	const merged = mergedCategoriesObject();

	const rows = [CATEGORIES_HEADERS];
	Object.entries(merged).forEach(([group, subcategories]) => {
		subcategories.forEach((cat) => {
			const type = inferTypeFromGroup(group);
			rows.push([group, cat, type, "", ""]);
		});
	});

	await sheets.spreadsheets.values.clear({
		spreadsheetId: SHEET_ID,
		range: SHEET_NAMES.CATEGORIES,
	});
	await sheets.spreadsheets.values.update({
		spreadsheetId: SHEET_ID,
		range: `${SHEET_NAMES.CATEGORIES}!A1`,
		valueInputOption: "RAW",
		requestBody: { values: rows },
	});
}

// ── Formatting ──

/**
 * Apply basic formatting to the sheets (bold headers, column widths).
 */
async function applyFormatting() {
	const sheets = await getSheets();
	const spreadsheet = await sheets.spreadsheets.get({
		spreadsheetId: SHEET_ID,
	});

	const sheetMap = {};
	spreadsheet.data.sheets.forEach((s) => {
		sheetMap[s.properties.title] = s.properties.sheetId;
	});

	const requests = [];

	// Bold the first row of each sheet
	Object.values(SHEET_NAMES).forEach((name) => {
		if (sheetMap[name] !== undefined) {
			requests.push({
				repeatCell: {
					range: {
						sheetId: sheetMap[name],
						startRowIndex: 0,
						endRowIndex: 1,
					},
					cell: {
						userEnteredFormat: {
							textFormat: { bold: true },
							backgroundColor: { red: 0.9, green: 0.9, blue: 0.95 },
						},
					},
					fields: "userEnteredFormat(textFormat,backgroundColor)",
				},
			});
		}
	});

	// Bold the group rows in Annual Budget (rows where column A has content and column B is empty)
	// We'll do this by bolding column A for all rows
	if (sheetMap[SHEET_NAMES.ANNUAL_BUDGET] !== undefined) {
		requests.push({
			repeatCell: {
				range: {
					sheetId: sheetMap[SHEET_NAMES.ANNUAL_BUDGET],
					startColumnIndex: 0,
					endColumnIndex: 1,
				},
				cell: {
					userEnteredFormat: {
						textFormat: { bold: true },
					},
				},
				fields: "userEnteredFormat(textFormat)",
			},
		});
	}

	if (requests.length > 0) {
		await sheets.spreadsheets.batchUpdate({
			spreadsheetId: SHEET_ID,
			requestBody: { requests },
		});
	}
}

// ── Read Transactions from Sheets ──

/**
 * Read all transactions from the Transactions sheet.
 * Returns an array of transaction objects (same shape as in-memory cache).
 */
async function readAllTransactions() {
	const sheets = await getSheets();
	const result = await sheets.spreadsheets.values.get({
		spreadsheetId: SHEET_ID,
		range: `${SHEET_NAMES.TRANSACTIONS}!A:K`,
	});

	const rows = result.data.values || [];
	if (rows.length <= 1) return []; // Only header or empty

	return rows.slice(1).map((row) => ({
		date: row[0] || "",
		month: row[1] || "",
		counterparty: row[2] || "",
		description: row[3] || "",
		amount: parseFloat(row[4]) || 0,
		balanceAfter: parseFloat(row[5]) || 0,
		group: row[6] || "Uncategorized",
		category: row[7] || "Uncategorized",
		categorizedBy: row[8] || null,
		type: row[9] || "expense",
		importDate: row[10] || "",
	}));
}

/**
 * Get deduplicated, chronologically sorted list of months
 * from the Transactions sheet (column B).
 */
async function getAvailableMonths() {
	const sheets = await getSheets();
	const result = await sheets.spreadsheets.values.get({
		spreadsheetId: SHEET_ID,
		range: `${SHEET_NAMES.TRANSACTIONS}!B:B`,
	});

	const rows = result.data.values || [];
	const monthSet = new Set();
	for (let i = 1; i < rows.length; i++) {
		if (rows[i][0]) monthSet.add(rows[i][0]);
	}

	// Sort chronologically: "Jan 2026" < "Feb 2026" < "Jan 2027"
	return [...monthSet].sort((a, b) => {
		const [mA, yA] = a.split(" ");
		const [mB, yB] = b.split(" ");
		const yearDiff = parseInt(yA) - parseInt(yB);
		if (yearDiff !== 0) return yearDiff;
		return MONTH_LABELS.indexOf(mA) - MONTH_LABELS.indexOf(mB);
	});
}

// ── Insights Sheet ──

/**
 * Write a generated insight to the Insights sheet.
 * Ensures headers exist, then appends a new row.
 */
async function writeInsights(monthRange, type, insightsText) {
	const sheets = await getSheets();

	// Ensure headers exist
	const existing = await sheets.spreadsheets.values.get({
		spreadsheetId: SHEET_ID,
		range: `${SHEET_NAMES.INSIGHTS}!A1:D1`,
	});
	if (!existing.data.values || existing.data.values.length === 0) {
		await sheets.spreadsheets.values.update({
			spreadsheetId: SHEET_ID,
			range: `${SHEET_NAMES.INSIGHTS}!A1`,
			valueInputOption: "RAW",
			requestBody: { values: [INSIGHTS_HEADERS] },
		});
	}

	const generatedDate = new Date().toISOString().split("T")[0];
	await sheets.spreadsheets.values.append({
		spreadsheetId: SHEET_ID,
		range: `${SHEET_NAMES.INSIGHTS}!A:D`,
		valueInputOption: "RAW",
		requestBody: { values: [[monthRange, type, generatedDate, insightsText]] },
	});

	console.log(`Saved ${type} insights for ${monthRange} to Sheets.`);
}

// ── Helper ──

function round2(num) {
	return Math.round(num * 100) / 100;
}

// ── Main Export ──

/**
 * Full pipeline: ensure sheets exist, write all data, apply formatting.
 */
async function writeAllToSheets(transactions) {
	console.log(
		`writeAllToSheets: using sheet ${SHEET_ID}, pushing ${transactions.length} transactions`,
	);
	await loadCustomCategoriesFromSheet();
	await ensureSheetsExist();
	const added = await appendTransactions(transactions);
	await writeMonthlySummary(transactions);
	await writeAnnualBudget(transactions);
	await writeDashboard(transactions);
	await writeCategories();
	await applyFormatting();

	return {
		added,
		sheetUrl: `https://docs.google.com/spreadsheets/d/${SHEET_ID}`,
	};
}

module.exports = {
	ensureSheetsExist,
	appendTransactions,
	updateTransactionRows,
	readAllTransactions,
	getAvailableMonths,
	writeInsights,
	writeMonthlySummary,
	writeAnnualBudget,
	writeDashboard,
	writeCategories,
	applyFormatting,
	writeAllToSheets,
	addCustomCategories,
	loadCustomCategoriesFromSheet,
	mergedCategoriesObject,
};
