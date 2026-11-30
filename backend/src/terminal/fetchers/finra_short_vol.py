"""FINRA RegSHO Daily Short Sale Volume fetcher (CNMSshvolYYYYMMDD.txt)."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Optional

from ..http_client import RateLimitedClient
from ..models import ProvenanceMeta, ShortVolumeDay, ShortVolumeSection
from ..storage import utc_now_iso


def parse_finra_short_volume_text(text: str, ticker: str) -> Optional[ShortVolumeDay]:
    """Parse FINRA CNMSshvol pipe-delimited file and extract the row for `ticker`."""
    target = ticker.upper()
    for line in text.splitlines():
        if not line or line.startswith("Date|"):
            continue
        parts = line.strip().split("|")
        if len(parts) < 5:
            continue
        if parts[1].strip().upper() != target:
            continue
        raw_date = parts[0].strip()
        if len(raw_date) == 8 and raw_date.isdigit():
            fmt_date = f"{raw_date[:4]}-{raw_date[4:6]}-{raw_date[6:8]}"
        else:
            fmt_date = raw_date
        short_vol = float(parts[2])
        exempt_vol = float(parts[3])
        total_vol = float(parts[4])
        market = parts[5].strip() if len(parts) > 5 else "CNMS"
        short_pct = round((short_vol / total_vol * 100.0), 2) if total_vol > 0 else 0.0
        return ShortVolumeDay(
            date=fmt_date,
            short_volume=round(short_vol, 2),
            short_exempt_volume=round(exempt_vol, 2),
            total_volume=round(total_vol, 2),
            short_pct=short_pct,
            market=market,
        )
    return None


def fetch_finra_short_volume(
    ticker: str,
    client: RateLimitedClient,
    target_days: int = 30,
    max_lookback_calendar_days: int = 60,
    start_date: Optional[date] = None,
) -> ShortVolumeSection:
    """Fetch trailing `target_days` trading days of FINRA Consolidated NMS daily short volume."""
    cur = start_date or date.today()
    days: list[ShortVolumeDay] = []
    latest_url = "https://cdn.finra.org/equity/regsho/daily/"

    checked = 0
    while checked < max_lookback_calendar_days and len(days) < target_days:
        if cur.weekday() < 5:
            ymd = cur.strftime("%Y%m%d")
            url = f"https://cdn.finra.org/equity/regsho/daily/CNMSshvol{ymd}.txt"
            try:
                resp = client.get(url)
                if resp.status_code == 200 and "ShortVolume" in resp.text[:200]:
                    row = parse_finra_short_volume_text(resp.text, ticker)
                    if row is not None:
                        days.append(row)
                        if len(days) == 1:
                            latest_url = url
            except Exception:
                pass
        cur -= timedelta(days=1)
        checked += 1

    if not days:
        raise ValueError(f"No FINRA RegSHO daily short volume files found for {ticker}")

    days.sort(key=lambda d: d.date)
    meta = ProvenanceMeta(
        source="FINRA RegSHO Daily Short Sale Volume (CNMS)",
        source_url=latest_url,
        fetched_at=utc_now_iso(),
        formula_notes="Short % = ShortVolume / TotalVolume * 100 across FINRA Consolidated NMS TRF/ADF reports.",
        status="LIVE",
    )
    return ShortVolumeSection(_meta=meta, days=days)
