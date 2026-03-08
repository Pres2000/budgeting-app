const fs = require("fs");
const { parse } = require("csv-parse/sync");

/**
 * Parse a Rabobank CSV export into structured transaction objects.
 *
 * Supports both the full bank export (26 columns) and simplified CSVs.
 * Only the relevant columns are used: Datum, Bedrag, Saldo na trn,
 * Naam tegenpartij, Omschrijving-1.
 *
 * Handles Rabobank-specific quirks:
 * - European decimal format: "-80,00" -> -80.00
 * - Quoted negative amounts with embedded commas
 * - Date formats: YYYY-MM-DD (full export) and M/D/YY (simplified)
 */
function parseRabobankCSV(filePath) {
	const fileContent = fs.readFileSync(filePath, "utf-8");

	if (!fileContent.trim()) {
		throw new Error("The CSV file is empty.");
	}

	// Fix malformed quotes from Rabobank exports.
	// Some counterparty names contain literal quotes (e.g., "De Koninklijke...")
	// which the bank exports as ,""De Koninklijke..." — an improperly escaped quote.
	// Strip the extra quote so the CSV parser can handle it.
	const cleanedContent = fileContent.replace(/,""(?=[^",\r\n])/g, ',"');

	const records = parse(cleanedContent, {
		columns: true,
		skip_empty_lines: true,
		relax_quotes: true,
	});

	// Validate expected Rabobank column headers (check before row count so we give the right error)
	if (records.length > 0) {
		const firstRow = records[0];
		const requiredColumns = ["Datum", "Bedrag", "Naam tegenpartij"];
		const missingColumns = requiredColumns.filter((col) => !(col in firstRow));
		if (missingColumns.length > 0) {
			throw new Error(
				`This does not appear to be a Rabobank CSV export. Missing columns: ${missingColumns.join(", ")}. ` +
					`Expected columns: Datum, Bedrag, Saldo na trn, Naam tegenpartij, Omschrijving-1`,
			);
		}
	} else {
		// Check if the file has headers at all by re-parsing without columns mode
		const rawRecords = parse(fileContent, {
			skip_empty_lines: true,
			trim: true,
		});
		if (rawRecords.length > 0) {
			const headers = rawRecords[0];
			const requiredColumns = ["Datum", "Bedrag", "Naam tegenpartij"];
			const missingColumns = requiredColumns.filter(
				(col) => !headers.includes(col),
			);
			if (missingColumns.length > 0) {
				throw new Error(
					`This does not appear to be a Rabobank CSV export. Missing columns: ${missingColumns.join(", ")}. ` +
						`Expected columns: Datum, Bedrag, Saldo na trn, Naam tegenpartij, Omschrijving-1`,
				);
			}
		}
		throw new Error(
			"The CSV file contains no transaction data (only headers or empty).",
		);
	}

	return records.map((row) => ({
		date: convertDate(row["Datum"]),
		month: deriveMonth(row["Datum"]),
		counterparty: row["Naam tegenpartij"] || "",
		description: row["Omschrijving-1"] || "",
		amount: convertAmount(row["Bedrag"]),
		balanceAfter: convertAmount(row["Saldo na trn"]),
		group: null, // Filled by categorizer
		category: null, // Filled by categorizer
		categorizedBy: null, // 'rule', 'claude', or 'manual'
		type: null, // 'income', 'expense', or 'transfer'
		importDate: new Date().toISOString().split("T")[0],
	}));
}

/**
 * Convert European amount string to a number.
 * "-80,00" -> -80.00
 * "+926,87" -> 926.87
 * "+1100,00" -> 1100.00
 */
function convertAmount(europeanStr) {
	if (!europeanStr) return 0;
	const cleaned = europeanStr
		.replace(/"/g, "") // Remove any quotes
		.replace("+", "") // Remove leading +
		.replace(",", "."); // European decimal -> standard decimal
	return parseFloat(cleaned);
}

/**
 * Convert date string to YYYY-MM-DD.
 * Supports both formats:
 *   - Rabobank full export:  "2026-01-02" (YYYY-MM-DD) -> "2026-01-02"
 *   - Simplified/manual CSV: "1/2/26"     (M/D/YY)     -> "2026-01-02"
 */
function convertDate(dateStr) {
	if (dateStr.includes("-")) {
		// Already YYYY-MM-DD from the bank's full export
		return dateStr;
	}
	const [month, day, year] = dateStr.split("/");
	const fullYear = parseInt(year) + 2000;
	return `${fullYear}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

/**
 * Derive a human-readable month label from a date string.
 * Supports both formats:
 *   - "2026-01-02" (YYYY-MM-DD) -> "Jan 2026"
 *   - "1/2/26"     (M/D/YY)     -> "Jan 2026"
 */
function deriveMonth(dateStr) {
	const monthNames = [
		"Jan",
		"Feb",
		"Mar",
		"Apr",
		"May",
		"Jun",
		"Jul",
		"Aug",
		"Sep",
		"Oct",
		"Nov",
		"Dec",
	];
	if (dateStr.includes("-")) {
		// YYYY-MM-DD from the bank's full export
		const [year, month] = dateStr.split("-");
		return `${monthNames[parseInt(month) - 1]} ${year}`;
	}
	const [month] = dateStr.split("/");
	const year = parseInt(dateStr.split("/")[2]) + 2000;
	return `${monthNames[parseInt(month) - 1]} ${year}`;
}

module.exports = { parseRabobankCSV, convertAmount, convertDate, deriveMonth };
