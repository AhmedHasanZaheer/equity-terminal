"""Unit tests for OCC FLEX, SEC FTD, and FINRA RegSHO short volume parsers."""

from __future__ import annotations

import pytest

from terminal.fetchers.finra_short_vol import parse_finra_short_volume_text
from terminal.fetchers.occ_flex import parse_occ_flex_oi_text
from terminal.fetchers.sec_ftd import parse_sec_ftd_text


def test_occ_flex_parser_and_synthetic_combo_detection() -> None:
    sample = """
    THE OPTIONS CLEARING CORPORATION - CHICAGO, ILLINOIS
                      EXPIRATION  STRIKE        MARK     OPEN
         SYMBOL  P/C  MO DAY  YR  PRICE         PRICE    INTEREST
         1GME     C   01 20 2028  00032 000      4.7045      7750
         2GME     C   12 18 2026  00025 010      2.8003      2615
         2GME     P   12 18 2026  00025 010      0.8029      2615
         2AAPL    C   12 18 2026  00350 000     12.1000       500
    """
    rows = parse_occ_flex_oi_text(sample, "GME", "2026-11-25")
    assert len(rows) == 3
    dec = [r for r in rows if r.strike == 25.01]
    assert len(dec) == 2
    assert dec[0].style == "European"
    assert dec[0].paired_combo_id == "SYNTH-01"
    assert dec[1].paired_combo_id == "SYNTH-01"

    leaps = [r for r in rows if r.strike == 32.0][0]
    assert leaps.style == "American"
    assert leaps.paired_combo_id is None
    assert leaps.notional_oi_usd == pytest.approx(7750 * 4.7045 * 100.0, rel=1e-4)


def test_sec_ftd_parser() -> None:
    sample = (
        "SETTLEMENT DATE|CUSIP|SYMBOL|QUANTITY (FAILS)|DESCRIPTION|PRICE\n"
        "20261026|36467W109|GME|2310|GAMESTOP CORP (HLDG CO) CL A|24.82\n"
        "20261027|037833100|AAPL|500|APPLE INC|350.00\n"
        "20261027|36467W109|GME|105836|GAMESTOP CORP (HLDG CO) CL A|23.90\n"
    )
    rows = parse_sec_ftd_text(sample, "GME")
    assert len(rows) == 2
    assert rows[1].settlement_date == "2026-10-27"
    assert rows[1].quantity == 105836
    assert rows[1].notional_usd == pytest.approx(105836 * 23.90, abs=0.01)


def test_finra_short_volume_parser_handles_fractional_shares() -> None:
    sample = (
        "Date|Symbol|ShortVolume|ShortExemptVolume|TotalVolume|Market\n"
        "20261125|A|515153.884785|3797|1061246.031589|B,Q,N\n"
        "20261125|GME|2100450.5|14200|4000000.0|B,Q,N\n"
    )
    row = parse_finra_short_volume_text(sample, "GME")
    assert row is not None
    assert row.date == "2026-11-25"
    assert row.short_pct == pytest.approx(52.51, abs=0.01)
    assert row.market == "B,Q,N"
