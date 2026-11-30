"use client";

import React, { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import type { EChartsCoreOption } from "echarts";
import type { BucketKey, OptionContractRecord, ReadingLens, TickerBundle } from "@/types/terminal";
import { formatCompactNumber, formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { ProvenancePill, type ProvenanceInspectTarget } from "../ProvenancePill";
import { EChartBox } from "../charts/EChartBox";
import { RegimeHistoryCard } from "../RegimeHistoryCard";

interface OptionsGexTabProps {
  bundle: TickerBundle;
  lens?: ReadingLens;
  onInspectProvenance: (target: ProvenanceInspectTarget) => void;
  onAddContractToWorkbench: (contract: OptionContractRecord, side: "buy" | "sell") => void;
}

type ExposureMetric = "net_gex" | "call_put_gex" | "net_vanna" | "net_charm" | "oi" | "volume";

const BUCKETS: Array<{ key: BucketKey; label: string }> = [
  { key: "all", label: "All Expiries" },
  { key: "dte_0_7", label: "0–7 DTE" },
  { key: "dte_0_30", label: "0–30 DTE" },
  { key: "monthly", label: "Monthly OpEx" },
  { key: "leaps", label: "LEAPS (90d+)" },
];

const METRICS: Array<{ key: ExposureMetric; label: string }> = [
  { key: "net_gex", label: "Net GEX ($)" },
  { key: "call_put_gex", label: "Call vs Put GEX" },
  { key: "net_vanna", label: "Net Vanna ($)" },
  { key: "net_charm", label: "Net Charm ($)" },
  { key: "oi", label: "Open Interest" },
  { key: "volume", label: "Daily Volume" },
];

export function OptionsGexTab({
  bundle,
  lens = "thesis",
  onInspectProvenance,
  onAddContractToWorkbench,
}: OptionsGexTabProps) {
  const options = bundle.options;
  const oData = options?.data;
  const cik = bundle.manifest?.manifest.cik;

  const [bucketKey, setBucketKey] = useState<BucketKey>("all");
  const [metric, setMetric] = useState<ExposureMetric>("net_gex");
  const [dealerSign, setDealerSign] = useState<1 | -1>(1);
  const [selectedExp, setSelectedExp] = useState<string>("ALL");
  const [typeFilter, setTypeFilter] = useState<"all" | "call" | "put">("all");
  const [strikeWindowPct, setStrikeWindowPct] = useState<number>(35);

  const activeBucket = oData?.buckets[bucketKey] ?? oData?.buckets["all"];

  const filteredStrikes = useMemo(() => {
    if (!activeBucket || !oData) return [];
    const spot = oData.summary.spot;
    const minK = spot * 0.55;
    const maxK = spot * 1.55;
    return activeBucket.by_strike.filter((s) => s.strike >= minK && s.strike <= maxK);
  }, [activeBucket, oData]);

  const strikeChartOption = useMemo<EChartsCoreOption>(() => {
    if (!oData || filteredStrikes.length === 0) return {};
    const strikes = filteredStrikes.map((s) => `$${s.strike}`);
    const spotIdx = filteredStrikes.reduce(
      (best, cur, i) =>
        Math.abs(cur.strike - oData.summary.spot) <
        Math.abs(filteredStrikes[best].strike - oData.summary.spot)
          ? i
          : best,
      0
    );

    const markLines: Array<Record<string, unknown>> = [
      {
        xAxis: strikes[spotIdx],
        lineStyle: { color: "#F8FAFC", type: "solid", width: 1.5 },
        label: { position: "end", distance: 4, color: "#F8FAFC", formatter: `Spot $${oData.summary.spot}` },
      },
    ];
    if (activeBucket?.call_wall) {
      const idx = filteredStrikes.findIndex((s) => s.strike === activeBucket.call_wall);
      if (idx >= 0) {
        markLines.push({
          xAxis: strikes[idx],
          lineStyle: { color: "#10B981", type: "dashed", width: 1.5 },
          label: { position: "insideEndTop", color: "#6EE7B7", formatter: `Call Wall $${activeBucket.call_wall}` },
        });
      }
    }
    if (activeBucket?.put_wall) {
      const idx = filteredStrikes.findIndex((s) => s.strike === activeBucket.put_wall);
      if (idx >= 0) {
        markLines.push({
          xAxis: strikes[idx],
          lineStyle: { color: "#EF4444", type: "dashed", width: 1.5 },
          label: { position: "insideMiddleTop", color: "#FCA5A5", formatter: `Put Wall $${activeBucket.put_wall}` },
        });
      }
    }

    let series: Array<Record<string, unknown>> = [];
    if (metric === "net_gex") {
      series = [
        {
          name: "Net GEX ($)",
          type: "bar",
          data: filteredStrikes.map((s) => {
            const v = Number(((s.net_gex_usd * dealerSign) / 1e6).toFixed(3));
            return { value: v, itemStyle: { color: v >= 0 ? "#10B981" : "#EF4444" } };
          }),
          markLine: { symbol: "none", data: markLines },
        },
      ];
    } else if (metric === "call_put_gex") {
      series = [
        {
          name: "Call GEX ($M)",
          type: "bar",
          stack: "gex",
          itemStyle: { color: "#10B981" },
          data: filteredStrikes.map((s) => Number(((s.call_gex_usd * dealerSign) / 1e6).toFixed(3))),
        },
        {
          name: "Put GEX ($M)",
          type: "bar",
          stack: "gex",
          itemStyle: { color: "#EF4444" },
          data: filteredStrikes.map((s) => Number(((s.put_gex_usd * dealerSign) / 1e6).toFixed(3))),
          markLine: { symbol: "none", data: markLines },
        },
      ];
    } else if (metric === "net_vanna") {
      series = [
        {
          name: "Net Vanna ($M)",
          type: "bar",
          data: filteredStrikes.map((s) => {
            const v = Number(((s.net_vanna_usd * dealerSign) / 1e6).toFixed(3));
            return { value: v, itemStyle: { color: v >= 0 ? "#F59E0B" : "#F59E0B" } };
          }),
          markLine: { symbol: "none", data: markLines },
        },
      ];
    } else if (metric === "net_charm") {
      series = [
        {
          name: "Daily Charm Flow ($M)",
          type: "bar",
          data: filteredStrikes.map((s) => {
            const v = Number(((s.net_charm_usd * dealerSign) / 1e6).toFixed(3));
            return { value: v, itemStyle: { color: v >= 0 ? "#38BDF8" : "#A855F7" } };
          }),
          markLine: { symbol: "none", data: markLines },
        },
      ];
    } else if (metric === "oi") {
      series = [
        {
          name: "Call OI",
          type: "bar",
          itemStyle: { color: "#10B981" },
          data: filteredStrikes.map((s) => s.call_oi),
        },
        {
          name: "Put OI",
          type: "bar",
          itemStyle: { color: "#EF4444" },
          data: filteredStrikes.map((s) => -s.put_oi),
          markLine: { symbol: "none", data: markLines },
        },
      ];
    } else {
      series = [
        {
          name: "Call Volume",
          type: "bar",
          itemStyle: { color: "#F59E0B" },
          data: filteredStrikes.map((s) => s.call_volume),
        },
        {
          name: "Put Volume",
          type: "bar",
          itemStyle: { color: "#F59E0B" },
          data: filteredStrikes.map((s) => -s.put_volume),
          markLine: { symbol: "none", data: markLines },
        },
      ];
    }

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
      },
      legend: { top: 4, textStyle: { color: "#94A3B8", fontSize: 11 } },
      grid: { left: 56, right: 20, top: 42, bottom: 36 },
      xAxis: {
        type: "category",
        data: strikes,
        axisLabel: { color: "#94A3B8", fontSize: 10 },
        axisLine: { lineStyle: { color: "#334155" } },
      },
      yAxis: {
        type: "value",
        name: metric === "oi" || metric === "volume" ? "Contracts" : "$ Millions",
        nameTextStyle: { color: "#94A3B8", fontSize: 10 },
        axisLabel: { color: "#94A3B8", fontSize: 10 },
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series,
    };
  }, [oData, filteredStrikes, activeBucket, metric, dealerSign]);

  const skewOption = useMemo<EChartsCoreOption>(() => {
    if (!oData || oData.iv_skew.length === 0) return {};
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
      },
      legend: { top: 2, textStyle: { color: "#94A3B8", fontSize: 11 } },
      grid: { left: 48, right: 16, top: 34, bottom: 28 },
      xAxis: {
        type: "category",
        data: oData.iv_skew.map((p) => `$${p.strike}`),
        axisLabel: { color: "#94A3B8", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: "#94A3B8", fontSize: 10, formatter: "{value}%" },
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: [
        {
          name: "Put IV %",
          type: "line",
          smooth: true,
          connectNulls: true,
          lineStyle: { color: "#EF4444", width: 2 },
          itemStyle: { color: "#EF4444" },
          data: oData.iv_skew.map((p) => p.put_iv ?? null),
        },
        {
          name: "Call IV %",
          type: "line",
          smooth: true,
          connectNulls: true,
          lineStyle: { color: "#10B981", width: 2 },
          itemStyle: { color: "#10B981" },
          data: oData.iv_skew.map((p) => p.call_iv ?? null),
        },
      ],
    };
  }, [oData]);

  const termOption = useMemo<EChartsCoreOption>(() => {
    if (!oData || oData.term_structure.length === 0) return {};
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
      },
      legend: { top: 2, textStyle: { color: "#94A3B8", fontSize: 11 } },
      grid: { left: 48, right: 48, top: 34, bottom: 28 },
      xAxis: {
        type: "category",
        data: oData.term_structure.map((t) => `${t.dte}d`),
        axisLabel: { color: "#94A3B8", fontSize: 10 },
      },
      yAxis: [
        {
          type: "value",
          name: "ATM IV %",
          nameTextStyle: { color: "#F59E0B", fontSize: 10 },
          axisLabel: { color: "#94A3B8", fontSize: 10, formatter: "{value}%" },
          splitLine: { lineStyle: { color: "#1E293B" } },
        },
        {
          type: "value",
          name: "Exp Move %",
          nameTextStyle: { color: "#F59E0B", fontSize: 10 },
          axisLabel: { color: "#94A3B8", fontSize: 10, formatter: "±{value}%" },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "ATM IV %",
          type: "line",
          smooth: true,
          lineStyle: { color: "#F59E0B", width: 2.5 },
          itemStyle: { color: "#F59E0B" },
          data: oData.term_structure.map((t) => t.atm_iv),
        },
        {
          name: "1σ Expected Move %",
          type: "bar",
          yAxisIndex: 1,
          itemStyle: { color: "rgba(245, 158, 11, 0.35)" },
          data: oData.term_structure.map((t) => t.expected_move_pct),
        },
      ],
    };
  }, [oData]);

  const visibleContracts = useMemo(() => {
    if (!oData) return [];
    const spot = oData.summary.spot;
    const minK = spot * (1 - strikeWindowPct / 100);
    const maxK = spot * (1 + strikeWindowPct / 100);
    return oData.contracts
      .filter((c) => {
        if (selectedExp !== "ALL" && c.expiration !== selectedExp) return false;
        if (typeFilter !== "all" && c.option_type !== typeFilter) return false;
        return c.strike >= minK && c.strike <= maxK;
      })
      .sort((a, b) => b.open_interest - a.open_interest)
      .slice(0, 80);
  }, [oData, selectedExp, typeFilter, strikeWindowPct]);

  if (!oData || !activeBucket) {
    return (
      <div className="rounded-xl border border-[#1F242D] bg-[#111317] p-8 text-center text-xs font-mono text-slate-400">
        Options chain snapshot unavailable.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Positioning KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <StatBox label="Bucket Net GEX" value={formatCompactUsd(activeBucket.net_gex_usd * dealerSign, 2)} tone={activeBucket.net_gex_usd * dealerSign >= 0 ? "emerald" : "rose"} />
        <StatBox label="Zero-Gamma Flip" value={activeBucket.zero_gamma_flip ? formatUsd(activeBucket.zero_gamma_flip) : "All +GEX"} tone="amber" />
        <StatBox label="Call Wall / Put Wall" value={`${formatUsd(activeBucket.call_wall, 0)} / ${formatUsd(activeBucket.put_wall, 0)}`} tone="cyan" />
        <StatBox label="Max Pain" value={formatUsd(activeBucket.max_pain)} />
        <StatBox label="Bucket Net Vanna" value={formatCompactUsd(activeBucket.net_vanna_usd * dealerSign, 2)} tone="cyan" />
        <StatBox label="Daily Charm Flow" value={formatCompactUsd(activeBucket.net_charm_usd * dealerSign, 2)} />
      </div>

      {/* Main Exposure Chart */}
      <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {BUCKETS.map((b) => (
              <button
                key={b.key}
                type="button"
                onClick={() => setBucketKey(b.key)}
                className={`rounded-md px-2.5 py-1 text-xs font-mono cursor-pointer transition-colors ${
                  bucketKey === b.key
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                    : "bg-[#090A0C] text-slate-400 border border-[#1F242D] hover:text-slate-200"
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#1F242D] bg-[#090A0C] p-0.5">
              {METRICS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setMetric(m.key)}
                  className={`rounded px-2 py-1 text-[11px] font-mono cursor-pointer ${
                    metric === m.key ? "bg-slate-800 text-amber-300" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setDealerSign((s) => (s === 1 ? -1 : 1))}
              title="Toggle dealer positioning convention: Standard (+Call/-Put) vs Inverted (-Call/+Put)"
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-mono cursor-pointer ${
                dealerSign === 1
                  ? "border-slate-700 bg-[#090A0C] text-slate-300"
                  : "border-amber-500/40 bg-amber-500/15 text-amber-300"
              }`}
            >
              Sign: {dealerSign === 1 ? "+C / -P" : "-C / +P"}
            </button>
            <ProvenancePill
              label="Options Chain & Quant Engine"
              meta={options?._meta}
              cik={cik}
              onInspect={onInspectProvenance}
              compact
            />
          </div>
        </div>

        <EChartBox option={strikeChartOption} height={350} />
      </section>

      {/* Skew + Term Structure */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-2">
          <h2 className="text-sm font-semibold text-slate-100">
            Front-Expiry IV Skew ({oData.summary.front_expiry ?? "—"})
          </h2>
          <EChartBox option={skewOption} height={260} />
        </section>
        <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-2">
          <h2 className="text-sm font-semibold text-slate-100">
            ATM IV Term Structure & Expected Move
          </h2>
          <EChartBox option={termOption} height={260} />
        </section>
      </div>

      {/* Regime History Ledger */}
      <RegimeHistoryCard
        history={bundle.history}
        mode="gex"
        cik={cik}
        onInspectProvenance={onInspectProvenance}
      />

      {/* Interactive Options Chain Table */}
      {/* Daily Top Strike OI Deltas (Backend 2-day rolling cache) */}
      <section
        data-testid="strike-oi-deltas-card"
        className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-gray-100">
              Daily Top Strike Open Interest Deltas
            </h2>
            <p className="text-xs text-gray-400">
              {oData.oi_delta_prev_date && oData.oi_delta_curr_date
                ? `Comparing ${oData.oi_delta_prev_date} -> ${oData.oi_delta_curr_date} (${lens === "quant" ? "largest absolute ΔOI across all expiries" : "where institutional positioning grew or unwound overnight"})`
                : `Baseline captured for ${oData.oi_delta_curr_date ?? "today"} — day-over-day OI deltas appear automatically after the next trading day's ingestion`}
            </p>
          </div>
          <span className="rounded border border-[#1F242D] bg-[#090A0C] px-2 py-0.5 text-[10px] font-mono text-amber-300">
            2-Day Cache · Lightweight
          </span>
        </div>

        {(oData.top_oi_deltas ?? []).length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left font-mono-num">
              <thead className="border-b border-[#1F242D] text-[10px] uppercase text-gray-500">
                <tr>
                  <th className="py-1.5 pr-3">Type</th>
                  <th className="py-1.5 pr-3 text-right">Strike</th>
                  <th className="py-1.5 pr-3 text-right">Prev OI</th>
                  <th className="py-1.5 pr-3 text-right">Curr OI</th>
                  <th className="py-1.5 pr-3 text-right">Δ OI</th>
                  <th className="py-1.5 text-right">Δ %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F242D]/70">
                {(oData.top_oi_deltas ?? []).map((row) => (
                  <tr key={`${row.option_type}-${row.strike}`} className="hover:bg-[#171B22]">
                    <td className="py-1.5 pr-3">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] uppercase font-semibold ${
                          row.option_type === "call"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        {row.option_type}
                      </span>
                    </td>
                    <td className="py-1.5 pr-3 text-right font-semibold text-gray-100">
                      {formatUsd(row.strike)}
                    </td>
                    <td className="py-1.5 pr-3 text-right text-gray-400">
                      {row.prev_oi.toLocaleString()}
                    </td>
                    <td className="py-1.5 pr-3 text-right text-gray-200">
                      {row.curr_oi.toLocaleString()}
                    </td>
                    <td
                      className={`py-1.5 pr-3 text-right font-semibold ${
                        row.delta_oi >= 0 ? "text-emerald-300" : "text-rose-300"
                      }`}
                    >
                      {row.delta_oi >= 0 ? "+" : ""}
                      {row.delta_oi.toLocaleString()}
                    </td>
                    <td
                      className={`py-1.5 text-right ${
                        (row.delta_pct ?? 0) >= 0 ? "text-emerald-300" : "text-rose-300"
                      }`}
                    >
                      {row.delta_pct !== null && row.delta_pct !== undefined
                        ? formatPct(row.delta_pct, 1, true)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] px-3 py-4 text-xs font-mono text-gray-400">
            Baseline strike OI map saved in backend cache (`backend/.cache/strike_oi`). Run `ingest` again on the next session to compute verified overnight OI deltas without inflating `history.json`.
          </div>
        )}
      </section>

      <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Live Options Chain & Local Analytical Greeks ({visibleContracts.length} shown of {oData.contracts.length})
            </h2>
            <p className="text-xs text-slate-400">
              Click + Buy or + Sell to load any contract straight into the Strategy Workbench
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Filter expiration"
              value={selectedExp}
              onChange={(e) => setSelectedExp(e.target.value)}
              className="rounded-lg border border-slate-700 bg-[#090A0C] px-2.5 py-1.5 font-mono text-slate-200"
            >
              <option value="ALL">All Expirations ({oData.expirations.length})</option>
              {oData.expirations.map((exp) => (
                <option key={exp} value={exp}>
                  {exp}
                </option>
              ))}
            </select>

            <div className="flex rounded-lg border border-[#1F242D] bg-[#090A0C] p-0.5 font-mono">
              {(["all", "call", "put"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`px-2.5 py-1 rounded uppercase cursor-pointer ${
                    typeFilter === t ? "bg-slate-800 text-amber-300" : "text-slate-400"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <select
              aria-label="Strike window"
              value={strikeWindowPct}
              onChange={(e) => setStrikeWindowPct(Number(e.target.value))}
              className="rounded-lg border border-slate-700 bg-[#090A0C] px-2.5 py-1.5 font-mono text-slate-200"
            >
              <option value={15}>±15% Strike</option>
              <option value={35}>±35% Strike</option>
              <option value={80}>±80% Strike</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[430px] overflow-y-auto">
          <table className="w-full text-xs text-left">
            <thead className="sticky top-0 bg-[#171B22] border-b border-[#1F242D] text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-2 pr-2">Exp (DTE)</th>
                <th className="py-2 pr-2">Type</th>
                <th className="py-2 pr-2 text-right">Strike</th>
                <th className="py-2 pr-2 text-right">Mark</th>
                <th className="py-2 pr-2 text-right">IV %</th>
                <th className="py-2 pr-2 text-right">Delta</th>
                <th className="py-2 pr-2 text-right">Gamma</th>
                <th className="py-2 pr-2 text-right">Vanna</th>
                <th className="py-2 pr-2 text-right">OI</th>
                <th className="py-2 pr-2 text-right">Net GEX</th>
                <th className="py-2 text-right">Workbench</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F242D] font-mono-num">
              {visibleContracts.map((c) => (
                <tr key={c.contract_symbol} className="hover:bg-slate-800/35">
                  <td className="py-1.5 pr-2 whitespace-nowrap text-slate-300">
                    {c.expiration} <span className="text-slate-500">({c.dte}d)</span>
                  </td>
                  <td className="py-1.5 pr-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                        c.option_type === "call"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      {c.option_type}
                    </span>
                  </td>
                  <td className="py-1.5 pr-2 text-right font-semibold text-slate-100">{formatUsd(c.strike)}</td>
                  <td className="py-1.5 pr-2 text-right text-slate-200">{formatUsd(c.mark)}</td>
                  <td className="py-1.5 pr-2 text-right">
                    <span className={c.iv_source === "bsm_solved" ? "text-amber-300" : "text-amber-300"}>
                      {formatPct(c.iv * 100, 1)}
                    </span>
                  </td>
                  <td className="py-1.5 pr-2 text-right text-slate-300">{c.delta.toFixed(3)}</td>
                  <td className="py-1.5 pr-2 text-right text-slate-400">{c.gamma.toFixed(4)}</td>
                  <td className="py-1.5 pr-2 text-right text-slate-400">{c.vanna.toFixed(4)}</td>
                  <td className="py-1.5 pr-2 text-right text-slate-200">{formatCompactNumber(c.open_interest, 1)}</td>
                  <td
                    className={`py-1.5 pr-2 text-right ${
                      c.gex_usd >= 0 ? "text-emerald-300" : "text-rose-300"
                    }`}
                  >
                    {formatCompactUsd(c.gex_usd, 1)}
                  </td>
                  <td className="py-1.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onAddContractToWorkbench(c, "buy")}
                        className="inline-flex items-center gap-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                      >
                        <Plus className="h-2.5 w-2.5" /> Buy
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddContractToWorkbench(c, "sell")}
                        className="inline-flex items-center gap-0.5 rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                      >
                        <Plus className="h-2.5 w-2.5" /> Sell
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function StatBox({
  label,
  value,
  tone = "slate",
}: {
  label: string;
  value: string;
  tone?: "emerald" | "rose" | "cyan" | "amber" | "slate";
}) {
  const cls =
    tone === "emerald"
      ? "text-emerald-300"
      : tone === "rose"
      ? "text-rose-300"
      : tone === "cyan"
      ? "text-amber-300"
      : tone === "amber"
      ? "text-amber-300"
      : "text-slate-100";
  return (
    <div className="rounded-xl border border-[#1F242D] bg-[#111317] p-3">
      <div className="text-[10px] uppercase tracking-wider text-slate-400">{label}</div>
      <div className={`text-base font-bold font-mono-num mt-1 ${cls}`}>{value}</div>
    </div>
  );
}
