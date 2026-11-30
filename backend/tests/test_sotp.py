"""Unit tests for generic manifest-driven SOTP valuation engine."""

from __future__ import annotations

import pytest

from terminal.models import (
    FundamentalsPayload,
    LiveAssetQuote,
    MarketPayload,
    OhlcvBar,
    PeriodStatementRow,
    QuoteData,
    RateObservation,
    TickerManifest,
    XbrlFactPoint,
)
from terminal.sotp import compute_sotp


def test_sotp_floor_calculation_with_live_assets_and_debt() -> None:
    manifest = TickerManifest.model_validate(
        {
            "ticker": "GME",
            "name": "GameStop Corp.",
            "exchange": "NYSE",
            "cik": "0001326380",
            "sic": "5734",
            "naics": "449210",
            "naics_label": "Electronics & Appliance Retailers",
            "sector": "Retail",
            "sotp": {
                "cash_tags": ["CashAndCashEquivalentsAtCarryingValue"],
                "marketable_securities_tags": ["MarketableSecuritiesCurrent"],
                "default_capital_structure": "reported",
                "live_assets": [
                    {
                        "id": "ebay_stake",
                        "label": "eBay Stake",
                        "asset_type": "equity",
                        "quote_symbol": "EBAY",
                        "units_fallback": 43400000,
                        "xbrl_carrying_tag": "EquitySecuritiesFVNINoncurrent",
                    },
                    {
                        "id": "btc_treasury",
                        "label": "BTC Reserve",
                        "asset_type": "crypto",
                        "quote_symbol": "BTC-USD",
                        "units_fallback": 1000,
                        "xbrl_units_tag": "CryptoAssetNumberOfUnits",
                        "xbrl_carrying_tag": "CryptoAssetFairValue",
                    },
                ],
                "debt_items": [
                    {
                        "id": "conv",
                        "label": "Convertible Notes",
                        "xbrl_tags": ["LongTermNotesPayable"],
                        "post_filing_adjustment_usd": -1_400_000_000,
                    }
                ],
                "opco": {"label": "Core OpCo", "default_multiple": 6.0},
            },
            "sector_kpis": [],
        }
    )

    fundamentals = FundamentalsPayload(
        ticker="GME",
        cik="0001326380",
        entity_name="GameStop Corp.",
        dei_shares=XbrlFactPoint(
            tag="EntityCommonStockSharesOutstanding",
            value=500_000_000,
            unit="shares",
            end="2026-09-03",
            form="10-Q",
            filed="2026-09-09",
            accession="0001326380-26-000055",
        ),
        latest_facts={
            "CashAndCashEquivalentsAtCarryingValue": XbrlFactPoint(
                tag="CashAndCashEquivalentsAtCarryingValue",
                value=4_800_000_000,
                unit="USD",
                end="2026-08-01",
                form="10-Q",
                filed="2026-09-09",
                accession="0001326380-26-000055",
            ),
            "MarketableSecuritiesCurrent": XbrlFactPoint(
                tag="MarketableSecuritiesCurrent",
                value=200_000_000,
                unit="USD",
                end="2026-08-01",
                form="10-Q",
                filed="2026-09-09",
                accession="0001326380-26-000055",
            ),
            "EquitySecuritiesFVNINoncurrent": XbrlFactPoint(
                tag="EquitySecuritiesFVNINoncurrent",
                value=4_900_000_000,
                unit="USD",
                end="2026-08-01",
                form="10-Q",
                filed="2026-09-09",
                accession="0001326380-26-000055",
            ),
            "CryptoAssetNumberOfUnits": XbrlFactPoint(
                tag="CryptoAssetNumberOfUnits",
                value=2000,
                unit="bitcoin",
                end="2026-08-01",
                form="10-Q",
                filed="2026-09-09",
                accession="0001326380-26-000055",
            ),
            "CryptoAssetFairValue": XbrlFactPoint(
                tag="CryptoAssetFairValue",
                value=100_000_000,
                unit="USD",
                end="2026-08-01",
                form="10-Q",
                filed="2026-09-09",
                accession="0001326380-26-000055",
            ),
            "LongTermNotesPayable": XbrlFactPoint(
                tag="LongTermNotesPayable",
                value=4_100_000_000,
                unit="USD",
                end="2026-08-01",
                form="10-Q",
                filed="2026-09-09",
                accession="0001326380-26-000055",
            ),
        },
        quarterly_statements=[
            PeriodStatementRow(
                period_end=f"2026-0{i}-01",
                fiscal_period=f"Q{i}",
                form="10-Q",
                filed="2026-09-09",
                accession="acc",
                operating_income=50_000_000,
                revenue=800_000_000,
                gross_profit=240_000_000,
            )
            for i in range(1, 5)
        ],
    )

    market = MarketPayload(
        ticker="GME",
        quote=QuoteData(price=25.0),
        history=[OhlcvBar(time="2026-11-25", open=24.8, high=25.2, low=24.6, close=25.0, volume=1000000)],
        live_assets={
            "ebay_stake": LiveAssetQuote(
                id="ebay_stake",
                label="eBay",
                asset_type="equity",
                quote_symbol="EBAY",
                price=110.0,
                source="yfinance",
                source_url="https://finance.yahoo.com/quote/EBAY",
                fetched_at="2026-11-27T00:00:00Z",
            ),
            "btc_treasury": LiveAssetQuote(
                id="btc_treasury",
                label="BTC",
                asset_type="crypto",
                quote_symbol="BTC-USD",
                price=60_000.0,
                source="Coinbase",
                source_url="https://api.coinbase.com",
                fetched_at="2026-11-27T00:00:00Z",
            ),
        },
        risk_free_rate=RateObservation(
            series_id="DGS3MO",
            label="3M",
            rate_pct=4.0,
            rate_decimal=0.04,
            observation_date="2026-11-25",
            source_url="https://fred.stlouisfed.org",
        ),
    )

    sotp = compute_sotp(manifest, fundamentals, market)

    # Expected Gross MTM:
    # Cash 4.8B + Mkt 0.2B + EBAY (43.4M * 110 = 4.774B) + BTC (2000 * 60k = 0.12B) + OpCo (200M * 6 = 1.2B)
    # = 11.094B; Debt = 4.1B => Net Equity MTM = 6.994B / 500M shares = $13.988/sh
    assert sotp.gross_assets_mtm_usd == pytest.approx(11_094_000_000.0, rel=1e-6)
    assert sotp.net_equity_mtm_usd == pytest.approx(6_994_000_000.0, rel=1e-6)
    assert sotp.sotp_floor_mtm == pytest.approx(13.99, abs=0.01)

    # Post-exchange (-$1.4B debt -> $2.7B debt) => $8.394B / 500M = $16.79/sh
    assert sotp.sotp_floor_post_exchange == pytest.approx(16.79, abs=0.01)
    assert len(sotp.sensitivity_grid.matrix) == 5
    assert len(sotp.sensitivity_grid.matrix[0]) == 5
    assert len(sotp.sankey_links) >= 4


def test_anti_dilutive_tranche_conversion_thresholds() -> None:
    """Verify 2032 ($28.91) and 2030 ($29.85) tranches never inflate SOTP when OTM."""
    def make_inputs(cash_usd: float) -> tuple[TickerManifest, FundamentalsPayload, MarketPayload]:
        manifest = TickerManifest.model_validate(
            {
                "ticker": "GME",
                "name": "GameStop Corp.",
                "exchange": "NYSE",
                "cik": "0001326380",
                "sic": "5734",
                "naics": "449210",
                "naics_label": "Retail",
                "sector": "Retail",
                "sotp": {
                    "cash_tags": ["CashAndCashEquivalentsAtCarryingValue"],
                    "marketable_securities_tags": [],
                    "default_capital_structure": "pro_forma",
                    "live_assets": [],
                    "debt_items": [
                        {
                            "id": "conv_2030",
                            "label": "2030 Notes",
                            "xbrl_tags": ["LongTermNotesPayable"],
                            "par_value_usd": 1_100_000_000,
                            "carrying_value_fallback_usd": 1_089_400_000,
                            "conversion_rate": 33.497,
                            "conversion_price": 29.85,
                        },
                        {
                            "id": "conv_2032",
                            "label": "2032 Notes",
                            "xbrl_tags": ["LongTermNotesPayable"],
                            "par_value_usd": 1_700_000_000,
                            "carrying_value_fallback_usd": 1_688_800_000,
                            "conversion_rate": 34.5872,
                            "conversion_price": 28.91,
                        },
                    ],
                    "opco": {"label": "Core OpCo", "default_multiple": 0.0},
                },
                "sector_kpis": [],
            }
        )
        fundamentals = FundamentalsPayload(
            ticker="GME",
            cik="0001326380",
            entity_name="GameStop Corp.",
            dei_shares=XbrlFactPoint(
                tag="EntityCommonStockSharesOutstanding",
                value=500_000_000,
                unit="shares",
                end="2026-09-03",
                form="10-Q",
                filed="2026-09-09",
                accession="acc",
            ),
            latest_facts={
                "CashAndCashEquivalentsAtCarryingValue": XbrlFactPoint(
                    tag="CashAndCashEquivalentsAtCarryingValue",
                    value=cash_usd,
                    unit="USD",
                    end="2026-08-01",
                    form="10-Q",
                    filed="2026-09-09",
                    accession="acc",
                )
            },
        )
        market = MarketPayload(
            ticker="GME",
            quote=QuoteData(price=26.34),
            history=[OhlcvBar(time="2026-11-25", open=26.0, high=26.5, low=26.0, close=26.34, volume=100)],
            risk_free_rate=RateObservation(
                series_id="DGS3MO",
                label="3M",
                rate_pct=4.36,
                rate_decimal=0.0436,
                observation_date="2026-11-25",
                source_url="https://fred.stlouisfed.org",
            ),
        )
        return manifest, fundamentals, market

    # Case A: Below $28.91 (Pro-Forma = $20.00/sh) -> both OTM_DEBT, If-Converted == Pro-Forma
    s_otm = compute_sotp(*make_inputs(12_800_000_000))
    assert s_otm.sotp_floor_pro_forma_par == pytest.approx(20.00, abs=0.01)
    assert s_otm.sotp_floor_if_converted <= s_otm.sotp_floor_pro_forma_par
    assert s_otm.sotp_floor_if_converted == pytest.approx(20.00, abs=0.01)
    assert all(d.conversion_status == "OTM_DEBT" for d in s_otm.debt_items)

    # Case B: $29.40/sh -> only 2032 Notes ($28.91) convert; 2030 Notes ($29.85) stay OTM_DEBT
    s_mid = compute_sotp(*make_inputs(17_500_000_000))
    assert s_mid.sotp_floor_pro_forma_par == pytest.approx(29.40, abs=0.01)
    d32 = next(d for d in s_mid.debt_items if d.id == "conv_2032")
    d30 = next(d for d in s_mid.debt_items if d.id == "conv_2030")
    assert d32.conversion_status == "CONVERTED"
    assert d30.conversion_status == "OTM_DEBT"
    assert s_mid.sotp_floor_if_converted <= s_mid.sotp_floor_pro_forma_par

    # Case C: $35.00/sh -> both tranches convert dilutively
    s_itm = compute_sotp(*make_inputs(20_300_000_000))
    assert all(d.conversion_status == "CONVERTED" for d in s_itm.debt_items)
    assert s_itm.sotp_floor_if_converted < s_itm.sotp_floor_pro_forma_par
