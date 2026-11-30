"""Bi-monthly Short Interest & Top 15 Institutional / Mutual Fund Holders (strictly separate lists)."""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any, Optional

import yfinance as yf

from ..models import (
    InstitutionalHolderRow,
    InstitutionalHoldersSection,
    ProvenanceMeta,
    ShortInterestSection,
)
from ..storage import utc_now_iso


def _sf(v: object) -> Optional[float]:
    if v is None:
        return None
    try:
        f = float(v)  # type: ignore[arg-type]
        return None if (math.isnan(f) or math.isinf(f)) else f
    except Exception:
        return None


def _si(v: object) -> Optional[int]:
    f = _sf(v)
    return int(round(f)) if f is not None else None


def _epoch_to_date(v: object) -> Optional[str]:
    f = _sf(v)
    if f is None or f <= 0:
        return None
    try:
        return datetime.fromtimestamp(f, tz=timezone.utc).strftime("%Y-%m-%d")
    except Exception:
        return None


def _parse_holder_frame(df: Any, max_rows: int = 15) -> list[InstitutionalHolderRow]:
    if df is None or getattr(df, "empty", True):
        return []
    rows: list[InstitutionalHolderRow] = []
    seen: set[str] = set()
    for _, row in df.iterrows():
        holder_name = str(row.get("Holder") or "").strip()
        if not holder_name:
            continue
        norm = holder_name.lower()
        if norm in seen:
            continue
        seen.add(norm)

        shares = _si(row.get("Shares")) or 0
        raw_pct = _sf(row.get("pctHeld"))
        pct_held = round(raw_pct * 100.0, 2) if raw_pct is not None else None
        val_usd = _sf(row.get("Value"))
        raw_chg = _sf(row.get("pctChange"))
        pct_chg = round(raw_chg * 100.0, 2) if raw_chg is not None else None
        raw_dt = row.get("Date Reported")
        dt_str = raw_dt.strftime("%Y-%m-%d") if hasattr(raw_dt, "strftime") else (str(raw_dt)[:10] if raw_dt else None)

        rows.append(
            InstitutionalHolderRow(
                holder=holder_name,
                shares=shares,
                pct_held=pct_held,
                value_usd=round(val_usd, 2) if val_usd is not None else None,
                pct_change=pct_chg,
                date_reported=dt_str,
            )
        )
        if len(rows) >= max_rows:
            break
    return rows


def fetch_short_interest(ticker: str) -> ShortInterestSection:
    """Fetch bi-monthly exchange short interest & ownership percentages from yfinance summary."""
    sym = ticker.upper()
    info = yf.Ticker(sym).info or {}
    shares_short = _si(info.get("sharesShort"))
    raw_spf = _sf(info.get("shortPercentOfFloat"))
    short_pct_float = round(raw_spf * 100.0, 2) if raw_spf is not None else None
    days_to_cover = _sf(info.get("shortRatio"))
    settlement_date = _epoch_to_date(info.get("dateShortInterest"))
    float_shares = _si(info.get("floatShares"))
    raw_ins = _sf(info.get("heldPercentInsiders"))
    raw_inst = _sf(info.get("heldPercentInstitutions"))
    held_pct_insiders = round(raw_ins * 100.0, 2) if raw_ins is not None else None
    held_pct_institutions = round(raw_inst * 100.0, 2) if raw_inst is not None else None

    if shares_short is None and float_shares is None:
        raise ValueError(f"yfinance returned empty short interest & float metadata for {sym}")

    return ShortInterestSection(
        _meta=ProvenanceMeta(
            source="FINRA / Exchange Bi-Monthly Short Interest (via yfinance)",
            source_url=f"https://finance.yahoo.com/quote/{sym}",
            fetched_at=utc_now_iso(),
            formula_notes="Short % of Float = Shares Short / Public Float; Days to Cover = Shares Short / Avg Volume.",
            status="LIVE",
        ),
        shares_short=shares_short,
        short_pct_float=short_pct_float,
        days_to_cover=round(days_to_cover, 2) if days_to_cover is not None else None,
        settlement_date=settlement_date,
        float_shares=float_shares,
        held_pct_insiders=held_pct_insiders,
        held_pct_institutions=held_pct_institutions,
    )


def fetch_institutional_holders(ticker: str) -> InstitutionalHoldersSection:
    """Fetch 13F Top Institutional Holders and Mutual Fund Holders strictly separately (no merging)."""
    sym = ticker.upper()
    t = yf.Ticker(sym)
    inst_df = getattr(t, "institutional_holders", None)
    mf_df = getattr(t, "mutualfund_holders", None)

    institutional = _parse_holder_frame(inst_df, max_rows=15)
    mutual_funds = _parse_holder_frame(mf_df, max_rows=15)

    if not institutional and not mutual_funds:
        raise ValueError(f"yfinance returned empty institutional & mutual fund holders for {sym}")

    return InstitutionalHoldersSection(
        _meta=ProvenanceMeta(
            source="SEC Form 13F Institutional & Mutual Fund Holdings (via yfinance)",
            source_url=f"https://finance.yahoo.com/quote/{sym}/holders",
            fetched_at=utc_now_iso(),
            formula_notes="Top 15 13F institutions and top 15 mutual funds kept strictly separate to prevent parent/fund double counting.",
            status="LIVE",
        ),
        institutional=institutional,
        mutual_funds=mutual_funds,
    )
