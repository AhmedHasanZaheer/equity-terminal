"""Options dealer positioning (GEX, Vanna, Charm, Zero-Gamma Flip, Max Pain, 3D Surface)."""

from __future__ import annotations

import math
from collections import defaultdict
from datetime import date, datetime
from typing import Iterable, Optional

import numpy as np
from scipy.interpolate import griddata

from ..models import (
    BucketPositioning,
    OptionContractRecord,
    OptionsPayload,
    OptionsSummary,
    SkewPoint,
    StrikeExposure,
    Surface3DData,
    TermStructurePoint,
)
from .bsm import OptionType, bsm_greeks, implied_volatility


def _compute_dte(expiration: str, ref_date: Optional[date] = None) -> int:
    today = ref_date or datetime.now().date()
    exp_d = datetime.strptime(expiration, "%Y-%m-%d").date()
    return max(0, (exp_d - today).days)


def _is_monthly_expiration(expiration: str) -> bool:
    """Third Friday of the month (day between 15 and 21 inclusive, weekday == 4)."""
    d = datetime.strptime(expiration, "%Y-%m-%d").date()
    return d.weekday() == 4 and 15 <= d.day <= 21


def _safe_float(val: object, default: float = 0.0) -> float:
    try:
        f = float(val)  # type: ignore[arg-type]
        return default if (math.isnan(f) or math.isinf(f)) else f
    except Exception:
        return default


def _safe_int(val: object, default: int = 0) -> int:
    try:
        f = float(val)  # type: ignore[arg-type]
        if math.isnan(f) or math.isinf(f):
            return default
        return int(round(f))
    except Exception:
        return default


def _estimate_zero_gamma_flip(
    contracts: list[OptionContractRecord],
    spot: float,
    r: float,
    q: float,
) -> Optional[float]:
    """Evaluate aggregate dealer Net GEX across spot grid [0.65*S, 1.45*S] and find flip nearest spot."""
    active = [c for c in contracts if c.open_interest > 0 and c.dte_years > 1e-6 and c.iv > 0.01]
    if not active or spot <= 0:
        return None

    grid = np.linspace(spot * 0.65, spot * 1.45, 81)
    gex_curve: list[float] = []
    for s_test in grid:
        s_val = float(s_test)
        net = 0.0
        for c in active:
            g = bsm_greeks(s_val, c.strike, c.dte_years, r, c.iv, c.option_type, q=q)
            sign = 1.0 if c.option_type == "call" else -1.0
            net += sign * c.open_interest * g.gamma * 100.0 * (s_val ** 2) * 0.01
        gex_curve.append(net)

    crossings: list[float] = []
    for i in range(len(grid) - 1):
        y0, y1 = gex_curve[i], gex_curve[i + 1]
        if y0 == 0.0:
            crossings.append(float(grid[i]))
        elif y0 * y1 < 0.0:
            frac = abs(y0) / (abs(y0) + abs(y1))
            crossings.append(float(grid[i] + frac * (grid[i + 1] - grid[i])))

    if not crossings:
        return None
    crossings.sort(key=lambda x: abs(x - spot))
    return round(crossings[0], 2)


def _compute_max_pain(by_strike: list[StrikeExposure]) -> Optional[float]:
    if not by_strike:
        return None
    strikes = [s.strike for s in by_strike]
    best_strike = strikes[0]
    best_pain = float("inf")
    for k_test in strikes:
        pain = 0.0
        for row in by_strike:
            if row.call_oi > 0 and k_test > row.strike:
                pain += row.call_oi * (k_test - row.strike)
            if row.put_oi > 0 and k_test < row.strike:
                pain += row.put_oi * (row.strike - k_test)
        if pain < best_pain:
            best_pain = pain
            best_strike = k_test
    return round(best_strike, 2)


def _aggregate_bucket(
    bucket_id: str,
    label: str,
    contracts: list[OptionContractRecord],
    spot: float,
    r: float,
    q: float,
) -> BucketPositioning:
    strike_map: dict[float, dict[str, float]] = defaultdict(
        lambda: {
            "call_oi": 0,
            "put_oi": 0,
            "call_volume": 0,
            "put_volume": 0,
            "call_gex": 0.0,
            "put_gex": 0.0,
            "net_vanna": 0.0,
            "net_charm": 0.0,
        }
    )

    total_call_oi = 0
    total_put_oi = 0
    total_call_vol = 0
    total_put_vol = 0
    net_gex_total = 0.0
    net_vanna_total = 0.0
    net_charm_total = 0.0

    for c in contracts:
        row = strike_map[c.strike]
        if c.option_type == "call":
            row["call_oi"] += c.open_interest
            row["call_volume"] += c.volume
            row["call_gex"] += c.gex_usd
            total_call_oi += c.open_interest
            total_call_vol += c.volume
        else:
            row["put_oi"] += c.open_interest
            row["put_volume"] += c.volume
            row["put_gex"] += c.gex_usd
            total_put_oi += c.open_interest
            total_put_vol += c.volume
        row["net_vanna"] += c.vanna_exposure_usd
        row["net_charm"] += c.charm_exposure_usd
        net_gex_total += c.gex_usd
        net_vanna_total += c.vanna_exposure_usd
        net_charm_total += c.charm_exposure_usd

    by_strike: list[StrikeExposure] = []
    call_wall: Optional[float] = None
    call_wall_val = -1.0
    put_wall: Optional[float] = None
    put_wall_val = 1.0

    for strike in sorted(strike_map.keys()):
        d = strike_map[strike]
        c_gex = float(d["call_gex"])
        p_gex = float(d["put_gex"])
        if c_gex > call_wall_val and c_gex > 0:
            call_wall_val = c_gex
            call_wall = strike
        if p_gex < put_wall_val and p_gex < 0:
            put_wall_val = p_gex
            put_wall = strike

        by_strike.append(
            StrikeExposure(
                strike=round(strike, 2),
                call_oi=int(d["call_oi"]),
                put_oi=int(d["put_oi"]),
                call_volume=int(d["call_volume"]),
                put_volume=int(d["put_volume"]),
                call_gex_usd=round(c_gex, 2),
                put_gex_usd=round(p_gex, 2),
                net_gex_usd=round(c_gex + p_gex, 2),
                net_vanna_usd=round(float(d["net_vanna"]), 2),
                net_charm_usd=round(float(d["net_charm"]), 2),
            )
        )

    zero_gamma_flip = _estimate_zero_gamma_flip(contracts, spot, r, q)
    max_pain = _compute_max_pain(by_strike)

    return BucketPositioning(
        bucket=bucket_id,  # type: ignore[arg-type]
        label=label,
        contract_count=len(contracts),
        total_call_oi=total_call_oi,
        total_put_oi=total_put_oi,
        total_call_vol=total_call_vol,
        total_put_vol=total_put_vol,
        net_gex_usd=round(net_gex_total, 2),
        net_vanna_usd=round(net_vanna_total, 2),
        net_charm_usd=round(net_charm_total, 2),
        zero_gamma_flip=zero_gamma_flip,
        call_wall=call_wall,
        put_wall=put_wall,
        max_pain=max_pain,
        by_strike=by_strike,
    )


def _build_3d_surface(
    contracts: list[OptionContractRecord],
    spot: float,
) -> Surface3DData:
    """Build regular interpolated (moneyness x DTE) surface matrices for WebGL 3D & 2D contour."""
    moneyness_grid = [round(0.70 + i * 0.05, 2) for i in range(14)]  # 0.70 .. 1.35
    strike_grid = [round(spot * m, 2) for m in moneyness_grid]

    # Collect valid expirations sorted by DTE (dedup same DTE)
    exp_by_dte: dict[int, str] = {}
    for c in contracts:
        if 1 <= c.dte <= 850 and c.iv > 0.02:
            exp_by_dte.setdefault(c.dte, c.expiration)

    if not exp_by_dte:
        return Surface3DData(
            spot=round(spot, 2),
            moneyness_grid=moneyness_grid,
            strike_grid=strike_grid,
            dte_grid=[30],
            expirations=["N/A"],
            iv_matrix=[[0.0 for _ in moneyness_grid]],
            gex_matrix=[[0.0 for _ in moneyness_grid]],
            vanna_matrix=[[0.0 for _ in moneyness_grid]],
        )

    all_dtes = sorted(exp_by_dte.keys())
    if len(all_dtes) > 14:
        sample_idx = sorted({int(round(x)) for x in np.linspace(0, len(all_dtes) - 1, 14)})
        dte_grid = [all_dtes[i] for i in sample_idx]
    else:
        dte_grid = all_dtes
    expirations = [exp_by_dte[d] for d in dte_grid]

    # Aggregate raw points per (moneyness, dte)
    grouped: dict[tuple[float, int], dict[str, float]] = {}
    for c in contracts:
        if c.dte not in exp_by_dte or c.dte not in dte_grid:
            continue
        m = c.strike / spot if spot > 0 else 1.0
        if m < 0.60 or m > 1.45 or c.iv <= 0.02 or c.iv > 4.0:
            continue
        # Prefer OTM options for cleaner IV surface
        is_otm = (c.option_type == "call" and c.strike >= spot) or (c.option_type == "put" and c.strike <= spot)
        key = (round(m, 3), c.dte)
        entry = grouped.setdefault(key, {"iv_sum": 0.0, "iv_w": 0.0, "gex": 0.0, "vanna": 0.0})
        w = 2.0 if is_otm else 0.5
        if c.open_interest > 0:
            w *= math.log1p(c.open_interest)
        entry["iv_sum"] += c.iv * w
        entry["iv_w"] += w
        entry["gex"] += c.gex_usd
        entry["vanna"] += c.vanna_exposure_usd

    if len(grouped) < 4:
        iv_fallback = [[round(0.35 * 100.0, 2) for _ in moneyness_grid] for _ in dte_grid]
        zeros = [[0.0 for _ in moneyness_grid] for _ in dte_grid]
        return Surface3DData(
            spot=round(spot, 2),
            moneyness_grid=moneyness_grid,
            strike_grid=strike_grid,
            dte_grid=dte_grid,
            expirations=expirations,
            iv_matrix=iv_fallback,
            gex_matrix=zeros,
            vanna_matrix=zeros,
        )

    pts_m = np.array([k[0] for k in grouped.keys()], dtype=float)
    pts_d = np.array([k[1] for k in grouped.keys()], dtype=float)
    vals_iv = np.array([v["iv_sum"] / max(v["iv_w"], 1e-6) * 100.0 for v in grouped.values()], dtype=float)

    # Normalize coordinates for interpolation so DTE scale doesn't overwhelm moneyness
    d_min, d_max = float(min(dte_grid)), float(max(dte_grid))
    d_span = max(d_max - d_min, 1.0)
    pts_norm = np.column_stack([(pts_m - 0.70) / 0.65, (pts_d - d_min) / d_span])

    grid_m, grid_d = np.meshgrid(np.array(moneyness_grid), np.array(dte_grid, dtype=float))
    target_norm = np.column_stack([
        (grid_m.ravel() - 0.70) / 0.65,
        (grid_d.ravel() - d_min) / d_span,
    ])

    iv_lin = griddata(pts_norm, vals_iv, target_norm, method="linear")
    iv_near = griddata(pts_norm, vals_iv, target_norm, method="nearest")
    iv_filled = np.where(np.isnan(iv_lin), iv_near, iv_lin).reshape(len(dte_grid), len(moneyness_grid))

    # GEX and Vanna binned directly to nearest moneyness column per DTE so exposure peaks stay crisp
    gex_mat = np.zeros((len(dte_grid), len(moneyness_grid)), dtype=float)
    vanna_mat = np.zeros((len(dte_grid), len(moneyness_grid)), dtype=float)
    dte_idx_map = {d: idx for idx, d in enumerate(dte_grid)}
    m_arr = np.array(moneyness_grid)
    for c in contracts:
        if c.dte not in dte_idx_map:
            continue
        m = c.strike / spot if spot > 0 else 1.0
        if m < 0.65 or m > 1.40:
            continue
        col = int(np.argmin(np.abs(m_arr - m)))
        row = dte_idx_map[c.dte]
        gex_mat[row, col] += c.gex_usd / 1_000_000.0
        vanna_mat[row, col] += c.vanna_exposure_usd / 1_000_000.0

    return Surface3DData(
        spot=round(spot, 2),
        moneyness_grid=moneyness_grid,
        strike_grid=strike_grid,
        dte_grid=dte_grid,
        expirations=expirations,
        iv_matrix=[[round(float(np.clip(x, 2.0, 350.0)), 2) for x in r_row] for r_row in iv_filled],
        gex_matrix=[[round(float(x), 4) for x in r_row] for r_row in gex_mat],
        vanna_matrix=[[round(float(x), 4) for x in r_row] for r_row in vanna_mat],
    )


def compute_positioning(
    ticker: str,
    raw_contracts: Iterable[dict],
    spot: float,
    risk_free_rate: float = 0.04,
    dividend_yield: float = 0.0,
    ref_date: Optional[date] = None,
) -> OptionsPayload:
    """Enrich raw contracts with analytical Greeks/IV and compute full dealer positioning."""
    contracts: list[OptionContractRecord] = []
    expirations_set: set[str] = set()

    for raw in raw_contracts:
        exp = str(raw["expiration"])
        expirations_set.add(exp)
        dte = _compute_dte(exp, ref_date=ref_date)
        dte_years = max(dte, 1) / 365.0 if dte == 0 else dte / 365.0

        opt_type: OptionType = "call" if str(raw["option_type"]).lower().startswith("c") else "put"
        strike = _safe_float(raw.get("strike"))
        if strike <= 0.0:
            continue

        bid = max(0.0, _safe_float(raw.get("bid")))
        ask = max(0.0, _safe_float(raw.get("ask")))
        last_price = max(0.0, _safe_float(raw.get("last_price")))
        mid = round((bid + ask) / 2.0, 4) if (bid > 0.0 and ask > 0.0 and ask >= bid) else last_price
        mark = mid if mid > 0.0 else last_price
        volume = max(0, _safe_int(raw.get("volume")))
        oi = max(0, _safe_int(raw.get("open_interest")))

        upstream_iv = _safe_float(raw.get("iv"))
        iv_source = "yfinance"
        iv = upstream_iv
        if iv <= 0.005 or iv > 4.0:
            solved = implied_volatility(
                mark,
                spot,
                strike,
                dte_years,
                risk_free_rate,
                opt_type,
                q=dividend_yield,
            )
            if solved is not None:
                iv = solved
                iv_source = "bsm_solved"
            else:
                iv = max(0.05, min(upstream_iv, 3.0)) if upstream_iv > 0 else 0.35

        greeks = bsm_greeks(spot, strike, dte_years, risk_free_rate, iv, opt_type, q=dividend_yield)
        sign = 1.0 if opt_type == "call" else -1.0
        gex_usd = sign * oi * greeks.gamma * 100.0 * (spot ** 2) * 0.01
        vanna_exp = sign * oi * greeks.vanna * 100.0 * spot
        charm_exp = sign * oi * greeks.charm * 100.0 * spot

        contracts.append(
            OptionContractRecord(
                contract_symbol=str(raw.get("contract_symbol") or f"{ticker}_{exp}_{opt_type[0].upper()}_{strike}"),
                expiration=exp,
                dte=dte,
                dte_years=round(dte_years, 6),
                option_type=opt_type,
                strike=round(strike, 2),
                bid=round(bid, 4),
                ask=round(ask, 4),
                mid=round(mid, 4),
                last_price=round(last_price, 4),
                mark=round(mark, 4),
                volume=volume,
                open_interest=oi,
                iv=round(iv, 6),
                iv_source=iv_source,  # type: ignore[arg-type]
                delta=round(greeks.delta, 6),
                gamma=round(greeks.gamma, 6),
                theta=round(greeks.theta, 6),
                vega=round(greeks.vega, 6),
                rho=round(greeks.rho, 6),
                vanna=round(greeks.vanna, 6),
                charm=round(greeks.charm, 6),
                gex_usd=round(gex_usd, 2),
                vanna_exposure_usd=round(vanna_exp, 2),
                charm_exposure_usd=round(charm_exp, 2),
            )
        )

    expirations = sorted(expirations_set)

    # Bucketed positioning
    bucket_defs = [
        ("all", "All Expirations", contracts),
        ("dte_0_7", "0-7 DTE", [c for c in contracts if c.dte <= 7]),
        ("dte_0_30", "0-30 DTE", [c for c in contracts if c.dte <= 30]),
        ("monthly", "Monthly OpEx", [c for c in contracts if _is_monthly_expiration(c.expiration)]),
        ("leaps", "LEAPS (90+ DTE)", [c for c in contracts if c.dte >= 90]),
    ]
    buckets = {
        bid: _aggregate_bucket(bid, label, items, spot, risk_free_rate, dividend_yield)
        for bid, label, items in bucket_defs
    }
    all_bucket = buckets["all"]

    # Term structure & expected move
    term_structure: list[TermStructurePoint] = []
    by_exp: dict[str, list[OptionContractRecord]] = defaultdict(list)
    for c in contracts:
        by_exp[c.expiration].append(c)

    for exp in expirations:
        items = by_exp[exp]
        if not items:
            continue
        dte = items[0].dte
        strikes_in_exp = sorted({c.strike for c in items})
        atm_strike = min(strikes_in_exp, key=lambda k: abs(k - spot))
        atm_calls = [c for c in items if c.strike == atm_strike and c.option_type == "call"]
        atm_puts = [c for c in items if c.strike == atm_strike and c.option_type == "put"]
        ivs = [c.iv for c in (atm_calls + atm_puts) if 0.02 < c.iv < 3.5]
        atm_iv = float(np.mean(ivs)) if ivs else 0.35

        call_25d = min(
            [c for c in items if c.option_type == "call" and 0.15 <= c.delta <= 0.35],
            key=lambda c: abs(c.delta - 0.25),
            default=None,
        )
        put_25d = min(
            [c for c in items if c.option_type == "put" and -0.35 <= c.delta <= -0.15],
            key=lambda c: abs(c.delta + 0.25),
            default=None,
        )

        # Expected move: prefer ATM straddle mid * 0.85 fallback to 1-sigma BSM
        straddle_mid = 0.0
        if atm_calls and atm_puts and atm_calls[0].mark > 0 and atm_puts[0].mark > 0:
            straddle_mid = (atm_calls[0].mark + atm_puts[0].mark) * 0.85
        bsm_sigma_move = spot * atm_iv * math.sqrt(max(dte, 1) / 365.0)
        exp_move_usd = straddle_mid if straddle_mid > 0 else bsm_sigma_move
        exp_move_pct = (exp_move_usd / spot * 100.0) if spot > 0 else 0.0

        term_structure.append(
            TermStructurePoint(
                expiration=exp,
                dte=dte,
                atm_iv=round(atm_iv * 100.0, 2),
                call_25d_iv=round(call_25d.iv * 100.0, 2) if call_25d else None,
                put_25d_iv=round(put_25d.iv * 100.0, 2) if put_25d else None,
                expected_move_usd=round(exp_move_usd, 2),
                expected_move_pct=round(exp_move_pct, 2),
                total_oi=sum(c.open_interest for c in items),
            )
        )

    # Pick nearest liquid expiration (>= 1 DTE if available) for front skew & summary expected move
    front_term = next((t for t in term_structure if t.dte >= 1), term_structure[0] if term_structure else None)
    iv_skew: list[SkewPoint] = []
    if front_term:
        front_items = by_exp[front_term.expiration]
        skew_by_strike: dict[float, dict[str, float]] = defaultdict(dict)
        for c in front_items:
            if 0.55 * spot <= c.strike <= 1.55 * spot and 0.02 < c.iv < 3.5:
                skew_by_strike[c.strike][c.option_type] = c.iv * 100.0
        for k in sorted(skew_by_strike.keys()):
            d = skew_by_strike[k]
            c_iv = d.get("call")
            p_iv = d.get("put")
            vals = [v for v in (c_iv, p_iv) if v is not None]
            if vals:
                iv_skew.append(
                    SkewPoint(
                        strike=round(k, 2),
                        moneyness=round(k / spot, 4) if spot > 0 else 1.0,
                        call_iv=round(c_iv, 2) if c_iv is not None else None,
                        put_iv=round(p_iv, 2) if p_iv is not None else None,
                        avg_iv=round(sum(vals) / len(vals), 2),
                    )
                )

    surface_3d = _build_3d_surface(contracts, spot)

    pc_oi = round(all_bucket.total_put_oi / all_bucket.total_call_oi, 3) if all_bucket.total_call_oi > 0 else None
    pc_vol = round(all_bucket.total_put_vol / all_bucket.total_call_vol, 3) if all_bucket.total_call_vol > 0 else None

    summary = OptionsSummary(
        spot=round(spot, 2),
        risk_free_rate=round(risk_free_rate, 5),
        dividend_yield=round(dividend_yield, 5),
        front_expiry=front_term.expiration if front_term else None,
        front_dte=front_term.dte if front_term else None,
        front_atm_iv=front_term.atm_iv if front_term else None,
        expected_move_usd=front_term.expected_move_usd if front_term else None,
        expected_move_pct=front_term.expected_move_pct if front_term else None,
        net_gex_total_usd=all_bucket.net_gex_usd,
        net_vanna_total_usd=all_bucket.net_vanna_usd,
        net_charm_total_usd=all_bucket.net_charm_usd,
        zero_gamma_flip=all_bucket.zero_gamma_flip,
        call_wall=all_bucket.call_wall,
        put_wall=all_bucket.put_wall,
        max_pain=all_bucket.max_pain,
        total_call_oi=all_bucket.total_call_oi,
        total_put_oi=all_bucket.total_put_oi,
        total_call_vol=all_bucket.total_call_vol,
        total_put_vol=all_bucket.total_put_vol,
        put_call_oi_ratio=pc_oi,
        put_call_vol_ratio=pc_vol,
    )

    return OptionsPayload(
        ticker=ticker.upper(),
        expirations=expirations,
        summary=summary,
        buckets=buckets,
        iv_skew=iv_skew,
        term_structure=term_structure,
        surface_3d=surface_3d,
        contracts=contracts,
    )
