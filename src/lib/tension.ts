export interface TensionComponent {
  label: string;
  score: number;
  weight: number;
  detail: string;
}

export interface PositioningTensionResult {
  score: number;
  regime: "Low Compression" | "Balanced" | "Elevated Tension" | "Extreme Squeeze Setup";
  components: TensionComponent[];
}

export interface FloatLockupBreakdown {
  totalShares: number;
  institutionalShares: number;
  insiderShares: number;
  drsShares: number;
  freeFloatShares: number;
  institutionalPct: number;
  insiderPct: number;
  drsPct: number;
  freeFloatPct: number;
  effectiveLockupPct: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Weighted 0-100 Positioning Tension Gauge using only available live sub-feeds. */
export function computePositioningTension(params: {
  shortPctFloat?: number | null;
  daysToCover?: number | null;
  latestShortVolPct?: number | null;
  netGexTotalUsd?: number | null;
  pcrOi?: number | null;
  recentFtdMaxUsd?: number | null;
}): PositioningTensionResult {
  const components: TensionComponent[] = [];

  if (params.shortPctFloat != null && Number.isFinite(params.shortPctFloat)) {
    const score = clamp((params.shortPctFloat / 28) * 100, 0, 100);
    components.push({
      label: "Short % Float",
      score: Math.round(score),
      weight: 0.3,
      detail: `${params.shortPctFloat.toFixed(1)}% of float short`,
    });
  }

  if (params.daysToCover != null && Number.isFinite(params.daysToCover)) {
    const score = clamp((params.daysToCover / 10) * 100, 0, 100);
    components.push({
      label: "Days to Cover",
      score: Math.round(score),
      weight: 0.15,
      detail: `${params.daysToCover.toFixed(2)}d short ratio`,
    });
  }

  if (params.latestShortVolPct != null && Number.isFinite(params.latestShortVolPct)) {
    const score = clamp(((params.latestShortVolPct - 30) / 35) * 100, 0, 100);
    components.push({
      label: "FINRA Short Vol%",
      score: Math.round(score),
      weight: 0.2,
      detail: `${params.latestShortVolPct.toFixed(1)}% daily off-exchange/RegSHO`,
    });
  }

  if (params.netGexTotalUsd != null && Number.isFinite(params.netGexTotalUsd)) {
    // Negative Net GEX amplifies spot volatility (short gamma); positive pins spot.
    const magM = Math.min(Math.abs(params.netGexTotalUsd) / 20_000_000, 1);
    const score = params.netGexTotalUsd < 0 ? 60 + 40 * magM : 45 - 30 * magM;
    components.push({
      label: "Dealer Gamma Regime",
      score: Math.round(clamp(score, 0, 100)),
      weight: 0.2,
      detail: params.netGexTotalUsd < 0 ? "Negative GEX (Volatility Expansion)" : "Positive GEX (Dealer Pinning)",
    });
  }

  if (params.recentFtdMaxUsd != null && Number.isFinite(params.recentFtdMaxUsd)) {
    const score = clamp((params.recentFtdMaxUsd / 5_000_000) * 100, 0, 100);
    components.push({
      label: "FTD Spike Pressure",
      score: Math.round(score),
      weight: 0.15,
      detail: `$${(params.recentFtdMaxUsd / 1e6).toFixed(2)}M peak FTD notional`,
    });
  }

  if (components.length === 0) {
    return { score: 50, regime: "Balanced", components: [] };
  }

  const totalW = components.reduce((s, c) => s + c.weight, 0);
  const weighted = components.reduce((s, c) => s + c.score * (c.weight / totalW), 0);
  const score = Math.round(clamp(weighted, 0, 100));

  let regime: PositioningTensionResult["regime"] = "Balanced";
  if (score >= 72) regime = "Extreme Squeeze Setup";
  else if (score >= 54) regime = "Elevated Tension";
  else if (score < 32) regime = "Low Compression";

  return { score, regime, components };
}

/**
 * Guardrail #2 compliant Float Lockup Ring breakdown:
 * Uses totalShares as the single consistent denominator and clamps Remaining Free Float >= 0.
 */
export function computeFloatLockupBreakdown(params: {
  totalShares: number;
  institutionalShares: number;
  insiderPct?: number | null;
  drsShares?: number | null;
}): FloatLockupBreakdown {
  const total = Math.max(1, params.totalShares || 1);
  const inst = clamp(params.institutionalShares || 0, 0, total);
  const rawInsider = clamp(params.insiderPct ?? 0, 0, 100);
  const insiderShares = Math.min(total - inst, Math.round(total * (rawInsider / 100)));
  const remainingAfterInstIns = Math.max(0, total - inst - insiderShares);
  const drsShares = Math.min(remainingAfterInstIns, Math.max(0, params.drsShares ?? 0));
  const freeFloatShares = Math.max(0, total - inst - insiderShares - drsShares);

  const pct = (v: number) => Number(((v / total) * 100).toFixed(1));
  const institutionalPct = pct(inst);
  const insiderPct = pct(insiderShares);
  const drsPct = pct(drsShares);
  const freeFloatPct = Number(Math.max(0, 100 - institutionalPct - insiderPct - drsPct).toFixed(1));
  const effectiveLockupPct = Number(clamp(institutionalPct + insiderPct + drsPct, 0, 100).toFixed(1));

  return {
    totalShares: total,
    institutionalShares: inst,
    insiderShares,
    drsShares,
    freeFloatShares,
    institutionalPct,
    insiderPct,
    drsPct,
    freeFloatPct,
    effectiveLockupPct,
  };
}
