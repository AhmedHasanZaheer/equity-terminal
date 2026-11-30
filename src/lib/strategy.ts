import { bsmGreeks, bsmPrice, normCdf, type OptionType } from "./bsm";
import type { OptionContractRecord } from "@/types/terminal";

export type LegSide = "buy" | "sell";

export interface StrategyLeg {
  id: string;
  side: LegSide;
  optionType: OptionType;
  strike: number;
  expiration: string;
  dte: number;
  qty: number; // number of 100-share contracts
  premium: number; // entry price per share
  iv: number; // decimal, e.g. 0.50 = 50%
}

export interface StrategyEvalInputs {
  legs: StrategyLeg[];
  spot: number;
  riskFreeRate: number;
  dividendYield: number;
  daysForward: number; // T+N offset from today
  ivShiftPct: number; // percentage-point IV shift, e.g. +10 means +0.10
  sharesOverlay?: number; // optional underlying shares (e.g. 100 for Covered Call / Collar)
  sharesEntryPrice?: number;
}

export interface PayoffCurvePoint {
  spot: number;
  expiryPnl: number;
  theoreticalPnl: number;
}

export interface StrategyMetrics {
  netEntryCashflow: number; // positive = net credit received, negative = net debit paid
  maxProfit: number | "Unlimited";
  maxLoss: number | "Unlimited";
  breakevens: number[];
  probOfProfitPct: number;
  currentTheoreticalPnl: number;
  aggregateGreeks: {
    delta: number; // share-equivalent delta (x100 per contract)
    gamma: number;
    theta: number; // $ per calendar day
    vega: number; // $ per +1% IV
    rho: number;
    vanna: number;
    charm: number;
  };
  curve: PayoffCurvePoint[];
}

export function evaluateLegExpiryPnl(leg: StrategyLeg, terminalSpot: number): number {
  const intrinsic =
    leg.optionType === "call"
      ? Math.max(0, terminalSpot - leg.strike)
      : Math.max(0, leg.strike - terminalSpot);
  const mult = leg.side === "buy" ? 1 : -1;
  return mult * (intrinsic - leg.premium) * leg.qty * 100;
}

export function evaluateLegTheoreticalPnl(
  leg: StrategyLeg,
  spot: number,
  r: number,
  q: number,
  daysForward: number,
  ivShiftPct: number
): number {
  const remainingDte = Math.max(0, leg.dte - daysForward);
  const T = remainingDte / 365;
  const adjIv = Math.max(0.02, leg.iv + ivShiftPct / 100);
  const theo = bsmPrice(spot, leg.strike, T, r, adjIv, leg.optionType, q);
  const mult = leg.side === "buy" ? 1 : -1;
  return mult * (theo - leg.premium) * leg.qty * 100;
}

export function evaluateStrategy(inputs: StrategyEvalInputs): StrategyMetrics {
  const {
    legs,
    spot,
    riskFreeRate,
    dividendYield,
    daysForward,
    ivShiftPct,
    sharesOverlay = 0,
    sharesEntryPrice = spot,
  } = inputs;

  if (legs.length === 0 && sharesOverlay === 0) {
    return {
      netEntryCashflow: 0,
      maxProfit: 0,
      maxLoss: 0,
      breakevens: [],
      probOfProfitPct: 0,
      currentTheoreticalPnl: 0,
      aggregateGreeks: { delta: 0, gamma: 0, theta: 0, vega: 0, rho: 0, vanna: 0, charm: 0 },
      curve: [],
    };
  }

  const strikes = legs.map((l) => l.strike).filter((k) => k > 0);
  const minK = strikes.length > 0 ? Math.min(...strikes, spot) : spot;
  const maxK = strikes.length > 0 ? Math.max(...strikes, spot) : spot;
  const lowSpot = Math.max(0.5, Math.min(spot * 0.45, minK * 0.65));
  const highSpot = Math.max(spot * 1.65, maxK * 1.35);

  const steps = 120;
  const curve: PayoffCurvePoint[] = [];

  const expiryAt = (s: number): number => {
    let total = sharesOverlay * (s - sharesEntryPrice);
    for (const leg of legs) {
      total += evaluateLegExpiryPnl(leg, s);
    }
    return total;
  };

  const theoAt = (s: number): number => {
    let total = sharesOverlay * (s - sharesEntryPrice);
    for (const leg of legs) {
      total += evaluateLegTheoreticalPnl(leg, s, riskFreeRate, dividendYield, daysForward, ivShiftPct);
    }
    return total;
  };

  for (let i = 0; i <= steps; i++) {
    const s = lowSpot + ((highSpot - lowSpot) * i) / steps;
    curve.push({
      spot: Number(s.toFixed(2)),
      expiryPnl: Number(expiryAt(s).toFixed(2)),
      theoreticalPnl: Number(theoAt(s).toFixed(2)),
    });
  }

  // Breakevens by sign crossing on fine grid
  const breakevens: number[] = [];
  for (let i = 0; i < curve.length - 1; i++) {
    const p0 = curve[i];
    const p1 = curve[i + 1];
    if (p0.expiryPnl === 0) {
      breakevens.push(p0.spot);
    } else if (p0.expiryPnl * p1.expiryPnl < 0) {
      const frac = Math.abs(p0.expiryPnl) / (Math.abs(p0.expiryPnl) + Math.abs(p1.expiryPnl));
      breakevens.push(Number((p0.spot + frac * (p1.spot - p0.spot)).toFixed(2)));
    }
  }

  // Asymptotic slope as S -> infinity determines unlimited profit/loss
  const upperSlope =
    sharesOverlay +
    legs.reduce((acc, l) => {
      if (l.optionType === "call") {
        return acc + (l.side === "buy" ? 1 : -1) * l.qty * 100;
      }
      return acc;
    }, 0);

  const observedMax = Math.max(...curve.map((p) => p.expiryPnl));
  const observedMin = Math.min(...curve.map((p) => p.expiryPnl));
  const zeroSpotPnl = expiryAt(0);

  const maxProfit: number | "Unlimited" =
    upperSlope > 1e-6 ? "Unlimited" : Number(Math.max(observedMax, zeroSpotPnl).toFixed(2));
  const maxLoss: number | "Unlimited" =
    upperSlope < -1e-6 ? "Unlimited" : Number(Math.min(observedMin, zeroSpotPnl).toFixed(2));

  // Net entry cashflow: selling brings in cash (+), buying spends cash (-)
  const netEntryCashflow = Number(
    legs
      .reduce((acc, l) => acc + (l.side === "sell" ? 1 : -1) * l.premium * l.qty * 100, 0)
      .toFixed(2)
  );

  // Aggregate live Greeks at target spot + daysForward + ivShiftPct
  const agg = {
    delta: sharesOverlay,
    gamma: 0,
    theta: 0,
    vega: 0,
    rho: 0,
    vanna: 0,
    charm: 0,
  };

  for (const leg of legs) {
    const remainingDte = Math.max(0, leg.dte - daysForward);
    const T = remainingDte / 365;
    const adjIv = Math.max(0.02, leg.iv + ivShiftPct / 100);
    const g = bsmGreeks(spot, leg.strike, T, riskFreeRate, adjIv, leg.optionType, dividendYield);
    const mult = (leg.side === "buy" ? 1 : -1) * leg.qty * 100;
    agg.delta += mult * g.delta;
    agg.gamma += mult * g.gamma;
    agg.theta += mult * g.theta;
    agg.vega += mult * g.vega;
    agg.rho += mult * g.rho;
    agg.vanna += mult * g.vanna;
    agg.charm += mult * g.charm;
  }

  // Approximate lognormal Probability of Profit across expiry curve using primary expiration & IV
  const avgDte =
    legs.length > 0 ? Math.max(1, legs.reduce((s, l) => s + l.dte, 0) / legs.length) : 30;
  const avgIv =
    legs.length > 0
      ? Math.max(0.05, legs.reduce((s, l) => s + l.iv, 0) / legs.length + ivShiftPct / 100)
      : 0.4;
  const Tpop = avgDte / 365;
  const sigT = avgIv * Math.sqrt(Tpop);
  const drift = (riskFreeRate - dividendYield - 0.5 * avgIv * avgIv) * Tpop;

  // Integrate lognormal density weights over payoff grid
  let popWeight = 0;
  let totalWeight = 0;
  const gridN = 200;
  for (let i = 0; i < gridN; i++) {
    const z = -4.0 + (8.0 * (i + 0.5)) / gridN;
    const w = Math.exp(-0.5 * z * z);
    const sTerm = spot * Math.exp(drift + sigT * z);
    totalWeight += w;
    if (expiryAt(sTerm) > 0) {
      popWeight += w;
    }
  }
  const probOfProfitPct = totalWeight > 0 ? Number(((popWeight / totalWeight) * 100).toFixed(1)) : 0;

  return {
    netEntryCashflow,
    maxProfit,
    maxLoss,
    breakevens,
    probOfProfitPct,
    currentTheoreticalPnl: Number(theoAt(spot).toFixed(2)),
    aggregateGreeks: {
      delta: Number(agg.delta.toFixed(2)),
      gamma: Number(agg.gamma.toFixed(2)),
      theta: Number(agg.theta.toFixed(2)),
      vega: Number(agg.vega.toFixed(2)),
      rho: Number(agg.rho.toFixed(2)),
      vanna: Number(agg.vanna.toFixed(2)),
      charm: Number(agg.charm.toFixed(2)),
    },
    curve,
  };
}

export type StrategyTemplateId =
  | "long_call"
  | "cash_secured_put"
  | "bull_call_spread"
  | "bear_put_spread"
  | "long_straddle"
  | "iron_condor"
  | "covered_call";

export function buildStrategyFromTemplate(
  templateId: StrategyTemplateId,
  contracts: OptionContractRecord[],
  spot: number
): { legs: StrategyLeg[]; sharesOverlay: number } {
  // Pick a liquid monthly / near-term expiration with >= 14 DTE if available
  const exps = Array.from(new Set(contracts.map((c) => c.expiration))).sort();
  const targetExp =
    contracts.find((c) => c.dte >= 14 && c.dte <= 60)?.expiration ?? exps[0] ?? "2026-12-18";
  const expContracts = contracts.filter((c) => c.expiration === targetExp);
  const calls = expContracts
    .filter((c) => c.option_type === "call")
    .sort((a, b) => a.strike - b.strike);
  const puts = expContracts
    .filter((c) => c.option_type === "put")
    .sort((a, b) => a.strike - b.strike);

  const nearestCall = (targetK: number): OptionContractRecord | undefined =>
    calls.reduce<OptionContractRecord | undefined>(
      (best, cur) =>
        !best || Math.abs(cur.strike - targetK) < Math.abs(best.strike - targetK) ? cur : best,
      undefined
    );
  const nearestPut = (targetK: number): OptionContractRecord | undefined =>
    puts.reduce<OptionContractRecord | undefined>(
      (best, cur) =>
        !best || Math.abs(cur.strike - targetK) < Math.abs(best.strike - targetK) ? cur : best,
      undefined
    );

  const toLeg = (
    c: OptionContractRecord | undefined,
    side: LegSide,
    fallbackType: OptionType,
    fallbackK: number
  ): StrategyLeg => ({
    id: `${side}-${fallbackType}-${Math.random().toString(36).slice(2, 7)}`,
    side,
    optionType: c ? c.option_type : fallbackType,
    strike: c ? c.strike : Number(fallbackK.toFixed(2)),
    expiration: c ? c.expiration : targetExp,
    dte: c ? c.dte : 30,
    qty: 1,
    premium: c ? Math.max(0.05, Number((c.mark || c.last_price || 1.0).toFixed(2))) : 1.5,
    iv: c ? Math.max(0.1, Number(c.iv.toFixed(4))) : 0.45,
  });

  switch (templateId) {
    case "long_call":
      return { legs: [toLeg(nearestCall(spot), "buy", "call", spot)], sharesOverlay: 0 };
    case "cash_secured_put":
      return {
        legs: [toLeg(nearestPut(spot * 0.92), "sell", "put", spot * 0.92)],
        sharesOverlay: 0,
      };
    case "bull_call_spread":
      return {
        legs: [
          toLeg(nearestCall(spot), "buy", "call", spot),
          toLeg(nearestCall(spot * 1.12), "sell", "call", spot * 1.12),
        ],
        sharesOverlay: 0,
      };
    case "bear_put_spread":
      return {
        legs: [
          toLeg(nearestPut(spot), "buy", "put", spot),
          toLeg(nearestPut(spot * 0.88), "sell", "put", spot * 0.88),
        ],
        sharesOverlay: 0,
      };
    case "long_straddle":
      return {
        legs: [
          toLeg(nearestCall(spot), "buy", "call", spot),
          toLeg(nearestPut(spot), "buy", "put", spot),
        ],
        sharesOverlay: 0,
      };
    case "iron_condor":
      return {
        legs: [
          toLeg(nearestPut(spot * 0.85), "buy", "put", spot * 0.85),
          toLeg(nearestPut(spot * 0.93), "sell", "put", spot * 0.93),
          toLeg(nearestCall(spot * 1.07), "sell", "call", spot * 1.07),
          toLeg(nearestCall(spot * 1.15), "buy", "call", spot * 1.15),
        ],
        sharesOverlay: 0,
      };
    case "covered_call":
      return {
        legs: [toLeg(nearestCall(spot * 1.1), "sell", "call", spot * 1.1)],
        sharesOverlay: 100,
      };
  }
}

export function optionRecordToLeg(c: OptionContractRecord, side: LegSide = "buy"): StrategyLeg {
  return {
    id: `${c.contract_symbol}-${Date.now().toString(36)}`,
    side,
    optionType: c.option_type,
    strike: c.strike,
    expiration: c.expiration,
    dte: c.dte,
    qty: 1,
    premium: Math.max(0.01, Number((c.mark || c.last_price || 0.5).toFixed(2))),
    iv: Math.max(0.05, Number(c.iv.toFixed(4))),
  };
}
