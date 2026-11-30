"""SEC CNS Fails-to-Deliver (FTD) half-month ZIP archive fetcher & parser."""

from __future__ import annotations

import io
import re
import zipfile
from typing import Optional

from ..http_client import RateLimitedClient
from ..models import FtdRecord, FtdSection, ProvenanceMeta
from ..storage import utc_now_iso


SEC_FTD_INDEX_URL = "https://www.sec.gov/data-research/sec-markets-data/fails-deliver-data"


def parse_sec_ftd_text(text: str, ticker: str) -> list[FtdRecord]:
    """Parse SEC CNS FTD pipe-delimited text and filter rows matching `ticker`."""
    target = ticker.upper()
    records: list[FtdRecord] = []
    for line in text.splitlines():
        if not line or line.startswith("SETTLEMENT DATE|"):
            continue
        parts = line.split("|")
        if len(parts) < 6:
            continue
        sym = parts[2].strip().upper()
        if sym != target:
            continue
        raw_dt = parts[0].strip()
        if len(raw_dt) == 8 and raw_dt.isdigit():
            fmt_dt = f"{raw_dt[:4]}-{raw_dt[4:6]}-{raw_dt[6:8]}"
        else:
            fmt_dt = raw_dt
        try:
            qty = int(parts[3].strip())
            price = float(parts[5].strip())
        except Exception:
            continue
        records.append(
            FtdRecord(
                settlement_date=fmt_dt,
                cusip=parts[1].strip(),
                symbol=sym,
                quantity=qty,
                price=round(price, 2),
                notional_usd=round(qty * price, 2),
                description=parts[4].strip(),
            )
        )
    return records


def fetch_sec_ftds(
    ticker: str,
    client: RateLimitedClient,
    max_archives: int = 4,
) -> FtdSection:
    """Scrape latest SEC FTD ZIP links, download up to `max_archives` (<= 8 req/s), and extract `ticker`."""
    r_idx = client.get(SEC_FTD_INDEX_URL)
    r_idx.raise_for_status()
    rel_paths = re.findall(r"/files/data/fails-deliver-data/cnsfails\d+[ab]\.zip", r_idx.text)
    # Deduplicate preserving order (SEC lists newest first)
    seen: set[str] = set()
    unique_paths: list[str] = []
    for p in rel_paths:
        if p not in seen:
            seen.add(p)
            unique_paths.append(p)
    if not unique_paths:
        raise ValueError("No SEC cnsfails ZIP links discovered on SEC FTD index page")

    selected = unique_paths[:max_archives]
    all_records: list[FtdRecord] = []
    latest_zip_url = f"https://www.sec.gov{selected[0]}"

    for rel in selected:
        zip_url = f"https://www.sec.gov{rel}"
        rz = client.get(zip_url)
        if rz.status_code != 200:
            continue
        with zipfile.ZipFile(io.BytesIO(rz.content)) as zf:
            for member in zf.namelist():
                raw_bytes = zf.read(member)
                text = raw_bytes.decode("latin-1", errors="replace")
                all_records.extend(parse_sec_ftd_text(text, ticker))

    # Deduplicate by settlement_date and sort ascending
    by_date: dict[str, FtdRecord] = {}
    for rec in all_records:
        by_date[rec.settlement_date] = rec
    ordered = [by_date[d] for d in sorted(by_date.keys())]

    meta = ProvenanceMeta(
        source="SEC CNS Fails-to-Deliver Data",
        source_url=latest_zip_url,
        fetched_at=utc_now_iso(),
        formula_notes="Notional USD = Quantity (Fails) × Settlement Price from SEC half-month CNS ZIP archives.",
        status="LIVE",
    )
    return FtdSection(_meta=meta, records=ordered)
