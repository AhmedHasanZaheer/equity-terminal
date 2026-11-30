import type { SotpPayload } from "@/types/terminal";

export type CapitalStructureMode = "pro_forma" | "reported" | "diluted";
export type DebtBasisMode = "par" | "carrying";
export type TrancheConversionStatus = "CONVERTED" | "OTM_DEBT" | "NON_CONVERTIBLE";

export interface SotpScenarioControls {
  opcoMultiple: number;
  valuationMode: "mtm" | "carrying";
  capitalStructureMode: CapitalStructureMode;
  debtBasis: DebtBasisMode;
  assetPriceOverrides: Record<string, number>;
  cashHaircutPct: number;
}

export interface ComputedSotpScenario {
  sharesUsed: number;
  sharesLabel: string;
  grossAssetsUsd: number;
  totalDebtUsd: number;
  netEquityUsd: number;
  impliedFloorPerShare: number;
  marginOfSafetyPct: number;
  trancheStatuses: Record<string, TrancheConversionStatus>;
  convertedDebtIds: string[];
  rows: Array<{
    id: string;
    label: string;
    category: string;
    valueUsd: number;
    perShare: number;
  }>;
}

export function defaultSotpControls(sotp: SotpPayload): SotpScenarioControls {
  const overrides: Record<string, number> = {};
  for (const c of sotp.components) {
    if ((c.category === "equity_stake" || c.category === "crypto") && c.live_price) {
      overrides[c.id] = c.live_price;
    }
  }
  return {
    opcoMultiple: sotp.opco_default_multiple,
    valuationMode: "mtm",
    capitalStructureMode: sotp.default_capital_structure ?? "pro_forma",
    debtBasis: "par",
    assetPriceOverrides: overrides,
    cashHaircutPct: 0,
  };
}

export function computeInteractiveSotp(
  sotp: SotpPayload,
  controls: SotpScenarioControls,
  spotOverride?: number | null
): ComputedSotpScenario {
  const activeSpot = spotOverride && spotOverride > 0 ? spotOverride : sotp.spot_price;
  const isPostExchange =
    controls.capitalStructureMode === "pro_forma" || controls.capitalStructureMode === "diluted";

  let baseShares = sotp.shares_count;
  let sharesLabel = "DEI Filing Cover Shares";
  if (controls.capitalStructureMode === "reported") {
    if (sotp.basic_shares && sotp.basic_shares > 0) {
      baseShares = sotp.basic_shares;
      sharesLabel = "10-Q Reported Basic Shares";
    }
  } else if (sotp.dei_shares && sotp.dei_shares > 0) {
    baseShares = sotp.dei_shares;
    sharesLabel =
      controls.capitalStructureMode === "diluted"
        ? "Anti-Dilutive If-Converted Shares"
        : "Post-Exchange DEI Shares";
  }

  const cashScale = Math.max(0, 1 - controls.cashHaircutPct / 100);
  const cashAdj = isPostExchange ? sotp.post_filing_cash_adjustment_usd ?? 0 : 0;
  const rawRows: ComputedSotpScenario["rows"] = [];

  for (const comp of sotp.components) {
    let val = comp.mtm_value_usd;
    if (comp.id === "cash") {
      val = Math.max(0, (comp.carrying_value_usd + cashAdj) * cashScale);
    } else if (comp.category === "marketable_securities") {
      val = comp.carrying_value_usd * cashScale;
    } else if (comp.category === "opco") {
      val = Math.max(0, sotp.opco_metric_ttm_usd) * controls.opcoMultiple;
    } else if (comp.category === "equity_stake" || comp.category === "crypto") {
      if (controls.valuationMode === "carrying") {
        val = comp.carrying_value_usd;
      } else {
        const px = controls.assetPriceOverrides[comp.id] ?? comp.live_price;
        val = px && comp.units ? comp.units * px : comp.mtm_value_usd;
      }
    }

    rawRows.push({
      id: comp.id,
      label: comp.label,
      category: comp.category,
      valueUsd: val,
      perShare: baseShares > 0 ? val / baseShares : 0,
    });
  }

  const grossAssetsUsd = rawRows.reduce((s, r) => s + r.valueUsd, 0);

  const activeDebtFor = (d: SotpPayload["debt_items"][number]): number => {
    if (controls.debtBasis === "par") {
      return isPostExchange ? d.adjusted_par_value_usd : d.par_value_usd;
    }
    return isPostExchange ? d.adjusted_value_usd : d.carrying_value_usd;
  };

  let totalDebtUsd = sotp.debt_items.reduce((s, d) => s + activeDebtFor(d), 0);
  const trancheStatuses: Record<string, TrancheConversionStatus> = {};
  const convertedDebtIds: string[] = [];

  for (const d of sotp.debt_items) {
    const hasConv = Boolean(d.conversion_rate && d.conversion_rate > 0 && d.conversion_price && d.conversion_price > 0);
    trancheStatuses[d.id] = hasConv ? "OTM_DEBT" : "NON_CONVERTIBLE";
  }

  let sharesUsed = baseShares;
  let netEquityUsd = grossAssetsUsd - totalDebtUsd;

  // Evaluate each convertible tranche independently in ascending conversion_price order.
  // Always test anti-dilution against running SOTP per-share value so OTM debt stays as debt
  // and never artificially inflates implied per-share equity value.
  if (sotp.debt_items.length > 0 && sharesUsed > 0) {
    let curShares = baseShares;
    let curNetEquity = netEquityUsd;
    let curVal = curNetEquity / curShares;

    const candidates = [...sotp.debt_items]
      .filter((d) => {
        const par = isPostExchange ? d.adjusted_par_value_usd : d.par_value_usd;
        return par > 0 && Boolean(d.conversion_rate && d.conversion_rate > 0 && d.conversion_price && d.conversion_price > 0);
      })
      .sort((a, b) => (a.conversion_price ?? 0) - (b.conversion_price ?? 0));

    for (const d of candidates) {
      const par = isPostExchange ? d.adjusted_par_value_usd : d.par_value_usd;
      const extraShares =
        d.if_converted_shares && isPostExchange
          ? d.if_converted_shares
          : (par / 1000) * (d.conversion_rate ?? 0);
      const debtVal = activeDebtFor(d);
      if (extraShares <= 0) continue;

      const threshold = Math.max(d.conversion_price ?? 0, debtVal / extraShares);
      if (curVal >= threshold) {
        trancheStatuses[d.id] = "CONVERTED";
        convertedDebtIds.push(d.id);
        curNetEquity += debtVal;
        curShares += extraShares;
        curVal = curNetEquity / curShares;
      } else {
        trancheStatuses[d.id] = "OTM_DEBT";
      }
    }

    if (controls.capitalStructureMode === "diluted") {
      sharesUsed = curShares;
      totalDebtUsd = sotp.debt_items.reduce(
        (s, d) => s + (trancheStatuses[d.id] === "CONVERTED" ? 0 : activeDebtFor(d)),
        0
      );
      netEquityUsd = grossAssetsUsd - totalDebtUsd;
    }
  }

  const rows = rawRows.map((r) => ({
    ...r,
    perShare: sharesUsed > 0 ? r.valueUsd / sharesUsed : 0,
  }));

  const impliedFloorPerShare = sharesUsed > 0 ? netEquityUsd / sharesUsed : 0;
  const marginOfSafetyPct =
    activeSpot > 0 ? ((impliedFloorPerShare - activeSpot) / activeSpot) * 100 : 0;

  return {
    sharesUsed,
    sharesLabel,
    grossAssetsUsd,
    totalDebtUsd,
    netEquityUsd,
    impliedFloorPerShare: Number(impliedFloorPerShare.toFixed(2)),
    marginOfSafetyPct: Number(marginOfSafetyPct.toFixed(2)),
    trancheStatuses,
    convertedDebtIds,
    rows,
  };
}

export interface OverviewTreasurySummary {
  isProForma: boolean;
  opcoUsd: number;
  grossCashAndInvUsd: number;
  activeDebtParUsd: number;
  netCashAndInvUsd: number;
  debtLabel: "Pro-Forma Debt" | "Par Debt";
}

export function computeOverviewTreasurySummary(sotp: SotpPayload): OverviewTreasurySummary {
  const isProForma = sotp.default_capital_structure === "pro_forma";
  const opcoUsd = sotp.components.find((c) => c.id === "opco")?.mtm_value_usd ?? 0;
  const grossCashAndInvUsd = Math.max(0, sotp.gross_assets_mtm_usd - opcoUsd);
  const activeDebtParUsd = isProForma ? sotp.total_debt_adjusted_par_usd : sotp.total_debt_par_usd;
  return {
    isProForma,
    opcoUsd,
    grossCashAndInvUsd,
    activeDebtParUsd,
    netCashAndInvUsd: grossCashAndInvUsd - activeDebtParUsd,
    debtLabel: isProForma ? "Pro-Forma Debt" : "Par Debt",
  };
}

export interface MobileSotpBridgeRow {
  id: string;
  label: string;
  valueUsd: number;
  perShare: number;
  kind: "asset" | "debt" | "floor";
}

function shortComponentLabel(comp: SotpPayload["components"][number]): string {
  if (comp.id === "cash") return "Cash";
  if (comp.id === "marketable_securities") return "Mkt Sec";
  if (comp.id === "opco" || comp.category === "opco") return "OpCo";
  if (comp.quote_symbol === "BTC-USD") return "BTC";
  if (comp.quote_symbol) return `${comp.quote_symbol} Stake`;
  return comp.label.length > 16 ? `${comp.label.slice(0, 14).trimEnd()}…` : comp.label;
}

export function buildMobileSotpBridgeRows(sotp: SotpPayload): MobileSotpBridgeRow[] {
  const isProForma = sotp.default_capital_structure === "pro_forma";
  const shares = sotp.shares_count;
  const rows: MobileSotpBridgeRow[] = [];

  for (const comp of sotp.components) {
    const valueUsd =
      comp.id === "cash" && isProForma
        ? Math.max(0, comp.mtm_value_usd + sotp.post_filing_cash_adjustment_usd)
        : comp.mtm_value_usd;
    rows.push({
      id: comp.id,
      label: shortComponentLabel(comp),
      valueUsd,
      perShare: shares > 0 ? valueUsd / shares : 0,
      kind: "asset",
    });
  }

  const activeDebtParUsd = isProForma ? sotp.total_debt_adjusted_par_usd : sotp.total_debt_par_usd;
  if (activeDebtParUsd > 0) {
    rows.push({
      id: "debt",
      label: isProForma ? "Pro-Forma Debt" : "Par Debt",
      valueUsd: -activeDebtParUsd,
      perShare: shares > 0 ? -activeDebtParUsd / shares : 0,
      kind: "debt",
    });
  }

  rows.push({
    id: "equity_floor",
    label: "Equity Floor",
    valueUsd: sotp.net_equity_mtm_usd,
    perShare: sotp.sotp_floor_mtm,
    kind: "floor",
  });

  return rows;
}
