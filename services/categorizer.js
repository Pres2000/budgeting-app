const { CATEGORY_RULES } = require("../config/categories");

/**
 * Categorize a single transaction using the rule-based system.
 * Returns { group, category, type, categorizedBy } or null if no rule matches.
 */
function categorizeByRules(transaction) {
	for (const rule of CATEGORY_RULES) {
		const matchField = rule.matchField || "counterparty";
		let textToSearch;

		if (matchField === "counterparty") {
			textToSearch = transaction.counterparty;
		} else if (matchField === "description") {
			textToSearch = transaction.description;
		} else if (matchField === "both") {
			textToSearch = `${transaction.counterparty} ${transaction.description}`;
		}

		if (rule.pattern.test(textToSearch)) {
			return {
				group: rule.group,
				category: rule.category,
				type: rule.type,
				categorizedBy: "rule",
			};
		}
	}
	return null;
}

/**
 * Categorize all transactions using rule-based categorization only.
 * Uncategorized transactions are left for the user to review manually
 * or categorize with AI via the review interface.
 */
function categorizeAll(transactions) {
	return transactions.map((t) => {
		const ruleResult = categorizeByRules(t);

		if (ruleResult) {
			return {
				...t,
				group: ruleResult.group,
				category: ruleResult.category,
				type: ruleResult.type,
				categorizedBy: ruleResult.categorizedBy,
			};
		}

		// Infer basic type from amount if no rule matched
		const inferredType = t.amount > 0 ? "income" : "expense";
		return {
			...t,
			group: "Uncategorized",
			category: "Uncategorized",
			type: inferredType,
			categorizedBy: null,
		};
	});
}

module.exports = { categorizeByRules, categorizeAll };
