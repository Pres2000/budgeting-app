/**
 * Rule-based categorization map for Rabobank transactions.
 *
 * Each rule has:
 *   - pattern: RegExp to match against the transaction text
 *   - group: Parent category (e.g., "Utilities")
 *   - category: Subcategory (e.g., "Water")
 *   - type: "income", "expense", or "transfer"
 *   - matchField: "counterparty" (default), "description", or "both"
 *
 * IMPORTANT: Rules are evaluated top to bottom, first match wins.
 * Put more specific rules BEFORE more general ones.
 */
const CATEGORY_RULES = [
	// ── SAVINGS / INTERNAL TRANSFERS ──
	// Must come early because these counterparty names appear in other contexts
	{
		pattern: /vrij spaargeld/i,
		group: "Savings",
		category: "Savings Transfer",
		type: "transfer",
	},
	{
		pattern: /van: vrij spaargeld/i,
		group: "Savings",
		category: "Internal Transfer",
		type: "transfer",
		matchField: "description",
	},
	{
		pattern: /credit card and spending money/i,
		group: "Savings",
		category: "Internal Transfer",
		type: "transfer",
		matchField: "description",
	},

	// ── INCOME ──
	{
		pattern: /sarawak nederland/i,
		group: "Income",
		category: "Salary",
		type: "income",
	},
	{
		pattern: /zijdewind adviseurs/i,
		group: "Income",
		category: "Salary",
		type: "income",
	},
	{
		pattern: /belastingdienst.*ib\/pvv/i,
		group: "Income",
		category: "Tax Refund",
		type: "income",
		matchField: "both",
	},

	// ── INSURANCE (specific before general) ──
	{
		pattern: /interpolis zorgverzekeringen/i,
		group: "Insurance",
		category: "Health Insurance",
		type: "expense",
	},
	{
		pattern: /interpolis.*zorgkostennota/i,
		group: "Insurance",
		category: "Health Insurance",
		type: "expense",
		matchField: "both",
	},
	{
		pattern: /interpolis.*overlijd/i,
		group: "Insurance",
		category: "Life Insurance",
		type: "expense",
		matchField: "both",
	},
	{
		pattern: /interpolis.*alles in een/i,
		group: "Insurance",
		category: "Home Insurance",
		type: "expense",
		matchField: "both",
	},

	// ── UTILITIES ──
	{
		pattern: /waterleidingbedrijf/i,
		group: "Utilities",
		category: "Water",
		type: "expense",
	},
	{
		pattern: /vattenfall/i,
		group: "Utilities",
		category: "Energy",
		type: "expense",
	},
	{
		pattern: /ziggo/i,
		group: "Utilities",
		category: "Internet",
		type: "expense",
	},
	{
		pattern: /simpel/i,
		group: "Utilities",
		category: "Phone",
		type: "expense",
	},

	// ── GROCERIES ──
	{
		pattern: /albert heijn/i,
		group: "Groceries",
		category: "Groceries",
		type: "expense",
	},
	{
		pattern: /jumbo/i,
		group: "Groceries",
		category: "Groceries",
		type: "expense",
	},
	{
		pattern: /vomar/i,
		group: "Groceries",
		category: "Groceries",
		type: "expense",
	},

	// ── TAXES ──
	{
		pattern: /belastingdienst/i,
		group: "Taxes",
		category: "Road Tax",
		type: "expense",
	},

	// ── HOUSING ──
	{
		pattern: /karwei/i,
		group: "Housing",
		category: "Home & Garden",
		type: "expense",
	},
	{
		pattern: /tuincentrum/i,
		group: "Housing",
		category: "Home & Garden",
		type: "expense",
	},
	{
		pattern: /ikea/i,
		group: "Housing",
		category: "Home & Garden",
		type: "expense",
		matchField: "both",
	},

	// ── TRANSPORT ──
	{
		pattern: /fieten olie/i,
		group: "Transport",
		category: "Fuel",
		type: "expense",
	},
	{
		pattern: /ease2pay.*parkeren/i,
		group: "Transport",
		category: "Parking",
		type: "expense",
		matchField: "both",
	},
	{
		pattern: /parking/i,
		group: "Transport",
		category: "Parking",
		type: "expense",
	},

	// ── TRAVEL ──
	{
		pattern: /easyjet/i,
		group: "Travel",
		category: "Flights",
		type: "expense",
	},
	{
		pattern: /getyourguide/i,
		group: "Travel",
		category: "Activities",
		type: "expense",
	},
	{
		pattern: /carrefour/i,
		group: "Travel",
		category: "Travel Shopping",
		type: "expense",
	},

	// ── DINING ──
	{
		pattern: /thuisbezorgd/i,
		group: "Dining",
		category: "Takeaway/Delivery",
		type: "expense",
		matchField: "both",
	},
	{
		pattern: /takeaway\.com/i,
		group: "Dining",
		category: "Takeaway/Delivery",
		type: "expense",
		matchField: "both",
	},
	{
		pattern: /sushipoint/i,
		group: "Dining",
		category: "Takeaway/Delivery",
		type: "expense",
		matchField: "both",
	},
	{
		pattern: /restaurant/i,
		group: "Dining",
		category: "Restaurants",
		type: "expense",
		matchField: "both",
	},

	// ── ENTERTAINMENT ──
	{
		pattern: /kinepolis/i,
		group: "Entertainment",
		category: "Cinema",
		type: "expense",
	},
	{
		pattern: /postcode loterij/i,
		group: "Entertainment",
		category: "Subscriptions",
		type: "expense",
	},

	// ── CLOTHING ──
	{
		pattern: /h & m|h&m/i,
		group: "Clothing",
		category: "Clothing",
		type: "expense",
	},
	{
		pattern: /sissy-boy/i,
		group: "Clothing",
		category: "Clothing",
		type: "expense",
	},
	{
		pattern: /lc waikiki/i,
		group: "Clothing",
		category: "Clothing",
		type: "expense",
	},

	// ── HEALTH & BEAUTY ──
	{
		pattern: /kapsalon/i,
		group: "Health & Beauty",
		category: "Hair",
		type: "expense",
	},
	{
		pattern: /specsavers/i,
		group: "Health & Beauty",
		category: "Optical",
		type: "expense",
	},
	{
		pattern: /etos/i,
		group: "Health & Beauty",
		category: "Pharmacy/Drugstore",
		type: "expense",
	},
	{
		pattern: /kruidvat/i,
		group: "Health & Beauty",
		category: "Pharmacy/Drugstore",
		type: "expense",
	},

	// ── SHOPPING ──
	{
		pattern: /amazon/i,
		group: "Shopping",
		category: "Online Shopping",
		type: "expense",
	},
	{
		pattern: /hema/i,
		group: "Shopping",
		category: "General Retail",
		type: "expense",
	},
	{
		pattern: /action \d/i,
		group: "Shopping",
		category: "General Retail",
		type: "expense",
	},

	// ── BANKING ──
	{
		pattern: /^rabobank$/i,
		group: "Banking",
		category: "Bank Fees",
		type: "expense",
	},
	{
		pattern: /rabobank nederland/i,
		group: "Banking",
		category: "Credit Card",
		type: "expense",
	},

	// ── FITNESS ──
	{
		pattern: /sportcentrum|weyver/i,
		group: "Fitness",
		category: "Gym",
		type: "expense",
	},
	{
		pattern: /sportcentrum|weyver/i,
		group: "Fitness",
		category: "Gym",
		type: "expense",
		matchField: "both",
	},

	// ── CHARITY ──
	{
		pattern: /verhuisdieren/i,
		group: "Charity",
		category: "Donations",
		type: "expense",
	},

	// ── HEALTH & BEAUTY (description-based fallbacks) ──
	{
		pattern: /specsavers/i,
		group: "Health & Beauty",
		category: "Optical",
		type: "expense",
		matchField: "both",
	},

	// ── HOBBIES ──
	{
		pattern: /shanice van der fluit/i,
		group: "Hobbies",
		category: "Hobbies",
		type: "expense",
	},

	// ── PERSONAL TRANSFERS ──
	{
		pattern: /tikkie/i,
		group: "Personal",
		category: "Tikkie/Transfers",
		type: "expense",
	},
	{
		pattern: /betaalverzoek/i,
		group: "Personal",
		category: "Tikkie/Transfers",
		type: "expense",
	},
];

/**
 * All known category groups with their subcategories.
 * Used by Claude API to pick from known categories.
 */
const ALL_CATEGORIES = {
	Groceries: ["Groceries"],
	Utilities: ["Water", "Energy", "Internet", "Phone"],
	Insurance: ["Health Insurance", "Home Insurance", "Life Insurance"],
	Housing: ["Home & Garden"],
	Transport: ["Fuel", "Parking", "Public Transport"],
	Travel: ["Flights", "Accommodation", "Activities", "Travel Shopping"],
	Dining: ["Restaurants", "Takeaway/Delivery"],
	Shopping: ["Online Shopping", "General Retail"],
	"Health & Beauty": ["Hair", "Optical", "Pharmacy/Drugstore"],
	Clothing: ["Clothing"],
	Entertainment: ["Cinema", "Subscriptions"],
	Fitness: ["Gym"],
	Banking: ["Bank Fees", "Credit Card"],
	Taxes: ["Road Tax", "Income Tax"],
	Charity: ["Donations"],
	Hobbies: ["Hobbies"],
	Personal: ["Tikkie/Transfers", "Gifts"],
	Income: ["Salary", "Tax Refund", "Refunds"],
	Savings: ["Savings Transfer", "Internal Transfer"],
};

module.exports = { CATEGORY_RULES, ALL_CATEGORIES };
