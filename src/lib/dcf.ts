/**
 * Pure TypeScript 5-Year Unlevered DCF Valuation Engine + 5x5 WACC / Terminal Growth Sensitivity Matrix.
 */

export interface DcfInputs {
  baseRevenueUsd: number;
  revenueCagrPct: number;
  fcfMarginPct: number;
  waccPct: number;
  terminalGrowthPct: number;
  nonOpNetCashUsd: number; // Cash + Marketable Sec + Live Equity/Crypto Stakes - Debt
  sharesCount: number;
  spotPrice: number;
  includeNonOpAssets?: boolean;
}

export interface DcfYearProjection {
  year: number;
  revenueUsd: number;
  fcfUsd: number;
  discountFactor: number;
  pvFcfUsd: number;
}

export interface DcfResult {
  projections: DcfYearProjection[];
  sumPvFcfUsd: number;
  terminalValueUsd: number;
  pvTerminalValueUsd: number;
  opCoEnterpriseValueUsd: number;
  nonOpContributionUsd: number;
  impliedEquityValueUsd: number;
  impliedSharePrice: number;
  upsidePct: number;
  waccValues: number[];
  tgValues: number[];
  sensitivityMatrix: number[][];
}

function computeSingleDcf(
  baseRevenueUsd: number,
  revenueCagrPct: number,
  fcfMarginPct: number,
  waccPct: number,
  terminalGrowthPct: number,
  nonOpContributionUsd: number,
  sharesCount: number
): {
  projections: DcfYearProjection[];
  sumPvFcfUsd: number;
  terminalValueUsd: number;
  pvTerminalValueUsd: number;
  opCoEnterpriseValueUsd: number;
  impliedEquityValueUsd: number;
  impliedSharePrice: number;
} {
  const g = revenueCagrPct / 100;
  const margin = fcfMarginPct / 100;
  const safeWacc = Math.max(waccPct / 100, terminalGrowthPct / 100 + 0.005);
  const tg = terminalGrowthPct / 100;

  const projections: DcfYearProjection[] = [];
  let rev = Math.max(0, baseRevenueUsd);
  let sumPv = 0;

  for (let yr = 1; yr <= 5; yr++) {
    rev = rev * (1 + g);
    const fcf = rev * margin;
    const df = Math.pow(1 + safeWacc, yr);
    const pv = fcf / df;
    sumPv += pv;
    projections.push({
      year: yr,
      revenueUsd: rev,
      fcfUsd: fcf,
      discountFactor: df,
      pvFcfUsd: pv,
    });
  }

  const yr5Fcf = projections[4].fcfUsd;
  const terminalValueUsd = (yr5Fcf * (1 + tg)) / (safeWacc - tg);
  const pvTerminalValueUsd = terminalValueUsd / Math.pow(1 + safeWacc, 5);
  const opCoEnterpriseValueUsd = sumPv + pvTerminalValueUsd;
  const impliedEquityValueUsd = opCoEnterpriseValueUsd + nonOpContributionUsd;
  const impliedSharePrice = sharesCount > 0 ? impliedEquityValueUsd / sharesCount : 0;

  return {
    projections,
    sumPvFcfUsd: sumPv,
    terminalValueUsd,
    pvTerminalValueUsd,
    opCoEnterpriseValueUsd,
    impliedEquityValueUsd,
    impliedSharePrice,
  };
}

export function evaluateDcf(inputs: DcfInputs): DcfResult {
  const nonOpContributionUsd = inputs.includeNonOpAssets === false ? 0 : inputs.nonOpNetCashUsd;
  const core = computeSingleDcf(
    inputs.baseRevenueUsd,
    inputs.revenueCagrPct,
    inputs.fcfMarginPct,
    inputs.waccPct,
    inputs.terminalGrowthPct,
    nonOpContributionUsd,
    inputs.sharesCount
  );

  const waccValues = [-2.0, -1.0, 0.0, 1.0, 2.0].map((d) =>
    Number(Math.max(4.0, inputs.waccPct + d).toFixed(1))
  );
  const tgValues = [-1.0, -0.5, 0.0, 0.5, 1.0].map((d) =>
    Number(Math.max(0.0, inputs.terminalGrowthPct + d).toFixed(1))
  );

  const sensitivityMatrix = waccValues.map((w) =>
    tgValues.map((tg) => {
      const res = computeSingleDcf(
        inputs.baseRevenueUsd,
        inputs.revenueCagrPct,
        inputs.fcfMarginPct,
        w,
        tg,
        nonOpContributionUsd,
        inputs.sharesCount
      );
      return Number(res.impliedSharePrice.toFixed(2));
    })
  );

  const upsidePct =
    inputs.spotPrice > 0 ? ((core.impliedSharePrice - inputs.spotPrice) / inputs.spotPrice) * 100 : 0;

  return {
    ...core,
    impliedSharePrice: Number(core.impliedSharePrice.toFixed(2)),
    nonOpContributionUsd,
    upsidePct: Number(upsidePct.toFixed(2)),
    waccValues,
    tgValues,
    sensitivityMatrix,
  };
}
