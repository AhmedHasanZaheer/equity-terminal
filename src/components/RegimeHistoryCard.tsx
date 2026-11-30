"use client";

import React, { useMemo } from "react";
import type { EChartsCoreOption } from "echarts";
import type { HistorySnapshot } from "@/types/terminal";
import { formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { ProvenancePill, type ProvenanceInspectTarget } from "./ProvenancePill";
import { EChartBox } from "./charts/EChartBox";

interface RegimeHistoryCardProps {
  history: HistorySnapshot | null;
  mode: "sotp" | "gex";
  cik?: string;
  onInspectProvenance: (target: ProvenanceInspectTarget) => void;
}

export function RegimeHistoryCard({
  history,
  mode,
  cik,
  onInspectProvenance,
}: RegimeHistoryCardProps) {
  const rows = history?.data ?? [];
  const liveCount = useMemo(
    () =>
      rows.filter((r) =>
        mode === "sotp" ? r.sotp_floor_pro_forma !== null && r.sotp_floor_pro_forma !== undefined : r.net_gex !== null && r.net_gex !== undefined
      ).length,
    [rows, mode]
  );

  const latestLive = useMemo(() => {
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const r = rows[i];
      if (mode === "sotp" && r.sotp_floor_pro_forma !== null && r.sotp_floor_pro_forma !== undefined) return r;
      if (mode === "gex" && r.net_gex !== null && r.net_gex !== undefined) return r;
    }
    return rows.at(-1) ?? null;
  }, [rows, mode]);

  const option = useMemo<EChartsCoreOption>(() => {
    if (!rows.length) return {};
    const dates = rows.map((r) => r.date.slice(5));

    if (mode === "sotp") {
      return {
        backgroundColor: "transparent",
        tooltip: {
          trigger: "axis",
          backgroundColor: "#111317",
          borderColor: "#334155",
          textStyle: { color: "#F1F5F9", fontSize: 11 },
        },
        legend: { top: 0, textStyle: { color: "#94A3B8", fontSize: 10 } },
        grid: { left: 48, right: 20, top: 32, bottom: 26 },
        xAxis: {
          type: "category",
          data: dates,
          axisLabel: { color: "#94A3B8", fontSize: 10 },
        },
        yAxis: {
          type: "value",
          scale: true,
          axisLabel: { color: "#94A3B8", fontSize: 10, formatter: "${value}" },
          splitLine: { lineStyle: { color: "#1E293B" } },
        },
        series: [
          {
            name: "Spot ($)",
            type: "line",
            smooth: true,
            showSymbol: false,
            lineStyle: { color: "#F8FAFC", width: 2 },
            itemStyle: { color: "#F8FAFC" },
            data: rows.map((r) => r.spot ?? null),
          },
          {
            name: "Pro-Forma SOTP Floor ($)",
            type: "line",
            connectNulls: false,
            showSymbol: true,
            symbolSize: 8,
            lineStyle: { color: "#F59E0B", width: 2.5, type: "dashed" },
            itemStyle: { color: "#F59E0B" },
            data: rows.map((r) => r.sotp_floor_pro_forma ?? null),
          },
        ],
      };
    }

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 11 },
      },
      legend: { top: 0, textStyle: { color: "#94A3B8", fontSize: 10 } },
      grid: { left: 50, right: 44, top: 32, bottom: 26 },
      xAxis: {
        type: "category",
        data: dates,
        axisLabel: { color: "#94A3B8", fontSize: 10 },
      },
      yAxis: [
        {
          type: "value",
          name: "Net GEX ($M)",
          nameTextStyle: { color: "#10B981", fontSize: 10 },
          axisLabel: { color: "#94A3B8", fontSize: 10 },
          splitLine: { lineStyle: { color: "#1E293B" } },
        },
        {
          type: "value",
          name: "Short Vol %",
          nameTextStyle: { color: "#F59E0B", fontSize: 10 },
          axisLabel: { color: "#94A3B8", fontSize: 10, formatter: "{value}%" },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "Net GEX ($M)",
          type: "bar",
          barMaxWidth: 16,
          data: rows.map((r) => {
            if (r.net_gex === null || r.net_gex === undefined) return null;
            const v = Number((r.net_gex / 1e6).toFixed(2));
            return { value: v, itemStyle: { color: v >= 0 ? "#10B981" : "#EF4444" } };
          }),
        },
        {
          name: "FINRA Short Vol %",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          showSymbol: false,
          connectNulls: true,
          lineStyle: { color: "#F59E0B", width: 2 },
          itemStyle: { color: "#F59E0B" },
          data: rows.map((r) => r.finra_short_vol_pct ?? null),
        },
      ],
    };
  }, [rows, mode]);

  return (
    <section
      data-testid={`regime-history-${mode}`}
      className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">
            {mode === "sotp"
              ? "Regime History · Spot vs Pro-Forma SOTP Floor"
              : "Regime History · Net Dealer GEX vs FINRA Short Vol %"}
          </h3>
          <p className="text-xs text-slate-400">
            {rows.length}d OHLCV & FINRA backfill · {liveCount} live regime snapshot{liveCount === 1 ? "" : "s"} logged (zero fabrication for uncollected dates)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {latestLive && mode === "sotp" && (
            <span className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-mono-num text-amber-200">
              Prem/Disc: {latestLive.sotp_premium_pct !== null && latestLive.sotp_premium_pct !== undefined ? formatPct(latestLive.sotp_premium_pct, 1, true) : "—"} · Floor {formatUsd(latestLive.sotp_floor_pro_forma)}
            </span>
          )}
          {latestLive && mode === "gex" && (
            <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-mono-num text-emerald-200">
              Latest GEX: {formatCompactUsd(latestLive.net_gex, 1)} · IV {latestLive.front_atm_iv ? `${latestLive.front_atm_iv.toFixed(1)}%` : "—"}
            </span>
          )}
          <ProvenancePill
            label="Regime History Ledger"
            meta={history?._meta}
            cik={cik}
            onInspect={onInspectProvenance}
            compact
          />
        </div>
      </div>

      {rows.length > 0 ? (
        <EChartBox option={option} height={220} />
      ) : (
        <div className="h-[220px] flex items-center justify-center rounded-lg border border-[#1F242D] bg-[#090A0C] text-xs font-mono text-slate-500">
          Regime history ledger unavailable. Run backend ingestion to initialize history.json.
        </div>
      )}
    </section>
  );
}
