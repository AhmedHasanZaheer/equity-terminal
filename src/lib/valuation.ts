import { evaluateDcf, type DcfInputs } from "./dcf";
import { computeInteractiveSotp, defaultSotpControls } from "./sotp";
import type {
  FundamentalsPayload,
  MarketPayload,
  SotpPayload,
  TickerManifest,
} from "@/types/terminal";

export interface FootballFieldRow {
  id: string;
  method: string;
  low: number | null;
  mid: number | null;
  high: number | null;
  applicable: boolean;
  naReason?: string | null;
  methodologyNote: string;
}

function sumLatest4Quarters(
  fundamentals: FundamentalsPayload | null | undefined,
  field: "revenue" | "operating_income",
): number | null {
  const qs = fundamentals?.quarterly_statements ?? [];
  const vals: number[] = [];
  for (const row of qs) {
    const v = row[field];
    if (typeof v === "number" && Number.isFinite(v)) {
      vals.push(v);
      if (vals.length === 4) break;
    }
  }
  if (vals.length === 4) return vals.reduce((a, b) => a + b, 0);
  const annual = fundamentals?.annual_statements?.[0]?.[field];
  if (typeof annual === "number" && Number.isFinite(annual)) return annual;
  return null;
}

function clampRange(
  low: number,
  mid: number,
  high: number,
): { low: number; mid: number; high: number } | null {
  if (![low, mid, high].every((v) => Number.isFinite(v))) return null;
  const sorted = [low, high].sort((a, b) => a - b);
  const lo = Math.max(0, sorted[0]);
  const hi = sorted[1];
  if (hi <= 0 || hi - lo < 0.01) {
    if (hi <= 0) return null;
  }
  const clampedMid = Math.max(lo, Math.min(hi, mid));
  return {
    low: Number(lo.toFixed(2)),
    mid: Number(clampedMid.toFixed(2)),
    high: Number(hi.toFixed(2)),
  };
}

/**
 * Build the 8-model institutional Football Field valuation comparison.
 * Guardrail #4: Automatically marks GAAP/BTC-MTM distorted or negative-metric models
 * as `applicable: false` with a clear `naReason` instead of plotting negative/misleading bars.
 */
export function buildFootballFieldModels(params: {
  manifest: TickerManifest | null | undefined;
  market: MarketPayload | null | undefined;
  fundamentals: FundamentalsPayload | null | undefined;
  sotp: SotpPayload | null | undefined;
  dcfInputs?: DcfInputs | null;
}): FootballFieldRow[] {
  const { manifest, market, fundamentals, sotp, dcfInputs } = params;
  const rows: FootballFieldRow[] = [];
  const ticker = (sotp?.ticker || manifest?.ticker || "").toUpperCase();
  const shares = Math.max(1, sotp?.shares_count || 1);
  const spot = market?.quote.price || sotp?.spot_price || 0;

  // 1. 52-Week Trading Range
  const low52 = market?.quote.fifty_two_week_low;
  const high52 = market?.quote.fifty_two_week_high;
  if (low52 != null && high52 != null && high52 > low52 && low52 > 0) {
    rows.push({
      id: "wk52",
      method: "52-Week Trading Range",
      low: Number(low52.toFixed(2)),
      mid: Number((spot > 0 ? spot : (low52 + high52) / 2).toFixed(2)),
      high: Number(high52.toFixed(2)),
      applicable: true,
      methodologyNote: "52-week market high/low range with current spot midpoint marker.",
    });
  } else {
    rows.push({
      id: "wk52",
      method: "52-Week Trading Range",
      low: null,
      mid: null,
      high: null,
      applicable: false,
      naReason: "N/A — 52-week quote band unavailable",
      methodologyNote: "52-week market range.",
    });
  }

  // 2. SOTP Floor (0x to Max OpCo Multiple)
  if (sotp) {
    const baseControls = defaultSotpControls(sotp);
    const highMult = Math.min(
      sotp.opco_max_multiple,
      Math.max(sotp.opco_default_multiple + 4, 10),
    );
    const lowRes = computeInteractiveSotp(sotp, { ...baseControls, opcoMultiple: 0 });
    const midRes = computeInteractiveSotp(sotp, baseControls);
    const highRes = computeInteractiveSotp(sotp, { ...baseControls, opcoMultiple: highMult });
    const rng = clampRange(
      lowRes.impliedFloorPerShare,
      midRes.impliedFloorPerShare,
      highRes.impliedFloorPerShare,
    );
    rows.push(
      rng
        ? {
            id: "sotp_range",
            method: `SOTP Floor (0x–${highMult.toFixed(0)}x)`,
            ...rng,
            applicable: true,
            methodologyNote:
              "Pro-forma Cash + MTM Investments + Live Stakes + OpCo multiple - Par Debt.",
          }
        : {
            id: "sotp_range",
            method: "SOTP Floor",
            low: null,
            mid: null,
            high: null,
            applicable: false,
            naReason: "N/A — SOTP net equity negative under base assumptions",
            methodologyNote: "Sum-of-the-Parts Liquidation Floor.",
          },
    );
  }

  // 3. Unlevered 5Y DCF (WACC +/- 1.5%)
  if (dcfInputs && dcfInputs.baseRevenueUsd > 0 && dcfInputs.fcfMarginPct > 0) {
    const dcfBear = evaluateDcf({
      ...dcfInputs,
      waccPct: dcfInputs.waccPct + 1.5,
      terminalGrowthPct: Math.max(0, dcfInputs.terminalGrowthPct - 0.5),
    });
    const dcfBase = evaluateDcf(dcfInputs);
    const dcfBull = evaluateDcf({
      ...dcfInputs,
      waccPct: Math.max(4.5, dcfInputs.waccPct - 1.5),
      terminalGrowthPct: dcfInputs.terminalGrowthPct + 0.5,
    });
    const rng = clampRange(
      dcfBear.impliedSharePrice,
      dcfBase.impliedSharePrice,
      dcfBull.impliedSharePrice,
    );
    rows.push(
      rng
        ? {
            id: "dcf_5y",
            method: "Unlevered 5Y DCF",
            ...rng,
            applicable: true,
            methodologyNote: `5Y DCF +/-1.5% WACC sensitivity around ${dcfInputs.waccPct.toFixed(1)}% base WACC.`,
          }
        : {
            id: "dcf_5y",
            method: "Unlevered 5Y DCF",
            low: null,
            mid: null,
            high: null,
            applicable: false,
            naReason: "N/A — Negative implied equity under DCF sensitivities",
            methodologyNote: "5-Year Unlevered DCF.",
          },
    );
  } else {
    rows.push({
      id: "dcf_5y",
      method: "Unlevered 5Y DCF",
      low: null,
      mid: null,
      high: null,
      applicable: false,
      naReason: "N/A — Positive FCF margin required for OpCo DCF",
      methodologyNote: "5-Year Unlevered DCF.",
    });
  }

  // 4. Street Analyst Target Range
  const ac = manifest?.analyst_coverage;
  if (ac && ac.target_low_usd != null && ac.target_high_usd != null && ac.target_high_usd > 0) {
    const mid = ac.target_mean_usd ?? (ac.target_low_usd + ac.target_high_usd) / 2;
    const rng = clampRange(ac.target_low_usd, mid, ac.target_high_usd);
    rows.push(
      rng
        ? {
            id: "analyst",
            method: "Street Analyst Targets",
            ...rng,
            applicable: true,
            methodologyNote: `${ac.consensus_rating} consensus target range (${ac.source}).`,
          }
        : {
            id: "analyst",
            method: "Street Analyst Targets",
            low: null,
            mid: null,
            high: null,
            applicable: false,
            naReason: "N/A — Analyst targets invalid",
            methodologyNote: "Published broker price targets.",
          },
    );
  } else {
    rows.push({
      id: "analyst",
      method: "Street Analyst Targets",
      low: null,
      mid: null,
      high: null,
      applicable: false,
      naReason: "N/A — No published analyst target range in manifest",
      methodologyNote: "Published broker price targets.",
    });
  }

  // Shared balance-sheet adjustments for multiples
  const opcoMtm = sotp?.components.find((c) => c.id === "opco")?.mtm_value_usd ?? 0;
  const nonOpNetCashUsd = sotp
    ? sotp.gross_assets_mtm_usd - opcoMtm - sotp.total_debt_adjusted_par_usd
    : 0;
  const revTtm = sumLatest4Quarters(fundamentals, "revenue");
  const ebitTtm = sumLatest4Quarters(fundamentals, "operating_income") ?? sotp?.opco_metric_ttm_usd ?? null;
  const cryptoVal = sotp?.components
    .filter((c) => c.category === "crypto")
    .reduce((sum, c) => sum + c.mtm_value_usd, 0) ?? 0;
  const cryptoHeavy =
    ticker === "MSTR" || (sotp ? cryptoVal > sotp.gross_assets_mtm_usd * 0.5 : false);
  const btcMtmSkewedEbit =
    cryptoHeavy && ebitTtm != null && revTtm != null && Math.abs(ebitTtm) > Math.max(revTtm * 1.2, 1);

  // 5. EV / EBIT (Guardrail #4 sanity check)
  if (btcMtmSkewedEbit || ticker === "MSTR") {
    rows.push({
      id: "ev_ebit",
      method: "EV / EBIT (OpCo Peers)",
      low: null,
      mid: null,
      high: null,
      applicable: false,
      naReason:
        "N/A — GAAP EBIT includes ASU 2023-08 BTC fair-value swings; non-meaningful peer multiple",
      methodologyNote: "Operating EBIT multiple + Net Cash & Treasury.",
    });
  } else if (ebitTtm != null && ebitTtm > 0) {
    const mults = ebitTtm / Math.max(revTtm || 1, 1) > 0.25 ? [14, 20, 26] : [8, 12, 16];
    const calc = (m: number) => (ebitTtm * m + nonOpNetCashUsd) / shares;
    const rng = clampRange(calc(mults[0]), calc(mults[1]), calc(mults[2]));
    rows.push(
      rng
        ? {
            id: "ev_ebit",
            method: `EV / EBIT (${mults[0]}x–${mults[2]}x)`,
            ...rng,
            applicable: true,
            methodologyNote: "TTM Operating Income multiple + Net Non-Op Cash & Stakes.",
          }
        : {
            id: "ev_ebit",
            method: "EV / EBIT",
            low: null,
            mid: null,
            high: null,
            applicable: false,
            naReason: "N/A — Implied equity negative",
            methodologyNote: "TTM Operating Income multiple.",
          },
    );
  } else {
    rows.push({
      id: "ev_ebit",
      method: "EV / EBIT (OpCo Peers)",
      low: null,
      mid: null,
      high: null,
      applicable: false,
      naReason: "N/A — Negative or unavailable TTM EBIT",
      methodologyNote: "TTM Operating Income multiple.",
    });
  }

  // 6. EV / Revenue
  if (cryptoHeavy) {
    rows.push({
      id: "ev_rev",
      method: "EV / Revenue + Treasury",
      low: null,
      mid: null,
      high: null,
      applicable: false,
      naReason: "N/A — Digital-asset treasury valuation governed by mNAV / SOTP rather than EV/Sales",
      methodologyNote: "TTM Revenue multiple + Net Non-Op Assets.",
    });
  } else if (revTtm != null && revTtm > 0) {
    const opMargin = ebitTtm != null ? ebitTtm / revTtm : 0.05;
    const mults = opMargin > 0.25 ? [6, 9, 12] : [0.6, 1.2, 2.0];
    const calc = (m: number) => (revTtm * m + nonOpNetCashUsd) / shares;
    const rng = clampRange(calc(mults[0]), calc(mults[1]), calc(mults[2]));
    rows.push(
      rng
        ? {
            id: "ev_rev",
            method: `EV / Revenue (${mults[0]}x–${mults[2]}x)`,
            ...rng,
            applicable: true,
            methodologyNote: "TTM Revenue multiple + Net Non-Op Cash & Stakes.",
          }
        : {
            id: "ev_rev",
            method: "EV / Revenue",
            low: null,
            mid: null,
            high: null,
            applicable: false,
            naReason: "N/A — Implied equity negative",
            methodologyNote: "TTM Revenue multiple.",
          },
    );
  } else {
    rows.push({
      id: "ev_rev",
      method: "EV / Revenue",
      low: null,
      mid: null,
      high: null,
      applicable: false,
      naReason: "N/A — TTM Revenue unavailable",
      methodologyNote: "TTM Revenue multiple.",
    });
  }

  // 7. P / FCF
  const fcf = fundamentals?.ttm_fcf_usd;
  if (fcf != null && fcf > 0 && !cryptoHeavy) {
    const mults = ebitTtm && revTtm && ebitTtm / revTtm > 0.25 ? [20, 28, 36] : [12, 18, 25];
    const calc = (m: number) => (fcf * m) / shares;
    const rng = clampRange(calc(mults[0]), calc(mults[1]), calc(mults[2]));
    rows.push(
      rng
        ? {
            id: "p_fcf",
            method: `P / FCF (${mults[0]}x–${mults[2]}x)`,
            ...rng,
            applicable: true,
            methodologyNote: "TTM Free Cash Flow equity multiple per diluted/DEI share.",
          }
        : {
            id: "p_fcf",
            method: "P / FCF",
            low: null,
            mid: null,
            high: null,
            applicable: false,
            naReason: "N/A — FCF equity multiple out of range",
            methodologyNote: "TTM P/FCF multiple.",
          },
    );
  } else {
    rows.push({
      id: "p_fcf",
      method: "P / FCF",
      low: null,
      mid: null,
      high: null,
      applicable: false,
      naReason:
        cryptoHeavy || (fcf != null && fcf <= 0)
          ? "N/A — Negative or treasury-skewed TTM Free Cash Flow"
          : "N/A — TTM Free Cash Flow unavailable",
      methodologyNote: "TTM P/FCF multiple.",
    });
  }

  // 8. Tangible Book / Carrying NAV
  const bookEq =
    fundamentals?.quarterly_statements?.[0]?.stockholders_equity ??
    fundamentals?.latest_facts?.StockholdersEquity?.value ??
    sotp?.net_equity_carrying_usd ??
    null;
  if (bookEq != null && bookEq > 0) {
    const bps = bookEq / shares;
    const rng = clampRange(bps * 0.9, bps * 1.0, bps * 1.3);
    rows.push(
      rng
        ? {
            id: "book_nav",
            method: "Book Value / NAV (0.9x–1.3x)",
            ...rng,
            applicable: true,
            methodologyNote: "Reported GAAP Stockholders Equity per share band.",
          }
        : {
            id: "book_nav",
            method: "Book Value / NAV",
            low: null,
            mid: null,
            high: null,
            applicable: false,
            naReason: "N/A — Book equity unavailable",
            methodologyNote: "Book equity per share.",
          },
    );
  } else {
    rows.push({
      id: "book_nav",
      method: "Book Value / NAV",
      low: null,
      mid: null,
      high: null,
      applicable: false,
      naReason: "N/A — Negative or unavailable Book Equity",
      methodologyNote: "Book equity per share.",
    });
  }

  return rows;
}
