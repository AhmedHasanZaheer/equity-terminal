---
name: add-ticker
description: Add a new ticker to the ticker-agnostic institutional terminal by authoring config/tickers/<ticker>.json and running live ingestion.
---

# Add a New Ticker to the Terminal

Follow this procedure to onboard any US-listed equity without editing UI or backend core code.

## Steps

1. **Look up the company's 10-digit SEC CIK**:
   Verify the ticker's CIK via `https://www.sec.gov/files/company_tickers.json` (include `User-Agent: NextGenTerminal/1.0 (contact@example.com)`).

2. **Create `config/tickers/<ticker>.json`** (lowercase filename):
   Copy an existing manifest (e.g., `config/tickers/aapl.json` for standard operating companies or `config/tickers/gme.json` for holding/treasury companies) and configure:
   - `ticker`, `name`, `exchange`, `cik`, `sic`, `naics`, `naics_label`, `sector`, `default_flagship: false`
   - `sotp.cash_tags` and `sotp.marketable_securities_tags` matching the issuer's SEC XBRL tags
   - `sotp.live_assets`: optional list of marked-to-market equity stakes or crypto treasury reserves
   - `sotp.debt_items`: XBRL debt tags
   - `sotp.opco`: default EV/EBIT multiple and slider bounds
   - `sector_kpis`: NAICS peer benchmark definitions

3. **Run live ingestion**:

```powershell
$env:PYTHONPATH = "backend/src"
backend\.venv\Scripts\python.exe -m terminal.cli ingest --ticker <ticker>
```

4. **Verify**:
   - Confirm `public/data/<ticker>/manifest.json`, `market.json`, `fundamentals.json`, `sotp.json`, `options.json`, and `market_structure.json` exist with `_meta.status == "LIVE"`.
   - Confirm `<TICKER>` appears in `public/data/registry.json` and in the UI top command bar ticker switcher.
