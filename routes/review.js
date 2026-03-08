const express = require("express");
const { categorizeWithClaude } = require("../services/claude-service");
const {
	updateTransactionRows,
	writeMonthlySummary,
	writeAnnualBudget,
	writeDashboard,
	writeCategories,
	addCustomCategories,
	loadCustomCategoriesFromSheet,
	mergedCategoriesObject,
} = require("../services/sheets-service");
const { getCachedTransactions, setCachedTransactions } = require("./insights");

const router = express.Router();

// ── Helpers ──

/**
 * Build the same response shape as POST /api/upload so the frontend
 * can call displayResults() directly with the response.
 */
function buildResponsePayload(transactions) {
	const income = transactions.filter((t) => t.type === "income");
	const expenses = transactions.filter((t) => t.type === "expense");
	const transfers = transactions.filter((t) => t.type === "transfer");
	const uncategorized = transactions.filter(
		(t) => !t.category || t.category === "Uncategorized",
	);

	const totalIncome = income.reduce((sum, t) => sum + t.amount, 0);
	const totalExpenses = Math.abs(
		expenses.reduce((sum, t) => sum + t.amount, 0),
	);
	const net = totalIncome - totalExpenses;

	// Category breakdown
	const categoryBreakdown = {};
	expenses.forEach((t) => {
		const key = `${t.group} > ${t.category}`;
		if (!categoryBreakdown[key]) {
			categoryBreakdown[key] = {
				group: t.group,
				category: t.category,
				total: 0,
				count: 0,
			};
		}
		categoryBreakdown[key].total += Math.abs(t.amount);
		categoryBreakdown[key].count++;
	});

	const sortedCategories = Object.values(categoryBreakdown).sort(
		(a, b) => b.total - a.total,
	);

	const months = [...new Set(transactions.map((t) => t.month))];
	const currentMonth = months[months.length - 1];

	return {
		success: true,
		month: currentMonth,
		summary: {
			totalTransactions: transactions.length,
			categorizedByRules: transactions.filter((t) => t.categorizedBy === "rule")
				.length,
			categorizedByClaude: transactions.filter(
				(t) => t.categorizedBy === "claude",
			).length,
			categorizedManually: transactions.filter(
				(t) => t.categorizedBy === "manual",
			).length,
			uncategorizedCount: uncategorized.length,
			totalIncome: Math.round(totalIncome * 100) / 100,
			totalExpenses: Math.round(totalExpenses * 100) / 100,
			net: Math.round(net * 100) / 100,
			totalTransfers:
				Math.round(
					Math.abs(transfers.reduce((sum, t) => sum + t.amount, 0)) * 100,
				) / 100,
		},
		categoryBreakdown: sortedCategories,
		transactions,
		uncategorized,
	};
}

/**
 * After updating transactions, regenerate summary sheets in Google Sheets.
 */
async function refreshSummarySheets(transactions) {
	try {
		await writeMonthlySummary(transactions);
		await writeAnnualBudget(transactions);
		await writeDashboard(transactions);
	} catch (error) {
		console.error("Failed to refresh summary sheets:", error.message);
	}
}

// ── Endpoints ──

/**
 * GET /api/categories
 * Returns all known categories for the frontend dropdowns.
 */
router.get("/categories", async (req, res) => {
	await loadCustomCategoriesFromSheet();
	res.json(mergedCategoriesObject());
});

/**
 * POST /api/review
 * Save manual categorizations for uncategorized transactions.
 */
router.post("/review", async (req, res) => {
	try {
		const { updates } = req.body;
		if (!updates || !Array.isArray(updates) || updates.length === 0) {
			return res.status(400).json({ error: "No updates provided." });
		}

		await loadCustomCategoriesFromSheet();

		const transactions = getCachedTransactions();
		if (!transactions) {
			return res.status(400).json({
				error: "No transaction data in memory. Please re-upload your CSV.",
			});
		}

		console.log(
			`/review received ${updates.length} updates; sample:`,
			updates.slice(0, 3),
		);

		// Build a lookup for fast matching
		const updatesByKey = new Map();
		updates.forEach((u) => {
			const key = `${u.date}|${u.amount}|${u.counterparty}`;
			updatesByKey.set(key, u);
		});

		// Capture any new group/category pairs not already known
		const mergedCats = mergedCategoriesObject();
		const newPairs = [];

		// Apply updates to cached transactions
		transactions.forEach((t) => {
			const key = `${t.date}|${t.amount}|${t.counterparty}`;
			if (updatesByKey.has(key)) {
				const update = updatesByKey.get(key);
				t.group = update.group;
				t.category = update.category;
				t.type = update.type;
				t.categorizedBy = "manual";

				if (
					update.group &&
					update.category &&
					(!mergedCats[update.group] ||
						!mergedCats[update.group].includes(update.category))
				) {
					newPairs.push({
						group: update.group,
						category: update.category,
						type: update.type,
					});
				}
			}
		});

		const matchedCount = updates.filter((u) =>
			transactions.find(
				(t) =>
					t.date === u.date &&
					t.amount === u.amount &&
					t.counterparty === u.counterparty,
			),
		).length;
		if (matchedCount !== updates.length) {
			console.warn(
				`/review mismatch: matched ${matchedCount}/${updates.length} updates against cached transactions`,
			);
		}

		if (newPairs.length > 0) {
			addCustomCategories(newPairs);
			await writeCategories(); // keep Categories tab in sync
			console.log(
				`/review added ${newPairs.length} new categories to reference sheet`,
			);
		}

		setCachedTransactions(transactions);

		// Update Google Sheets
		const sheetsUpdates = updates.map((u) => ({
			...u,
			categorizedBy: "manual",
		}));

		let sheetsResult = {};
		try {
			const updated = await updateTransactionRows(sheetsUpdates);
			await refreshSummarySheets(transactions);
			sheetsResult = {
				updated,
				sheetUrl: `https://docs.google.com/spreadsheets/d/${process.env.GOOGLE_SHEET_ID}`,
			};
		} catch (error) {
			console.error("Sheets update error:", error.message);
			sheetsResult = { error: error.message };
		}

		const payload = buildResponsePayload(transactions);
		payload.sheetsResult = sheetsResult;
		res.json(payload);
	} catch (error) {
		console.error("Review error:", error);
		res.status(500).json({ error: "Failed to save review. Please try again." });
	}
});

/**
 * POST /api/categorize-ai
 * Run Claude AI categorization on uncategorized transactions.
 */
router.post("/categorize-ai", async (req, res) => {
	try {
		await loadCustomCategoriesFromSheet();
		const transactions = getCachedTransactions();
		if (!transactions) {
			return res.status(400).json({
				error: "No transaction data in memory. Please re-upload your CSV.",
			});
		}

		// Find uncategorized transactions
		const uncategorized = transactions.filter(
			(t) => !t.category || t.category === "Uncategorized",
		);
		console.log(
			`/categorize-ai starting with ${uncategorized.length} uncategorized transactions`,
		);
		if (uncategorized.length === 0) {
			return res.json(buildResponsePayload(transactions));
		}

		// Call Claude with batching, using merged categories (built-ins + custom)
		const mergedCats = mergedCategoriesObject();
		const claudeResults = await categorizeWithClaude(uncategorized, mergedCats);

		// Merge results back into the cached transactions
		const sheetsUpdates = [];
		uncategorized.forEach((t, idx) => {
			const result = claudeResults[idx];
			if (result && result.group && result.category) {
				t.group = result.group;
				t.category = result.category;
				t.type = result.type || t.type;
				t.categorizedBy = "claude";

				sheetsUpdates.push({
					date: t.date,
					amount: t.amount,
					counterparty: t.counterparty,
					group: t.group,
					category: t.category,
					type: t.type,
					categorizedBy: "claude",
				});
			}
		});

		setCachedTransactions(transactions);

		// Update Google Sheets
		let sheetsResult = {};
		try {
			if (sheetsUpdates.length > 0) {
				const updated = await updateTransactionRows(sheetsUpdates);
				await refreshSummarySheets(transactions);
				sheetsResult = {
					updated,
					sheetUrl: `https://docs.google.com/spreadsheets/d/${process.env.GOOGLE_SHEET_ID}`,
				};
			}
		} catch (error) {
			console.error("Sheets update error:", error.message);
			sheetsResult = { error: error.message };
		}

		const payload = buildResponsePayload(transactions);
		payload.sheetsResult = sheetsResult;
		res.json(payload);
	} catch (error) {
		console.error("AI categorization error:", error);
		res.status(500).json({
			error: error.message || "AI categorization failed. Please try again.",
		});
	}
});

module.exports = router;
