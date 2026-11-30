"""Generic manifest-driven Sum-of-the-Parts (SOTP) valuation & sensitivity engine."""

from __future__ import annotations

from typing import Optional

from .models import (
    EvaluatedSectorKpi,
    FundamentalsPayload,
    MarketPayload,
    SankeyLink,
    SankeyNode,
    SensitivityGrid,
    SotpComponentItem,
    SotpDebtLine,
    SotpPayload,
    TickerManifest,
)


def _pick_latest_fact(fundamentals: FundamentalsPayload, tags: list[str]) -> tuple[float, Optional[str], Optional[str]]:
    """Return (value, tag_name, accession) for the first present tag in latest_facts."""
    for tag in tags:
        if tag in fundamentals.latest_facts:
            pt = fundamentals.latest_facts[tag]
            return float(pt.value), tag, pt.accession
    return 0.0, None, None


def _compute_ttm_operating_income(fundamentals: FundamentalsPayload) -> float:
    q_rows = [r for r in fundamentals.quarterly_statements if r.operating_income is not None]
    if len(q_rows) >= 4:
        return float(sum(r.operating_income or 0.0 for r in q_rows[:4]))
    a_rows = [r for r in fundamentals.annual_statements if r.operating_income is not None]
    if a_rows:
        return float(a_rows[0].operating_income or 0.0)
    return 0.0


def _compute_ttm_revenue_and_gp(fundamentals: FundamentalsPayload) -> tuple[float, float]:
    q_rev = [r for r in fundamentals.quarterly_statements if r.revenue is not None]
    if len(q_rev) >= 4:
        rev = sum(r.revenue or 0.0 for r in q_rev[:4])
        gp = sum(r.gross_profit or 0.0 for r in q_rev[:4])
        return float(rev), float(gp)
    a_rev = [r for r in fundamentals.annual_statements if r.revenue is not None]
    if a_rev:
        return float(a_rev[0].revenue or 0.0), float(a_rev[0].gross_profit or 0.0)
    return 0.0, 0.0


def compute_sotp(
    manifest: TickerManifest,
    fundamentals: FundamentalsPayload,
    market: MarketPayload,
) -> SotpPayload:
    """Compute live MTM, carrying, Pro-Forma, Reported, and If-Converted SOTP valuation floors."""
    spot = float(market.quote.price)

    dei_shares = float(fundamentals.dei_shares.value) if fundamentals.dei_shares else None
    basic_pt = fundamentals.latest_facts.get(manifest.sotp.share_count.basic_tag)
    diluted_pt = fundamentals.latest_facts.get(manifest.sotp.share_count.diluted_tag)
    basic_shares = float(basic_pt.value) if basic_pt else None
    diluted_shares = float(diluted_pt.value) if diluted_pt else None

    if dei_shares and dei_shares > 0:
        shares_count = dei_shares
        shares_basis = "DEI Filing Cover Shares"
    elif basic_shares and basic_shares > 0:
        shares_count = basic_shares
        shares_basis = "Basic Shares Outstanding"
    elif diluted_shares and diluted_shares > 0:
        shares_count = diluted_shares
        shares_basis = "Diluted Shares"
    else:
        raise ValueError(f"No valid share count found in SEC XBRL for {manifest.ticker}")

    components: list[SotpComponentItem] = []

    # 1. Cash & Equivalents (strictly non-restricted cash tag unless only restricted exists)
    cash_val, cash_tag, cash_acc = _pick_latest_fact(fundamentals, manifest.sotp.cash_tags)
    components.append(
        SotpComponentItem(
            id="cash",
            label="Cash & Cash Equivalents",
            category="cash",
            mtm_value_usd=round(cash_val, 2),
            carrying_value_usd=round(cash_val, 2),
            mtm_per_share=round(cash_val / shares_count, 4),
            carrying_per_share=round(cash_val / shares_count, 4),
            xbrl_tag=cash_tag,
            filing_accession=cash_acc,
            notes="Unrestricted cash & cash equivalents from latest 10-Q/10-K balance sheet.",
        )
    )

    # 2. Marketable Securities (sum distinct Current + Noncurrent if both present)
    mkt_tags = manifest.sotp.marketable_securities_tags
    if "MarketableSecuritiesCurrent" in fundamentals.latest_facts and "MarketableSecuritiesNoncurrent" in fundamentals.latest_facts:
        c_pt = fundamentals.latest_facts["MarketableSecuritiesCurrent"]
        nc_pt = fundamentals.latest_facts["MarketableSecuritiesNoncurrent"]
        mkt_sec_val = float(c_pt.value) + float(nc_pt.value)
        mkt_tag = "MarketableSecuritiesCurrent + MarketableSecuritiesNoncurrent"
        mkt_acc = c_pt.accession
    else:
        mkt_sec_val, mkt_tag, mkt_acc = _pick_latest_fact(fundamentals, mkt_tags)

    if mkt_sec_val > 0 or mkt_tag is not None:
        components.append(
            SotpComponentItem(
                id="marketable_securities",
                label="Marketable Securities",
                category="marketable_securities",
                mtm_value_usd=round(mkt_sec_val, 2),
                carrying_value_usd=round(mkt_sec_val, 2),
                mtm_per_share=round(mkt_sec_val / shares_count, 4),
                carrying_per_share=round(mkt_sec_val / shares_count, 4),
                xbrl_tag=mkt_tag,
                filing_accession=mkt_acc,
                notes="Current & non-current marketable securities per SEC XBRL.",
            )
        )

    # 3. Manifest-defined Live Assets (Equity stakes / Crypto treasury)
    for asset_cfg in manifest.sotp.live_assets:
        units = float(asset_cfg.units_fallback)
        units_tag = asset_cfg.xbrl_units_tag
        if units_tag and units_tag in fundamentals.latest_facts:
            units = float(fundamentals.latest_facts[units_tag].value)

        carrying = float(asset_cfg.carrying_fallback_usd or 0.0)
        carrying_acc = asset_cfg.filing_accession
        if asset_cfg.xbrl_carrying_tag and asset_cfg.xbrl_carrying_tag in fundamentals.latest_facts:
            pt = fundamentals.latest_facts[asset_cfg.xbrl_carrying_tag]
            carrying = float(pt.value)
            carrying_acc = pt.accession

        live_q = market.live_assets.get(asset_cfg.id)
        if live_q and live_q.price > 0:
            live_price: Optional[float] = float(live_q.price)
            mtm_val = units * live_price
        else:
            live_price = None
            mtm_val = carrying

        cat = "equity_stake" if asset_cfg.asset_type == "equity" else "crypto"
        unit_label = "shares" if asset_cfg.asset_type == "equity" else asset_cfg.quote_symbol.split("-")[0]
        components.append(
            SotpComponentItem(
                id=asset_cfg.id,
                label=asset_cfg.label,
                category=cat,  # type: ignore[arg-type]
                units=units,
                unit_label=unit_label,
                live_price=round(live_price, 4) if live_price is not None else None,
                mtm_value_usd=round(mtm_val, 2),
                carrying_value_usd=round(carrying, 2),
                mtm_per_share=round(mtm_val / shares_count, 4),
                carrying_per_share=round(carrying / shares_count, 4),
                xbrl_tag=asset_cfg.xbrl_units_tag or asset_cfg.xbrl_carrying_tag,
                filing_accession=carrying_acc,
                quote_symbol=asset_cfg.quote_symbol,
                notes=asset_cfg.notes,
            )
        )

    # 4. Operating Company (OpCo EV)
    ttm_rev, ttm_gp = _compute_ttm_revenue_and_gp(fundamentals)
    ebit_ttm = _compute_ttm_operating_income(fundamentals)
    opco_metric_name = manifest.sotp.opco.metric
    if opco_metric_name == "revenue_ttm":
        opco_ttm = ttm_rev
        opco_unit_lbl = f"TTM Rev @ {manifest.sotp.opco.default_multiple:.1f}x"
        opco_xbrl_tag = "Revenues"
        opco_note = (
            f"TTM Revenue (${opco_ttm / 1e6:,.1f}M) × {manifest.sotp.opco.default_multiple:.1f}x default multiple "
            "(excludes non-operating/ASU 2023-08 asset fair-value swings)."
        )
    else:
        opco_ttm = ebit_ttm
        opco_unit_lbl = f"TTM EBIT @ {manifest.sotp.opco.default_multiple:.1f}x"
        opco_xbrl_tag = "OperatingIncomeLoss"
        opco_note = f"TTM Operating Income (${opco_ttm / 1e6:,.1f}M) × {manifest.sotp.opco.default_multiple:.1f}x default multiple."

    opco_ev = max(0.0, opco_ttm) * manifest.sotp.opco.default_multiple
    components.append(
        SotpComponentItem(
            id="opco",
            label=manifest.sotp.opco.label,
            category="opco",
            units=round(opco_ttm, 2),
            unit_label=opco_unit_lbl,
            live_price=manifest.sotp.opco.default_multiple,
            mtm_value_usd=round(opco_ev, 2),
            carrying_value_usd=round(opco_ev, 2),
            mtm_per_share=round(opco_ev / shares_count, 4),
            carrying_per_share=round(opco_ev / shares_count, 4),
            xbrl_tag=opco_xbrl_tag,
            notes=opco_note,
        )
    )

    # 5. Debt items (tranche par & carrying values)
    debt_lines: list[SotpDebtLine] = []
    for d_cfg in manifest.sotp.debt_items:
        d_tag = None
        d_acc = d_cfg.filing_accession
        if d_cfg.carrying_value_fallback_usd is not None:
            carrying_val = float(d_cfg.carrying_value_fallback_usd)
            d_tag = d_cfg.xbrl_tags[0] if d_cfg.xbrl_tags else None
        else:
            carrying_val, d_tag, fact_acc = _pick_latest_fact(fundamentals, d_cfg.xbrl_tags)
            d_acc = d_acc or fact_acc

        par_val = float(d_cfg.par_value_usd) if d_cfg.par_value_usd is not None else carrying_val
        adjusted_par = max(0.0, par_val + d_cfg.post_filing_adjustment_usd)
        carry_adj = (
            d_cfg.post_filing_carrying_adjustment_usd
            if d_cfg.post_filing_carrying_adjustment_usd is not None
            else d_cfg.post_filing_adjustment_usd
        )
        adjusted_carry = max(0.0, carrying_val + carry_adj)
        pot_shares = (
            (adjusted_par / 1000.0) * d_cfg.conversion_rate
            if (d_cfg.conversion_rate and d_cfg.conversion_rate > 0 and adjusted_par > 0)
            else 0.0
        )

        debt_lines.append(
            SotpDebtLine(
                id=d_cfg.id,
                label=d_cfg.label,
                par_value_usd=round(par_val, 2),
                adjusted_par_value_usd=round(adjusted_par, 2),
                carrying_value_usd=round(carrying_val, 2),
                post_filing_adjustment_usd=round(d_cfg.post_filing_adjustment_usd, 2),
                adjusted_value_usd=round(adjusted_carry, 2),
                coupon_pct=d_cfg.coupon_pct,
                maturity_date=d_cfg.maturity_date,
                put_date=d_cfg.put_date,
                call_date=d_cfg.call_date,
                conversion_rate=d_cfg.conversion_rate,
                conversion_price=d_cfg.conversion_price,
                conversion_status="OTM_DEBT" if pot_shares > 0 else "NON_CONVERTIBLE",
                if_converted_shares=round(pot_shares, 2),
                cusip_or_ref=d_cfg.cusip_or_ref,
                edgar_url=d_cfg.edgar_url,
                post_filing_note=d_cfg.post_filing_note,
                xbrl_tag=d_tag,
                filing_accession=d_acc,
            )
        )

    gross_mtm = sum(c.mtm_value_usd for c in components)
    gross_carrying = sum(c.carrying_value_usd for c in components)
    total_debt_par = sum(d.par_value_usd for d in debt_lines)
    total_debt_adjusted_par = sum(d.adjusted_par_value_usd for d in debt_lines)
    total_debt_carrying = sum(d.carrying_value_usd for d in debt_lines)
    total_debt_adjusted_carry = sum(d.adjusted_value_usd for d in debt_lines)

    cash_adj = float(manifest.sotp.post_filing_cash_adjustment_usd or 0.0)
    pro_forma_gross_mtm = max(0.0, gross_mtm + cash_adj)
    pro_forma_gross_carry = max(0.0, gross_carrying + cash_adj)

    # Coherent Capital Structure Modes:
    # 1. Pro-Forma Post-Exchange (DEI shares + cash_adj - adjusted debt)
    pf_net_par = pro_forma_gross_mtm - total_debt_adjusted_par
    pf_net_carry = pro_forma_gross_mtm - total_debt_adjusted_carry
    sotp_floor_pro_forma_par = pf_net_par / shares_count
    sotp_floor_pro_forma_carrying = pf_net_carry / shares_count

    # 2. Reported Balance Sheet Date (Basic shares if available + unadjusted cash - unadjusted par debt)
    rep_shares = basic_shares if (basic_shares and basic_shares > 0) else shares_count
    sotp_floor_reported_par = (gross_mtm - total_debt_par) / rep_shares
    sotp_floor_carrying = (pro_forma_gross_carry - total_debt_adjusted_carry) / shares_count

    # 3. Anti-Dilutive If-Converted Diluted: test each convertible tranche in ascending conversion_price order.
    # Only convert when reference equity value/sh >= max(conversion_price, debt_val / extra_shares);
    # OTM tranches stay as debt so out-of-the-money debt never artificially inflates per-share value.
    cur_net_equity = pf_net_par
    cur_shares = shares_count
    cur_val = cur_net_equity / cur_shares
    if_converted_debt_remaining = total_debt_adjusted_par

    conv_candidates = sorted(
        [d for d in debt_lines if d.if_converted_shares > 0 and d.conversion_price and d.conversion_price > 0],
        key=lambda d: d.conversion_price or 0.0,
    )
    for d in conv_candidates:
        debt_val = d.adjusted_par_value_usd
        threshold = max(d.conversion_price or 0.0, debt_val / d.if_converted_shares)
        if cur_val >= threshold:
            d.conversion_status = "CONVERTED"
            cur_net_equity += debt_val
            if_converted_debt_remaining -= debt_val
            cur_shares += d.if_converted_shares
            cur_val = cur_net_equity / cur_shares
        else:
            d.conversion_status = "OTM_DEBT"

    if_conv_shares = cur_shares
    if_converted_extra_shares = if_conv_shares - shares_count
    sotp_floor_if_converted = cur_val

    default_mode = manifest.sotp.default_capital_structure
    if default_mode == "pro_forma":
        net_equity_mtm = pf_net_par
        net_equity_carrying = pro_forma_gross_carry - total_debt_adjusted_carry
        sotp_floor_mtm = sotp_floor_pro_forma_par
    elif default_mode == "diluted":
        net_equity_mtm = cur_net_equity
        net_equity_carrying = pro_forma_gross_carry - if_converted_debt_remaining
        sotp_floor_mtm = sotp_floor_if_converted
    else:
        net_equity_mtm = gross_mtm - total_debt_carrying
        net_equity_carrying = gross_carrying - total_debt_carrying
        sotp_floor_mtm = (gross_mtm - total_debt_carrying) / shares_count
        sotp_floor_carrying = net_equity_carrying / shares_count

    margin_of_safety_pct = ((sotp_floor_mtm - spot) / spot * 100.0) if spot > 0 else 0.0

    # Sankey flow (in $ Millions matching the active default capital structure)
    sankey_nodes: list[SankeyNode] = []
    sankey_links: list[SankeyLink] = []
    seen_nodes: set[str] = set()

    def add_node(name: str) -> None:
        if name not in seen_nodes:
            seen_nodes.add(name)
            sankey_nodes.append(SankeyNode(name=name))

    add_node("Gross SOTP Enterprise Value")
    for comp in components:
        val_usd = comp.mtm_value_usd
        if comp.id == "cash" and default_mode in ("pro_forma", "diluted"):
            val_usd = max(0.0, val_usd + cash_adj)
        val_m = round(val_usd / 1e6, 1)
        if val_m > 0:
            add_node(comp.label)
            sankey_links.append(SankeyLink(source=comp.label, target="Gross SOTP Enterprise Value", value=val_m))

    active_debt = total_debt_adjusted_par if default_mode == "pro_forma" else (
        if_converted_debt_remaining if default_mode == "diluted" else total_debt_carrying
    )
    if active_debt > 0:
        add_node("Total Debt Deduction")
        sankey_links.append(
            SankeyLink(
                source="Gross SOTP Enterprise Value",
                target="Total Debt Deduction",
                value=round(active_debt / 1e6, 1),
            )
        )

    if net_equity_mtm > 0:
        add_node("Implied SOTP Equity Floor")
        sankey_links.append(
            SankeyLink(
                source="Gross SOTP Enterprise Value",
                target="Implied SOTP Equity Floor",
                value=round(net_equity_mtm / 1e6, 1),
            )
        )

    # Sensitivity grid (5x5)
    live_comps = [c for c in components if c.category in ("equity_stake", "crypto") and c.live_price]
    base_non_asset_net = (
        (pro_forma_gross_mtm if default_mode in ("pro_forma", "diluted") else gross_mtm)
        - active_debt
    )
    if len(live_comps) >= 2:
        row_comp, col_comp = live_comps[0], live_comps[1]
        base_r = row_comp.live_price or 1.0
        base_c = col_comp.live_price or 1.0
        row_vals = [round(base_r * mult, 2) for mult in (0.75, 0.875, 1.0, 1.125, 1.25)]
        col_vals = [round(base_c * mult, 2) for mult in (0.75, 0.875, 1.0, 1.125, 1.25)]
        other_net = base_non_asset_net - row_comp.mtm_value_usd - col_comp.mtm_value_usd
        matrix = [
            [
                round((other_net + (row_comp.units or 0.0) * rv + (col_comp.units or 0.0) * cv) / shares_count, 2)
                for cv in col_vals
            ]
            for rv in row_vals
        ]
        sensitivity_grid = SensitivityGrid(
            row_label=f"{row_comp.quote_symbol or row_comp.label} Price ($)",
            col_label=f"{col_comp.quote_symbol or col_comp.label} Price ($)",
            row_values=row_vals,
            col_values=col_vals,
            matrix=matrix,
        )
    elif len(live_comps) == 1:
        live_comp = live_comps[0]
        base_r = live_comp.live_price or 1.0
        row_vals = [round(base_r * mult, 2) for mult in (0.75, 0.875, 1.0, 1.125, 1.25)]
        col_vals = [-10.0, -5.0, 0.0, 5.0, 10.0]
        other_net = base_non_asset_net - live_comp.mtm_value_usd
        matrix = [
            [
                round(
                    (other_net + (live_comp.units or 0.0) * rv)
                    / max(1.0, shares_count * (1.0 + cv / 100.0)),
                    2,
                )
                for cv in col_vals
            ]
            for rv in row_vals
        ]
        sensitivity_grid = SensitivityGrid(
            row_label=f"{live_comp.quote_symbol or live_comp.label} Price ($)",
            col_label="Share Dilution / Issuance (%)",
            row_values=row_vals,
            col_values=col_vals,
            matrix=matrix,
        )
    else:
        mult_base = manifest.sotp.opco.default_multiple
        step = max(2.0, round(mult_base * 0.2, 1))
        row_vals = [round(max(0.0, mult_base + (i - 2) * step), 1) for i in range(5)]
        col_vals = [-20.0, -10.0, 0.0, 10.0, 20.0]
        non_opco_net = base_non_asset_net - opco_ev
        matrix = [
            [
                round((non_opco_net * (1.0 + cv / 100.0) + max(0.0, opco_ttm) * rv) / shares_count, 2)
                for cv in col_vals
            ]
            for rv in row_vals
        ]
        sensitivity_grid = SensitivityGrid(
            row_label="OpCo EBIT Multiple (x)",
            col_label="Net Cash/Debt Stress (%)",
            row_values=row_vals,
            col_values=col_vals,
            matrix=matrix,
        )

    mcap = spot * shares_count
    potential_conv_shares = sum(d.if_converted_shares for d in debt_lines)
    kpi_values: dict[str, Optional[float]] = {
        "gross_margin_pct": round(ttm_gp / ttm_rev * 100.0, 2) if ttm_rev > 0 else None,
        "operating_margin_pct": round(ebit_ttm / ttm_rev * 100.0, 2) if ttm_rev > 0 else None,
        "gross_assets_pct_mcap": (
            round(
                ((pro_forma_gross_mtm if default_mode in ("pro_forma", "diluted") else gross_mtm) - opco_ev)
                / mcap
                * 100.0,
                2,
            )
            if mcap > 0
            else None
        ),
        "sotp_to_spot_pct": round(sotp_floor_mtm / spot * 100.0, 2) if spot > 0 else None,
        "dilution_overhang_pct": (
            round(potential_conv_shares / shares_count * 100.0, 2)
            if potential_conv_shares > 0
            else (
                round((diluted_shares - shares_count) / shares_count * 100.0, 2)
                if diluted_shares and shares_count > 0
                else None
            )
        ),
    }

    evaluated_kpis = [
        EvaluatedSectorKpi(
            id=k.id,
            label=k.label,
            value=kpi_values.get(k.formula_key),
            benchmark_range=k.benchmark_range,
            naics_reference=k.naics_reference,
            format=k.format,
            higher_is_better=k.higher_is_better,
        )
        for k in manifest.sector_kpis
    ]

    return SotpPayload(
        ticker=manifest.ticker.upper(),
        spot_price=round(spot, 2),
        shares_basis=shares_basis,
        shares_count=shares_count,
        dei_shares=dei_shares,
        basic_shares=basic_shares,
        diluted_shares=diluted_shares,
        if_converted_shares=round(if_conv_shares, 2) if potential_conv_shares > 0 else diluted_shares,
        default_capital_structure=default_mode,
        post_filing_cash_adjustment_usd=round(cash_adj, 2),
        post_filing_cash_note=manifest.sotp.post_filing_cash_note,
        opco_metric_name=manifest.sotp.opco.metric,
        opco_metric_ttm_usd=round(opco_ttm, 2),
        opco_default_multiple=manifest.sotp.opco.default_multiple,
        opco_min_multiple=manifest.sotp.opco.min_multiple,
        opco_max_multiple=manifest.sotp.opco.max_multiple,
        gross_assets_mtm_usd=round(pro_forma_gross_mtm if default_mode in ("pro_forma", "diluted") else gross_mtm, 2),
        gross_assets_carrying_usd=round(pro_forma_gross_carry if default_mode in ("pro_forma", "diluted") else gross_carrying, 2),
        total_debt_par_usd=round(total_debt_par, 2),
        total_debt_adjusted_par_usd=round(total_debt_adjusted_par, 2),
        total_debt_carrying_usd=round(total_debt_carrying, 2),
        total_debt_adjusted_usd=round(total_debt_adjusted_carry, 2),
        net_equity_mtm_usd=round(net_equity_mtm, 2),
        net_equity_carrying_usd=round(net_equity_carrying, 2),
        sotp_floor_mtm=round(sotp_floor_mtm, 2),
        sotp_floor_carrying=round(sotp_floor_carrying, 2),
        sotp_floor_post_exchange=round(sotp_floor_pro_forma_par, 2),
        sotp_floor_pro_forma_par=round(sotp_floor_pro_forma_par, 2),
        sotp_floor_pro_forma_carrying=round(sotp_floor_pro_forma_carrying, 2),
        sotp_floor_reported_par=round(sotp_floor_reported_par, 2),
        sotp_floor_if_converted=round(sotp_floor_if_converted, 2),
        margin_of_safety_pct=round(margin_of_safety_pct, 2),
        components=components,
        debt_items=debt_lines,
        sankey_nodes=sankey_nodes,
        sankey_links=sankey_links,
        sensitivity_grid=sensitivity_grid,
        sector_kpis=evaluated_kpis,
        revenue_segments=manifest.revenue_segments,
        thesis=manifest.thesis,
        naics_benchmarks=manifest.naics_benchmarks,
    )
