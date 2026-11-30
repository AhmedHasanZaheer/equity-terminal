"""Market quote, 2Y OHLCV history, live SOTP assets (yfinance + Coinbase), and FRED Treasury yields."""

from __future__ import annotations

import csv
import io
import math
from typing import Optional

import yfinance as yf

from ..http_client import RateLimitedClient
from ..models import (
    BenchmarkPoint,
    EarningsSurpriseRow,
    LiveAssetQuote,
    MarketPayload,
    MarketSnapshot,
    OhlcvBar,
    ProvenanceMeta,
    QuoteData,
    RateObservation,
    TickerManifest,
)
from ..storage import utc_now_iso


def _safe_float(v: object) -> Optional[float]:
    if v is None:
        return None
    try:
        f = float(v)  # type: ignore[arg-type]
        return None if (math.isnan(f) or math.isinf(f)) else f
    except Exception:
        return None


def _safe_int(v: object) -> Optional[int]:
    f = _safe_float(v)
    return int(round(f)) if f is not None else None


def fetch_fred_rate(series_id: str, label: str, client: RateLimitedClient) -> RateObservation:
    """Parse latest non-missing observation from public FRED CSV endpoint."""
    url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}"
    resp = client.get(url)
    resp.raise_for_status()
    reader = csv.reader(io.StringIO(resp.text))
    rows = list(reader)
    for row in reversed(rows[1:]):
        if len(row) >= 2 and row[1].strip() not in ("", "."):
            pct = float(row[1].strip())
            return RateObservation(
                series_id=series_id,
                label=label,
                rate_pct=round(pct, 4),
                rate_decimal=round(pct / 100.0, 6),
                observation_date=row[0].strip(),
                source_url=url,
            )
    raise ValueError(f"No valid FRED observations found for {series_id}")


def fetch_coinbase_spot(quote_symbol: str, client: RateLimitedClient) -> float:
    url = f"https://api.coinbase.com/v2/prices/{quote_symbol}/spot"
    resp = client.get(url)
    resp.raise_for_status()
    data = resp.json()
    amount = float(data["data"]["amount"])
    if amount <= 0:
        raise ValueError(f"Invalid Coinbase spot price for {quote_symbol}: {amount}")
    return amount


def fetch_spy_benchmark() -> list[BenchmarkPoint]:
    """Fetch 2Y daily SPY close series for deterministic relative-strength comparison."""
    try:
        df = yf.Ticker("SPY").history(period="2y", interval="1d", auto_adjust=False)
        if df is None or df.empty:
            return []
        pts: list[BenchmarkPoint] = []
        for idx, row in df.iterrows():
            c = _safe_float(row.get("Close"))
            if c is None or c <= 0:
                continue
            ts = idx.strftime("%Y-%m-%d") if hasattr(idx, "strftime") else str(idx)[:10]
            pts.append(BenchmarkPoint(time=ts, close=round(c, 4)))
        return pts
    except Exception:
        return []


def _extract_earnings_history(yf_ticker: yf.Ticker) -> list[EarningsSurpriseRow]:
    try:
        eh = getattr(yf_ticker, "earnings_history", None)
        if eh is None or getattr(eh, "empty", True):
            return []
        rows: list[EarningsSurpriseRow] = []
        for idx, row in eh.iterrows():
            q_str = idx.strftime("%Y-%m-%d") if hasattr(idx, "strftime") else str(idx)[:10]
            eps_act = _safe_float(row.get("epsActual"))
            eps_est = _safe_float(row.get("epsEstimate"))
            eps_diff = _safe_float(row.get("epsDifference"))
            surp = _safe_float(row.get("surprisePercent"))
            rows.append(
                EarningsSurpriseRow(
                    quarter=q_str,
                    eps_actual=round(eps_act, 4) if eps_act is not None else None,
                    eps_estimate=round(eps_est, 4) if eps_est is not None else None,
                    eps_diff=round(eps_diff, 4) if eps_diff is not None else None,
                    surprise_pct=round(surp * 100.0, 2) if surp is not None else None,
                )
            )
        rows.sort(key=lambda r: r.quarter)
        return rows[-8:]
    except Exception:
        return []


def fetch_market_snapshot(
    manifest: TickerManifest,
    client: RateLimitedClient,
    spy_benchmark: Optional[list[BenchmarkPoint]] = None,
) -> MarketSnapshot:
    """Fetch primary equity quote/history, live SOTP asset quotes, and FRED risk-free rates."""
    ticker = manifest.ticker.upper()
    yf_ticker = yf.Ticker(ticker)
    hist_df = yf_ticker.history(period="2y", interval="1d", auto_adjust=False)
    if hist_df is None or hist_df.empty:
        raise ValueError(f"yfinance returned empty 2Y OHLCV history for {ticker}")

    bars: list[OhlcvBar] = []
    for idx, row in hist_df.iterrows():
        o = _safe_float(row.get("Open"))
        h = _safe_float(row.get("High"))
        low = _safe_float(row.get("Low"))
        c = _safe_float(row.get("Close"))
        v = _safe_int(row.get("Volume")) or 0
        if o is None or h is None or low is None or c is None:
            continue
        ts_str = idx.strftime("%Y-%m-%d") if hasattr(idx, "strftime") else str(idx)[:10]
        bars.append(
            OhlcvBar(
                time=ts_str,
                open=round(o, 4),
                high=round(h, 4),
                low=round(low, 4),
                close=round(c, 4),
                volume=v,
            )
        )
    if not bars:
        raise ValueError(f"No valid OHLCV bars parsed for {ticker}")

    fi = yf_ticker.fast_info
    info: dict = {}
    try:
        info = yf_ticker.info or {}
    except Exception:
        info = {}

    last_bar = bars[-1]
    prev_bar = bars[-2] if len(bars) >= 2 else last_bar

    price = _safe_float(fi.get("lastPrice")) or _safe_float(info.get("currentPrice")) or last_bar.close
    prev_close = _safe_float(fi.get("previousClose")) or _safe_float(info.get("previousClose")) or prev_bar.close
    change = (price - prev_close) if (price is not None and prev_close) else None
    change_pct = (change / prev_close * 100.0) if (change is not None and prev_close) else None

    # Careful dividend yield extraction (handle yfinance percentage vs decimal inconsistency)
    div_yield = 0.0
    div_rate = _safe_float(info.get("trailingAnnualDividendRate"))
    if div_rate is not None and price > 0:
        div_yield = max(0.0, min(div_rate / price, 0.15))
    else:
        raw_dy = _safe_float(info.get("dividendYield"))
        if raw_dy is not None:
            div_yield = raw_dy / 100.0 if raw_dy > 0.2 else raw_dy
            div_yield = max(0.0, min(div_yield, 0.15))

    quote = QuoteData(
        price=round(float(price), 4),
        previous_close=round(float(prev_close), 4) if prev_close else None,
        change=round(float(change), 4) if change is not None else None,
        change_pct=round(float(change_pct), 2) if change_pct is not None else None,
        open=round(float(_safe_float(fi.get("open")) or last_bar.open), 4),
        day_high=round(float(_safe_float(fi.get("dayHigh")) or last_bar.high), 4),
        day_low=round(float(_safe_float(fi.get("dayLow")) or last_bar.low), 4),
        volume=_safe_int(fi.get("lastVolume")) or last_bar.volume,
        avg_volume=_safe_int(info.get("averageVolume")),
        market_cap=_safe_float(fi.get("marketCap")) or _safe_float(info.get("marketCap")),
        fifty_two_week_high=_safe_float(fi.get("yearHigh")) or _safe_float(info.get("fiftyTwoWeekHigh")),
        fifty_two_week_low=_safe_float(fi.get("yearLow")) or _safe_float(info.get("fiftyTwoWeekLow")),
        dividend_yield=round(div_yield, 6),
        currency=str(fi.get("currency") or "USD"),
        market_state=str(info.get("marketState")) if info.get("marketState") else None,
    )

    # Fetch live quotes for every manifest-configured live SOTP asset
    live_assets: dict[str, LiveAssetQuote] = {}
    fetched_at = utc_now_iso()
    for asset_cfg in manifest.sotp.live_assets:
        if asset_cfg.asset_type == "crypto":
            spot_btc = fetch_coinbase_spot(asset_cfg.quote_symbol, client)
            live_assets[asset_cfg.id] = LiveAssetQuote(
                id=asset_cfg.id,
                label=asset_cfg.label,
                asset_type="crypto",
                quote_symbol=asset_cfg.quote_symbol,
                price=round(spot_btc, 4),
                previous_close=None,
                change_pct=None,
                source="Coinbase Public Spot API",
                source_url=f"https://api.coinbase.com/v2/prices/{asset_cfg.quote_symbol}/spot",
                fetched_at=fetched_at,
            )
        else:
            at = yf.Ticker(asset_cfg.quote_symbol)
            afi = at.fast_info
            aprice = _safe_float(afi.get("lastPrice"))
            aprev = _safe_float(afi.get("previousClose"))
            if aprice is None:
                ahist = at.history(period="5d", interval="1d")
                if not ahist.empty:
                    aprice = float(ahist["Close"].iloc[-1])
                    if len(ahist) >= 2:
                        aprev = float(ahist["Close"].iloc[-2])
            if aprice is None or aprice <= 0:
                raise ValueError(f"Failed to fetch live quote for asset {asset_cfg.quote_symbol}")
            achg_pct = ((aprice - aprev) / aprev * 100.0) if aprev else None
            live_assets[asset_cfg.id] = LiveAssetQuote(
                id=asset_cfg.id,
                label=asset_cfg.label,
                asset_type="equity",
                quote_symbol=asset_cfg.quote_symbol,
                price=round(aprice, 4),
                previous_close=round(aprev, 4) if aprev else None,
                change_pct=round(achg_pct, 2) if achg_pct is not None else None,
                source="yfinance Equity Quote",
                source_url=f"https://finance.yahoo.com/quote/{asset_cfg.quote_symbol}",
                fetched_at=fetched_at,
            )

    r_3m = fetch_fred_rate("DGS3MO", "US Treasury 3M Constant Maturity", client)
    r_10y: Optional[RateObservation] = None
    try:
        r_10y = fetch_fred_rate("DGS10", "US Treasury 10Y Constant Maturity", client)
    except Exception:
        r_10y = None

    benchmark_pts = spy_benchmark if spy_benchmark is not None else fetch_spy_benchmark()
    earnings_hist = _extract_earnings_history(yf_ticker)

    payload = MarketPayload(
        ticker=ticker,
        quote=quote,
        history=bars,
        benchmark_symbol="SPY",
        benchmark_history=benchmark_pts,
        earnings_history=earnings_hist,
        live_assets=live_assets,
        risk_free_rate=r_3m,
        treasury_10y=r_10y,
    )

    meta = ProvenanceMeta(
        source="yfinance Equities + Coinbase Spot + FRED US Treasury",
        source_url=f"https://finance.yahoo.com/quote/{ticker}",
        fetched_at=fetched_at,
        formula_notes="Daily OHLCV unadjusted; Risk-free rate sourced from FRED DGS3MO CSV.",
        status="LIVE",
    )
    return MarketSnapshot(_meta=meta, data=payload)
