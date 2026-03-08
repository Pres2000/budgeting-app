const Anthropic = require("@anthropic-ai/sdk").default;

function getClient() {
	if (
		!process.env.CLAUDE_API_KEY ||
		process.env.CLAUDE_API_KEY === "sk-ant-your-key-here"
	) {
		throw new Error("Claude API key not configured");
	}
	return new Anthropic({ apiKey: process.env.CLAUDE_API_KEY });
}

// ── Categorization ──

const BATCH_SIZE = 40;

/**
 * Categorize unknown transactions using Claude API.
 * Splits into batches of BATCH_SIZE to avoid response truncation.
 * Returns an array of { group, category, type } or null for failed items.
 */
async function categorizeWithClaude(transactions, knownCategories) {
	const client = getClient();

	// Build a flat list of "Group > Category" for Claude to pick from
	const categoryList = [];
	Object.entries(knownCategories).forEach(([group, subcats]) => {
		subcats.forEach((cat) => categoryList.push(`${group} > ${cat}`));
	});

	// Split into batches
	const batches = [];
	for (let i = 0; i < transactions.length; i += BATCH_SIZE) {
		batches.push(transactions.slice(i, i + BATCH_SIZE));
	}

	const allResults = [];

	for (let b = 0; b < batches.length; b++) {
		const batch = batches[b];
		const transactionLines = batch
			.map(
				(t, i) =>
					`${i}: Counterparty="${t.counterparty}" Description="${t.description}" Amount=${t.amount}`,
			)
			.join("\n");

		// ~100 tokens per result gives comfortable headroom
		const maxTokens = Math.max(1024, batch.length * 100);

		try {
			const response = await client.messages.create({
				model: "claude-sonnet-4-5-20250929",
				max_tokens: maxTokens,
				messages: [
					{
						role: "user",
						content: `You are a Dutch personal finance categorization assistant.

Given these spending categories (format: "Group > Category"):
${categoryList.join("\n")}

Categorize each of the following bank transactions. Pick the best matching category from the list above. If none fit well, use "Uncategorized > Uncategorized".

For each transaction, determine if it is "income", "expense", or "transfer" based on the amount (positive = income, negative = expense).

Transactions:
${transactionLines}

Respond with ONLY a valid JSON array. Each element must have: "index" (number), "group" (string), "category" (string), "type" (string: income/expense/transfer).
No other text, just the JSON array.`,
					},
				],
			});

			const text = response.content[0].text.trim();
			const jsonStr = text
				.replace(/```json?\n?/g, "")
				.replace(/```/g, "")
				.trim();
			const results = JSON.parse(jsonStr);

			allResults.push(
				...results.map((r) => ({
					group: r.group,
					category: r.category,
					type: r.type,
				})),
			);

			console.log(
				`Claude batch ${b + 1}/${batches.length}: categorized ${results.length} transactions`,
			);
		} catch (error) {
			console.error(
				`Claude batch ${b + 1}/${batches.length} failed: ${error.message}`,
			);
			// Fill with nulls for this batch so indices stay aligned
			allResults.push(...batch.map(() => null));
		}
	}

	return allResults;
}

// ── Financial Insights ──

/**
 * Generate monthly financial insights and budget advice.
 */
async function generateInsights(transactions, month) {
	const client = getClient();

	// Separate by type
	const income = transactions.filter(
		(t) => t.type === "income" && t.month === month,
	);
	const expenses = transactions.filter(
		(t) => t.type === "expense" && t.month === month,
	);
	const transfers = transactions.filter(
		(t) => t.type === "transfer" && t.month === month,
	);

	const totalIncome = income.reduce((sum, t) => sum + t.amount, 0);
	const totalExpenses = Math.abs(
		expenses.reduce((sum, t) => sum + t.amount, 0),
	);
	const net = totalIncome - totalExpenses;

	// Aggregate expenses by group > category
	const catTotals = {};
	expenses.forEach((t) => {
		const key = `${t.group} > ${t.category}`;
		if (!catTotals[key]) catTotals[key] = { total: 0, count: 0 };
		catTotals[key].total += Math.abs(t.amount);
		catTotals[key].count++;
	});
	const sortedCats = Object.entries(catTotals).sort(
		(a, b) => b[1].total - a[1].total,
	);

	// Savings info
	const savingsOut = Math.abs(
		transfers.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0),
	);
	const savingsIn = transfers
		.filter((t) => t.amount > 0)
		.reduce((s, t) => s + t.amount, 0);

	// Top 10 largest expenses
	const topExpenses = [...expenses]
		.sort((a, b) => a.amount - b.amount)
		.slice(0, 10);

	const incomeSection = income
		.map((t) => `  ${t.counterparty}: EUR ${t.amount.toFixed(2)}`)
		.join("\n");

	const expenseSection = sortedCats
		.map(
			([name, data]) =>
				`  ${name}: EUR ${data.total.toFixed(2)} (${data.count} transactions)`,
		)
		.join("\n");

	const topExpensesSection = topExpenses
		.map(
			(t) =>
				`  ${t.date} | ${t.counterparty} | EUR ${t.amount.toFixed(2)} | ${t.group} > ${t.category}`,
		)
		.join("\n");

	const response = await client.messages.create({
		model: "claude-sonnet-4-5-20250929",
		max_tokens: 2048,
		messages: [
			{
				role: "user",
				content: `You are a friendly, practical personal finance advisor for a Dutch household.
Analyze this month's (${month}) financial data and provide actionable insights.

INCOME (Total: EUR ${totalIncome.toFixed(2)}):
${incomeSection}

EXPENSES BY CATEGORY (Total: EUR ${totalExpenses.toFixed(2)}):
${expenseSection}

SAVINGS TRANSFERS:
  Transferred to savings: EUR ${savingsOut.toFixed(2)}
  Transferred from savings: EUR ${savingsIn.toFixed(2)}
  Net savings: EUR ${(savingsOut - savingsIn).toFixed(2)}

NET RESULT (Income - Expenses): EUR ${net.toFixed(2)}

TOP 10 LARGEST EXPENSES:
${topExpensesSection}

Please provide:
1. **Monthly Summary**: A 2-3 sentence overview of financial health this month.
2. **Key Observations**: 3-5 bullet points about spending patterns or notable items.
3. **Category Analysis**: For the top 5 expense categories, note if spending seems reasonable or high.
4. **Savings Assessment**: Comment on savings behavior (transfers to vs from savings).
5. **Actionable Tips**: 2-3 specific, practical suggestions to optimize spending next month.
6. **Suggested Budget Targets**: Recommend reasonable monthly budget targets for the top 5 expense categories.

Keep the tone helpful and encouraging, not judgmental. Use EUR for all amounts. Format with Markdown.`,
			},
		],
	});

	return response.content[0].text;
}

// ── Multi-Month Trend Analysis ──

/**
 * Generate trend analysis across multiple months.
 * Pre-aggregates data server-side to save input tokens.
 */
async function generateTrendAnalysis(transactions, months) {
	const client = getClient();

	// Build per-month summaries
	const monthlySummaries = months
		.map((month) => {
			const monthTxns = transactions.filter((t) => t.month === month);
			const income = monthTxns.filter((t) => t.type === "income");
			const expenses = monthTxns.filter((t) => t.type === "expense");
			const transfers = monthTxns.filter((t) => t.type === "transfer");

			const totalIncome = income.reduce((sum, t) => sum + t.amount, 0);
			const totalExpenses = Math.abs(
				expenses.reduce((sum, t) => sum + t.amount, 0),
			);
			const savingsOut = Math.abs(
				transfers.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0),
			);

			// Top expense categories for this month
			const catTotals = {};
			expenses.forEach((t) => {
				const key = `${t.group} > ${t.category}`;
				if (!catTotals[key]) catTotals[key] = 0;
				catTotals[key] += Math.abs(t.amount);
			});
			const topCats = Object.entries(catTotals)
				.sort((a, b) => b[1] - a[1])
				.slice(0, 8)
				.map(([name, total]) => `    ${name}: EUR ${total.toFixed(2)}`)
				.join("\n");

			return `${month}:
  Income: EUR ${totalIncome.toFixed(2)}
  Expenses: EUR ${totalExpenses.toFixed(2)}
  Net: EUR ${(totalIncome - totalExpenses).toFixed(2)}
  Savings transferred: EUR ${savingsOut.toFixed(2)}
  Transactions: ${monthTxns.length}
  Top categories:
${topCats}`;
		})
		.join("\n\n");

	const response = await client.messages.create({
		model: "claude-sonnet-4-5-20250929",
		max_tokens: 3000,
		messages: [
			{
				role: "user",
				content: `You are a friendly, practical personal finance advisor for a Dutch household.
Analyze the following multi-month financial data and identify trends, patterns, and provide actionable advice.

MONTHLY SUMMARIES:
${monthlySummaries}

Please provide:
1. **Trend Overview**: A 2-3 sentence summary of how finances have evolved across these months.
2. **Income Trends**: Are income sources stable, growing, or declining?
3. **Spending Trends**: Which expense categories are increasing or decreasing over time? Any concerning patterns?
4. **Savings Behavior**: How consistent is savings behavior? Is it improving or declining?
5. **Month-over-Month Comparison**: A brief comparison highlighting the biggest changes between consecutive months.
6. **Notable Patterns**: Any seasonal patterns, one-time anomalies, or recurring issues?
7. **Recommendations**: 3-5 specific, actionable suggestions based on the trends observed.

Keep the tone helpful and encouraging, not judgmental. Use EUR for all amounts. Format with Markdown.`,
			},
		],
	});

	return response.content[0].text;
}

module.exports = {
	categorizeWithClaude,
	generateInsights,
	generateTrendAnalysis,
};
