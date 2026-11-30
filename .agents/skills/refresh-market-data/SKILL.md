---
name: refresh-market-data
description: Refresh live $0 free-source snapshots (SEC EDGAR, yfinance, Coinbase, FRED, FINRA RegSHO/ATS, SEC FTD, OCC FLEX) into public/data/<ticker>/ with automatic STALE preservation on failure.
---

# Refresh Market Data Snapshots

Use this procedure whenever you want to update the terminal's live JSON snapshots under `public/data/`.

## Prerequisites
- Python 3.12 virtual environment installed at `backend/.venv`.
- Optional: set `SEC_USER_AGENT` environment variable (`AppName/1.0 (your-email@domain.com)`) before invoking; otherwise `NextGenTerminal/1.0 (contact@example.com)` is used with strict `<= 8 req/sec` throttling.

## Steps

1. Run ingestion from the repository root (`C:\Users\ahmed\.gemini\antigravity\scratch\equity-terminal`):

```powershell
$env:PYTHONPATH = "backend/src"
backend\.venv\Scripts\python.exe -m terminal.cli ingest --all
```

Or refresh a single configured ticker (e.g. `gme`):

```powershell
$env:PYTHONPATH = "backend/src"
backend\.venv\Scripts\python.exe -m terminal.cli ingest --ticker gme
```

2. Verify module statuses in the terminal output and `public/data/registry.json`:
   - `LIVE`: upstream succeeded and snapshot updated.
   - `STALE`: upstream failed; previous valid JSON payload and original `_meta.fetched_at` were preserved with `_meta.stale_reason` populated.
   - `UNAVAILABLE`: no prior snapshot existed and upstream failed.

3. Run automated verification suites after modifying any backend logic:

```powershell
backend\.venv\Scripts\pytest.exe backend\tests -v
npm test
```
