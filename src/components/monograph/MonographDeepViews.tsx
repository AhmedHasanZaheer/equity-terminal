"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink, Newspaper, ShieldCheck } from "lucide-react";
import type { EChartsCoreOption } from "echarts";
import type {
  BucketKey,
  CatalystTimelineItem,
  ReadingLens,
  TickerBundle,
} from "@/types/terminal";
import { computeFtdT35Deadline } from "@/lib/catalysts";
import { computeOptionsImpliedMove, simulateEarningsIvCrush } from "@/lib/earnings";
import {
  buildSecAccessionUrl,
  formatCompactNumber,
  formatCompactUsd,
  formatUsd,
} from "@/lib/format";
import { computeFloatLockupBreakdown, computePositioningTension } from "@/lib/tension";
import { EChartBox } from "../charts/EChartBox";
import { Surface3DChart } from "../charts/Surface3DChart";
import { getMonographPalette, type MonographTheme } from "./theme";
import { XRayTag } from "./XRayTag";

interface ViewCommonProps {
  bundle: TickerBundle;
  theme: MonographTheme;
  lens: ReadingLens;
  xrayMode: boolean;
}

/* ========================================================================== */
/* 1. OPTIONS, GEX & EARNINGS IV CRUSH                                        */
/* ========================================================================== */

export function MonographOptionsView({ bundle, theme, lens, xrayMode }: ViewCommonProps) {
  const pal = useMemo(() => getMonographPalette(theme), [theme]);
  const oData = bundle.options?.data;
  const manifest = bundle.manifest?.manifest;
  const rfr = bundle.market?.data?.risk_free_rate.rate_decimal ?? 0.045;
  const divY = bundle.market?.data?.quote.dividend_yield ?? 0;

  const [bucketKey, setBucketKey] = useState<BucketKey>("all");
  const [showSurface, setShowSurface] = useState(false);
  const [ivCrushPct, setIvCrushPct] = useState(35);
  const [postMovePct, setPostMovePct] = useState(0);
  const [earnStrat, setEarnStrat] = useState<"long_straddle" | "covered_call" | "cash_secured_put">(
    "covered_call",
  );

  const activeBucket = oData?.buckets[bucketKey] ?? oData?.buckets["all"];
  const filteredStrikes = useMemo(() => {
    if (!activeBucket || !oData) return [];
    const spot = oData.summary.spot;
    return activeBucket.by_strike.filter((s) => s.strike >= spot * 0.6 && s.strike <= spot * 1.5);
  }, [activeBucket, oData]);

  const gexOption = useMemo<EChartsCoreOption>(() => {
    if (!filteredStrikes.length) return {};
    return {
      backgroundColor: pal.surface,
      tooltip: {
        trigger: "axis",
        backgroundColor: pal.tooltipBg,
        borderColor: pal.tooltipBorder,
        textStyle: { color: pal.tooltipText, fontSize: 11 },
      },
      grid: { left: 52, right: 16, top: 24, bottom: 26 },
      xAxis: {
        type: "category",
        data: filteredStrikes.map((s) => `$${s.strike}`),
        axisLabel: { color: pal.muted, fontSize: 10 },
        axisLine: { lineStyle: { color: pal.border } },
      },
      yAxis: {
        type: "value",
        axisLabel: {
          color: pal.muted,
          fontSize: 10,
          formatter: (v: number) => `${(v / 1e6).toFixed(1)}M`,
        },
        splitLine: { lineStyle: { color: pal.grid } },
      },
      series: [
        {
          name: "Net GEX ($)",
          type: "bar",
          data: filteredStrikes.map((s) => ({
            value: Number(s.net_gex_usd.toFixed(0)),
            itemStyle: { color: s.net_gex_usd >= 0 ? pal.pos : pal.neg },
          })),
        },
      ],
    };
  }, [filteredStrikes, pal]);

  const impliedMove = useMemo(
    () => computeOptionsImpliedMove(oData, manifest?.earnings?.next_earnings_date),
    [oData, manifest?.earnings?.next_earnings_date],
  );

  const crushSim = useMemo(() => {
    if (!oData || !impliedMove) return null;
    return simulateEarningsIvCrush({
      strategy: earnStrat,
      contracts: oData.contracts,
      expiration: impliedMove.expiration,
      spot: oData.summary.spot,
      riskFreeRate: rfr,
      dividendYield: divY,
      postMovePct,
      ivCrushPct,
    });
  }, [oData, impliedMove, earnStrat, rfr, divY, postMovePct, ivCrushPct]);

  if (!oData) {
    return <div className="rounded border m-surface p-6 text-xs font-mono">Options data unavailable.</div>;
  }

  return (
    <div className="space-y-4" data-testid="monograph-options-view">
      {/* Dealer GEX Strike Profile */}
      <section className="rounded border m-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-editorial text-2xl text-[var(--m-ink)]">
              Dealer Net Gamma Exposure (GEX)
            </h2>
            <p className="text-xs text-[var(--m-muted)]">
              {lens === "quant"
                ? "BSM strike gamma weighted by OI × 100 × Spot² × 0.01 across expiration buckets"
                : `Net GEX ${formatCompactUsd(oData.summary.net_gex_total_usd, 2)} · Call Wall ${formatUsd(oData.summary.call_wall)} · Put Wall ${formatUsd(oData.summary.put_wall)}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
            {(["all", "dte_0_7", "dte_0_30", "monthly", "leaps"] as BucketKey[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setBucketKey(k)}
                className={`px-2 py-1 rounded border cursor-pointer ${
                  bucketKey === k
                    ? "border-[var(--m-accent)] bg-[var(--m-accent-soft)] text-[var(--m-accent)] font-semibold"
                    : "m-surface text-[var(--m-muted)]"
                }`}
              >
                {k === "all" ? "All" : k === "dte_0_7" ? "0–7d" : k === "dte_0_30" ? "0–30d" : k}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowSurface((v) => !v)}
              className="px-2 py-1 rounded border m-surface-alt text-[var(--m-ink)] hover:border-[var(--m-accent)] cursor-pointer"
            >
              {showSurface ? "Hide 3D Vol" : "3D Vol Surface"}
            </button>
          </div>
        </div>
        <XRayTag active={xrayMode} tag="yfinance_chain" timestamp={bundle.options?._meta.fetched_at} />
        <EChartBox option={gexOption} height={260} />
      </section>

      {showSurface && (
        <section className="rounded border m-surface p-4 space-y-2">
          <h3 className="font-editorial text-xl text-[var(--m-ink)]">3D Implied Volatility Surface</h3>
          <Surface3DChart
            surface={oData.surface_3d}
            metric="iv_matrix"
            camera="iso"
            minMoneyness={0.7}
            maxMoneyness={1.4}
            height={360}
          />
        </section>
      )}

      {/* Earnings Event IV Crush Simulator + Daily Strike OI Deltas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-6 rounded border m-surface p-4 space-y-3">
          <div>
            <h3 className="font-editorial text-2xl text-[var(--m-ink)]">
              Earnings Event IV Crush Simulator
            </h3>
            <p className="text-xs text-[var(--m-muted)]">
              {impliedMove
                ? `Est. Next Earnings: ${manifest?.earnings?.next_earnings_date ?? "TBD"} · Straddle Implied ±${formatUsd(impliedMove.expectedMoveUsd)} (±${impliedMove.expectedMovePct.toFixed(2)}%)`
                : "Next earnings implied move calculation"}
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
            {(
              [
                ["covered_call", "Covered Call"],
                ["cash_secured_put", "Cash-Secured Put"],
                ["long_straddle", "ATM Straddle"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setEarnStrat(k)}
                className={`px-2 py-1 rounded border cursor-pointer ${
                  earnStrat === k
                    ? "border-[var(--m-accent)] bg-[var(--m-accent-soft)] text-[var(--m-accent)] font-semibold"
                    : "m-surface text-[var(--m-muted)]"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="space-y-2 text-xs font-mono-num">
            <label className="block">
              <div className="flex justify-between mb-1">
                <span className="text-[var(--m-muted)]">Post-Earnings Move %</span>
                <span>{postMovePct >= 0 ? "+" : ""}{postMovePct}%</span>
              </div>
              <input
                type="range"
                min={-25}
                max={25}
                step={1}
                value={postMovePct}
                onChange={(e) => setPostMovePct(Number(e.target.value))}
                className="w-full accent-[var(--m-accent)] cursor-pointer"
              />
            </label>
            <label className="block">
              <div className="flex justify-between mb-1">
                <span className="text-[var(--m-muted)]">IV Crush %</span>
                <span>-{ivCrushPct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={75}
                step={5}
                value={ivCrushPct}
                onChange={(e) => setIvCrushPct(Number(e.target.value))}
                className="w-full accent-[var(--m-accent)] cursor-pointer"
              />
            </label>
          </div>

          {crushSim && (
            <div className="grid grid-cols-3 gap-2 text-xs font-mono-num pt-1">
              <div className="rounded border m-surface-alt p-2.5">
                <div className="text-[10px] text-[var(--m-muted)]">Post-Event IV</div>
                <div className="font-bold">{crushSim.postCrushIvPct.toFixed(1)}%</div>
              </div>
              <div className="rounded border m-surface-alt p-2.5">
                <div className="text-[10px] text-[var(--m-muted)]">Vega Crush</div>
                <div className={`font-bold ${crushSim.vegaCrushPnlUsd >= 0 ? "text-[var(--m-pos)]" : "text-[var(--m-neg)]"}`}>
                  {formatUsd(crushSim.vegaCrushPnlUsd)}
                </div>
              </div>
              <div className="rounded border m-surface-alt p-2.5">
                <div className="text-[10px] text-[var(--m-muted)]">Net P&L</div>
                <div className={`font-bold ${crushSim.netPnlUsd >= 0 ? "text-[var(--m-pos)]" : "text-[var(--m-neg)]"}`}>
                  {formatUsd(crushSim.netPnlUsd)}
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="lg:col-span-6 rounded border m-surface p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-editorial text-2xl text-[var(--m-ink)]">
                Daily Top Strike OI Deltas
              </h3>
              <p className="text-xs text-[var(--m-muted)]">
                {oData.oi_delta_prev_date && oData.oi_delta_curr_date
                  ? `${oData.oi_delta_prev_date} -> ${oData.oi_delta_curr_date}`
                  : `Baseline captured ${oData.oi_delta_curr_date ?? "today"} — ΔOI populates after next trading session`}
              </p>
            </div>
          </div>

          {(oData.top_oi_deltas ?? []).length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono-num">
                <thead className="border-b m-hairline text-[10px] uppercase text-[var(--m-muted)]">
                  <tr>
                    <th className="py-1.5 pr-2 text-left">Type</th>
                    <th className="py-1.5 pr-2 text-right">Strike</th>
                    <th className="py-1.5 pr-2 text-right">Curr OI</th>
                    <th className="py-1.5 text-right">Δ OI</th>
                  </tr>
                </thead>
                <tbody className="divide-y m-hairline">
                  {(oData.top_oi_deltas ?? []).map((row) => (
                    <tr key={`${row.option_type}-${row.strike}`}>
                      <td className="py-1.5 pr-2 uppercase font-semibold">{row.option_type}</td>
                      <td className="py-1.5 pr-2 text-right">{formatUsd(row.strike)}</td>
                      <td className="py-1.5 pr-2 text-right">{row.curr_oi.toLocaleString()}</td>
                      <td className={`py-1.5 text-right font-semibold ${row.delta_oi >= 0 ? "text-[var(--m-pos)]" : "text-[var(--m-neg)]"}`}>
                        {row.delta_oi >= 0 ? "+" : ""}
                        {row.delta_oi.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded border m-surface-alt p-4 text-xs font-mono text-[var(--m-muted)]">
              2-day rolling strike cache initialized cleanly (`backend/.cache/strike_oi`). Next trading day ingestion will render verified ΔOI shifts without inflating `history.json`.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/* ========================================================================== */
/* 2. MARKET STRUCTURE, TENSION GAUGE, FLOAT RING, 13F/MF & FTD T+35          */
/* ========================================================================== */

export function MonographMarketView({ bundle, theme, xrayMode }: ViewCommonProps) {
  const pal = useMemo(() => getMonographPalette(theme), [theme]);
  const ms = bundle.marketStructure?.data;
  const manifest = bundle.manifest?.manifest;
  const cik = manifest?.cik;
  const [holderView, setHolderView] = useState<"institutional" | "mutual_funds">("institutional");

  const si = ms?.short_interest;
  const instSection = ms?.institutional_holders;
  const latestShortVol = ms?.short_volume.days.at(-1)?.short_pct ?? null;
  const recentMaxFtdUsd = useMemo(() => {
    const recs = ms?.ftd.records ?? [];
    return recs.length ? Math.max(...recs.slice(-15).map((r) => r.notional_usd)) : null;
  }, [ms]);

  const tension = useMemo(
    () =>
      computePositioningTension({
        shortPctFloat: si?.short_pct_float,
        daysToCover: si?.days_to_cover,
        latestShortVolPct: latestShortVol,
        netGexTotalUsd: bundle.options?.data?.summary.net_gex_total_usd,
        pcrOi: bundle.options?.data?.summary.put_call_oi_ratio,
        recentFtdMaxUsd: recentMaxFtdUsd,
      }),
    [si, latestShortVol, bundle.options, recentMaxFtdUsd],
  );

  const totalSharesOut = bundle.sotp?.data?.shares_count ?? si?.float_shares ?? 100_000_000;
  const instSharesTotal = useMemo(() => {
    if (si?.held_pct_institutions != null) {
      return Math.round(totalSharesOut * (si.held_pct_institutions / 100));
    }
    return (instSection?.institutional ?? []).reduce((s, r) => s + r.shares, 0);
  }, [si, totalSharesOut, instSection]);

  const lockup = useMemo(
    () =>
      computeFloatLockupBreakdown({
        totalShares: totalSharesOut,
        institutionalShares: instSharesTotal,
        insiderPct: si?.held_pct_insiders ?? 0,
        drsShares: manifest?.drs_disclosure?.shares ?? 0,
      }),
    [totalSharesOut, instSharesTotal, si?.held_pct_insiders, manifest?.drs_disclosure?.shares],
  );

  const tensionOption = useMemo<EChartsCoreOption>(
    () => ({
      backgroundColor: pal.surface,
      series: [
        {
          type: "gauge",
          startAngle: 200,
          endAngle: -20,
          min: 0,
          max: 100,
          radius: "92%",
          center: ["50%", "64%"],
          animation: false,
          progress: {
            show: true,
            width: 12,
            itemStyle: {
              color: tension.score >= 72 ? pal.neg : tension.score >= 54 ? pal.accent : pal.pos,
            },
          },
          axisLine: { lineStyle: { width: 12, color: [[1, pal.border]] } },
          pointer: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          detail: {
            valueAnimation: false,
            offsetCenter: [0, "-4%"],
            fontSize: 26,
            fontWeight: "bold",
            fontFamily: "var(--font-jetbrains-mono)",
            color: pal.ink,
            formatter: "{value}",
          },
          data: [{ value: tension.score }],
        },
      ],
    }),
    [tension.score, pal],
  );

  const lockupOption = useMemo<EChartsCoreOption>(
    () => ({
      backgroundColor: pal.surface,
      tooltip: {
        trigger: "item",
        backgroundColor: pal.tooltipBg,
        borderColor: pal.tooltipBorder,
        textStyle: { color: pal.tooltipText, fontSize: 11 },
      },
      legend: { bottom: 0, textStyle: { color: pal.muted, fontSize: 10 } },
      series: [
        {
          type: "pie",
          radius: ["48%", "74%"],
          center: ["50%", "42%"],
          label: { show: false },
          itemStyle: { borderColor: pal.surface, borderWidth: 2 },
          data: [
            { name: "Institutions (13F)", value: lockup.institutionalShares, itemStyle: { color: pal.accent } },
            { name: "Insiders", value: lockup.insiderShares, itemStyle: { color: pal.neutral } },
            ...(lockup.drsShares > 0
              ? [{ name: "DRS Registered", value: lockup.drsShares, itemStyle: { color: pal.pos } }]
              : []),
            { name: "Free Float", value: lockup.freeFloatShares, itemStyle: { color: pal.border } },
          ],
        },
      ],
    }),
    [lockup, pal],
  );

  if (!ms) {
    return <div className="rounded border m-surface p-6 text-xs font-mono">Market structure unavailable.</div>;
  }

  const activeHolders = holderView === "institutional" ? instSection?.institutional ?? [] : instSection?.mutual_funds ?? [];

  return (
    <div className="space-y-4" data-testid="monograph-market-view">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-6 rounded border m-surface p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-editorial text-2xl text-[var(--m-ink)]">
                Short Interest & Positioning Tension
              </h2>
              <p className="text-xs text-[var(--m-muted)]">
                Short % Float {si?.short_pct_float?.toFixed(2) ?? "—"}% · {si?.days_to_cover?.toFixed(2) ?? "—"}d DTC · {tension.regime}
              </p>
            </div>
            <XRayTag active={xrayMode} tag="FINRA_SI + RegSHO" timestamp={si?._meta.fetched_at} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <div className="sm:col-span-5">
              <EChartBox option={tensionOption} height={155} />
            </div>
            <div className="sm:col-span-7 space-y-1.5">
              {tension.components.map((c) => (
                <div key={c.label} className="rounded border m-surface-alt px-2.5 py-1.5 text-xs flex justify-between gap-2">
                  <span className="truncate">{c.label}</span>
                  <span className="font-mono-num font-bold text-[var(--m-accent)]">{c.score}/100</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="lg:col-span-6 rounded border m-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-editorial text-2xl text-[var(--m-ink)]">Float Lockup Ring</h2>
              <p className="text-xs text-[var(--m-muted)]">
                {formatCompactNumber(lockup.totalShares, 2)} total shares out · Effective Lockup {lockup.effectiveLockupPct}%
              </p>
            </div>
            {manifest?.drs_disclosure && cik && (
              <a
                href={buildSecAccessionUrl(cik, manifest.drs_disclosure.accession)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded border border-[var(--m-pos)] bg-[var(--m-pos-soft)] px-2 py-0.5 text-[10px] font-mono text-[var(--m-pos)]"
              >
                <ShieldCheck className="h-3 w-3" />
                <span>DRS: {manifest.drs_disclosure.as_of_filing}</span>
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <div className="sm:col-span-6">
              <EChartBox option={lockupOption} height={215} />
            </div>
            <div className="sm:col-span-6 space-y-1.5 text-xs font-mono-num">
              <div className="rounded border m-surface-alt p-2 flex justify-between">
                <span>Institutions (13F)</span>
                <span>{lockup.institutionalPct}%</span>
              </div>
              <div className="rounded border m-surface-alt p-2 flex justify-between">
                <span>Insiders</span>
                <span>{lockup.insiderPct}%</span>
              </div>
              {manifest?.drs_disclosure && (
                <div className="rounded border m-surface-alt p-2 flex justify-between text-[var(--m-pos)] font-semibold">
                  <span>DRS ({formatCompactNumber(lockup.drsShares, 1)})</span>
                  <span>{lockup.drsPct}%</span>
                </div>
              )}
              <div className="rounded border m-surface-alt p-2 flex justify-between font-semibold">
                <span>Remaining Free Float</span>
                <span>{lockup.freeFloatPct}%</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Institutional Holders (13F vs Mutual Funds Toggle) + SEC FTDs T+35 */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {instSection && (
          <section className="rounded border m-surface p-4 space-y-3 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-editorial text-2xl text-[var(--m-ink)]">Top Ownership (13F vs Funds)</h3>
              <div className="inline-flex rounded border m-surface-alt p-0.5 text-[11px] font-mono">
                <button
                  type="button"
                  onClick={() => setHolderView("institutional")}
                  className={`px-2 py-1 rounded cursor-pointer ${
                    holderView === "institutional"
                      ? "bg-[var(--m-accent-soft)] text-[var(--m-accent)] font-semibold"
                      : "text-[var(--m-muted)]"
                  }`}
                >
                  Institutions (13F)
                </button>
                <button
                  type="button"
                  onClick={() => setHolderView("mutual_funds")}
                  className={`px-2 py-1 rounded cursor-pointer ${
                    holderView === "mutual_funds"
                      ? "bg-[var(--m-accent-soft)] text-[var(--m-accent)] font-semibold"
                      : "text-[var(--m-muted)]"
                  }`}
                >
                  Mutual Funds
                </button>
              </div>
            </div>
            <table className="w-full text-xs font-mono-num">
              <thead className="border-b m-hairline text-[10px] uppercase text-[var(--m-muted)]">
                <tr>
                  <th className="py-1.5 pr-2 text-left font-sans">Holder</th>
                  <th className="py-1.5 pr-2 text-right">Shares</th>
                  <th className="py-1.5 text-right">% Held</th>
                </tr>
              </thead>
              <tbody className="divide-y m-hairline">
                {activeHolders.map((h) => (
                  <tr key={h.holder}>
                    <td className="py-1.5 pr-2 font-sans truncate max-w-[200px]">{h.holder}</td>
                    <td className="py-1.5 pr-2 text-right">{formatCompactNumber(h.shares, 2)}</td>
                    <td className="py-1.5 text-right text-[var(--m-accent)]">
                      {h.pct_held != null ? `${h.pct_held.toFixed(2)}%` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <section className="rounded border m-surface p-4 space-y-3 overflow-x-auto">
          <h3 className="font-editorial text-2xl text-[var(--m-ink)]">
            SEC CNS Fails-to-Deliver & T+35 Persistence
          </h3>
          <table className="w-full text-xs font-mono-num">
            <thead className="border-b m-hairline text-[10px] uppercase text-[var(--m-muted)]">
              <tr>
                <th className="py-1.5 pr-2 text-left">Settlement</th>
                <th className="py-1.5 pr-2 text-right">Qty</th>
                <th className="py-1.5 pr-2 text-right">Notional</th>
                <th className="py-1.5 text-right">T+35 Deadline</th>
              </tr>
            </thead>
            <tbody className="divide-y m-hairline">
              {[...ms.ftd.records].reverse().slice(0, 12).map((r) => {
                const t35 = computeFtdT35Deadline(r.settlement_date);
                return (
                  <tr key={r.settlement_date}>
                    <td className="py-1.5 pr-2">{r.settlement_date}</td>
                    <td className="py-1.5 pr-2 text-right font-semibold">{r.quantity.toLocaleString()}</td>
                    <td className="py-1.5 pr-2 text-right">{formatCompactUsd(r.notional_usd, 2)}</td>
                    <td className="py-1.5 text-right">
                      <span className="rounded border m-hairline m-surface-alt px-1.5 py-0.5 text-[10px]">
                        {t35.deadlineDate} ({t35.status})
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}

/* ========================================================================== */
/* 3. FILINGS, MARGINS, SUPPLY CHAIN BENTO & NEWS TIMELINE                    */
/* ========================================================================== */

export function MonographFilingsView({ bundle, theme, xrayMode }: ViewCommonProps) {
  const pal = useMemo(() => getMonographPalette(theme), [theme]);
  const fData = bundle.fundamentals?.data;
  const sData = bundle.sotp?.data;
  const manifest = bundle.manifest?.manifest;
  const earningsHistory = bundle.market?.data?.earnings_history ?? [];
  const [newsFilter, setNewsFilter] = useState<"All" | CatalystTimelineItem["tag"]>("All");

  const margin8QOption = useMemo<EChartsCoreOption>(() => {
    const q8 = [...(fData?.quarterly_statements ?? []).slice(0, 8)].reverse();
    if (!q8.length) return {};
    return {
      backgroundColor: pal.surface,
      tooltip: {
        trigger: "axis",
        backgroundColor: pal.tooltipBg,
        borderColor: pal.tooltipBorder,
        textStyle: { color: pal.tooltipText, fontSize: 11 },
      },
      legend: { top: 0, textStyle: { color: pal.muted, fontSize: 10 } },
      grid: { left: 48, right: 42, top: 32, bottom: 24 },
      xAxis: {
        type: "category",
        data: q8.map((r) => `${r.fiscal_period} (${r.period_end.slice(2, 7)})`),
        axisLabel: { color: pal.muted, fontSize: 9.5 },
        axisLine: { lineStyle: { color: pal.border } },
      },
      yAxis: [
        { type: "value", axisLabel: { color: pal.muted, fontSize: 10 }, splitLine: { lineStyle: { color: pal.grid } } },
        { type: "value", axisLabel: { color: pal.muted, fontSize: 10, formatter: "{value}%" }, splitLine: { show: false } },
      ],
      series: [
        { name: "Rev ($M)", type: "bar", itemStyle: { color: pal.accent, opacity: 0.78 }, data: q8.map((r) => (r.revenue ? Number((r.revenue / 1e6).toFixed(1)) : null)) },
        {
          name: "Gross %",
          type: "line",
          yAxisIndex: 1,
          lineStyle: { color: pal.pos, width: 2 },
          itemStyle: { color: pal.pos },
          data: q8.map((r) => (r.revenue && r.gross_profit != null ? Number(((r.gross_profit / r.revenue) * 100).toFixed(1)) : null)),
        },
      ],
    };
  }, [fData, pal]);

  const epsOption = useMemo<EChartsCoreOption>(() => {
    if (!earningsHistory.length) return {};
    return {
      backgroundColor: pal.surface,
      tooltip: {
        trigger: "axis",
        backgroundColor: pal.tooltipBg,
        borderColor: pal.tooltipBorder,
        textStyle: { color: pal.tooltipText, fontSize: 11 },
      },
      legend: { top: 0, textStyle: { color: pal.muted, fontSize: 10 } },
      grid: { left: 44, right: 16, top: 32, bottom: 24 },
      xAxis: {
        type: "category",
        data: earningsHistory.map((e) => e.quarter),
        axisLabel: { color: pal.muted, fontSize: 10 },
        axisLine: { lineStyle: { color: pal.border } },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: pal.muted, fontSize: 10, formatter: "${value}" },
        splitLine: { lineStyle: { color: pal.grid } },
      },
      series: [
        { name: "Est", type: "bar", itemStyle: { color: pal.neutral, opacity: 0.6 }, data: earningsHistory.map((e) => e.eps_estimate ?? null) },
        {
          name: "Actual",
          type: "bar",
          data: earningsHistory.map((e) => ({
            value: e.eps_actual ?? null,
            itemStyle: { color: (e.eps_diff ?? 0) >= 0 ? pal.pos : pal.neg },
          })),
        },
      ],
    };
  }, [earningsHistory, pal]);

  const filteredNews = useMemo(() => {
    const items = bundle.news?.data ?? [];
    if (newsFilter === "All") return items.slice(0, 12);
    return items.filter((i) => i.tag === newsFilter).slice(0, 12);
  }, [bundle.news?.data, newsFilter]);

  if (!fData) {
    return <div className="rounded border m-surface p-6 text-xs font-mono">Fundamentals unavailable.</div>;
  }

  return (
    <div className="space-y-4" data-testid="monograph-filings-view">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded border m-surface p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-2xl text-[var(--m-ink)]">8-Quarter Revenue & Gross Margin %</h2>
            <XRayTag active={xrayMode} tag="XBRL Revenues" accession={bundle.fundamentals?._meta.filing_accession} />
          </div>
          <EChartBox option={margin8QOption} height={240} />
        </section>

        <section className="rounded border m-surface p-4 space-y-2">
          <h2 className="font-editorial text-2xl text-[var(--m-ink)]">EPS Surprise History</h2>
          {earningsHistory.length > 0 ? (
            <EChartBox option={epsOption} height={240} />
          ) : (
            <div className="h-[240px] flex items-center justify-center text-xs font-mono text-[var(--m-muted)]">
              No quarterly EPS history available.
            </div>
          )}
        </section>
      </div>

      {/* 4-Card Supply Chain & Ecosystem Bento */}
      {manifest?.supply_chain_shield && (
        <section className="rounded border m-surface p-4 space-y-3">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--m-accent)]">
              4-Pillar Supply Chain & Ecosystem Bento
            </div>
            <h2 className="font-editorial text-2xl text-[var(--m-ink)]">{manifest.supply_chain_shield.title}</h2>
            <p className="text-xs text-[var(--m-muted)]">{manifest.supply_chain_shield.summary}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded border m-surface-alt p-3 space-y-1.5">
              <div className="text-[10px] font-mono uppercase text-[var(--m-muted)]">1. Revenue Segments</div>
              {(sData?.revenue_segments ?? []).map((seg) => (
                <div key={seg.name} className="flex justify-between">
                  <span>{seg.name}</span>
                  <span className="font-mono-num font-semibold text-[var(--m-accent)]">{formatCompactUsd(seg.revenue_usd, 1)}</span>
                </div>
              ))}
            </div>
            <div className="rounded border m-surface-alt p-3 space-y-1.5">
              <div className="text-[10px] font-mono uppercase text-[var(--m-muted)]">2. Vendor Concentration</div>
              {(manifest.supply_chain_shield.vendors ?? []).map((v) => (
                <div key={v.name} className="flex justify-between gap-2">
                  <span className="truncate">{v.name}</span>
                  <span className="font-mono text-[10px] text-[var(--m-accent)] shrink-0">{v.concentration_risk}</span>
                </div>
              ))}
            </div>
            <div className="rounded border m-surface-alt p-3 space-y-1.5">
              <div className="text-[10px] font-mono uppercase text-[var(--m-muted)]">3. Tariff & Supply Factors</div>
              {manifest.supply_chain_shield.factors.map((f) => (
                <div key={f.category} className="flex justify-between gap-2">
                  <span className="truncate">{f.category}</span>
                  <span className="font-mono text-[10px] font-semibold shrink-0">{f.exposure_level}</span>
                </div>
              ))}
            </div>
            <div className="rounded border m-surface-alt p-3 space-y-1.5">
              <div className="text-[10px] font-mono uppercase text-[var(--m-muted)]">4. Footprint Metrics</div>
              {(manifest.supply_chain_shield.footprint_metrics ?? []).map((fm) => (
                <div key={fm.label} className="flex justify-between gap-2">
                  <span className="truncate">{fm.label}</span>
                  <span className="font-mono-num font-semibold text-[var(--m-accent)] shrink-0">{fm.value}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* News & Catalyst Timeline + Form 4 Insiders */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 rounded border m-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Newspaper className="h-4 w-4 text-[var(--m-accent)]" />
              <h3 className="font-editorial text-2xl text-[var(--m-ink)]">News & Catalyst Timeline</h3>
            </div>
            <div className="flex flex-wrap gap-1 text-[11px] font-mono">
              {(["All", "Filing", "Insider", "Earnings", "News"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setNewsFilter(t)}
                  className={`px-2 py-0.5 rounded border cursor-pointer ${
                    newsFilter === t
                      ? "border-[var(--m-accent)] bg-[var(--m-accent-soft)] text-[var(--m-accent)] font-semibold"
                      : "m-surface text-[var(--m-muted)]"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div className="max-h-[280px] overflow-y-auto divide-y m-hairline">
            {filteredNews.map((item) => (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start justify-between gap-2 py-2.5 hover:bg-[var(--m-surface-2)] px-1"
              >
                <div className="min-w-0">
                  <div className="text-[10px] font-mono text-[var(--m-muted)]">
                    [{item.tag}] · {item.published_at.slice(0, 10)} · {item.source}
                  </div>
                  <div className="text-xs font-medium text-[var(--m-ink)] line-clamp-2">{item.title}</div>
                </div>
                <ExternalLink className="h-3.5 w-3.5 text-[var(--m-muted)] shrink-0 mt-1" />
              </a>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 rounded border m-surface p-4 space-y-3 overflow-x-auto">
          <h3 className="font-editorial text-2xl text-[var(--m-ink)]">SEC Form 4 Insiders</h3>
          <table className="w-full text-xs font-mono-num">
            <thead className="border-b m-hairline text-[10px] uppercase text-[var(--m-muted)]">
              <tr>
                <th className="py-1.5 pr-2 text-left font-sans">Insider</th>
                <th className="py-1.5 pr-2">Code</th>
                <th className="py-1.5 text-right">Shares</th>
              </tr>
            </thead>
            <tbody className="divide-y m-hairline">
              {fData.insider_transactions.slice(0, 10).map((tx, i) => (
                <tr key={`${tx.accession}-${i}`}>
                  <td className="py-1.5 pr-2 font-sans truncate max-w-[160px]">{tx.owner_name}</td>
                  <td className="py-1.5 pr-2 text-center font-semibold">{tx.transaction_code}</td>
                  <td className="py-1.5 text-right">{formatCompactNumber(tx.shares, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
