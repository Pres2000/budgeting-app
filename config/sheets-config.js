/**
 * Google Sheets layout configuration.
 * Defines sheet names, column layouts, and formatting.
 */

const SHEET_NAMES = {
	TRANSACTIONS: "Transactions",
	ANNUAL_BUDGET: "Annual Budget",
	MONTHLY_SUMMARY: "Monthly Summary",
	CATEGORIES: "Categories",
	DASHBOARD: "Dashboard",
	INSIGHTS: "Insights",
};

// Column headers for the Transactions sheet
const TRANSACTION_HEADERS = [
	"Date",
	"Month",
	"Counterparty",
	"Description",
	"Amount",
	"Balance After",
	"Group",
	"Category",
	"Categorized By",
	"Type",
	"Import Date",
];

// Column headers for Monthly Summary
const MONTHLY_SUMMARY_HEADERS = [
	"Month",
	"Group",
	"Category",
	"Total Amount",
	"Transaction Count",
	"Type",
];

// Column headers for Categories reference
const CATEGORIES_HEADERS = [
	"Group",
	"Category",
	"Type",
	"Example Merchants",
	"Monthly Budget Target",
];

// Column headers for Insights
const INSIGHTS_HEADERS = ["Month Range", "Type", "Generated Date", "Insights"];

// Month labels in order
const MONTH_LABELS = [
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

module.exports = {
	SHEET_NAMES,
	TRANSACTION_HEADERS,
	MONTHLY_SUMMARY_HEADERS,
	CATEGORIES_HEADERS,
	INSIGHTS_HEADERS,
	MONTH_LABELS,
};
