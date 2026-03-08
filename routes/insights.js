const express = require("express");
const {
	generateInsights,
	generateTrendAnalysis,
} = require("../services/claude-service");
const {
	readAllTransactions,
	getAvailableMonths,
	writeInsights,
	ensureSheetsExist,
} = require("../services/sheets-service");

const router = express.Router();

// In-memory cache of the last uploaded + categorized transactions
let cachedTransactions = null;

/**
 * Store transactions after upload so review/other flows can access them.
 */
function setCachedTransactions(transactions) {
	cachedTransactions = transactions;
}

function getCachedTransactions() {
	return cachedTransactions;
}

/**
 * GET /api/months — return available months from Google Sheets.
 */
router.get("/months", async (req, res) => {
	try {
		const months = await getAvailableMonths();
		res.json({ months });
	} catch (error) {
		console.error("Get months error:", error.message);
		res.status(500).json({ error: error.message });
	}
});

/**
 * POST /api/insights — generate monthly or trend analysis.
 * Body: { months: ["Jan 2026", "Feb 2026"], type: "monthly" | "trend" }
 */
router.post("/insights", async (req, res) => {
	try {
		const { months, type } = req.body;

		if (!months || !Array.isArray(months) || months.length === 0) {
			return res.status(400).json({ error: "Select at least one month." });
		}
		if (!type || !["monthly", "trend"].includes(type)) {
			return res
				.status(400)
				.json({ error: 'Type must be "monthly" or "trend".' });
		}
		if (type === "trend" && months.length < 2) {
			return res
				.status(400)
				.json({ error: "Trend analysis requires at least 2 months." });
		}

		// Read all transactions from Google Sheets (not from memory cache)
		const transactions = await readAllTransactions();
		if (transactions.length === 0) {
			return res
				.status(400)
				.json({ error: "No transactions found in Google Sheets." });
		}

		// Filter to selected months
		const filtered = transactions.filter((t) => months.includes(t.month));
		if (filtered.length === 0) {
			return res
				.status(400)
				.json({ error: "No transactions found for the selected months." });
		}

		const monthRange = months.join(", ");
		let insights;

		if (type === "monthly") {
			// For monthly, analyze each month individually (use the first selected month)
			insights = await generateInsights(filtered, months[0]);
		} else {
			// Trend analysis across all selected months
			insights = await generateTrendAnalysis(filtered, months);
		}

		res.json({ months, type, monthRange, insights });
	} catch (error) {
		console.error("Insights error:", error.message);
		res.status(500).json({ error: error.message });
	}
});

/**
 * POST /api/insights/save — save generated insights to Insights sheet.
 * Body: { monthRange: "Jan 2026, Feb 2026", type: "monthly" | "trend", insights: "..." }
 */
router.post("/insights/save", async (req, res) => {
	try {
		const { monthRange, type, insights } = req.body;

		if (!monthRange || !type || !insights) {
			return res
				.status(400)
				.json({ error: "Missing monthRange, type, or insights." });
		}

		await ensureSheetsExist();
		await writeInsights(monthRange, type, insights);

		res.json({ success: true });
	} catch (error) {
		console.error("Save insights error:", error.message);
		res.status(500).json({ error: error.message });
	}
});

module.exports = router;
module.exports.setCachedTransactions = setCachedTransactions;
module.exports.getCachedTransactions = getCachedTransactions;
