# Budget Tracker

A personal budgeting web app that turns your Rabobank CSV exports into categorized, searchable spending data — synced to Google Sheets and analyzed by AI.

## What It Does

Upload a bank transaction export and the app will:

1. **Parse** your Rabobank CSV file
2. **Categorize** each transaction automatically — first by rule-based matching, then by Claude AI for anything that doesn't match
3. **Let you review** any uncategorized transactions manually, or run AI categorization on demand
4. **Sync** new transactions to your Google Sheet (duplicates are detected and skipped)
5. **Generate AI insights** — monthly breakdowns or multi-month trend analysis — with actionable budgeting advice

---

## Features

- Drag-and-drop CSV upload
- Hybrid categorization: rule-based → Claude AI → manual fallback
- Live progress indicator during processing
- Review interface for uncategorized transactions
- Spending summary with income, expenses, and net totals
- Category breakdown view
- Monthly and trend analysis via Claude AI
- Google Sheets sync with duplicate detection
- Categorization stats (how many were categorized by rules, AI, or manually)

---

## Tech Stack

| Layer | Tech |
|---|---|
| Backend | Node.js / Express |
| Frontend | HTML, CSS, Vanilla JavaScript |
| AI | Anthropic Claude API (`claude-sonnet`) |
| Data storage | Google Sheets (via Google Sheets API) |
| Auth | Google Cloud Service Account |

---

## Prerequisites

- [Node.js](https://nodejs.org/) v18+
- An [Anthropic API key](https://console.anthropic.com/)
- A Google Cloud project with the Sheets API enabled
- A Google Service Account with a JSON key file
- A Google Sheet shared with the service account (editor access)

---

## Setup

### 1. Clone and install

```bash
git clone https://github.com/Pres2000/budgeting-app.git
cd budgeting-app
npm install
```

### 2. Configure environment variables

```bash
cp .env.example .env
```

Edit `.env` and fill in your values:

```env
PORT=3000
GOOGLE_SERVICE_ACCOUNT_KEY_FILE=./config/service-account-key.json
GOOGLE_SHEET_ID=your-google-sheet-id
CLAUDE_API_KEY=your-claude-api-key
```

### 3. Add your Google Service Account key

Place your Google Cloud service account JSON credentials file at:

```
config/service-account-key.json
```

Make sure the service account email has **Editor** access to your Google Sheet.

### 4. Run the app

```bash
npm start
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Usage

1. **Export your transactions** from Rabobank as a CSV file
2. **Drag and drop** the CSV onto the upload zone (or click to browse)
3. Click **Upload & Process** — the app will parse, categorize, and sync to Google Sheets
4. If any transactions couldn't be categorized automatically, they appear in the **Review** section — you can assign them manually or click **Categorize with AI**
5. Once done, view your **spending breakdown by category**
6. Scroll down to the **Financial Insights** section — select one or more months and click **Generate AI Insights** for a full analysis

---

## Google Sheets Structure

The app expects your Google Sheet to have a header row. Each transaction is written as a new row with: date, counterparty, amount, group, category, and type. Duplicate rows (same date + counterparty + amount) are skipped automatically.

---

## Environment Variables

| Variable | Description |
|---|---|
| `PORT` | Port to run the server on (default: `3000`) |
| `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` | Path to your Google service account JSON key |
| `GOOGLE_SHEET_ID` | ID from your Google Sheet URL |
| `CLAUDE_API_KEY` | Your Anthropic Claude API key |

---

## Notes

- This app is built for **Rabobank CSV exports**. Other banks may use a different CSV format.
- Transaction CSV files are intentionally excluded from version control (`.gitignore`) to keep personal financial data private.
- Your API keys and Google credentials are never committed to the repo — keep them local in `.env` and `config/service-account-key.json`.
