"""SEC EDGAR submissions, XBRL companyfacts & Form 4 insider XML parser."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from datetime import datetime
from typing import Any, Optional

from ..http_client import RateLimitedClient
from ..models import (
    FundamentalsPayload,
    FundamentalsSnapshot,
    InsiderTransaction,
    PeriodStatementRow,
    ProvenanceMeta,
    SecFilingRecord,
    TickerManifest,
    XbrlFactPoint,
)
from ..storage import utc_now_iso


RELEVANT_FORMS = {"10-K", "10-K/A", "10-Q", "10-Q/A", "8-K", "4", "SC 13D", "SC 13D/A", "SC 13G", "SC 13G/A", "DEF 14A"}

REVENUE_TAGS = [
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "Revenues",
    "SalesRevenueNet",
    "RevenueFromContractWithCustomerIncludingAssessedTax",
]
GROSS_PROFIT_TAGS = ["GrossProfit"]
OP_INC_TAGS = ["OperatingIncomeLoss"]
NET_INC_TAGS = ["NetIncomeLoss"]
SGA_TAGS = ["SellingGeneralAndAdministrativeExpense"]
CASH_TAGS = [
    "CashAndCashEquivalentsAtCarryingValue",
    "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
]
MKT_SEC_CURR_TAGS = ["MarketableSecuritiesCurrent"]
MKT_SEC_NONCURR_TAGS = ["MarketableSecuritiesNoncurrent"]
EQUITY_INV_TAGS = ["EquitySecuritiesFVNINoncurrent", "EquitySecuritiesFvNi"]
CRYPTO_UNITS_TAGS = ["CryptoAssetNumberOfUnits"]
CRYPTO_VALUE_TAGS = ["CryptoAssetFairValue", "CryptoAssetFairValueNoncurrent", "CryptoAssetFairValueRestricted"]
DEBT_TAGS_PRIORITY = [
    "LongTermNotesPayable",
    "ConvertibleDebt",
    "LongTermDebt",
    "LongTermDebtNoncurrent",
]
OCF_TAGS = ["NetCashProvidedByUsedInOperatingActivities"]
CAPEX_TAGS = ["PaymentsToAcquirePropertyPlantAndEquipment"]
ASSETS_TAGS = ["Assets"]
LIAB_TAGS = ["Liabilities"]
EQUITY_TAGS = ["StockholdersEquity"]
BASIC_SHARES_TAGS = ["CommonStockSharesOutstanding"]
DILUTED_SHARES_TAGS = ["WeightedAverageNumberOfDilutedSharesOutstanding"]


def _parse_date(s: str) -> datetime:
    return datetime.strptime(s[:10], "%Y-%m-%d")


def _extract_unit_entries(taxonomy: dict[str, Any], tag: str) -> list[tuple[str, dict[str, Any]]]:
    node = taxonomy.get(tag)
    if not isinstance(node, dict):
        return []
    units = node.get("units", {})
    out: list[tuple[str, dict[str, Any]]] = []
    for unit_name, rows in units.items():
        if isinstance(rows, list):
            for r in rows:
                out.append((unit_name, r))
    return out


def _pick_latest_fact(
    taxonomy: dict[str, Any],
    tags: list[str],
    allowed_forms: Optional[set[str]] = None,
) -> Optional[XbrlFactPoint]:
    """Select the fact with the most recent `end` date (then latest `filed`) across candidate tags."""
    best: Optional[XbrlFactPoint] = None
    best_key = ("", "", -1)
    for priority_idx, tag in enumerate(tags):
        for unit_name, row in _extract_unit_entries(taxonomy, tag):
            form = str(row.get("form") or "")
            if allowed_forms and form not in allowed_forms:
                continue
            val = row.get("val")
            end = str(row.get("end") or "")
            filed = str(row.get("filed") or "")
            accn = str(row.get("accn") or "")
            if val is None or not end:
                continue
            key = (end, filed, -priority_idx)
            if key > best_key:
                best_key = key
                best = XbrlFactPoint(
                    tag=tag,
                    value=float(val),
                    unit=unit_name,
                    end=end,
                    start=row.get("start"),
                    form=form,
                    filed=filed,
                    accession=accn,
                    frame=row.get("frame"),
                )
    return best


def _collect_duration_facts(
    taxonomy: dict[str, Any],
    tags: list[str],
    min_days: int,
    max_days: int,
    allowed_forms: set[str],
) -> dict[str, dict[str, Any]]:
    """Map period_end -> fact dict for duration facts matching [min_days, max_days]."""
    by_end: dict[str, tuple[tuple[str, int], dict[str, Any]]] = {}
    for priority_idx, tag in enumerate(tags):
        for _unit, row in _extract_unit_entries(taxonomy, tag):
            form = str(row.get("form") or "")
            if form not in allowed_forms:
                continue
            start = row.get("start")
            end = row.get("end")
            val = row.get("val")
            if not start or not end or val is None:
                continue
            try:
                days = (_parse_date(str(end)) - _parse_date(str(start))).days
            except Exception:
                continue
            if not (min_days <= days <= max_days):
                continue
            filed = str(row.get("filed") or "")
            key = (filed, -priority_idx)
            end_s = str(end)
            if end_s not in by_end or key > by_end[end_s][0]:
                by_end[end_s] = (
                    key,
                    {
                        "val": float(val),
                        "end": end_s,
                        "start": str(start),
                        "days": days,
                        "form": form,
                        "filed": filed,
                        "accn": str(row.get("accn") or ""),
                    },
                )
    return {k: v[1] for k, v in by_end.items()}


def _compute_ttm_cashflow(taxonomy: dict[str, Any], tags: list[str]) -> Optional[float]:
    """Compute TTM cumulative cash flow via FY_latest + YTD_curr - YTD_prior, else latest 10-K."""
    forms_10 = {"10-K", "10-Q", "10-K/A", "10-Q/A"}
    annual = _collect_duration_facts(taxonomy, tags, 330, 385, {"10-K", "10-K/A"})
    if not annual:
        return None
    latest_fy_end = max(annual.keys())
    fy_val = float(annual[latest_fy_end]["val"])

    # Look for a post-FY 10-Q YTD window (65..290 days)
    ytd_all = _collect_duration_facts(taxonomy, tags, 65, 290, forms_10)
    post_fy = [k for k in ytd_all.keys() if k > latest_fy_end]
    if not post_fy:
        return round(fy_val, 2)

    curr_end = max(post_fy)
    curr_row = ytd_all[curr_end]
    curr_days = int(curr_row["days"])
    curr_dt = _parse_date(curr_end)

    # Find matching prior-year YTD (~364 days earlier, within +/- 15 days)
    prior_match: Optional[dict[str, Any]] = None
    best_diff = 999
    for end_k, row in ytd_all.items():
        if end_k >= curr_end:
            continue
        day_delta = abs((curr_dt - _parse_date(end_k)).days - 365)
        len_delta = abs(int(row["days"]) - curr_days)
        if day_delta <= 20 and len_delta <= 15 and day_delta < best_diff:
            best_diff = day_delta
            prior_match = row

    if prior_match is not None:
        return round(fy_val + float(curr_row["val"]) - float(prior_match["val"]), 2)
    return round(fy_val, 2)


def _collect_instant_facts(
    taxonomy: dict[str, Any],
    tags: list[str],
    allowed_forms: set[str],
) -> dict[str, float]:
    """Map period_end -> latest value across candidate tags."""
    by_end: dict[str, tuple[tuple[str, int], float]] = {}
    for priority_idx, tag in enumerate(tags):
        for _unit, row in _extract_unit_entries(taxonomy, tag):
            form = str(row.get("form") or "")
            if form not in allowed_forms:
                continue
            end = row.get("end")
            val = row.get("val")
            if not end or val is None or row.get("start") is not None:
                continue
            filed = str(row.get("filed") or "")
            key = (filed, -priority_idx)
            end_s = str(end)
            if end_s not in by_end or key > by_end[end_s][0]:
                by_end[end_s] = (key, float(val))
    return {k: v[1] for k, v in by_end.items()}


def _nearest_instant(instant_map: dict[str, float], period_end: str, max_days_diff: int = 5) -> Optional[float]:
    if period_end in instant_map:
        return instant_map[period_end]
    target = _parse_date(period_end)
    best_val: Optional[float] = None
    best_diff = max_days_diff + 1
    for k, val in instant_map.items():
        try:
            diff = abs((_parse_date(k) - target).days)
        except Exception:
            continue
        if diff <= max_days_diff and diff < best_diff:
            best_diff = diff
            best_val = val
    return best_val


def _sum_debt_at_end(
    taxonomy: dict[str, Any],
    debt_items: list,
    period_end: str,
    allowed_forms: set[str],
) -> Optional[float]:
    if not debt_items:
        return None
    total = 0.0
    found_any = False
    seen_tags_tuple: set[tuple[str, ...]] = set()
    for d_cfg in debt_items:
        # Avoid double-counting when two tranches share the exact same balance-sheet XBRL tag list
        key = tuple(d_cfg.xbrl_tags)
        if key in seen_tags_tuple:
            continue
        seen_tags_tuple.add(key)
        m = _collect_instant_facts(taxonomy, d_cfg.xbrl_tags, allowed_forms)
        v = _nearest_instant(m, period_end)
        if v is not None:
            total += v
            found_any = True
    return total if found_any else None


def _xml_bool(val: Optional[str]) -> bool:
    return str(val or "").strip().lower() in ("1", "true", "yes")


def _xml_float(val: Optional[str]) -> Optional[float]:
    if val is None:
        return None
    s = val.strip()
    if not s:
        return None
    try:
        return float(s)
    except Exception:
        return None


def parse_form4_xml(
    xml_bytes: bytes,
    filing_date: str,
    accession: str,
    edgar_url: str,
) -> list[InsiderTransaction]:
    """Parse SEC Form 4 ownership XML into normalized InsiderTransaction rows."""
    root = ET.fromstring(xml_bytes)
    owner_name = (root.findtext(".//reportingOwner/reportingOwnerId/rptOwnerName") or "Unknown Insider").strip()
    is_dir = _xml_bool(root.findtext(".//reportingOwner/reportingOwnerRelationship/isDirector"))
    is_off = _xml_bool(root.findtext(".//reportingOwner/reportingOwnerRelationship/isOfficer"))
    is_10p = _xml_bool(root.findtext(".//reportingOwner/reportingOwnerRelationship/isTenPercentOwner"))
    officer_title = (root.findtext(".//reportingOwner/reportingOwnerRelationship/officerTitle") or "").strip()

    if not officer_title:
        roles = []
        if is_dir:
            roles.append("Director")
        if is_10p:
            roles.append("10% Owner")
        officer_title = ", ".join(roles) if roles else "Insider"

    out: list[InsiderTransaction] = []
    for tx in root.findall(".//nonDerivativeTable/nonDerivativeTransaction"):
        tx_date = (tx.findtext(".//transactionDate/value") or filing_date).strip()
        tx_code = (tx.findtext(".//transactionCoding/transactionCode") or "").strip().upper()
        ad = (tx.findtext(".//transactionAmounts/transactionAcquiredDisposedCode/value") or "A").strip().upper()
        shares = _xml_float(tx.findtext(".//transactionAmounts/transactionShares/value"))
        price = _xml_float(tx.findtext(".//transactionAmounts/transactionPricePerShare/value"))
        after_shares = _xml_float(tx.findtext(".//postTransactionAmounts/sharesOwnedFollowingTransaction/value"))

        if shares is None or shares <= 0 or not tx_code:
            continue

        notional = round(shares * price, 2) if price is not None else None
        out.append(
            InsiderTransaction(
                filing_date=filing_date,
                transaction_date=tx_date[:10],
                accession=accession,
                owner_name=owner_name,
                owner_title=officer_title,
                is_director=is_dir,
                is_officer=is_off,
                is_ten_percent=is_10p,
                transaction_code=tx_code,
                acquired_disposed="D" if ad == "D" else "A",
                shares=round(shares, 2),
                price_per_share=round(price, 4) if price is not None else None,
                notional_usd=notional,
                shares_owned_after=round(after_shares, 2) if after_shares is not None else None,
                edgar_url=edgar_url,
            )
        )
    return out


def fetch_sec_fundamentals(
    manifest: TickerManifest,
    client: RateLimitedClient,
    max_form4_xmls: int = 12,
) -> FundamentalsSnapshot:
    """Fetch SEC submissions, XBRL companyfacts, and recent Form 4 XML insider transactions."""
    cik10 = manifest.cik.zfill(10)
    cik_int = int(manifest.cik)
    sub_url = f"https://data.sec.gov/submissions/CIK{cik10}.json"
    facts_url = f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik10}.json"

    r_sub = client.get(sub_url)
    r_sub.raise_for_status()
    sub_json = r_sub.json()

    r_facts = client.get(facts_url)
    r_facts.raise_for_status()
    facts_json = r_facts.json()

    us_gaap: dict[str, Any] = facts_json.get("facts", {}).get("us-gaap", {})
    dei: dict[str, Any] = facts_json.get("facts", {}).get("dei", {})

    candidate_tags = set(
        manifest.sotp.cash_tags
        + manifest.sotp.marketable_securities_tags
        + [manifest.sotp.share_count.basic_tag, manifest.sotp.share_count.diluted_tag]
        + REVENUE_TAGS
        + GROSS_PROFIT_TAGS
        + OP_INC_TAGS
        + NET_INC_TAGS
        + EQUITY_INV_TAGS
        + CRYPTO_UNITS_TAGS
        + CRYPTO_VALUE_TAGS
        + DEBT_TAGS_PRIORITY
        + ASSETS_TAGS
        + LIAB_TAGS
        + EQUITY_TAGS
    )
    for asset_cfg in manifest.sotp.live_assets:
        if asset_cfg.xbrl_carrying_tag:
            candidate_tags.add(asset_cfg.xbrl_carrying_tag)
        if asset_cfg.xbrl_units_tag:
            candidate_tags.add(asset_cfg.xbrl_units_tag)
    for debt_cfg in manifest.sotp.debt_items:
        candidate_tags.update(debt_cfg.xbrl_tags)

    latest_facts: dict[str, XbrlFactPoint] = {}
    forms_10 = {"10-K", "10-Q", "10-K/A", "10-Q/A"}
    for tag in sorted(candidate_tags):
        pt = _pick_latest_fact(us_gaap, [tag], allowed_forms=forms_10)
        if pt is not None:
            latest_facts[tag] = pt

    dei_shares = _pick_latest_fact(dei, [manifest.sotp.share_count.dei_tag])

    # TTM Cash Flow (OCF - CapEx)
    ttm_ocf = _compute_ttm_cashflow(us_gaap, OCF_TAGS)
    ttm_capex = _compute_ttm_cashflow(us_gaap, CAPEX_TAGS)
    ttm_fcf = round(ttm_ocf - abs(ttm_capex), 2) if (ttm_ocf is not None and ttm_capex is not None) else None

    # Instant balance sheet maps
    cash_map = _collect_instant_facts(us_gaap, manifest.sotp.cash_tags, forms_10)
    mkt_curr_map = _collect_instant_facts(us_gaap, MKT_SEC_CURR_TAGS, forms_10)
    mkt_noncurr_map = _collect_instant_facts(us_gaap, MKT_SEC_NONCURR_TAGS, forms_10)
    eq_inv_map = _collect_instant_facts(us_gaap, EQUITY_INV_TAGS, forms_10)
    crypto_units_map = _collect_instant_facts(us_gaap, CRYPTO_UNITS_TAGS, forms_10)
    crypto_val_map = _collect_instant_facts(us_gaap, CRYPTO_VALUE_TAGS, forms_10)
    assets_map = _collect_instant_facts(us_gaap, ASSETS_TAGS, forms_10)
    liab_map = _collect_instant_facts(us_gaap, LIAB_TAGS, forms_10)
    equity_map = _collect_instant_facts(us_gaap, EQUITY_TAGS, forms_10)
    basic_sh_map = _collect_instant_facts(us_gaap, BASIC_SHARES_TAGS, forms_10)

    def build_balance_fields(end: str) -> dict[str, Optional[float]]:
        mkt_c = _nearest_instant(mkt_curr_map, end)
        mkt_nc = _nearest_instant(mkt_noncurr_map, end)
        mkt_total: Optional[float] = None
        if mkt_c is not None or mkt_nc is not None:
            mkt_total = (mkt_c or 0.0) + (mkt_nc or 0.0)
        return {
            "cash_and_equivalents": _nearest_instant(cash_map, end),
            "marketable_securities": mkt_total,
            "equity_investments": _nearest_instant(eq_inv_map, end),
            "crypto_units": _nearest_instant(crypto_units_map, end),
            "crypto_carrying_value": _nearest_instant(crypto_val_map, end),
            "total_debt": _sum_debt_at_end(us_gaap, manifest.sotp.debt_items, end, forms_10),
            "total_assets": _nearest_instant(assets_map, end),
            "total_liabilities": _nearest_instant(liab_map, end),
            "stockholders_equity": _nearest_instant(equity_map, end),
            "basic_shares": _nearest_instant(basic_sh_map, end),
        }

    forms_k = {"10-K", "10-K/A"}
    a_rev = _collect_duration_facts(us_gaap, REVENUE_TAGS, 330, 385, forms_k)
    a_gp = _collect_duration_facts(us_gaap, GROSS_PROFIT_TAGS, 330, 385, forms_k)
    a_op = _collect_duration_facts(us_gaap, OP_INC_TAGS, 330, 385, forms_k)
    a_ni = _collect_duration_facts(us_gaap, NET_INC_TAGS, 330, 385, forms_k)
    a_sga = _collect_duration_facts(us_gaap, SGA_TAGS, 330, 385, forms_k)
    a_dil = _collect_duration_facts(us_gaap, DILUTED_SHARES_TAGS, 330, 385, forms_k)

    annual_ends = sorted(set(a_rev.keys()) | set(a_op.keys()) | set(a_ni.keys()), reverse=True)[:5]
    annual_rows: list[PeriodStatementRow] = []
    for end in annual_ends:
        meta_src = a_rev.get(end) or a_op.get(end) or a_ni[end]
        bal = build_balance_fields(end)
        annual_rows.append(
            PeriodStatementRow(
                period_end=end,
                fiscal_period=f"FY{end[:4]}",
                form=meta_src["form"],
                filed=meta_src["filed"],
                accession=meta_src["accn"],
                revenue=a_rev[end]["val"] if end in a_rev else None,
                gross_profit=a_gp[end]["val"] if end in a_gp else None,
                operating_income=a_op[end]["val"] if end in a_op else None,
                net_income=a_ni[end]["val"] if end in a_ni else None,
                sga_expense=a_sga[end]["val"] if end in a_sga else None,
                diluted_shares=a_dil[end]["val"] if end in a_dil else None,
                **bal,
            )
        )

    q_rev = _collect_duration_facts(us_gaap, REVENUE_TAGS, 65, 110, forms_10)
    q_gp = _collect_duration_facts(us_gaap, GROSS_PROFIT_TAGS, 65, 110, forms_10)
    q_op = _collect_duration_facts(us_gaap, OP_INC_TAGS, 65, 110, forms_10)
    q_ni = _collect_duration_facts(us_gaap, NET_INC_TAGS, 65, 110, forms_10)
    q_sga = _collect_duration_facts(us_gaap, SGA_TAGS, 65, 110, forms_10)
    q_dil = _collect_duration_facts(us_gaap, DILUTED_SHARES_TAGS, 65, 110, forms_10)

    q_ends_all = sorted(set(q_rev.keys()) | set(q_op.keys()) | set(q_ni.keys()), reverse=True)
    q_rows_map: dict[str, PeriodStatementRow] = {}
    for end in q_ends_all[:14]:
        meta_src = q_rev.get(end) or q_op.get(end) or q_ni[end]
        bal = build_balance_fields(end)
        q_rows_map[end] = PeriodStatementRow(
            period_end=end,
            fiscal_period=end[:7],
            form=meta_src["form"],
            filed=meta_src["filed"],
            accession=meta_src["accn"],
            revenue=q_rev[end]["val"] if end in q_rev else None,
            gross_profit=q_gp[end]["val"] if end in q_gp else None,
            operating_income=q_op[end]["val"] if end in q_op else None,
            net_income=q_ni[end]["val"] if end in q_ni else None,
            sga_expense=q_sga[end]["val"] if end in q_sga else None,
            diluted_shares=q_dil[end]["val"] if end in q_dil else None,
            **bal,
        )

    for ann in annual_rows:
        ann_end = ann.period_end
        if ann_end in q_rows_map:
            continue
        ann_meta = a_rev.get(ann_end) or a_op.get(ann_end) or a_ni.get(ann_end)
        if not ann_meta:
            continue
        fy_start = _parse_date(ann_meta["start"])
        fy_end = _parse_date(ann_end)
        sub_qs = [
            row
            for end, row in q_rows_map.items()
            if fy_start <= _parse_date(end) < fy_end and (fy_end - _parse_date(end)).days >= 60
        ]
        if len(sub_qs) == 3:
            def sub_diff(ann_v: Optional[float], getter: Any) -> Optional[float]:
                if ann_v is None:
                    return None
                vals = [getter(r) for r in sub_qs]
                if any(v is None for v in vals):
                    return None
                return round(ann_v - sum(vals), 2)

            bal = build_balance_fields(ann_end)
            q_rows_map[ann_end] = PeriodStatementRow(
                period_end=ann_end,
                fiscal_period=f"{ann_end[:7]} (Q4)",
                form="10-K (Q4 Derived)",
                filed=ann.filed,
                accession=ann.accession,
                revenue=sub_diff(ann.revenue, lambda r: r.revenue),
                gross_profit=sub_diff(ann.gross_profit, lambda r: r.gross_profit),
                operating_income=sub_diff(ann.operating_income, lambda r: r.operating_income),
                net_income=sub_diff(ann.net_income, lambda r: r.net_income),
                sga_expense=sub_diff(ann.sga_expense, lambda r: r.sga_expense),
                diluted_shares=ann.diluted_shares,
                **bal,
            )

    quarterly_rows = [q_rows_map[k] for k in sorted(q_rows_map.keys(), reverse=True)][:8]

    # Filings list + Form 4 XML candidates
    recent = sub_json.get("filings", {}).get("recent", {})
    forms_arr = recent.get("form", [])
    acc_arr = recent.get("accessionNumber", [])
    fdate_arr = recent.get("filingDate", [])
    rdate_arr = recent.get("reportDate", [])
    pdoc_arr = recent.get("primaryDocument", [])
    desc_arr = recent.get("primaryDocDescription", [])

    filings: list[SecFilingRecord] = []
    form4_candidates: list[tuple[str, str, str, str]] = []

    for i in range(len(forms_arr)):
        form = str(forms_arr[i])
        accn = str(acc_arr[i])
        accn_nodash = accn.replace("-", "")
        pdoc = str(pdoc_arr[i] or "")
        fdate = str(fdate_arr[i] or "")
        edgar_url = (
            f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{accn_nodash}/{pdoc}"
            if pdoc
            else f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{accn_nodash}/"
        )

        if form == "4" and pdoc and len(form4_candidates) < max_form4_xmls:
            raw_xml_doc = pdoc.split("/")[-1]
            if raw_xml_doc.lower().endswith(".xml"):
                raw_xml_url = f"https://www.sec.gov/Archives/edgar/data/{cik_int}/{accn_nodash}/{raw_xml_doc}"
                form4_candidates.append((fdate, accn, raw_xml_url, edgar_url))

        if form not in RELEVANT_FORMS:
            continue
        if len(filings) < 35:
            filings.append(
                SecFilingRecord(
                    accession=accn,
                    form=form,
                    filing_date=fdate,
                    report_date=str(rdate_arr[i]) if i < len(rdate_arr) and rdate_arr[i] else None,
                    primary_document=pdoc,
                    description=str(desc_arr[i] or form) if i < len(desc_arr) else form,
                    edgar_url=edgar_url,
                )
            )

    insider_transactions: list[InsiderTransaction] = []
    for fdate, accn, raw_xml_url, edgar_url in form4_candidates:
        try:
            rf = client.get(raw_xml_url)
            if rf.status_code == 200:
                insider_transactions.extend(parse_form4_xml(rf.content, fdate, accn, edgar_url))
        except Exception:
            continue

    insider_transactions.sort(key=lambda t: (t.transaction_date, t.filing_date), reverse=True)

    latest_10_accn = filings[0].accession if filings else None
    for f in filings:
        if f.form in ("10-Q", "10-K"):
            latest_10_accn = f.accession
            break

    payload = FundamentalsPayload(
        ticker=manifest.ticker.upper(),
        cik=cik10,
        entity_name=str(sub_json.get("name") or manifest.name),
        sic=str(sub_json.get("sic")) if sub_json.get("sic") else manifest.sic,
        sic_description=str(sub_json.get("sicDescription") or ""),
        dei_shares=dei_shares,
        ttm_operating_cash_flow_usd=ttm_ocf,
        ttm_capex_usd=ttm_capex,
        ttm_fcf_usd=ttm_fcf,
        latest_facts=latest_facts,
        quarterly_statements=quarterly_rows,
        annual_statements=annual_rows,
        filings=filings,
        insider_transactions=insider_transactions,
    )

    meta = ProvenanceMeta(
        source="SEC EDGAR Submissions, XBRL CompanyFacts & Form 4 XML",
        source_url=facts_url,
        fetched_at=utc_now_iso(),
        filing_accession=latest_10_accn,
        formula_notes="Quarterly duration facts filtered to 65-110 day windows; Q4 derived from 10-K annual minus Q1-Q3; Form 4 XML parsed directly from EDGAR archives.",
        status="LIVE",
    )
    return FundamentalsSnapshot(_meta=meta, data=payload)
