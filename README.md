# Budgeting App

A personal budgeting app that parses bank transaction CSVs, categorizes spending with AI, and syncs data to Google Sheets for tracking and analysis.

## Features

- Upload bank transaction CSV files
- AI-powered transaction categorization (Claude API)
- Review and edit categorized transactions
- Sync to Google Sheets for long-term tracking
- AI-generated spending insights

## Tech Stack

- **Backend:** Node.js / Express
- **Frontend:** HTML, CSS, Vanilla JavaScript
- **APIs:** Anthropic Claude, Google Sheets

## Setup

### 1. Clone the repo

```bash
git clone https://github.com/<your-username>/budgeting-app.git
cd budgeting-app
npm install
```

### 2. Configure environment variables

```bash
cp .env.example .env
```

Then edit `.env` and fill in your values:

```
PORT=3000
GOOGLE_SERVICE_ACCOUNT_KEY_FILE=./config/service-account-key.json
GOOGLE_SHEET_ID=your-google-sheet-id
CLAUDE_API_KEY=your-claude-api-key
```

### 3. Add Google Service Account credentials

Place your Google Cloud service account JSON key file at:
```
config/service-account-key.json
```

Make sure the service account has edit access to your Google Sheet.

### 4. Run the app

```bash
npm start
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Environment Variables

| Variable | Description |
|---|---|
| `PORT` | Port to run the server on (default: 3000) |
| `GOOGLE_SERVICE_ACCOUNT_KEY_FILE` | Path to Google service account JSON key |
| `GOOGLE_SHEET_ID` | ID of the Google Sheet to sync data to |
| `CLAUDE_API_KEY` | Your Anthropic Claude API key |
