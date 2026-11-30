"""FINRA Weekly ATS (Dark Pool) Transparency fetcher (totals + per-MPID venues)."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Optional

from ..http_client import RateLimitedClient
from ..models import AtsSection, AtsVenueRow, AtsWeeklySummary, ProvenanceMeta
from ..storage import utc_now_iso


FINRA_ATS_URL = "https://api.finra.org/data/group/otcMarket/name/weeklySummary"


def fetch_finra_ats(
    ticker: str,
    client: RateLimitedClient,
    lookback_days: int = 160,
    ref_date: Optional[date] = None,
) -> AtsSection:
    """Fetch weekly ATS totals (ATS_W_SMBL) and latest week's per-MPID breakdown (ATS_W_SMBL_FIRM)."""
    end_d = ref_date or date.today()
    start_d = end_d - timedelta(days=lookback_days)
    headers = {"Accept": "application/json", "Content-Type": "application/json"}

    # 1. Weekly aggregate ATS totals (do NOT pass sortFields; FINRA rejects without partition keys)
    r_tot = client.post(
        FINRA_ATS_URL,
        headers=headers,
        json_body={
            "compareFilters": [
                {"fieldName": "issueSymbolIdentifier", "fieldValue": ticker.upper(), "compareType": "EQUAL"},
                {"fieldName": "summaryTypeCode", "fieldValue": "ATS_W_SMBL", "compareType": "EQUAL"},
            ],
            "dateRangeFilters": [
                {
                    "fieldName": "weekStartDate",
                    "startDate": start_d.strftime("%Y-%m-%d"),
                    "endDate": end_d.strftime("%Y-%m-%d"),
                }
            ],
            "limit": 100,
        },
    )
    r_tot.raise_for_status()
    tot_rows_raw: list[dict[str, Any]] = r_tot.json() if r_tot.text.strip() else []

    by_week: dict[str, AtsWeeklySummary] = {}
    for row in tot_rows_raw:
        wk = str(row.get("weekStartDate") or "")
        if not wk:
            continue
        shares = int(row.get("totalWeeklyShareQuantity") or 0)
        trades = int(row.get("totalWeeklyTradeCount") or 0)
        notional = float(row["totalNotionalSum"]) if row.get("totalNotionalSum") is not None else None
        # Aggregate if multiple rows appear for same week (should be 1 for ATS_W_SMBL)
        if wk in by_week:
            prev = by_week[wk]
            by_week[wk] = AtsWeeklySummary(
                week_start_date=wk,
                total_shares=prev.total_shares + shares,
                total_trades=prev.total_trades + trades,
                total_notional_usd=(prev.total_notional_usd or 0.0) + (notional or 0.0)
                if (prev.total_notional_usd is not None or notional is not None)
                else None,
                tier=prev.tier or row.get("tierIdentifier"),
            )
        else:
            by_week[wk] = AtsWeeklySummary(
                week_start_date=wk,
                total_shares=shares,
                total_trades=trades,
                total_notional_usd=round(notional, 2) if notional is not None else None,
                tier=str(row.get("tierIdentifier")) if row.get("tierIdentifier") else None,
            )

    weekly_totals = [by_week[k] for k in sorted(by_week.keys())]
    if not weekly_totals:
        raise ValueError(f"FINRA ATS API returned 0 ATS_W_SMBL rows for {ticker}")

    # 2. Fetch per-MPID venue breakdown for the latest reported week
    latest_week = weekly_totals[-1].week_start_date
    latest_total_shares = max(weekly_totals[-1].total_shares, 1)

    r_firm = client.post(
        FINRA_ATS_URL,
        headers=headers,
        json_body={
            "compareFilters": [
                {"fieldName": "issueSymbolIdentifier", "fieldValue": ticker.upper(), "compareType": "EQUAL"},
                {"fieldName": "summaryTypeCode", "fieldValue": "ATS_W_SMBL_FIRM", "compareType": "EQUAL"},
            ],
            "dateRangeFilters": [
                {"fieldName": "weekStartDate", "startDate": latest_week, "endDate": latest_week}
            ],
            "limit": 200,
        },
    )
    venue_rows: list[AtsVenueRow] = []
    if r_firm.status_code == 200 and r_firm.text.strip():
        firm_raw: list[dict[str, Any]] = r_firm.json()
        for row in firm_raw:
            mpid = str(row.get("MPID") or "").strip()
            if not mpid:
                continue
            shares = int(row.get("totalWeeklyShareQuantity") or 0)
            trades = int(row.get("totalWeeklyTradeCount") or 0)
            venue_rows.append(
                AtsVenueRow(
                    week_start_date=latest_week,
                    mpid=mpid,
                    market_participant_name=str(row.get("marketParticipantName") or mpid),
                    total_shares=shares,
                    total_trades=trades,
                    share_of_ats_pct=round(shares / latest_total_shares * 100.0, 2),
                )
            )
        venue_rows.sort(key=lambda v: v.total_shares, reverse=True)

    meta = ProvenanceMeta(
        source="FINRA OTC Transparency Weekly ATS Summary",
        source_url=FINRA_ATS_URL,
        fetched_at=utc_now_iso(),
        formula_notes=f"ATS_W_SMBL aggregate weekly volume plus ATS_W_SMBL_FIRM MPID venue breakdown for week starting {latest_week}.",
        status="LIVE",
    )
    return AtsSection(_meta=meta, weekly_totals=weekly_totals, venue_breakdown=venue_rows)
