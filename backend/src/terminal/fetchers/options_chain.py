"""Options chain fetcher via yfinance -> local BSM/GEX/Vanna/Charm/3D Surface engine."""

from __future__ import annotations

from typing import Any, Optional

import yfinance as yf

from ..models import OptionsSnapshot, ProvenanceMeta, TickerManifest
from ..quant.positioning import compute_positioning
from ..storage import utc_now_iso


def select_expirations(all_exps: list[str], max_total: Optional[int] = None) -> list[str]:
    """Return sorted option expirations (all expirations by default to preserve 100% OI)."""
    ordered = sorted(set(all_exps))
    if max_total is None or len(ordered) <= max_total:
        return ordered
    return ordered[:max_total]


def fetch_options_snapshot(
    manifest: TickerManifest,
    spot: float,
    risk_free_rate: float,
    dividend_yield: float,
    max_expirations: Optional[int] = None,
) -> OptionsSnapshot:
    """Fetch options chains across ALL active expirations via yfinance and compute dealer positioning."""
    ticker = manifest.ticker.upper()
    yf_ticker = yf.Ticker(ticker)
    all_exps = list(yf_ticker.options or [])
    if not all_exps:
        raise ValueError(f"yfinance returned no option expirations for {ticker}")

    selected_exps = select_expirations(all_exps, max_total=max_expirations)
    raw_contracts: list[dict[str, Any]] = []

    for exp in selected_exps:
        chain = yf_ticker.option_chain(exp)
        for opt_type, df in (("call", chain.calls), ("put", chain.puts)):
            if df is None or df.empty:
                continue
            for _, row in df.iterrows():
                raw_contracts.append(
                    {
                        "contract_symbol": row.get("contractSymbol"),
                        "expiration": exp,
                        "option_type": opt_type,
                        "strike": row.get("strike"),
                        "bid": row.get("bid"),
                        "ask": row.get("ask"),
                        "last_price": row.get("lastPrice"),
                        "volume": row.get("volume"),
                        "open_interest": row.get("openInterest"),
                        "iv": row.get("impliedVolatility"),
                    }
                )

    if not raw_contracts:
        raise ValueError(f"yfinance returned 0 option contracts across {len(selected_exps)} expirations for {ticker}")

    payload = compute_positioning(
        ticker=ticker,
        raw_contracts=raw_contracts,
        spot=spot,
        risk_free_rate=risk_free_rate,
        dividend_yield=dividend_yield,
    )

    meta = ProvenanceMeta(
        source="yfinance Full Options Chain + Local Analytical BSM/GEX Quant Engine",
        source_url=f"https://finance.yahoo.com/quote/{ticker}/options",
        fetched_at=utc_now_iso(),
        formula_notes=(
            f"100% expiration coverage ({len(selected_exps)} expirations ingested). "
            "Standard dealer convention assumes long-call (+gamma) / short-put (-gamma): "
            "GEX = (+/-1) * OI * Gamma * 100 * S^2 * 0.01; Vanna = (+/-1) * OI * dDelta/dSigma(1%) * 100 * S; "
            "Charm = (+/-1) * OI * dDelta/dt(1d) * 100 * S."
        ),
        status="LIVE",
    )
    return OptionsSnapshot(_meta=meta, data=payload)
