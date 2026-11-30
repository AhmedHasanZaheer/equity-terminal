"""Unit tests for v3.0 features: RSS news merger, 2-day strike OI delta cache, and holder separation."""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

from terminal.config_loader import load_ticker_manifest
from terminal.fetchers.market_structure_ext import _parse_holder_frame
from terminal.fetchers.news_feed import fetch_news_and_catalysts, parse_rss_items
from terminal.models import (
    BucketPositioning,
    FundamentalsPayload,
    OptionContractRecord,
    OptionsPayload,
    OptionsSnapshot,
    OptionsSummary,
    ProvenanceMeta,
    SecFilingRecord,
    Surface3DData,
)
from terminal.storage import compute_and_cache_strike_oi_deltas


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _sample_contract(strike: float, opt_type: str, oi: int) -> OptionContractRecord:
    return OptionContractRecord(
        contract_symbol=f"GME_{strike}_{opt_type}",
        expiration="2026-12-18",
        dte=18,
        dte_years=18 / 365,
        option_type=opt_type,  # type: ignore[arg-type]
        strike=strike,
        bid=1.0,
        ask=1.2,
        mid=1.1,
        last_price=1.1,
        mark=1.1,
        volume=100,
        open_interest=oi,
        iv=0.5,
        iv_source="yfinance",
        delta=0.5,
        gamma=0.05,
        theta=-0.02,
        vega=0.03,
        rho=0.01,
        vanna=0.01,
        charm=0.01,
        gex_usd=1000.0,
        vanna_exposure_usd=100.0,
        charm_exposure_usd=50.0,
    )


def _sample_options_snap(contracts: list[OptionContractRecord]) -> OptionsSnapshot:
    meta = ProvenanceMeta(source="test", source_url="https://example.com", fetched_at="2026-11-30T12:00:00Z", status="LIVE")
    bkt = BucketPositioning(
        bucket="all",
        label="All",
        contract_count=len(contracts),
        total_call_oi=100,
        total_put_oi=100,
        total_call_vol=10,
        total_put_vol=10,
        net_gex_usd=1000.0,
        net_vanna_usd=100.0,
        net_charm_usd=10.0,
        by_strike=[],
    )
    return OptionsSnapshot(
        _meta=meta,
        data=OptionsPayload(
            ticker="GME",
            expirations=["2026-12-18"],
            summary=OptionsSummary(
                spot=26.0,
                risk_free_rate=0.04,
                dividend_yield=0.0,
                net_gex_total_usd=1000.0,
                net_vanna_total_usd=100.0,
                net_charm_total_usd=10.0,
                total_call_oi=100,
                total_put_oi=100,
                total_call_vol=10,
                total_put_vol=10,
            ),
            buckets={"all": bkt},
            iv_skew=[],
            term_structure=[],
            surface_3d=Surface3DData(
                spot=26.0,
                moneyness_grid=[],
                strike_grid=[],
                dte_grid=[],
                expirations=[],
                iv_matrix=[],
                gex_matrix=[],
                vanna_matrix=[],
            ),
            contracts=contracts,
        ),
    )


def test_rss_parsing_and_sec_fallback() -> None:
    xml_bytes = b"""<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel>
      <item>
        <title>GameStop Q3 Earnings Preview: Collectibles Margin Expansion</title>
        <link>https://finance.yahoo.com/news/gme-q3</link>
        <pubDate>Mon, 30 Nov 2026 12:00:00 GMT</pubDate>
      </item>
      <item>
        <title>Retail Traders Eye GME Options Positioning</title>
        <link>https://finance.yahoo.com/news/gme-opt</link>
        <pubDate>Sun, 29 Nov 2026 15:00:00 GMT</pubDate>
      </item>
    </channel></rss>"""
    parsed = parse_rss_items(xml_bytes, "Yahoo Finance RSS")
    assert len(parsed) == 2
    assert parsed[0].tag == "Earnings"
    assert parsed[1].tag == "News"

    # Simulate RSS network failure -> falls back cleanly to SEC filings with status="STALE"
    class FailingClient:
        def get(self, *_a, **_kw):
            raise ConnectionError("network blocked")

    manifest = load_ticker_manifest("gme", _repo_root() / "config" / "tickers")
    fund = FundamentalsPayload(
        ticker="GME",
        cik="0001326380",
        entity_name="GameStop Corp.",
        filings=[
            SecFilingRecord(
                accession="0001326380-26-000071",
                form="8-K",
                filing_date="2026-11-25",
                primary_document="gme8k.htm",
                description="Current Report",
                edgar_url="https://www.sec.gov/8k",
            )
        ],
    )
    snap = fetch_news_and_catalysts(manifest, fund, FailingClient())  # type: ignore[arg-type]
    assert snap.meta.status == "STALE"
    assert len(snap.data) == 1
    assert snap.data[0].tag == "Filing"


def test_strike_oi_delta_cache_retains_max_two_days(tmp_path: Path) -> None:
    cache_dir = tmp_path / "oi_cache"

    # Day 1 baseline -> no prior day, top_oi_deltas empty
    snap1 = _sample_options_snap([_sample_contract(25.0, "call", 1000), _sample_contract(30.0, "call", 5000)])
    compute_and_cache_strike_oi_deltas(cache_dir, "GME", "2026-11-26", snap1)
    assert snap1.data and snap1.data.top_oi_deltas == []

    # Day 2 -> computes exact deltas
    snap2 = _sample_options_snap([_sample_contract(25.0, "call", 1400), _sample_contract(30.0, "call", 7500)])
    compute_and_cache_strike_oi_deltas(cache_dir, "GME", "2026-11-27", snap2)
    assert snap2.data
    assert snap2.data.oi_delta_prev_date == "2026-11-26"
    assert snap2.data.oi_delta_curr_date == "2026-11-27"
    assert snap2.data.top_oi_deltas[0].strike == 30.0
    assert snap2.data.top_oi_deltas[0].delta_oi == 2500

    # Day 3 -> cache keeps ONLY last 2 dates (never accumulates 30d history)
    snap3 = _sample_options_snap([_sample_contract(25.0, "call", 900), _sample_contract(30.0, "call", 7600)])
    compute_and_cache_strike_oi_deltas(cache_dir, "GME", "2026-11-30", snap3)
    cached = json.loads((cache_dir / "gme.json").read_text(encoding="utf-8"))
    assert list(sorted(cached.keys())) == ["2026-11-27", "2026-11-30"]


def test_parse_holder_frame_caps_and_deduplicates() -> None:
    df = pd.DataFrame(
        [
            {"Holder": "Blackrock Inc.", "Shares": 1000, "pctHeld": 0.075, "Value": 25000, "pctChange": 0.01, "Date Reported": "2026-09-30"},
            {"Holder": "Blackrock Inc.", "Shares": 1000, "pctHeld": 0.075, "Value": 25000, "pctChange": 0.01, "Date Reported": "2026-09-30"},
            {"Holder": "Vanguard Group Inc", "Shares": 900, "pctHeld": 0.068, "Value": 22500, "pctChange": -0.005, "Date Reported": "2026-09-30"},
        ]
    )
    rows = _parse_holder_frame(df, max_rows=15)
    assert len(rows) == 2
    assert rows[0].pct_held == 7.5
    assert rows[1].pct_change == -0.5
