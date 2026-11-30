"""Unit tests for analytical BSM pricing, Greeks (incl. Vanna & Charm), and IV solver."""

from __future__ import annotations

import math
import pytest

from terminal.quant.bsm import bsm_greeks, bsm_price, implied_volatility


@pytest.mark.parametrize("q", [0.0, 0.025])
@pytest.mark.parametrize("S,K,T,r,sigma", [(26.5, 25.0, 0.25, 0.045, 0.72), (100.0, 110.0, 0.5, 0.04, 0.35)])
def test_put_call_parity(S: float, K: float, T: float, r: float, sigma: float, q: float) -> None:
    call = bsm_price(S, K, T, r, sigma, "call", q=q)
    put = bsm_price(S, K, T, r, sigma, "put", q=q)
    lhs = call - put
    rhs = S * math.exp(-q * T) - K * math.exp(-r * T)
    assert lhs == pytest.approx(rhs, abs=1e-9)


@pytest.mark.parametrize("option_type", ["call", "put"])
@pytest.mark.parametrize("q", [0.0, 0.02])
def test_all_greeks_match_finite_differences(option_type: str, q: float) -> None:
    S, K, T, r, sigma = 27.4, 25.0, 0.35, 0.043, 0.68
    g = bsm_greeks(S, K, T, r, sigma, option_type, q=q)  # type: ignore[arg-type]

    # Delta & Gamma
    ds = 1e-4 * S
    p_up = bsm_price(S + ds, K, T, r, sigma, option_type, q=q)  # type: ignore[arg-type]
    p_dn = bsm_price(S - ds, K, T, r, sigma, option_type, q=q)  # type: ignore[arg-type]
    p_0 = bsm_price(S, K, T, r, sigma, option_type, q=q)  # type: ignore[arg-type]
    fd_delta = (p_up - p_dn) / (2 * ds)
    fd_gamma = (p_up - 2 * p_0 + p_dn) / (ds ** 2)
    assert g.delta == pytest.approx(fd_delta, abs=1e-5)
    assert g.gamma == pytest.approx(fd_gamma, abs=1e-5)

    # Vega (per 1% vol)
    dv = 1e-4
    v_up = bsm_price(S, K, T, r, sigma + dv, option_type, q=q)  # type: ignore[arg-type]
    v_dn = bsm_price(S, K, T, r, sigma - dv, option_type, q=q)  # type: ignore[arg-type]
    fd_vega = ((v_up - v_dn) / (2 * dv)) * 0.01
    assert g.vega == pytest.approx(fd_vega, abs=1e-5)

    # Theta (daily calendar-day decay as T shrinks)
    dt = 1e-5
    t_fwd = bsm_price(S, K, T - dt, r, sigma, option_type, q=q)  # type: ignore[arg-type]
    t_bwd = bsm_price(S, K, T + dt, r, sigma, option_type, q=q)  # type: ignore[arg-type]
    fd_theta = ((t_fwd - t_bwd) / (2 * dt)) / 365.0
    assert g.theta == pytest.approx(fd_theta, abs=1e-5)

    # Rho (per 1% rate)
    dr = 1e-4
    r_up = bsm_price(S, K, T, r + dr, sigma, option_type, q=q)  # type: ignore[arg-type]
    r_dn = bsm_price(S, K, T, r - dr, sigma, option_type, q=q)  # type: ignore[arg-type]
    fd_rho = ((r_up - r_dn) / (2 * dr)) * 0.01
    assert g.rho == pytest.approx(fd_rho, abs=1e-5)

    # Vanna (dDelta / dSigma * 0.01)
    d_vup = bsm_greeks(S, K, T, r, sigma + dv, option_type, q=q).delta  # type: ignore[arg-type]
    d_vdn = bsm_greeks(S, K, T, r, sigma - dv, option_type, q=q).delta  # type: ignore[arg-type]
    fd_vanna = ((d_vup - d_vdn) / (2 * dv)) * 0.01
    assert g.vanna == pytest.approx(fd_vanna, abs=1e-5)

    # Charm (dDelta / dt / 365 = -dDelta / dT / 365)
    d_tfwd = bsm_greeks(S, K, T - dt, r, sigma, option_type, q=q).delta  # type: ignore[arg-type]
    d_tbwd = bsm_greeks(S, K, T + dt, r, sigma, option_type, q=q).delta  # type: ignore[arg-type]
    fd_charm = ((d_tfwd - d_tbwd) / (2 * dt)) / 365.0
    assert g.charm == pytest.approx(fd_charm, abs=1e-5)


@pytest.mark.parametrize("option_type", ["call", "put"])
@pytest.mark.parametrize("K,true_vol", [(20.0, 0.45), (26.5, 0.85), (35.0, 1.35)])
def test_implied_volatility_recovery(option_type: str, K: float, true_vol: float) -> None:
    S, T, r, q = 26.5, 0.18, 0.042, 0.0
    px = bsm_price(S, K, T, r, true_vol, option_type, q=q)  # type: ignore[arg-type]
    solved = implied_volatility(px, S, K, T, r, option_type, q=q)  # type: ignore[arg-type]
    assert solved is not None
    assert solved == pytest.approx(true_vol, abs=1e-5)


def test_implied_volatility_rejects_arbitrage_violation() -> None:
    assert implied_volatility(0.5, 30.0, 20.0, 0.5, 0.04, "call") is None
    assert implied_volatility(35.0, 30.0, 20.0, 0.5, 0.04, "call") is None
