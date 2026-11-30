"""Analytical Black-Scholes-Merton pricing, Greeks (incl. Vanna & Charm), and IV solver."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Literal, Optional

from scipy.optimize import brentq


OptionType = Literal["call", "put"]

SQRT_2PI = math.sqrt(2.0 * math.pi)
SQRT_2 = math.sqrt(2.0)


def norm_pdf(x: float) -> float:
    return math.exp(-0.5 * x * x) / SQRT_2PI


def norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / SQRT_2))


@dataclass(frozen=True)
class GreeksResult:
    price: float
    delta: float
    gamma: float
    vega: float   # per 1% (+0.01) IV move
    theta: float  # daily calendar-day decay (annual / 365)
    rho: float    # per 1% (+0.01) rate move
    vanna: float  # dDelta / dSigma per 1% (+0.01) IV move
    charm: float  # dDelta / dt per 1 calendar day forward (-dDelta / dT / 365)


def bsm_price(
    S: float,
    K: float,
    T: float,
    r: float,
    sigma: float,
    option_type: OptionType,
    q: float = 0.0,
) -> float:
    """Compute European Black-Scholes-Merton option price with continuous dividend yield q."""
    if S <= 0.0 or K <= 0.0:
        return 0.0
    if T <= 1e-8:
        return max(0.0, S - K) if option_type == "call" else max(0.0, K - S)

    sig = max(sigma, 1e-6)
    sqrt_t = math.sqrt(T)
    d1 = (math.log(S / K) + (r - q + 0.5 * sig * sig) * T) / (sig * sqrt_t)
    d2 = d1 - sig * sqrt_t

    disc_q = math.exp(-q * T)
    disc_r = math.exp(-r * T)
    if option_type == "call":
        return S * disc_q * norm_cdf(d1) - K * disc_r * norm_cdf(d2)
    return K * disc_r * norm_cdf(-d2) - S * disc_q * norm_cdf(-d1)


def bsm_greeks(
    S: float,
    K: float,
    T: float,
    r: float,
    sigma: float,
    option_type: OptionType,
    q: float = 0.0,
) -> GreeksResult:
    """Compute exact first- and second-order analytical BSM Greeks."""
    if S <= 0.0 or K <= 0.0:
        return GreeksResult(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)

    if T <= 1e-8:
        if option_type == "call":
            price = max(0.0, S - K)
            delta = 1.0 if S > K else (0.5 if S == K else 0.0)
        else:
            price = max(0.0, K - S)
            delta = -1.0 if S < K else (-0.5 if S == K else 0.0)
        return GreeksResult(price, delta, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)

    sig = max(sigma, 1e-6)
    sqrt_t = math.sqrt(T)
    denom = sig * sqrt_t
    d1 = (math.log(S / K) + (r - q + 0.5 * sig * sig) * T) / denom
    d2 = d1 - denom

    disc_q = math.exp(-q * T)
    disc_r = math.exp(-r * T)
    pdf_d1 = norm_pdf(d1)
    cdf_d1 = norm_cdf(d1)
    cdf_d2 = norm_cdf(d2)

    if option_type == "call":
        price = S * disc_q * cdf_d1 - K * disc_r * cdf_d2
        delta = disc_q * cdf_d1
        theta_annual = (
            -(S * disc_q * pdf_d1 * sig) / (2.0 * sqrt_t)
            - r * K * disc_r * cdf_d2
            + q * S * disc_q * cdf_d1
        )
        rho_raw = K * T * disc_r * cdf_d2
        charm_annual = q * disc_q * cdf_d1 - disc_q * pdf_d1 * (
            (2.0 * (r - q) * T - d2 * denom) / (2.0 * T * denom)
        )
    else:
        cdf_neg_d1 = norm_cdf(-d1)
        cdf_neg_d2 = norm_cdf(-d2)
        price = K * disc_r * cdf_neg_d2 - S * disc_q * cdf_neg_d1
        delta = disc_q * (cdf_d1 - 1.0)
        theta_annual = (
            -(S * disc_q * pdf_d1 * sig) / (2.0 * sqrt_t)
            + r * K * disc_r * cdf_neg_d2
            - q * S * disc_q * cdf_neg_d1
        )
        rho_raw = -K * T * disc_r * cdf_neg_d2
        charm_annual = -q * disc_q * cdf_neg_d1 - disc_q * pdf_d1 * (
            (2.0 * (r - q) * T - d2 * denom) / (2.0 * T * denom)
        )

    gamma = (disc_q * pdf_d1) / (S * denom)
    vega_raw = S * disc_q * pdf_d1 * sqrt_t
    vanna_raw = -disc_q * pdf_d1 * (d2 / sig)

    return GreeksResult(
        price=price,
        delta=delta,
        gamma=gamma,
        vega=vega_raw * 0.01,
        theta=theta_annual / 365.0,
        rho=rho_raw * 0.01,
        vanna=vanna_raw * 0.01,
        charm=charm_annual / 365.0,
    )


def implied_volatility(
    market_price: float,
    S: float,
    K: float,
    T: float,
    r: float,
    option_type: OptionType,
    q: float = 0.0,
    initial_guess: float = 0.5,
) -> Optional[float]:
    """Solve implied volatility via Newton-Raphson with Brent's method fallback."""
    if S <= 0.0 or K <= 0.0 or T <= 1e-8 or market_price <= 0.0:
        return None

    disc_q = math.exp(-q * T)
    disc_r = math.exp(-r * T)
    if option_type == "call":
        intrinsic = max(0.0, S * disc_q - K * disc_r)
        upper = S * disc_q
    else:
        intrinsic = max(0.0, K * disc_r - S * disc_q)
        upper = K * disc_r

    if market_price <= intrinsic + 1e-6 or market_price >= upper - 1e-6:
        return None

    sigma = min(max(initial_guess, 0.05), 3.0)
    sqrt_t = math.sqrt(T)
    for _ in range(25):
        g = bsm_greeks(S, K, T, r, sigma, option_type, q=q)
        diff = g.price - market_price
        if abs(diff) < 1e-6:
            return float(sigma)
        vega_raw = g.vega * 100.0
        if vega_raw < 1e-8:
            break
        step = diff / vega_raw
        sigma = sigma - step
        if sigma <= 1e-4 or sigma >= 5.0:
            break

    # Robust Brent fallback inside [1e-4, 5.0]
    try:
        low_diff = bsm_price(S, K, T, r, 1e-4, option_type, q=q) - market_price
        high_diff = bsm_price(S, K, T, r, 5.0, option_type, q=q) - market_price
        if low_diff * high_diff > 0:
            return None
        root = brentq(
            lambda vol: bsm_price(S, K, T, r, vol, option_type, q=q) - market_price,
            1e-4,
            5.0,
            xtol=1e-6,
            maxiter=100,
        )
        return float(root)
    except Exception:
        return None
