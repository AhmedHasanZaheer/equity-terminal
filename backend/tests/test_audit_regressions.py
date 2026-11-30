"""Audit regression tests covering GME balance sheet, BTC/EBAY math, convertible tranches, Form 4 XML & full options chain."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from terminal.config_loader import load_ticker_manifest
from terminal.fetchers.options_chain import select_expirations
from terminal.fetchers.sec_edgar import parse_form4_xml
from terminal.models import (
    FundamentalsPayload,
    LiveAssetQuote,
    MarketPayload,
    OhlcvBar,
    PeriodStatementRow,
    QuoteData,
    RateObservation,
    XbrlFactPoint,
)
from terminal.sotp import compute_sotp


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def test_gme_manifest_audit_fixes_and_pro_forma_math() -> None:
    manifest = load_ticker_manifest("gme", _repo_root() / "config" / "tickers")

    # Verify manifest reflects verified primary filing facts
    ebay_cfg = next(a for a in manifest.sotp.live_assets if a.id == "ebay_stake")
    btc_cfg = next(a for a in manifest.sotp.live_assets if a.id == "btc_treasury")
    assert ebay_cfg.units_fallback == 43390383
    assert btc_cfg.units_fallback == 4710
    assert btc_cfg.xbrl_units_tag is None
    assert btc_cfg.carrying_fallback_usd == 294_100_000
    assert manifest.sotp.post_filing_cash_adjustment_usd == -358_400_000
    assert sum(d.par_value_usd or 0 for d in manifest.sotp.debt_items) == 4_200_000_000
    assert sum(d.carrying_value_fallback_usd or 0 for d in manifest.sotp.debt_items) == 4_167_800_000

    fundamentals = FundamentalsPayload(
        ticker="GME",
        cik="0001326380",
        entity_name="GameStop Corp.",
        dei_shares=XbrlFactPoint(
            tag="EntityCommonStockSharesOutstanding",
            value=504_500_990,
            unit="shares",
            end="2026-09-03",
            form="10-Q",
            filed="2026-09-09",
            accession="0001326380-26-000055",
        ),
        latest_facts={
            "CashAndCashEquivalentsAtCarryingValue": XbrlFactPoint(
                tag="CashAndCashEquivalentsAtCarryingValue",
                value=4_854_300_000,
                unit="USD",
                end="2026-08-01",
                form="10-Q",
                filed="2026-09-09",
                accession="0001326380-26-000055",
            ),
            "MarketableSecuritiesCurrent": XbrlFactPoint(
                tag="MarketableSecuritiesCurrent",
                value=206_000_000,
                unit="USD",
                end="2026-08-01",
                form="10-Q",
                filed="2026-09-09",
                accession="0001326380-26-000055",
            ),
            "EquitySecuritiesFVNINoncurrent": XbrlFactPoint(
                tag="EquitySecuritiesFVNINoncurrent",
                value=4_946_900_000,
                unit="USD",
                end="2026-08-01",
                form="10-Q",
                filed="2026-09-09",
                accession="0001326380-26-000055",
            ),
            "CommonStockSharesOutstanding": XbrlFactPoint(
                tag="CommonStockSharesOutstanding",
                value=449_100_000,
                unit="shares",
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
                accession="0001326380-26-000055",
                operating_income=120_000_000,
                revenue=800_000_000,
                gross_profit=320_000_000,
            )
            for i in range(1, 5)
        ],
    )

    market = MarketPayload(
        ticker="GME",
        quote=QuoteData(price=26.34),
        history=[OhlcvBar(time="2026-11-25", open=26.0, high=26.5, low=25.9, close=26.34, volume=1000000)],
        live_assets={
            "ebay_stake": LiveAssetQuote(
                id="ebay_stake",
                label="eBay",
                asset_type="equity",
                quote_symbol="EBAY",
                price=113.33,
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
            rate_pct=4.36,
            rate_decimal=0.0436,
            observation_date="2026-11-25",
            source_url="https://fred.stlouisfed.org",
        ),
    )

    sotp = compute_sotp(manifest, fundamentals, market)

    # Check exact component values
    btc = next(c for c in sotp.components if c.id == "btc_treasury")
    assert btc.units == 4710
    assert btc.mtm_value_usd == pytest.approx(4710 * 60_000.0, rel=1e-6)
    assert btc.carrying_value_usd == 294_100_000

    ebay = next(c for c in sotp.components if c.id == "ebay_stake")
    assert ebay.units == 43_390_383
    assert ebay.mtm_value_usd == pytest.approx(43_390_383 * 113.33, rel=1e-6)

    # Check coupled post-filing cash outflow (-$358.4M) & adjusted par debt ($2.8B)
    expected_pf_gross = (
        4_854_300_000 - 358_400_000
        + 206_000_000
        + 43_390_383 * 113.33
        + 4_710 * 60_000.0
        + 480_000_000 * 6.0
    )
    assert sotp.gross_assets_mtm_usd == pytest.approx(expected_pf_gross, abs=500.0)
    assert sotp.total_debt_adjusted_par_usd == 2_800_000_000
    assert sotp.sotp_floor_pro_forma_par == pytest.approx((expected_pf_gross - 2_800_000_000) / 504_500_990, abs=0.01)
    assert sotp.sotp_floor_mtm == sotp.sotp_floor_pro_forma_par

    # Anti-dilutive If-Converted: below $28.91, both tranches stay OTM_DEBT -> If-Converted == Pro-Forma
    d2030 = next(d for d in sotp.debt_items if d.id == "conv_2030")
    d2032 = next(d for d in sotp.debt_items if d.id == "conv_2032")
    assert d2030.conversion_status == "OTM_DEBT"
    assert d2032.conversion_status == "OTM_DEBT"
    assert sotp.if_converted_shares == pytest.approx(504_500_990, abs=1.0)
    assert sotp.sotp_floor_if_converted <= sotp.sotp_floor_pro_forma_par
    assert sotp.sotp_floor_if_converted == pytest.approx(sotp.sotp_floor_pro_forma_par, abs=0.01)

    # Stress ITM (> $29.85): double EBAY price so both tranches become ITM and convert dilutively
    market_itm = market.model_copy(
        update={
            "live_assets": {
                **market.live_assets,
                "ebay_stake": market.live_assets["ebay_stake"].model_copy(update={"price": 280.0}),
            }
        }
    )
    sotp_itm = compute_sotp(manifest, fundamentals, market_itm)
    assert all(d.conversion_status == "CONVERTED" for d in sotp_itm.debt_items)
    expected_extra = 1_100_000 * 33.497 + 1_700_000 * 34.5872
    assert sotp_itm.if_converted_shares == pytest.approx(504_500_990 + expected_extra, abs=10.0)
    assert sotp_itm.sotp_floor_if_converted < sotp_itm.sotp_floor_pro_forma_par


def test_form4_xml_parser_extracts_buys_and_sales() -> None:
    sample_xml = b"""<?xml version="1.0"?>
    <ownershipDocument>
        <reportingOwner>
            <reportingOwnerId><rptOwnerName>Cohen Ryan</rptOwnerName></reportingOwnerId>
            <reportingOwnerRelationship>
                <isDirector>1</isDirector><isOfficer>1</isOfficer><isTenPercentOwner>0</isTenPercentOwner>
                <officerTitle>President, CEO and Chairman</officerTitle>
            </reportingOwnerRelationship>
        </reportingOwner>
        <nonDerivativeTable>
            <nonDerivativeTransaction>
                <transactionDate><value>2026-10-13</value></transactionDate>
                <transactionCoding><transactionCode>P</transactionCode></transactionCoding>
                <transactionAmounts>
                    <transactionShares><value>777000</value></transactionShares>
                    <transactionPricePerShare><value>27.00</value></transactionPricePerShare>
                    <transactionAcquiredDisposedCode><value>A</value></transactionAcquiredDisposedCode>
                </transactionAmounts>
                <postTransactionAmounts>
                    <sharesOwnedFollowingTransaction><value>40000000</value></sharesOwnedFollowingTransaction>
                </postTransactionAmounts>
            </nonDerivativeTransaction>
        </nonDerivativeTable>
    </ownershipDocument>"""

    txs = parse_form4_xml(sample_xml, "2026-10-13", "0000921895-26-002784", "https://sec.gov/doc")
    assert len(txs) == 1
    tx = txs[0]
    assert tx.owner_name == "Cohen Ryan"
    assert tx.transaction_code == "P"
    assert tx.acquired_disposed == "A"
    assert tx.shares == 777000
    assert tx.price_per_share == 27.0
    assert tx.notional_usd == pytest.approx(777000 * 27.0, abs=0.01)
    assert tx.shares_owned_after == 40000000


def test_options_select_expirations_preserves_all_by_default() -> None:
    exps = [f"2027-0{i}-15" for i in range(1, 10)] + [f"2028-0{i}-15" for i in range(1, 9)]
    selected = select_expirations(exps)
    assert len(selected) == len(exps)
    assert "2028-08-15" in selected
