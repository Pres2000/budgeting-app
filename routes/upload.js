const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { parseRabobankCSV } = require("../services/csv-parser");
const { categorizeAll } = require("../services/categorizer");
const { writeAllToSheets } = require("../services/sheets-service");
const { setCachedTransactions } = require("./insights");

const router = express.Router();

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, "..", "uploads");
if (!fs.existsSync(uploadsDir)) {
	fs.mkdirSync(uploadsDir, { recursive: true });
}

// Configure multer for CSV uploads
const storage = multer.diskStorage({
	destination: uploadsDir,
	filename: (req, file, cb) => {
		cb(null, `${Date.now()}-${file.originalname}`);
	},
});

const upload = multer({
	storage,
	limits: { fileSize: 5 * 1024 * 1024 }, // 5MB max
	fileFilter: (req, file, cb) => {
		if (file.mimetype === "text/csv" || file.originalname.endsWith(".csv")) {
			cb(null, true);
		} else {
			cb(
				new Error("Only CSV files are allowed. Please upload a .csv file."),
				false,
			);
		}
	},
});

router.post(
	"/upload",
	(req, res, next) => {
		upload.single("csv")(req, res, (err) => {
			if (err instanceof multer.MulterError) {
				if (err.code === "LIMIT_FILE_SIZE") {
					return res
						.status(400)
						.json({ error: "File too large. Maximum size is 5MB." });
				}
				return res.status(400).json({ error: `Upload error: ${err.message}` });
			}
			if (err) {
				return res.status(400).json({ error: err.message });
			}
			next();
		});
	},
	async (req, res) => {
		try {
			if (!req.file) {
				return res.status(400).json({ error: "No CSV file uploaded." });
			}

			// Step 1: Parse the CSV
			let transactions;
			try {
				transactions = parseRabobankCSV(req.file.path);
			} catch (parseError) {
				// Clean up the file before returning the error
				fs.unlinkSync(req.file.path);
				return res.status(400).json({ error: parseError.message });
			}

			// Step 2: Categorize all transactions (rules only — user reviews uncategorized later)
			const categorized = categorizeAll(transactions);

			// Step 3: Compute summary stats
			const income = categorized.filter((t) => t.type === "income");
			const expenses = categorized.filter((t) => t.type === "expense");
			const transfers = categorized.filter((t) => t.type === "transfer");
			const uncategorized = categorized.filter(
				(t) => !t.category || t.category === "Uncategorized",
			);
			console.log(
				`/upload parsed ${categorized.length} txns: income=${income.length}, expenses=${expenses.length}, transfers=${transfers.length}, uncategorized=${uncategorized.length}`,
			);

			const totalIncome = income.reduce((sum, t) => sum + t.amount, 0);
			const totalExpenses = Math.abs(
				expenses.reduce((sum, t) => sum + t.amount, 0),
			);
			const net = totalIncome - totalExpenses;

			// Build category breakdown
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

			// Step 4: Write to Google Sheets
			let sheetsResult = null;
			try {
				sheetsResult = await writeAllToSheets(categorized);
				console.log(`Sheets updated: ${sheetsResult.added} new rows added.`);
			} catch (sheetsError) {
				console.error("Google Sheets error:", sheetsError.message);
				sheetsResult = { error: sheetsError.message };
			}

			// Step 5: Cache transactions for insights endpoint
			setCachedTransactions(categorized);

			// Determine the month from the data
			const months = [...new Set(categorized.map((t) => t.month))];
			const currentMonth = months[months.length - 1];

			// Clean up the uploaded file
			fs.unlinkSync(req.file.path);

			res.json({
				success: true,
				month: currentMonth,
				summary: {
					totalTransactions: categorized.length,
					categorizedByRules: categorized.filter(
						(t) => t.categorizedBy === "rule",
					).length,
					categorizedByClaude: categorized.filter(
						(t) => t.categorizedBy === "claude",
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
				transactions: categorized,
				uncategorized,
				sheetsResult,
			});
		} catch (error) {
			// Clean up uploaded file on any unexpected error
			if (req.file && fs.existsSync(req.file.path)) {
				fs.unlinkSync(req.file.path);
			}
			console.error("Upload error:", error);
			res.status(500).json({
				error:
					"An unexpected error occurred while processing your file. Please try again.",
			});
		}
	},
);

module.exports = router;
