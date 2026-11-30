"""OCC Daily Equity FLEX Open Interest fixed-width report fetcher & paired combo detector."""

from __future__ import annotations

import re
from collections import defaultdict
from datetime import date, timedelta
from typing import Literal, Optional

from ..http_client import RateLimitedClient
from ..models import OccFlexRecord, OccFlexSection, ProvenanceMeta
from ..storage import utc_now_iso


# Example line:
#      1GME     C   01 20 2028  00032 000      4.7045      7750
#      2GME     P   12 18 2026  00025 010      0.8029      2615
FLEX_LINE_RE = re.compile(
    r"^\s*([1-4])([A-Z0-9]{1,6})\s+([CP])\s+(\d{2})\s+(\d{2})\s+(\d{4})\s+(\d{5})\s+(\d{3})\s+([\d.]+)\s+(\d+)\s*$"
)

STYLE_MAP: dict[str, Literal["American", "European", "Cash-Settled"]] = {
    "1": "American",
    "2": "European",
    "3": "Cash-Settled",
    "4": "Cash-Settled",
}


def parse_occ_flex_oi_text(text: str, ticker: str, report_date: str) -> list[OccFlexRecord]:
    """Parse OCC Equity FLEX Open Interest text report, filtering `ticker` and tagging synthetic C+P pairs."""
    target = ticker.upper()
    records: list[OccFlexRecord] = []

    for line in text.splitlines():
        m = FLEX_LINE_RE.match(line)
        if not m:
            continue
        style_code, root_sym, cp, mo, dy, yr, whole_s, frac_s, mark_s, oi_s = m.groups()
        if root_sym.upper() != target:
            continue
        strike = int(whole_s) + int(frac_s) / 1000.0
        mark_price = float(mark_s)
        oi = int(oi_s)
        exp = f"{yr}-{mo}-{dy}"
        style = STYLE_MAP.get(style_code, "European")
        records.append(
            OccFlexRecord(
                report_date=report_date,
                raw_symbol=f"{style_code}{root_sym.upper()}",
                root_symbol=root_sym.upper(),
                style=style,
                option_type=cp,  # type: ignore[arg-type]
                expiration=exp,
                strike=round(strike, 3),
                mark_price=round(mark_price, 4),
                open_interest=oi,
                notional_oi_usd=round(oi * mark_price * 100.0, 2),
                paired_combo_id=None,
            )
        )

    # Detect paired Call + Put blocks sharing exact (expiration, strike, open_interest)
    groups: dict[tuple[str, float, int], list[OccFlexRecord]] = defaultdict(list)
    for rec in records:
        groups[(rec.expiration, rec.strike, rec.open_interest)].append(rec)

    combo_idx = 1
    for (exp, strike, oi), items in sorted(groups.items()):
        types = {r.option_type for r in items}
        if "C" in types and "P" in types and oi > 0:
            cid = f"SYNTH-{combo_idx:02d}"
            combo_idx += 1
            for r in items:
                r.paired_combo_id = cid

    records.sort(key=lambda r: (r.expiration, r.strike, r.option_type))
    return records


def fetch_occ_flex_oi(
    ticker: str,
    client: RateLimitedClient,
    max_lookback_days: int = 8,
    start_date: Optional[date] = None,
) -> OccFlexSection:
    """Walk backward over recent days to fetch the latest published OCC FLEX OI report."""
    cur = start_date or date.today()
    for offset in range(max_lookback_days):
        d = cur - timedelta(days=offset)
        if d.weekday() >= 5:
            continue
        ymd = d.strftime("%Y%m%d")
        url = f"https://marketdata.theocc.com/flex-reports?reportType=OI&optionType=E&reportDate={ymd}"
        resp = client.get(url)
        if resp.status_code == 200 and "EQUITY FLEX OPEN INTEREST REPORT" in resp.text and len(resp.text) > 500:
            report_date = d.strftime("%Y-%m-%d")
            records = parse_occ_flex_oi_text(resp.text, ticker, report_date)
            meta = ProvenanceMeta(
                source="OCC Daily Equity FLEX Open Interest Report",
                source_url=url,
                fetched_at=utc_now_iso(),
                formula_notes="Notional OI USD = Open Interest × OCC Mark Price × 100. Paired C+P contracts with matching expiry, strike & OI are flagged as synthetic combo blocks.",
                status="LIVE",
            )
            return OccFlexSection(_meta=meta, report_date=report_date, records=records)

    raise ValueError(f"No OCC FLEX Open Interest report found in trailing {max_lookback_days} days")
