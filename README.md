# Next-Gen Single-Stock Institutional Terminal ($0 Stack)

A ticker-agnostic institutional equity research, Sum-of-the-Parts (SOTP) valuation, and options dealer positioning terminal running strictly on **$0 free public data sources** with verifiable `_meta` provenance, `STALE` snapshot preservation, local Black-Scholes/GEX/Vanna/Charm math, and a 3D WebGL Volatility & Gamma Surface.

Default flagship ticker: **`GME`** (with **`AAPL`**, **`MSTR`**, and **`NVDA`** preconfigured for multi-ticker watchlist screening and manifest-driven switching).

---

## Core Architecture

- **Ticker Manifests (`config/tickers/<ticker>.json`)**: Declarative CIK, NAICS, SOTP balance-sheet tags, live MTM asset holdings, convertible note schedules, earnings expectations, analyst coverage, supply-chain/tariff shield, revenue segments, bull/bear thesis, and sector KPIs. Zero core UI or backend files hardcode `GME`.
- **Backend Ingestion, History Ledger & Alerts (`backend/src/terminal/`)**:
  - Strictly free public feeds: SEC EDGAR (`data.sec.gov`, throttled `<= 8 req/sec` with `SEC_USER_AGENT`), SEC Form 4 raw XML insider filings, SEC CNS Fails-to-Deliver ZIPs, FINRA Daily Short Volume & Weekly ATS Dark Pools (including per-MPID venue shares), OCC Daily Equity FLEX Open Interest, FRED (`DGS3MO`, `DGS10`), Coinbase BTC-USD spot, and `yfinance` full-chain equities/options.
  - Analytical BSM pricing + Newton/Brent IV solver + 1st/2nd-order Greeks (`Delta`, `Gamma`, `Vega`, `Theta`, `Rho`, `Vanna`, `Charm`), Net GEX, Zero-Gamma Flip, Call/Put Walls, Max Pain, and 3D interpolated surface matrices.
  - **Regime History Ledger (`history.json`)**: `upsert_history_ledger` backfills 30D OHLCV close + FINRA Short Vol % (zero fabrication of uncollected options/SOTP history) and accumulates daily Spot, SOTP Floor, Net GEX, Walls, IV, and P/C OI ratios.
  - **Optional Webhook Alerts (`terminal.cli alerts --all`)**: Checks for new `8-K`/`10-Q`/`10-K`/Form `4` filings, Net GEX sign flips, and <=2% proximity to SOTP Floor, Call Wall, or Put Wall; posts to Discord/Telegram when `ALERT_WEBHOOK_URL` is configured and exits silently otherwise.
  - `SnapshotManager`: atomic writes + automatic `STALE` preservation (preserving previous valid payload and original `fetched_at` alongside `stale_reason`).
- **Frontend Terminal (`src/`)**:
  - Next.js 16 (App Router), strict TypeScript, Tailwind CSS, TradingView `lightweight-charts` v5, `echarts` + `echarts-gl` (with automatic 2D contour fallback), responsive mobile Safari layout, Watchlist Screener modal, Earnings Event & IV Crush Simulator, and `localStorage` state.
  - **`GET /api/live-sotp?ticker=<SYMBOL>`**: 60-second edge-cached live spot endpoint using an optional free `FINNHUB_API_KEY` primary provider (`finnhub.io/api/v1/quote`), falling back to Yahoo Finance v8 + Coinbase public spot API, and degrading gracefully to the latest static JSON snapshot (`status: "STALE_FALLBACK"`, never HTTP 500) to power **Refresh Live** without executing Python.
  - **`/api/copilot`**: Grounded AI Filing Copilot backed by Google's free-tier `gemini-4-hydrogen` (`GEMINI_API_KEY`, overridable via `GEMINI_MODEL`), grounded strictly in `public/data/<ticker>/*.json` snapshots with inline citations and instant deterministic quick-answer pills when unconfigured.

---

## Local Development

```powershell
# 1. Backend setup & ingestion (Python 3.12)
py -3.12 -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
$env:PYTHONPATH = "backend/src"
backend\.venv\Scripts\python.exe -m terminal.cli ingest --all

# 2. Run all unit & regression tests
backend\.venv\Scripts\pytest.exe backend\tests -v
npm test

# 3. Optional free API keys in .env.local (zero cost):
# FINNHUB_API_KEY=<your_free_finnhub_key>    # fallback-proof live intraday quotes in /api/live-sotp
# GEMINI_API_KEY=<your_free_ai_studio_key>   # enables live gemini-4-hydrogen answers in AI Copilot drawer
# ALERT_WEBHOOK_URL=<discord_or_telegram_url> # optional post-ingest SEC / GEX / level proximity alerts

# 4. Run Next.js app
npm install
npm run build
npm run start
```

---

## $0 Self-Updating Cloud Deployment (GitHub Actions + Vercel Hobby)

This architecture stays **100% free** on GitHub + Vercel Hobby (zero paid APIs, zero paid databases, and zero sub-daily Vercel crons).

### 1. Move Out of Scratch & Push to GitHub

Copy or move the project from your scratch folder into a permanent directory (e.g., `C:\Users\ahmed\Projects\equity-terminal`):

```powershell
robocopy "C:\Users\ahmed\.gemini\antigravity\scratch\equity-terminal" "C:\Users\ahmed\Projects\equity-terminal" /E /XD node_modules .next backend\.venv backend\.pytest_tmp
cd C:\Users\ahmed\Projects\equity-terminal

git init
git add .
git commit -m "feat: initial $0 single-stock institutional terminal"
git branch -M main
git remote add origin https://github.com/<YOUR_GITHUB_USERNAME>/equity-terminal.git
git push -u origin main
```

### 2. Configure GitHub Actions Auto-Refresh

1. Open your GitHub repository → **Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `SEC_USER_AGENT`
   - Value: `YourAppName/1.0 (your-real-email@domain.com)` *(required by SEC EDGAR fair access policy)*.
   - *(Optional)* `ALERT_WEBHOOK_URL` (Discord webhook URL or Telegram Bot `sendMessage` URL) and `ALERT_TELEGRAM_CHAT_ID` (required only for Telegram) to trigger zero-cost alerts on new SEC `8-K`/`10-Q`/`10-K`/Form `4` filings, Net GEX sign flips, or Spot within 2% of SOTP Floor / Call Wall / Put Wall.
2. Go to **Settings → Actions → General → Workflow permissions**:
   - Select **Read and write permissions** and save (required so [`.github/workflows/refresh-data.yml`](.github/workflows/refresh-data.yml) can commit updated `public/data/` snapshots).
3. The workflow runs automatically every weekday after US market close (`21:30 UTC`) and can also be triggered anytime via **Actions → Refresh Institutional Snapshots → Run workflow** (`workflow_dispatch`, or via an external webhook if the repo is private). Commits are skipped automatically when no snapshot JSON changed.

### 3. Deploy Free on Vercel Hobby

1. Go to [vercel.com/new](https://vercel.com/new) and import your `equity-terminal` GitHub repository.
2. Keep default Next.js build settings (`npm run build`). Notice `vercel.json` contains no crons, keeping it strictly Vercel Hobby compatible.
3. *(Optional, recommended for cloud deployments)* Under **Environment Variables**, add:
   - `FINNHUB_API_KEY`: free-tier key from [finnhub.io](https://finnhub.io). Because cloud/datacenter IPs sometimes get rate-limited by Yahoo Finance, `/api/live-sotp` queries Finnhub first when configured, falls back to Yahoo Finance v8 + Coinbase, and degrades cleanly to the latest static JSON snapshot (`STALE_FALLBACK`, HTTP 200) if all live providers fail.
   - `GEMINI_API_KEY`: free-tier key from [aistudio.google.com/apikey](https://aistudio.google.com/apikey) to activate the grounded `gemini-4-hydrogen` AI Filing Copilot drawer (without a key, the drawer displays instant deterministic snapshot quick-answers).
4. Click **Deploy**.
5. Every weekday when GitHub Actions pushes updated `public/data/` snapshots, Vercel automatically deploys the fresh static snapshots, while clicking **Refresh Live** in the UI calls `/api/live-sotp` (cached 60s) for live intraday spot and SOTP floor updates.
