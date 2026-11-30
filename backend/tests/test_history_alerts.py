"""Unit tests for Regime History Ledger, Webhook Alerts engine, and MSTR ASU 2023-08 OpCo guard."""

from __future__ import annotations

import json
from pathlib import Path

from terminal.alerts import dispatch_alerts, evaluate_ticker_alerts
from terminal.config_loader import load_ticker_manifest
from terminal.models import (
    AtsSection,
    BucketPositioning,
    FundamentalsPayload,
    FtdSection,
    LiveAssetQuote,
    MarketPayload,
    MarketSnapshot,
    MarketStructurePayload,
    MarketStructureSnapshot,
    OccFlexSection,
    OhlcvBar,
    OptionsPayload,
    OptionsSnapshot,
    OptionsSummary,
    PeriodStatementRow,
    ProvenanceMeta,
    QuoteData,
    RateObservation,
    SensitivityGrid,
    ShortVolumeDay,
    ShortVolumeSection,
    SotpPayload,
    SotpSnapshot,
    Surface3DData,
    XbrlFactPoint,
)
from terminal.sotp import compute_sotp
from terminal.storage import SnapshotManager, upsert_history_ledger


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def _meta(src: str = "test") -> ProvenanceMeta:
    return ProvenanceMeta(source=src, source_url="https://example.com", fetched_at="2026-11-28T12:00:00Z", status="LIVE")


def test_history_ledger_backfill_and_no_fabrication(tmp_path: Path) -> None:
    sm = SnapshotManager(tmp_path)
    bars = [
        OhlcvBar(time=f"2026-11-{day:02d}", open=25.0, high=26.5, low=24.5, close=20.0 + day * 0.2, volume=1000000)
        for day in range(1, 31)
    ]
    market_snap = MarketSnapshot(
        _meta=_meta(),
        data=MarketPayload(
            ticker="GME",
            quote=QuoteData(price=26.0, previous_close=25.8, change=0.2, change_pct=0.78),
            history=bars,
            risk_free_rate=RateObservation(
                series_id="DGS3MO",
                label="3M",
                rate_pct=4.34,
                rate_decimal=0.0434,
                observation_date="2026-11-27",
                source_url="https://fred.stlouisfed.org",
            ),
        ),
    )
    sotp_snap = SotpSnapshot(
        _meta=_meta(),
        data=SotpPayload(
            ticker="GME",
            spot_price=26.0,
            shares_basis="DEI",
            shares_count=500_000_000,
            opco_metric_name="operating_income_ttm",
            opco_metric_ttm_usd=480_000_000,
            opco_default_multiple=6.0,
            opco_min_multiple=0.0,
            opco_max_multiple=15.0,
            gross_assets_mtm_usd=12_800_000_000,
            gross_assets_carrying_usd=12_800_000_000,
            total_debt_par_usd=4_200_000_000,
            total_debt_adjusted_par_usd=2_800_000_000,
            total_debt_carrying_usd=4_167_800_000,
            total_debt_adjusted_usd=2_778_200_000,
            net_equity_mtm_usd=10_000_000_000,
            net_equity_carrying_usd=10_000_000_000,
            sotp_floor_mtm=20.0,
            sotp_floor_carrying=20.0,
            sotp_floor_post_exchange=20.0,
            sotp_floor_pro_forma_par=20.0,
            sotp_floor_pro_forma_carrying=20.0,
            sotp_floor_reported_par=17.2,
            sotp_floor_if_converted=20.0,
            margin_of_safety_pct=-23.08,
            components=[],
            debt_items=[],
            sankey_nodes=[],
            sankey_links=[],
            sensitivity_grid=SensitivityGrid(row_label="r", col_label="c", row_values=[1.0], col_values=[1.0], matrix=[[20.0]]),
        ),
    )
    empty_bkt = BucketPositioning(
        bucket="all",
        label="All Expiries",
        contract_count=20,
        total_call_oi=100,
        total_put_oi=50,
        total_call_vol=10,
        total_put_vol=5,
        net_gex_usd=12_500_000.0,
        net_vanna_usd=1000.0,
        net_charm_usd=-500.0,
        by_strike=[],
    )
    opt_snap = OptionsSnapshot(
        _meta=_meta(),
        data=OptionsPayload(
            ticker="GME",
            expirations=["2026-12-18"],
            summary=OptionsSummary(
                spot=26.0,
                risk_free_rate=0.0434,
                dividend_yield=0.0,
                total_call_oi=100,
                total_put_oi=50,
                total_call_vol=10,
                total_put_vol=5,
                put_call_oi_ratio=0.5,
                net_gex_total_usd=12_500_000.0,
                net_vanna_total_usd=1000.0,
                net_charm_total_usd=-500.0,
                zero_gamma_flip=25.5,
                call_wall=30.0,
                put_wall=25.0,
                front_atm_iv=45.6,
            ),
            buckets={"all": empty_bkt},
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
            contracts=[],
        ),
    )
    ms_snap = MarketStructureSnapshot(
        _meta=_meta(),
        data=MarketStructurePayload(
            ticker="GME",
            short_volume=ShortVolumeSection(
                _meta=_meta(),
                days=[
                    ShortVolumeDay(date="2026-11-15", short_volume=400, short_exempt_volume=0, total_volume=1000, short_pct=40.0, market="TRF"),
                    ShortVolumeDay(date="2026-11-30", short_volume=420, short_exempt_volume=0, total_volume=1000, short_pct=42.0, market="TRF"),
                ],
            ),
            ats_dark_pools=AtsSection(_meta=_meta()),
            ftd=FtdSection(_meta=_meta()),
            occ_flex=OccFlexSection(_meta=_meta()),
        ),
    )

    hist = upsert_history_ledger(sm, "GME", market_snap, sotp_snap, opt_snap, ms_snap, backfill_days=30)
    assert len(hist.data) == 30

    # Historical day (not today) retains verified OHLCV + short vol only; no fabricated options or SOTP floor
    mid_day = next(r for r in hist.data if r.date == "2026-11-15")
    assert mid_day.spot == 23.0
    assert mid_day.finra_short_vol_pct == 40.0
    assert mid_day.net_gex is None
    assert mid_day.sotp_floor_pro_forma is None
    assert mid_day.front_atm_iv is None

    # Live latest day carries full live snapshot metrics
    latest = hist.data[-1]
    assert latest.date == "2026-11-30"
    assert latest.spot == 26.0
    assert latest.sotp_floor_pro_forma == 20.0
    assert latest.sotp_premium_pct == 30.0
    assert latest.net_gex == 12_500_000.0
    assert latest.call_wall == 30.0
    assert latest.put_wall == 25.0
    assert latest.front_atm_iv == 45.6
    assert latest.finra_short_vol_pct == 42.0


def test_webhook_alerts_triggers_and_silent_skip(tmp_path: Path, monkeypatch) -> None:
    tdir = tmp_path / "gme"
    tdir.mkdir(parents=True)

    (tdir / "fundamentals.json").write_text(
        json.dumps(
            {
                "data": {
                    "filings": [
                        {
                            "accession": "0001326380-26-000071",
                            "form": "8-K",
                            "filing_date": "2026-11-25",
                            "edgar_url": "https://www.sec.gov/1",
                        }
                    ]
                }
            }
        ),
        encoding="utf-8",
    )
    (tdir / "market.json").write_text(json.dumps({"data": {"quote": {"price": 29.8}}}), encoding="utf-8")
    (tdir / "sotp.json").write_text(json.dumps({"data": {"sotp_floor_pro_forma_par": 19.78}}), encoding="utf-8")
    (tdir / "options.json").write_text(
        json.dumps({"data": {"summary": {"call_wall": 30.0, "put_wall": 25.0}}}),
        encoding="utf-8",
    )
    (tdir / "history.json").write_text(
        json.dumps(
            {
                "data": [
                    {"date": "2026-11-27", "net_gex": -5_000_000.0},
                    {"date": "2026-11-28", "net_gex": 4_200_000.0},
                ]
            }
        ),
        encoding="utf-8",
    )

    # First run initializes seen_accessions without spamming historical filings, but triggers flip + Call Wall proximity
    alerts1, state1 = evaluate_ticker_alerts("GME", tmp_path, None)
    kinds1 = {a["kind"] for a in alerts1}
    assert "NEW_FILING" not in kinds1
    assert "GEX_FLIP" in kinds1
    assert "LEVEL_PROXIMITY" in kinds1

    # Add new Form 4 filing and verify NEW_FILING fires while same-day GEX flip & proximity are deduplicated
    (tdir / "fundamentals.json").write_text(
        json.dumps(
            {
                "data": {
                    "filings": [
                        {
                            "accession": "0001326380-26-000099",
                            "form": "4",
                            "filing_date": "2026-11-28",
                            "edgar_url": "https://www.sec.gov/new",
                        },
                        {
                            "accession": "0001326380-26-000071",
                            "form": "8-K",
                            "filing_date": "2026-11-25",
                            "edgar_url": "https://www.sec.gov/1",
                        },
                    ]
                }
            }
        ),
        encoding="utf-8",
    )
    alerts2, _ = evaluate_ticker_alerts("GME", tmp_path, state1)
    assert [a["kind"] for a in alerts2] == ["NEW_FILING"]

    # Silent skip when ALERT_WEBHOOK_URL is not configured
    monkeypatch.delenv("ALERT_WEBHOOK_URL", raising=False)
    assert dispatch_alerts(tmp_path, ["GME"]) == 0


def test_mstr_revenue_opco_excludes_asu2023_08_btc_fair_value_gains() -> None:
    manifest = load_ticker_manifest("mstr", _repo_root() / "config" / "tickers")
    q_rows = [
        PeriodStatementRow(
            period_end=f"2026-0{q}-30",
            fiscal_period=f"2026-Q{q}",
            form="10-Q",
            filed="2026-11-02",
            accession="0001050446-26-000060",
            revenue=120_000_000.0,
            gross_profit=85_000_000.0,
            operating_income=5_227_500_000.0,  # Inflated by ASU 2023-08 BTC fair-value remeasurement
            net_income=4_800_000_000.0,
        )
        for q in (1, 2, 3, 4)
    ]
    fundamentals = FundamentalsPayload(
        ticker="MSTR",
        cik="0001050446",
        entity_name="Strategy Inc",
        latest_facts={
            "CashAndCashEquivalentsAtCarryingValue": XbrlFactPoint(
                tag="CashAndCashEquivalentsAtCarryingValue",
                value=2_501_456_000.0,
                unit="USD",
                end="2026-09-30",
                form="10-Q",
                filed="2026-11-02",
                accession="0001050446-26-000060",
            ),
            "CryptoAssetFairValue": XbrlFactPoint(
                tag="CryptoAssetFairValue",
                value=70_824_007_000.0,
                unit="USD",
                end="2026-09-30",
                form="10-Q",
                filed="2026-11-02",
                accession="0001050446-26-000060",
            ),
            "WeightedAverageNumberOfSharesOutstandingBasic": XbrlFactPoint(
                tag="WeightedAverageNumberOfSharesOutstandingBasic",
                value=400_148_000.0,
                unit="shares",
                end="2026-09-30",
                form="10-Q",
                filed="2026-11-02",
                accession="0001050446-26-000060",
            ),
            "WeightedAverageNumberOfDilutedSharesOutstanding": XbrlFactPoint(
                tag="WeightedAverageNumberOfDilutedSharesOutstanding",
                value=428_049_000.0,
                unit="shares",
                end="2026-09-30",
                form="10-Q",
                filed="2026-11-02",
                accession="0001050446-26-000060",
            ),
        },
        quarterly_statements=q_rows,
    )
    market = MarketPayload(
        ticker="MSTR",
        quote=QuoteData(price=180.0),
        history=[OhlcvBar(time="2026-11-27", open=178.0, high=182.0, low=177.0, close=180.0, volume=1_000_000)],
        live_assets={
            "btc_treasury": LiveAssetQuote(
                id="btc_treasury",
                label="Bitcoin Treasury Reserve (851,305 BTC)",
                asset_type="crypto",
                quote_symbol="BTC-USD",
                price=60_000.0,
                source="Coinbase",
                source_url="https://api.coinbase.com",
                fetched_at="2026-11-28T12:00:00Z",
            )
        },
        risk_free_rate=RateObservation(
            series_id="DGS3MO",
            label="3M",
            rate_pct=4.34,
            rate_decimal=0.0434,
            observation_date="2026-11-27",
            source_url="https://fred.stlouisfed.org",
        ),
    )

    sotp = compute_sotp(manifest, fundamentals, market)
    opco = next(c for c in sotp.components if c.id == "opco")
    # Must value OpCo on $480M TTM software revenue * 2.0x = $960M (NOT $20.91B ASU 2023-08 gain!)
    assert sotp.opco_metric_name == "revenue_ttm"
    assert opco.mtm_value_usd == 960_000_000.0
    # Debt + perpetual preferred liquidation preference ($6.714B + $14.109839B = $20.823839B) deducted
    assert sotp.total_debt_adjusted_par_usd == 20_823_839_000.0
    # 1-live-asset sensitivity grid models BTC-USD vs Share Dilution %
    assert "BTC-USD" in sotp.sensitivity_grid.row_label
    assert "Dilution" in sotp.sensitivity_grid.col_label
