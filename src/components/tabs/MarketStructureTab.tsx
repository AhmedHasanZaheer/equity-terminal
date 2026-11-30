"use client";

import React, { useMemo, useState } from "react";
import { ExternalLink, ShieldCheck } from "lucide-react";
import type { EChartsCoreOption } from "echarts";
import type { ReadingLens, TickerBundle } from "@/types/terminal";
import { buildSecAccessionUrl, formatCompactNumber, formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { computeFtdT35Deadline } from "@/lib/catalysts";
import { computeFloatLockupBreakdown, computePositioningTension } from "@/lib/tension";
import { ProvenancePill, type ProvenanceInspectTarget } from "../ProvenancePill";
import { EChartBox } from "../charts/EChartBox";

interface MarketStructureTabProps {
  bundle: TickerBundle;
  lens?: ReadingLens;
  onInspectProvenance: (target: ProvenanceInspectTarget) => void;
}

export function MarketStructureTab({ bundle, lens = "thesis", onInspectProvenance }: MarketStructureTabProps) {
  const ms = bundle.marketStructure?.data;
  const manifest = bundle.manifest?.manifest;
  const cik = manifest?.cik;
  const [holderView, setHolderView] = useState<"institutional" | "mutual_funds">("institutional");

  const si = ms?.short_interest;
  const instSection = ms?.institutional_holders;
  const latestShortVol = ms?.short_volume.days.at(-1)?.short_pct ?? null;
  const recentMaxFtdUsd = useMemo(() => {
    const recs = ms?.ftd.records ?? [];
    if (recs.length === 0) return null;
    return Math.max(...recs.slice(-15).map((r) => r.notional_usd));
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
    if (si?.held_pct_institutions !== null && si?.held_pct_institutions !== undefined) {
      return Math.round(totalSharesOut * (si.held_pct_institutions / 100));
    }
    return (instSection?.institutional ?? []).reduce((s, r) => s + r.shares, 0);
  }, [si, totalSharesOut, instSection]);

  const floatLockup = useMemo(
    () =>
      computeFloatLockupBreakdown({
        totalShares: totalSharesOut,
        institutionalShares: instSharesTotal,
        insiderPct: si?.held_pct_insiders ?? 0,
        drsShares: manifest?.drs_disclosure?.shares ?? 0,
      }),
    [totalSharesOut, instSharesTotal, si?.held_pct_insiders, manifest?.drs_disclosure?.shares],
  );

  const lockupOption = useMemo<EChartsCoreOption>(() => {
    const segs = [
      { name: "Institutions (13F)", value: floatLockup.institutionalShares, itemStyle: { color: "#F59E0B" } },
      { name: "Insiders", value: floatLockup.insiderShares, itemStyle: { color: "#38BDF8" } },
      ...(floatLockup.drsShares > 0
        ? [{ name: "DRS Registered", value: floatLockup.drsShares, itemStyle: { color: "#10B981" } }]
        : []),
      { name: "Remaining Free Float", value: floatLockup.freeFloatShares, itemStyle: { color: "#374151" } },
    ];
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "item",
        backgroundColor: "#111317",
        borderColor: "#262C36",
        textStyle: { color: "#F3F4F6", fontSize: 11 },
        formatter: (p: { name?: string; value?: number; percent?: number }) =>
          `${p.name ?? ""}: <b>${formatCompactNumber(p.value ?? 0, 2)} sh</b> (${p.percent ?? 0}%)`,
      },
      legend: {
        bottom: 0,
        textStyle: { color: "#9CA3AF", fontSize: 10 },
      },
      series: [
        {
          type: "pie",
          radius: ["48%", "74%"],
          center: ["50%", "42%"],
          avoidLabelOverlap: true,
          label: { show: false },
          itemStyle: { borderColor: "#090A0C", borderWidth: 2 },
          data: segs,
        },
      ],
    };
  }, [floatLockup]);

  const tensionGaugeOption = useMemo<EChartsCoreOption>(
    () => ({
      backgroundColor: "transparent",
      series: [
        {
          type: "gauge",
          startAngle: 200,
          endAngle: -20,
          min: 0,
          max: 100,
          radius: "92%",
          center: ["50%", "64%"],
          progress: {
            show: true,
            width: 12,
            itemStyle: {
              color:
                tension.score >= 72
                  ? "#F43F5E"
                  : tension.score >= 54
                    ? "#F59E0B"
                    : "#10B981",
            },
          },
          axisLine: { lineStyle: { width: 12, color: [[1, "#1F242D"]] } },
          pointer: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          animation: false,
          detail: {
            valueAnimation: false,
            offsetCenter: [0, "-4%"],
            fontSize: 26,
            fontWeight: "bold",
            fontFamily: "var(--font-jetbrains-mono)",
            color: "#F3F4F6",
            formatter: "{value}",
          },
          data: [{ value: tension.score }],
        },
      ],
    }),
    [tension.score],
  );

  const shortOption = useMemo<EChartsCoreOption>(() => {
    const days = ms?.short_volume.days ?? [];
    if (days.length === 0) return {};
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
      },
      legend: { top: 2, textStyle: { color: "#94A3B8", fontSize: 11 } },
      grid: { left: 54, right: 48, top: 36, bottom: 28 },
      xAxis: {
        type: "category",
        data: days.map((d) => d.date.slice(5)),
        axisLabel: { color: "#94A3B8", fontSize: 10 },
      },
      yAxis: [
        {
          type: "value",
          name: "Shares (M)",
          nameTextStyle: { color: "#94A3B8", fontSize: 10 },
          axisLabel: { color: "#94A3B8", fontSize: 10 },
          splitLine: { lineStyle: { color: "#1E293B" } },
        },
        {
          type: "value",
          name: "Short %",
          min: 0,
          max: 100,
          nameTextStyle: { color: "#F59E0B", fontSize: 10 },
          axisLabel: { color: "#F59E0B", fontSize: 10, formatter: "{value}%" },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "Short Volume (M)",
          type: "bar",
          stack: "vol",
          itemStyle: { color: "#EF4444" },
          data: days.map((d) => Number((d.short_volume / 1e6).toFixed(2))),
        },
        {
          name: "Non-Short Vol (M)",
          type: "bar",
          stack: "vol",
          itemStyle: { color: "#334155" },
          data: days.map((d) => Number((Math.max(0, d.total_volume - d.short_volume) / 1e6).toFixed(2))),
        },
        {
          name: "Short %",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          lineStyle: { color: "#F59E0B", width: 2 },
          itemStyle: { color: "#F59E0B" },
          data: days.map((d) => d.short_pct),
        },
      ],
    };
  }, [ms]);

  const atsOption = useMemo<EChartsCoreOption>(() => {
    const weeks = ms?.ats_dark_pools.weekly_totals ?? [];
    if (weeks.length === 0) return {};
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
      },
      grid: { left: 52, right: 16, top: 24, bottom: 28 },
      xAxis: {
        type: "category",
        data: weeks.map((w) => w.week_start_date.slice(5)),
        axisLabel: { color: "#94A3B8", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        name: "ATS Shares (M)",
        nameTextStyle: { color: "#94A3B8", fontSize: 10 },
        axisLabel: { color: "#94A3B8", fontSize: 10 },
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: [
        {
          name: "Weekly ATS Shares (M)",
          type: "bar",
          itemStyle: { color: "#F59E0B", borderRadius: [3, 3, 0, 0] },
          data: weeks.map((w) => Number((w.total_shares / 1e6).toFixed(2))),
        },
      ],
    };
  }, [ms]);

  const ftdOption = useMemo<EChartsCoreOption>(() => {
    const recs = ms?.ftd.records ?? [];
    if (recs.length === 0) return {};
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
      },
      grid: { left: 54, right: 18, top: 24, bottom: 28 },
      xAxis: {
        type: "category",
        data: recs.map((r) => r.settlement_date.slice(5)),
        axisLabel: { color: "#94A3B8", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        name: "Fail Shares (K)",
        nameTextStyle: { color: "#94A3B8", fontSize: 10 },
        axisLabel: { color: "#94A3B8", fontSize: 10 },
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: [
        {
          name: "FTD Quantity (K)",
          type: "bar",
          itemStyle: { color: "#A855F7", borderRadius: [3, 3, 0, 0] },
          data: recs.map((r) => Number((r.quantity / 1e3).toFixed(1))),
        },
      ],
    };
  }, [ms]);

  if (!ms) {
    return (
      <div className="rounded-xl border border-[#1F242D] bg-[#111317] p-8 text-center text-xs font-mono text-slate-400">
        Market structure snapshot unavailable.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Row 0: Bi-Monthly Short Interest Strip + Tension Gauge + Float Lockup Ring */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section
          data-testid="short-interest-tension-card"
          className="lg:col-span-6 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-gray-100">
                Bi-Monthly Short Interest & Positioning Tension
              </h2>
              <p className="text-xs text-gray-400">
                {lens === "quant"
                  ? "Composite 0–100 score weighting Short% Float, DTC, RegSHO Short%, Net GEX & FTD peaks"
                  : "How tightly coiled short interest and options dealer gamma are relative to tradable float"}
              </p>
            </div>
            <ProvenancePill
              label="Exchange Short Interest"
              meta={si?._meta}
              cik={cik}
              onInspect={onInspectProvenance}
              compact
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2.5">
              <div className="text-[10px] uppercase text-gray-500">Short % Float</div>
              <div className="font-mono-num text-base font-bold text-amber-300 mt-0.5">
                {si?.short_pct_float !== null && si?.short_pct_float !== undefined
                  ? `${si.short_pct_float.toFixed(2)}%`
                  : "—"}
              </div>
            </div>
            <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2.5">
              <div className="text-[10px] uppercase text-gray-500">Shares Short</div>
              <div className="font-mono-num text-base font-bold text-gray-100 mt-0.5">
                {si?.shares_short ? formatCompactNumber(si.shares_short, 2) : "—"}
              </div>
            </div>
            <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2.5">
              <div className="text-[10px] uppercase text-gray-500">Days to Cover</div>
              <div className="font-mono-num text-base font-bold text-gray-100 mt-0.5">
                {si?.days_to_cover !== null && si?.days_to_cover !== undefined
                  ? `${si.days_to_cover.toFixed(2)}d`
                  : "—"}
              </div>
            </div>
            <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2.5">
              <div className="text-[10px] uppercase text-gray-500">SI As-Of Date</div>
              <div className="font-mono-num text-xs font-semibold text-gray-200 mt-1">
                {si?.settlement_date ?? "Latest"}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center pt-1">
            <div className="sm:col-span-5 flex flex-col items-center">
              <EChartBox option={tensionGaugeOption} height={155} />
              <span
                className={`-mt-2 rounded border px-2 py-0.5 text-[10px] font-mono font-semibold ${
                  tension.score >= 72
                    ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                    : tension.score >= 54
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                      : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                }`}
              >
                {tension.regime}
              </span>
            </div>
            <div className="sm:col-span-7 space-y-1.5">
              {tension.components.map((comp) => (
                <div
                  key={comp.label}
                  className="rounded border border-[#1F242D] bg-[#090A0C] px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-gray-200">{comp.label}</div>
                    <div className="text-[10px] text-gray-500 truncate">{comp.detail}</div>
                  </div>
                  <span className="font-mono-num font-bold text-amber-300 shrink-0">
                    {comp.score}/100
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Float Lockup Ring (Guardrail #2 compliant) */}
        <section
          data-testid="float-lockup-card"
          className="lg:col-span-6 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-gray-100">
                Float Lockup & Capital Ownership Ring
              </h2>
              <p className="text-xs text-gray-400">
                Single denominator: {formatCompactNumber(floatLockup.totalShares, 2)} total shares out · Effective Lockup{" "}
                <span className="font-mono-num text-amber-300 font-semibold">
                  {floatLockup.effectiveLockupPct}%
                </span>
              </p>
            </div>
            {manifest?.drs_disclosure && cik && (
              <a
                href={buildSecAccessionUrl(cik, manifest.drs_disclosure.accession)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-mono text-emerald-300 hover:underline"
              >
                <ShieldCheck className="h-3 w-3" />
                <span>DRS: {manifest.drs_disclosure.as_of_filing}</span>
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
            <div className="sm:col-span-6">
              <EChartBox option={lockupOption} height={225} />
            </div>
            <div className="sm:col-span-6 space-y-2 text-xs font-mono-num">
              <div className="rounded border border-[#1F242D] bg-[#090A0C] p-2.5 flex items-center justify-between">
                <span className="text-amber-300">Institutions (13F)</span>
                <span className="text-gray-100">
                  {formatCompactNumber(floatLockup.institutionalShares, 1)} ({floatLockup.institutionalPct}%)
                </span>
              </div>
              <div className="rounded border border-[#1F242D] bg-[#090A0C] p-2.5 flex items-center justify-between">
                <span className="text-sky-300">Insiders</span>
                <span className="text-gray-100">
                  {formatCompactNumber(floatLockup.insiderShares, 1)} ({floatLockup.insiderPct}%)
                </span>
              </div>
              {manifest?.drs_disclosure && (
                <div className="rounded border border-emerald-500/30 bg-emerald-500/5 p-2.5 space-y-0.5">
                  <div className="flex items-center justify-between">
                    <span className="text-emerald-300">Computershare DRS</span>
                    <span className="text-gray-100 font-semibold">
                      {formatCompactNumber(floatLockup.drsShares, 1)} ({floatLockup.drsPct}%)
                    </span>
                  </div>
                  <div className="font-sans text-[10px] text-gray-400">
                    As of {manifest.drs_disclosure.as_of_filing}
                  </div>
                </div>
              )}
              <div className="rounded border border-[#1F242D] bg-[#090A0C] p-2.5 flex items-center justify-between">
                <span className="text-gray-300">Remaining Free Float</span>
                <span className="text-gray-100 font-semibold">
                  {formatCompactNumber(floatLockup.freeFloatShares, 1)} ({floatLockup.freeFloatPct}%)
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Row 1: FINRA Short Volume + FINRA Weekly ATS Dark Pools */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">FINRA RegSHO Daily Short Sale Volume</h2>
              <p className="text-xs text-slate-400">
                Trailing {ms.short_volume.days.length} trading days off-exchange TRF/ADF reported short flow
              </p>
            </div>
            <ProvenancePill
              label="FINRA Daily Short Volume"
              meta={ms.short_volume._meta}
              cik={cik}
              onInspect={onInspectProvenance}
            />
          </div>

          {ms.short_volume.days.length > 0 ? (
            <>
              <EChartBox option={shortOption} height={260} />
              <div className="overflow-x-auto max-h-52 overflow-y-auto">
                <table className="w-full text-xs text-left font-mono-num">
                  <thead className="sticky top-0 bg-[#171B22] border-b border-[#1F242D] text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="py-1.5 pr-2">Date</th>
                      <th className="py-1.5 pr-2 text-right">Short Vol</th>
                      <th className="py-1.5 pr-2 text-right">Exempt</th>
                      <th className="py-1.5 pr-2 text-right">Total Vol</th>
                      <th className="py-1.5 text-right">Short %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F242D]">
                    {[...ms.short_volume.days].reverse().map((d) => (
                      <tr key={d.date} className="hover:bg-slate-800/30">
                        <td className="py-1.5 pr-2 text-slate-300">{d.date}</td>
                        <td className="py-1.5 pr-2 text-right text-rose-300">{formatCompactNumber(d.short_volume, 2)}</td>
                        <td className="py-1.5 pr-2 text-right text-slate-400">{formatCompactNumber(d.short_exempt_volume, 1)}</td>
                        <td className="py-1.5 pr-2 text-right text-slate-200">{formatCompactNumber(d.total_volume, 2)}</td>
                        <td className="py-1.5 text-right text-amber-300 font-semibold">{formatPct(d.short_pct, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="text-xs font-mono text-slate-500 py-8 text-center">No FINRA short volume data.</div>
          )}
        </section>

        <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">FINRA Weekly ATS (Dark Pool) Venues</h2>
              <p className="text-xs text-slate-400">
                Weekly dark pool volume trend & latest week per-MPID venue share
              </p>
            </div>
            <ProvenancePill
              label="FINRA Weekly ATS"
              meta={ms.ats_dark_pools._meta}
              cik={cik}
              onInspect={onInspectProvenance}
            />
          </div>

          {ms.ats_dark_pools.weekly_totals.length > 0 ? (
            <>
              <EChartBox option={atsOption} height={260} />
              <div className="overflow-x-auto max-h-52 overflow-y-auto">
                <table className="w-full text-xs text-left font-mono-num">
                  <thead className="sticky top-0 bg-[#171B22] border-b border-[#1F242D] text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="py-1.5 pr-2">MPID</th>
                      <th className="py-1.5 pr-2">ATS Venue</th>
                      <th className="py-1.5 pr-2 text-right">Shares</th>
                      <th className="py-1.5 pr-2 text-right">Trades</th>
                      <th className="py-1.5 text-right">Share %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F242D]">
                    {ms.ats_dark_pools.venue_breakdown.slice(0, 15).map((v) => (
                      <tr key={`${v.week_start_date}-${v.mpid}`} className="hover:bg-slate-800/30">
                        <td className="py-1.5 pr-2 font-semibold text-amber-300">{v.mpid}</td>
                        <td className="py-1.5 pr-2 font-sans text-slate-300 truncate max-w-[180px]">{v.market_participant_name}</td>
                        <td className="py-1.5 pr-2 text-right text-slate-100">{formatCompactNumber(v.total_shares, 2)}</td>
                        <td className="py-1.5 pr-2 text-right text-slate-400">{v.total_trades.toLocaleString()}</td>
                        <td className="py-1.5 text-right text-emerald-300">
                          {v.share_of_ats_pct !== null && v.share_of_ats_pct !== undefined
                            ? formatPct(v.share_of_ats_pct, 1)
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="text-xs font-mono text-slate-500 py-8 text-center">No FINRA ATS data.</div>
          )}
        </section>
      </div>

      {/* Row 2: SEC CNS Fails-to-Deliver + OCC Daily FLEX Open Interest */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">SEC CNS Fails-to-Deliver (FTDs)</h2>
              <p className="text-xs text-slate-400">Latest half-month SEC CNS settlement failure disclosures</p>
            </div>
            <ProvenancePill
              label="SEC CNS Fails-to-Deliver"
              meta={ms.ftd._meta}
              cik={cik}
              onInspect={onInspectProvenance}
            />
          </div>

          {ms.ftd.records.length > 0 ? (
            <>
              <EChartBox option={ftdOption} height={240} />
              <div className="overflow-x-auto max-h-52 overflow-y-auto">
                <table className="w-full text-xs text-left font-mono-num">
                  <thead className="sticky top-0 bg-[#111317] border-b border-[#1F242D] text-[10px] uppercase text-gray-400">
                    <tr>
                      <th className="py-1.5 pr-2">Settlement Date</th>
                      <th className="py-1.5 pr-2 text-right">Fail Qty</th>
                      <th className="py-1.5 pr-2 text-right">Price</th>
                      <th className="py-1.5 pr-2 text-right">Notional</th>
                      <th className="py-1.5 text-right">T+35 Persistence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F242D]">
                    {[...ms.ftd.records].reverse().map((r) => {
                      const t35 = computeFtdT35Deadline(r.settlement_date);
                      const t35Cls =
                        t35.status === "IMMINENT"
                          ? "border-amber-500/45 bg-amber-500/15 text-amber-300"
                          : t35.status === "ACTIVE"
                            ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                            : "border-[#1F242D] bg-[#090A0C] text-gray-500";
                      return (
                        <tr key={r.settlement_date} className="hover:bg-[#171B22]">
                          <td className="py-1.5 pr-2 text-gray-300 whitespace-nowrap">{r.settlement_date}</td>
                          <td className="py-1.5 pr-2 text-right text-amber-300 font-semibold">
                            {r.quantity.toLocaleString()}
                          </td>
                          <td className="py-1.5 pr-2 text-right text-gray-300">{formatUsd(r.price)}</td>
                          <td className="py-1.5 pr-2 text-right text-gray-100">{formatCompactUsd(r.notional_usd, 2)}</td>
                          <td className="py-1.5 text-right whitespace-nowrap">
                            <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] ${t35Cls}`}>
                              {t35.deadlineDate} ({t35.status})
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="text-xs font-mono text-slate-500 py-8 text-center">No FTD records in recent SEC archives.</div>
          )}
        </section>

        <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">OCC Daily Equity FLEX Open Interest</h2>
              <p className="text-xs text-slate-400">
                Institutional custom FLEX blocks ({ms.occ_flex.report_date ?? "latest"}) · Synthetic C+P combos auto-flagged
              </p>
            </div>
            <ProvenancePill
              label="OCC FLEX Report"
              meta={ms.occ_flex._meta}
              cik={cik}
              onInspect={onInspectProvenance}
            />
          </div>

          {ms.occ_flex.records.length > 0 ? (
            <div className="overflow-x-auto max-h-[468px] overflow-y-auto">
              <table className="w-full text-xs text-left font-mono-num">
                <thead className="sticky top-0 bg-[#171B22] border-b border-[#1F242D] text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="py-1.5 pr-2">Expiry</th>
                    <th className="py-1.5 pr-2">Style</th>
                    <th className="py-1.5 pr-2">Type</th>
                    <th className="py-1.5 pr-2 text-right">Strike</th>
                    <th className="py-1.5 pr-2 text-right">Mark</th>
                    <th className="py-1.5 pr-2 text-right">OI</th>
                    <th className="py-1.5 pr-2 text-right">Notional</th>
                    <th className="py-1.5 text-right">Combo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F242D]">
                  {ms.occ_flex.records.slice(0, 60).map((rec, idx) => (
                    <tr key={`${rec.raw_symbol}-${rec.expiration}-${rec.strike}-${rec.option_type}-${idx}`} className="hover:bg-slate-800/30">
                      <td className="py-1.5 pr-2 text-slate-300 whitespace-nowrap">{rec.expiration}</td>
                      <td className="py-1.5 pr-2 text-slate-400">{rec.style}</td>
                      <td className="py-1.5 pr-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            rec.option_type === "C"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-rose-500/15 text-rose-300"
                          }`}
                        >
                          {rec.option_type}
                        </span>
                      </td>
                      <td className="py-1.5 pr-2 text-right text-slate-100">{formatUsd(rec.strike, 3)}</td>
                      <td className="py-1.5 pr-2 text-right text-slate-300">{rec.mark_price.toFixed(4)}</td>
                      <td className="py-1.5 pr-2 text-right font-semibold text-slate-100">{rec.open_interest.toLocaleString()}</td>
                      <td className="py-1.5 pr-2 text-right text-slate-300">{formatCompactUsd(rec.notional_oi_usd, 1)}</td>
                      <td className="py-1.5 text-right">
                        {rec.paired_combo_id ? (
                          <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                            {rec.paired_combo_id}
                          </span>
                        ) : (
                          <span className="text-slate-600">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-xs font-mono text-slate-500 py-8 text-center">
              No active OCC FLEX blocks reported for {ms.ticker} on {ms.occ_flex.report_date ?? "latest session"}.
            </div>
          )}
        </section>
      </div>

      {/* Row 3: Top Holders Table (Guardrail #1: strictly separated 13F Institutions vs Mutual Funds toggle) */}
      {instSection && (
        <section
          data-testid="institutional-holders-card"
          className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-gray-100">
                Top Ownership Concentration ({holderView === "institutional" ? "13F Institutions" : "Mutual Funds"})
              </h2>
              <p className="text-xs text-gray-400">
                Strictly separated 13F institutional managers vs mutual funds (zero parent/subsidiary double-counting)
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div
                role="group"
                aria-label="Holder Category Toggle"
                data-testid="holder-toggle-pills"
                className="inline-flex rounded-lg border border-[#1F242D] bg-[#090A0C] p-0.5 text-[11px] font-mono"
              >
                <button
                  type="button"
                  onClick={() => setHolderView("institutional")}
                  className={`px-2.5 py-1 rounded cursor-pointer ${
                    holderView === "institutional"
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                      : "text-gray-400 hover:text-gray-200 border border-transparent"
                  }`}
                >
                  Institutions (13F) ({instSection.institutional.length})
                </button>
                <button
                  type="button"
                  onClick={() => setHolderView("mutual_funds")}
                  className={`px-2.5 py-1 rounded cursor-pointer ${
                    holderView === "mutual_funds"
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                      : "text-gray-400 hover:text-gray-200 border border-transparent"
                  }`}
                >
                  Mutual Funds ({instSection.mutual_funds.length})
                </button>
              </div>
              <ProvenancePill
                label="SEC 13F / N-PORT Holders"
                meta={instSection._meta}
                cik={cik}
                onInspect={onInspectProvenance}
                compact
              />
            </div>
          </div>

          {(() => {
            const activeRows =
              holderView === "institutional" ? instSection.institutional : instSection.mutual_funds;
            if (activeRows.length === 0) {
              return (
                <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] py-6 text-center text-xs font-mono text-gray-500">
                  No {holderView === "institutional" ? "13F institutional" : "mutual fund"} rows returned for {ms.ticker}.
                </div>
              );
            }
            return (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left font-mono-num">
                  <thead className="border-b border-[#1F242D] text-[10px] uppercase text-gray-500">
                    <tr>
                      <th className="py-2 pr-3 font-sans">Holder</th>
                      <th className="py-2 pr-3 text-right">Shares</th>
                      <th className="py-2 pr-3 text-right">% Held</th>
                      <th className="py-2 pr-3 text-right">Position Value</th>
                      <th className="py-2 pr-3 text-right">QoQ Change</th>
                      <th className="py-2 text-right">Reported</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F242D]/70">
                    {activeRows.map((row) => (
                      <tr key={row.holder} className="hover:bg-[#171B22]">
                        <td className="py-2 pr-3 font-sans font-medium text-gray-200">{row.holder}</td>
                        <td className="py-2 pr-3 text-right text-gray-100">{formatCompactNumber(row.shares, 2)}</td>
                        <td className="py-2 pr-3 text-right text-amber-300">
                          {row.pct_held !== null && row.pct_held !== undefined ? `${row.pct_held.toFixed(2)}%` : "—"}
                        </td>
                        <td className="py-2 pr-3 text-right text-gray-300">
                          {row.value_usd ? formatCompactUsd(row.value_usd, 2) : "—"}
                        </td>
                        <td
                          className={`py-2 pr-3 text-right ${
                            (row.pct_change ?? 0) >= 0 ? "text-emerald-300" : "text-rose-300"
                          }`}
                        >
                          {row.pct_change !== null && row.pct_change !== undefined
                            ? formatPct(row.pct_change, 2, true)
                            : "—"}
                        </td>
                        <td className="py-2 text-right text-gray-400 whitespace-nowrap">{row.date_reported ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </section>
      )}
    </div>
  );
}
