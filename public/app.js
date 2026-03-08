// ── DOM Elements ──
const dropZone = document.getElementById("dropZone");
const fileInput = document.getElementById("fileInput");
const fileInfo = document.getElementById("fileInfo");
const fileName = document.getElementById("fileName");
const clearFile = document.getElementById("clearFile");
const uploadBtn = document.getElementById("uploadBtn");
const uploadSection = document.getElementById("uploadSection");
const progressSection = document.getElementById("progressSection");
const errorDisplay = document.getElementById("errorDisplay");
const results = document.getElementById("results");

let selectedFile = null;
let allCategories = {}; // Populated from GET /api/categories
let currentData = null; // Stores latest response for review handlers

// Fetch categories on page load — store the promise so we can await it later
const categoriesReady = fetch("/api/categories")
	.then((res) => res.json())
	.then((data) => {
		allCategories = data;
		console.log(
			"Categories loaded:",
			Object.keys(allCategories).length,
			"groups",
			Object.keys(allCategories),
		);
	})
	.catch((err) => console.error("Failed to load categories:", err));

// ── Drag & Drop ──
dropZone.addEventListener("click", () => fileInput.click());

dropZone.addEventListener("dragover", (e) => {
	e.preventDefault();
	dropZone.classList.add("drag-over");
});

dropZone.addEventListener("dragleave", () => {
	dropZone.classList.remove("drag-over");
});

dropZone.addEventListener("drop", (e) => {
	e.preventDefault();
	dropZone.classList.remove("drag-over");
	const file = e.dataTransfer.files[0];
	if (file && file.name.endsWith(".csv")) {
		selectFile(file);
	} else {
		showError("Please upload a CSV file.");
	}
});

fileInput.addEventListener("change", () => {
	if (fileInput.files[0]) {
		selectFile(fileInput.files[0]);
	}
});

clearFile.addEventListener("click", () => {
	selectedFile = null;
	fileInput.value = "";
	fileInfo.hidden = true;
	dropZone.hidden = false;
	uploadBtn.disabled = true;
});

uploadBtn.addEventListener("click", () => {
	if (selectedFile) uploadCSV(selectedFile);
});

// Upload Another button
document.getElementById("uploadAnotherBtn").addEventListener("click", () => {
	results.hidden = true;
	uploadSection.hidden = false;
	selectedFile = null;
	fileInput.value = "";
	fileInfo.hidden = true;
	dropZone.hidden = false;
	uploadBtn.disabled = true;
	hideError();
	window.scrollTo({ top: 0, behavior: "smooth" });
});

// ── File Selection ──
function selectFile(file) {
	selectedFile = file;
	fileName.textContent = file.name;
	fileInfo.hidden = false;
	dropZone.hidden = true;
	uploadBtn.disabled = false;
	hideError();
}

// ── Progress Steps ──
function setStep(stepId, state) {
	const step = document.getElementById(stepId);
	step.className = "progress-step " + state; // 'active', 'done', or 'error'
}

function resetProgress() {
	["stepParse", "stepCategorize", "stepSheets", "stepDone"].forEach((id) => {
		const step = document.getElementById(id);
		step.className = "progress-step";
	});
}

// ── Upload ──
async function uploadCSV(file) {
	// Show progress, hide other sections
	uploadSection.hidden = true;
	progressSection.hidden = false;
	results.hidden = true;
	uploadBtn.disabled = true;
	hideError();
	resetProgress();

	// Animate progress steps (since the backend does it all in one request,
	// we simulate progress steps for visual feedback)
	setStep("stepParse", "active");

	const formData = new FormData();
	formData.append("csv", file);

	try {
		// Short delay so user sees the parsing step
		await sleep(400);
		setStep("stepParse", "done");
		setStep("stepCategorize", "active");

		const response = await fetch("/api/upload", {
			method: "POST",
			body: formData,
		});

		const data = await response.json();

		if (!response.ok) {
			throw new Error(data.error || "Upload failed");
		}

		setStep("stepCategorize", "done");
		setStep("stepSheets", "active");
		await sleep(300);

		// Check sheets result
		if (data.sheetsResult && data.sheetsResult.error) {
			setStep("stepSheets", "error");
		} else {
			setStep("stepSheets", "done");
		}

		setStep("stepDone", "done");
		await sleep(500);

		progressSection.hidden = true;
		displayResults(data);
	} catch (error) {
		// Mark current active step as error
		["stepParse", "stepCategorize", "stepSheets", "stepDone"].forEach((id) => {
			const step = document.getElementById(id);
			if (step.classList.contains("active")) {
				step.className = "progress-step error";
			}
		});
		await sleep(500);
		progressSection.hidden = true;
		uploadSection.hidden = false;
		showError(error.message);
		uploadBtn.disabled = false;
	}
}

// ── Display Results ──
function displayResults(data) {
	currentData = data;
	const {
		summary,
		categoryBreakdown,
		transactions,
		uncategorized,
		sheetsResult,
	} = data;

	// Reset banners
	document.getElementById("duplicateBanner").hidden = true;
	document.getElementById("sheetsErrorBanner").hidden = true;

	// Show Google Sheets link if available
	const sheetLink = document.getElementById("sheetLink");
	if (sheetsResult && sheetsResult.sheetUrl) {
		sheetLink.href = sheetsResult.sheetUrl;
		console.log("Sheet link provided:", sheetsResult.sheetUrl);
		sheetLink.parentElement.hidden = false;

		// Show duplicate banner if no new rows were added
		if (sheetsResult.added === 0) {
			document.getElementById("duplicateBanner").hidden = false;
		}
	} else if (sheetsResult && sheetsResult.error) {
		const banner = document.getElementById("sheetsErrorBanner");
		banner.textContent = "Google Sheets update failed: " + sheetsResult.error;
		banner.hidden = false;
		sheetLink.parentElement.hidden = true;
	}

	// Summary cards
	document.getElementById("totalIncome").textContent = formatEUR(
		summary.totalIncome,
	);
	document.getElementById("totalExpenses").textContent = formatEUR(
		summary.totalExpenses,
	);
	document.getElementById("netAmount").textContent = formatEUR(summary.net);
	document.getElementById("totalTransactions").textContent =
		summary.totalTransactions;

	// Color net amount
	const netEl = document.getElementById("netAmount");
	netEl.style.color = summary.net >= 0 ? "#27ae60" : "#e74c3c";

	// Categorization stats
	document.getElementById("statRules").textContent = summary.categorizedByRules;
	document.getElementById("statClaude").textContent =
		summary.categorizedByClaude || 0;
	document.getElementById("statManual").textContent =
		summary.categorizedManually || 0;
	document.getElementById("statUncat").textContent = summary.uncategorizedCount;
	document.getElementById("statSheets").textContent =
		sheetsResult && sheetsResult.added !== undefined
			? sheetsResult.added
			: sheetsResult && sheetsResult.updated !== undefined
				? sheetsResult.updated + " updated"
				: "-";

	// Category breakdown
	const categoryDiv = document.getElementById("categoryBreakdown");
	categoryDiv.innerHTML = "";

	const maxAmount =
		categoryBreakdown.length > 0 ? categoryBreakdown[0].total : 1;

	categoryBreakdown.forEach((cat) => {
		const barWidth = (cat.total / maxAmount) * 100;
		categoryDiv.innerHTML += `
      <div class="category-item">
        <div class="category-name">
          ${escapeHtml(cat.category)}
          <div class="group-label">${escapeHtml(cat.group)}</div>
        </div>
        <div class="category-bar-wrapper">
          <div class="category-bar" style="width: ${barWidth}%"></div>
        </div>
        <div class="category-amount">${formatEUR(cat.total)}</div>
        <div class="category-count">${cat.count}x</div>
      </div>
    `;
	});

	// Transaction table
	const tbody = document.getElementById("transactionBody");
	tbody.innerHTML = "";

	transactions.forEach((t) => {
		const amountClass = t.amount >= 0 ? "amount-positive" : "amount-negative";
		const typeClass = `type-${t.type}`;
		tbody.innerHTML += `
      <tr>
        <td>${t.date}</td>
        <td>${escapeHtml(t.counterparty)}</td>
        <td class="${amountClass}">${formatEUR(t.amount)}</td>
        <td>${escapeHtml(t.group || "-")}</td>
        <td>${escapeHtml(t.category || "-")}</td>
        <td class="${typeClass}">${t.type || "-"}</td>
      </tr>
    `;
	});

	// Uncategorized review section
	const reallyUncategorized = uncategorized.filter(
		(t) => !t.category || t.category === "Uncategorized",
	);
	renderUncategorizedReview(reallyUncategorized);

	// Refresh available months (new upload may add a new month)
	loadAvailableMonths();

	results.hidden = false;
}

// ── Review Interface ──

async function renderUncategorizedReview(uncategorized) {
	const uncatSection = document.getElementById("uncategorizedSection");
	const uncatList = document.getElementById("uncategorizedList");
	document.getElementById("uncatCount").textContent = uncategorized.length;
	document.getElementById("aiProgress").hidden = true;

	console.log("renderUncategorizedReview count:", uncategorized.length);

	if (uncategorized.length === 0) {
		uncatSection.hidden = true;
		return;
	}

	// Ensure categories are loaded before building dropdowns
	if (Object.keys(allCategories).length === 0) {
		try {
			const res = await fetch("/api/categories");
			allCategories = await res.json();
		} catch (err) {
			console.error("Failed to load categories:", err);
		}
	}

	uncatSection.hidden = false;
	uncatList.innerHTML = "";

	// Build group options once
	const groups = Object.keys(allCategories);
	console.log(
		"Building review dropdowns with",
		groups.length,
		"groups:",
		groups,
	);
	const groupOptions = groups
		.map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`)
		.join("");
	// Build all HTML at once instead of appending in a loop (much faster for large lists)
	const html = uncategorized
		.map((t, index) => {
			const defaultType = t.amount > 0 ? "income" : "expense";
			const amountClass = t.amount >= 0 ? "amount-positive" : "amount-negative";
			return `
      <div class="review-item" data-index="${index}" data-date="${t.date}" data-amount="${t.amount}" data-counterparty="${escapeHtml(t.counterparty)}" data-selected-type="${defaultType}">
        <div class="review-item-info">
          <div class="review-title">
            <strong>${escapeHtml(t.counterparty)}</strong>
            <span class="badge-amount ${amountClass}">${formatEUR(t.amount)}</span>
          </div>
          <div class="badge-date">${t.date}</div>
          <span class="hint">${escapeHtml(t.description)}</span>
          <div class="selection-pill empty" data-index="${index}">Not set</div>
        </div>
        <div class="review-item-controls">
          <button class="btn-edit" data-index="${index}">Categorize</button>
        </div>
      </div>
    `;
		})
		.join("");

	uncatList.innerHTML = html;
	updateSaveButtonState();
}

// Modal-based categorization
let modalActiveIndex = null;

function populateModalOptions(current) {
	const groupSelect = document.getElementById("modalGroup");
	groupSelect.innerHTML =
		'<option value="">-- Select group --</option>' +
		Object.keys(allCategories)
			.map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`)
			.join("") +
		'<option value="__custom__">Custom...</option>';

	const typeSelect = document.getElementById("modalType");
	typeSelect.value = current?.type || "expense";

	if (current?.group) {
		if (allCategories[current.group]) {
			groupSelect.value = current.group;
		} else {
			groupSelect.value = "__custom__";
			document.getElementById("modalGroupCustom").value = current.group;
			document.getElementById("modalGroupCustom").hidden = false;
		}
	}

	handleModalGroupChange(current);
}

function handleModalGroupChange(current) {
	const group = document.getElementById("modalGroup").value;
	const categorySelect = document.getElementById("modalCategory");
	const catCustom = document.getElementById("modalCategoryCustom");
	const groupCustom = document.getElementById("modalGroupCustom");

	categorySelect.innerHTML = '<option value="">-- Select category --</option>';
	categorySelect.disabled = !group || group === "__custom__";
	groupCustom.hidden = group !== "__custom__";
	if (group !== "__custom__") groupCustom.value = "";

	if (group === "__custom__") {
		catCustom.hidden = false;
	}

	if (group && group !== "__custom__" && allCategories[group]) {
		allCategories[group].forEach((cat) => {
			categorySelect.insertAdjacentHTML(
				"beforeend",
				`<option value="${escapeHtml(cat)}">${escapeHtml(cat)}</option>`,
			);
		});
		categorySelect.insertAdjacentHTML(
			"beforeend",
			'<option value="__custom__">Custom...</option>',
		);
	}

	catCustom.hidden = true;
	catCustom.value = "";

	if (current?.category) {
		if (group === "__custom__") {
			catCustom.hidden = false;
			catCustom.value = current.category;
		} else if (allCategories[group]?.includes(current.category)) {
			categorySelect.value = current.category;
		} else {
			categorySelect.value = "__custom__";
			catCustom.hidden = false;
			catCustom.value = current.category;
		}
	}
}

document.getElementById("modalGroup").addEventListener("change", () => {
	handleModalGroupChange(null);
});

document.getElementById("modalCategory").addEventListener("change", () => {
	const catSelect = document.getElementById("modalCategory");
	const catCustom = document.getElementById("modalCategoryCustom");
	const isCustom = catSelect.value === "__custom__";
	catCustom.hidden = !isCustom;
	if (!isCustom) catCustom.value = "";
});

// open modal
document.getElementById("uncategorizedList").addEventListener("click", (e) => {
	if (e.target.classList.contains("btn-edit")) {
		modalActiveIndex = e.target.dataset.index;
		const item = document.querySelector(
			`.review-item[data-index="${modalActiveIndex}"]`,
		);
		const current = {
			group: item.dataset.selectedGroup || "",
			category: item.dataset.selectedCategory || "",
			type:
				item.dataset.selectedType ||
				(parseFloat(item.dataset.amount) > 0 ? "income" : "expense"),
		};
		populateModalOptions(current);
		const modal = document.getElementById("catModal");
		modal.hidden = false;
		modal.classList.remove("hidden");
		document.body.style.overflow = "hidden";
	}
});

function closeModal() {
	const modal = document.getElementById("catModal");
	modal.hidden = true;
	modal.classList.add("hidden");
	document.body.style.overflow = "";
	modalActiveIndex = null;
}

document.getElementById("modalClose").addEventListener("click", closeModal);
document.getElementById("modalCancel").addEventListener("click", (e) => {
	e.preventDefault();
	closeModal();
});

document.getElementById("modalApply").addEventListener("click", () => {
	if (modalActiveIndex === null) return;

	const groupSelect = document.getElementById("modalGroup");
	const catSelect = document.getElementById("modalCategory");
	const typeSelect = document.getElementById("modalType");
	const groupCustom = document.getElementById("modalGroupCustom").value.trim();
	const catCustom = document.getElementById("modalCategoryCustom").value.trim();

	const finalGroup =
		groupSelect.value === "__custom__" ? groupCustom : groupSelect.value;
	const finalCategory =
		groupSelect.value === "__custom__"
			? catCustom
			: catSelect.value === "__custom__"
				? catCustom
				: catSelect.value;

	if (!finalGroup || !finalCategory) {
		alert("Please choose a group and category.");
		return;
	}

	const item = document.querySelector(
		`.review-item[data-index="${modalActiveIndex}"]`,
	);
	item.dataset.selectedGroup = finalGroup;
	item.dataset.selectedCategory = finalCategory;
	item.dataset.selectedType = typeSelect.value;

	const pill = item.querySelector(".selection-pill");
	pill.classList.remove("empty");
	pill.textContent = `${finalGroup} • ${finalCategory} • ${typeSelect.value}`;

	updateSaveButtonState();
	closeModal();
});

function updateSaveButtonState() {
	const items = document.querySelectorAll(".review-item");
	let anyComplete = false;

	items.forEach((item) => {
		const group = item.dataset.selectedGroup;
		const category = item.dataset.selectedCategory;
		if (group && category) {
			anyComplete = true;
		}
	});

	document.getElementById("saveReviewBtn").disabled = !anyComplete;
}

// Save All button
document.getElementById("saveReviewBtn").addEventListener("click", async () => {
	const btn = document.getElementById("saveReviewBtn");
	btn.disabled = true;
	btn.classList.add("saving");
	btn.textContent = "Saving...";
	hideError();
	document.getElementById("saveStatus").hidden = true;

	const updates = [];
	document.querySelectorAll(".review-item").forEach((item) => {
		const finalGroup = item.dataset.selectedGroup;
		const finalCategory = item.dataset.selectedCategory;
		const type = item.dataset.selectedType || "expense";

		if (finalGroup && finalCategory) {
			updates.push({
				date: item.dataset.date,
				amount: parseFloat(item.dataset.amount),
				counterparty: item.dataset.counterparty,
				group: finalGroup,
				category: finalCategory,
				type,
			});
		}
	});

	console.log(
		"Submitting review updates:",
		updates.length,
		updates.slice(0, 3),
	);

	if (updates.length === 0) return;

	try {
		const response = await fetch("/api/review", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ updates }),
		});

		const data = await response.json();
		if (!response.ok) throw new Error(data.error || "Save failed");

		console.log("Review response sheetsResult:", data.sheetsResult);
		displayResults(data);

		// Success feedback
		btn.textContent = "Saved";
		btn.classList.remove("saving");
		btn.classList.add("saved");
		const status = document.getElementById("saveStatus");
		status.textContent = "Saved!";
		status.hidden = false;
		setTimeout(() => {
			btn.textContent = "Save All";
			btn.classList.remove("saved");
			status.hidden = true;
		}, 1200);
	} catch (error) {
		showError("Failed to save: " + error.message);
	} finally {
		btn.disabled = false;
		if (!btn.classList.contains("saved")) {
			btn.classList.remove("saving");
			btn.textContent = "Save All";
		}
	}
});

// Categorize with AI button
document
	.getElementById("aiCategorizeBtn")
	.addEventListener("click", async () => {
		const btn = document.getElementById("aiCategorizeBtn");
		const progress = document.getElementById("aiProgress");

		btn.disabled = true;
		btn.textContent = "Categorizing...";
		progress.hidden = false;
		hideError();

		try {
			const response = await fetch("/api/categorize-ai", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
			});

			const data = await response.json();
			if (!response.ok)
				throw new Error(data.error || "AI categorization failed");

			displayResults(data);
		} catch (error) {
			showError("AI categorization failed: " + error.message);
		} finally {
			btn.disabled = false;
			btn.textContent = "Categorize with AI";
			progress.hidden = true;
		}
	});

// ── Insights ──

let lastGeneratedInsights = null; // Stores last result for saving

/**
 * Load available months from Google Sheets and render checkboxes.
 * Shows the insights section if months exist.
 */
async function loadAvailableMonths() {
	try {
		const response = await fetch("/api/months");
		const data = await response.json();
		if (!response.ok) throw new Error(data.error);

		const container = document.getElementById("monthCheckboxes");
		const insightsSection = document.getElementById("insightsSection");

		if (data.months.length === 0) {
			insightsSection.hidden = true;
			return;
		}

		insightsSection.hidden = false;
		container.innerHTML = "";

		data.months.forEach((month) => {
			const id = `month-${month.replace(/\s/g, "-")}`;
			container.innerHTML += `
        <div class="month-checkbox">
          <input type="checkbox" id="${id}" value="${escapeHtml(month)}">
          <label for="${id}">${escapeHtml(month)}</label>
        </div>
      `;
		});

		// Reset state
		document.getElementById("insightsContent").innerHTML = "";
		document.getElementById("saveInsightsBtn").hidden = true;
		lastGeneratedInsights = null;
		updateInsightsButtonState();
	} catch (error) {
		console.error("Failed to load months:", error);
	}
}

function getSelectedMonths() {
	return [...document.querySelectorAll("#monthCheckboxes input:checked")].map(
		(cb) => cb.value,
	);
}

function getInsightType() {
	const activeToggle = document.querySelector(".toggle-btn.active");
	return activeToggle ? activeToggle.dataset.type : "monthly";
}

function updateInsightsButtonState() {
	const selected = getSelectedMonths();
	const type = getInsightType();
	const btn = document.getElementById("insightsBtn");

	if (selected.length === 0) {
		btn.disabled = true;
	} else if (type === "trend" && selected.length < 2) {
		btn.disabled = true;
	} else {
		btn.disabled = false;
	}
}

// Month checkbox change → update button state
document
	.getElementById("monthCheckboxes")
	.addEventListener("change", updateInsightsButtonState);

// Type toggle buttons
document
	.querySelector(".insight-type-toggle")
	.addEventListener("click", (e) => {
		if (!e.target.classList.contains("toggle-btn")) return;
		document
			.querySelectorAll(".toggle-btn")
			.forEach((btn) => btn.classList.remove("active"));
		e.target.classList.add("active");
		updateInsightsButtonState();
	});

// Generate Insights button
document.getElementById("insightsBtn").addEventListener("click", async () => {
	const btn = document.getElementById("insightsBtn");
	const loadingEl = document.getElementById("insightsLoading");
	const contentEl = document.getElementById("insightsContent");
	const saveBtn = document.getElementById("saveInsightsBtn");

	const months = getSelectedMonths();
	const type = getInsightType();

	btn.disabled = true;
	btn.textContent = "Generating...";
	loadingEl.hidden = false;
	contentEl.innerHTML = "";
	saveBtn.hidden = true;

	try {
		const response = await fetch("/api/insights", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ months, type }),
		});

		const data = await response.json();
		if (!response.ok)
			throw new Error(data.error || "Failed to generate insights");

		contentEl.innerHTML = renderMarkdown(data.insights);
		lastGeneratedInsights = data;
		saveBtn.hidden = false;
		btn.textContent = "Regenerate Insights";
	} catch (error) {
		contentEl.innerHTML = `<p class="error-message">${escapeHtml(error.message)}</p>`;
		btn.textContent = "Retry Insights";
	} finally {
		btn.disabled = false;
		loadingEl.hidden = true;
	}
});

// Save Insights to Google Sheets
document
	.getElementById("saveInsightsBtn")
	.addEventListener("click", async () => {
		if (!lastGeneratedInsights) return;

		const btn = document.getElementById("saveInsightsBtn");
		btn.disabled = true;
		btn.textContent = "Saving...";

		try {
			const response = await fetch("/api/insights/save", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					monthRange: lastGeneratedInsights.monthRange,
					type: lastGeneratedInsights.type,
					insights: lastGeneratedInsights.insights,
				}),
			});

			const data = await response.json();
			if (!response.ok) throw new Error(data.error || "Failed to save");

			btn.textContent = "Saved!";
			setTimeout(() => {
				btn.textContent = "Save to Google Sheets";
				btn.disabled = false;
			}, 2000);
		} catch (error) {
			showError("Failed to save insights: " + error.message);
			btn.textContent = "Save to Google Sheets";
			btn.disabled = false;
		}
	});

// Load months on page load
loadAvailableMonths();

/**
 * Simple markdown to HTML renderer.
 * Handles headers, bold, italic, lists, and paragraphs.
 */
function renderMarkdown(md) {
	let html = md
		// Headers
		.replace(/^### (.+)$/gm, "<h3>$1</h3>")
		.replace(/^## (.+)$/gm, "<h2>$1</h2>")
		.replace(/^# (.+)$/gm, "<h1>$1</h1>")
		// Bold and italic
		.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
		.replace(/\*(.+?)\*/g, "<em>$1</em>")
		// Unordered lists
		.replace(/^[-*] (.+)$/gm, "<li>$1</li>")
		// Ordered lists
		.replace(/^\d+\. (.+)$/gm, "<li>$1</li>")
		// Horizontal rules
		.replace(/^---$/gm, "<hr>");

	// Wrap consecutive <li> elements in <ul>
	html = html.replace(/((?:<li>.*<\/li>\n?)+)/g, "<ul>$1</ul>");

	// Convert remaining double newlines to paragraph breaks
	html = html.replace(/\n\n/g, "</p><p>");
	html = "<p>" + html + "</p>";

	// Clean up empty paragraphs
	html = html.replace(/<p>\s*<\/p>/g, "");
	html = html.replace(/<p>\s*(<h[123]>)/g, "$1");
	html = html.replace(/(<\/h[123]>)\s*<\/p>/g, "$1");
	html = html.replace(/<p>\s*(<ul>)/g, "$1");
	html = html.replace(/(<\/ul>)\s*<\/p>/g, "$1");
	html = html.replace(/<p>\s*(<hr>)\s*<\/p>/g, "$1");

	return html;
}

// ── Helpers ──
function formatEUR(amount) {
	return new Intl.NumberFormat("nl-NL", {
		style: "currency",
		currency: "EUR",
	}).format(amount);
}

function escapeHtml(str) {
	if (!str) return "";
	const div = document.createElement("div");
	div.textContent = str;
	return div.innerHTML;
}

function showError(message) {
	errorDisplay.textContent = message;
	errorDisplay.hidden = false;
}

function hideError() {
	errorDisplay.hidden = true;
}

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
