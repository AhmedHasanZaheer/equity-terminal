"""Unit tests for GEX, Zero-Gamma Flip, Call/Put Wall, Max Pain, and 3D Surface grid."""

from __future__ import annotations

from datetime import date
import math

from terminal.quant.bsm import bsm_price
from terminal.quant.positioning import compute_positioning


def test_positioning_walls_flip_and_max_pain() -> None:
    ref = date(2026, 11, 27)
    exp1 = "2026-12-18"  # 21 DTE (3rd Friday -> monthly!)
    exp2 = "2027-03-19"  # 112 DTE (LEAPS)
    spot = 25.0
    r = 0.04

    raw = []
    # Build symmetric chain across 20..30 with concentrated Put Wall at 20 and Call Wall at 30
    for exp, dte_y in ((exp1, 21 / 365.0), (exp2, 112 / 365.0)):
        for strike in (20.0, 22.5, 25.0, 27.5, 30.0):
            c_oi = 12000 if strike == 30.0 else 1500
            p_oi = 15000 if strike == 20.0 else 1200
            c_px = bsm_price(spot, strike, dte_y, r, 0.65, "call")
            p_px = bsm_price(spot, strike, dte_y, r, 0.70, "put")
            raw.append(
                {
                    "contract_symbol": f"SYM_{exp}_C_{strike}",
                    "expiration": exp,
                    "option_type": "call",
                    "strike": strike,
                    "bid": max(0.01, c_px - 0.05),
                    "ask": c_px + 0.05,
                    "last_price": c_px,
                    "volume": 500,
                    "open_interest": c_oi,
                    "iv": 0.65,
                }
            )
            raw.append(
                {
                    "contract_symbol": f"SYM_{exp}_P_{strike}",
                    "expiration": exp,
                    "option_type": "put",
                    "strike": strike,
                    "bid": max(0.01, p_px - 0.05),
                    "ask": p_px + 0.05,
                    "last_price": p_px,
                    "volume": 400,
                    "open_interest": p_oi,
                    "iv": 0.70,
                }
            )

    payload = compute_positioning("TEST", raw, spot=spot, risk_free_rate=r, ref_date=ref)

    assert payload.summary.call_wall == 30.0
    assert payload.summary.put_wall == 20.0
    assert payload.summary.zero_gamma_flip is not None
    assert 20.0 < payload.summary.zero_gamma_flip < 30.0
    assert payload.summary.max_pain == 25.0
    assert payload.summary.expected_move_usd is not None and payload.summary.expected_move_usd > 0.0

    # Check buckets exist and contain expected expirations
    assert payload.buckets["dte_0_30"].contract_count == 10
    assert payload.buckets["monthly"].contract_count == 20
    assert payload.buckets["leaps"].contract_count == 10

    # Check 3D surface dimensions and zero NaNs
    surf = payload.surface_3d
    assert len(surf.iv_matrix) == len(surf.dte_grid)
    assert len(surf.iv_matrix[0]) == len(surf.moneyness_grid)
    assert all(not math.isnan(v) for row in surf.iv_matrix for v in row)


def test_positioning_recovers_missing_iv_from_mid() -> None:
    ref = date(2026, 11, 27)
    exp = "2026-12-18"
    spot = 30.0
    r = 0.04
    true_iv = 0.55
    px = bsm_price(spot, 30.0, 21 / 365.0, r, true_iv, "call")
    payload = compute_positioning(
        "TEST",
        [
            {
                "contract_symbol": "C30",
                "expiration": exp,
                "option_type": "call",
                "strike": 30.0,
                "bid": px - 0.01,
                "ask": px + 0.01,
                "last_price": px,
                "volume": 100,
                "open_interest": 1000,
                "iv": 0.0,
            }
        ],
        spot=spot,
        risk_free_rate=r,
        ref_date=ref,
    )
    c = payload.contracts[0]
    assert c.iv_source == "bsm_solved"
    assert abs(c.iv - true_iv) < 1e-3
