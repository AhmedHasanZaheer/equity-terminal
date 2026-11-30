"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ArrowUpDown, Calendar, GitCompare, LayoutGrid, X } from "lucide-react";
import type { EChartsCoreOption } from "echarts";
import type { MarketSnapshot, RegistryEntry, SotpSnapshot } from "@/types/terminal";
import { formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { EChartBox } from "./charts/EChartBox";

interface WatchlistModalProps {
  open: boolean;
  onClose: () => void;
  entries: RegistryEntry[];
  activeTicker: string;
  onSelectTicker: (ticker: string) => void;
}

type SortKey =
  | "ticker"
  | "spot_price"
  | "margin_of_safety_pct"
  | "net_gex_total_usd"
  | "front_atm_iv"
  | "finra_short_vol_pct"
  | "next_earnings_date";

interface CompareBundle {
  market: MarketSnapshot | null;
  sotp: SotpSnapshot | null;
}

export function WatchlistModal({
  open,
  onClose,
  entries,
  activeTicker,
  onSelectTicker,
}: WatchlistModalProps) {
  const [sortKey, setSortKey] = useState<SortKey>("ticker");
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<"screener" | "compare">("screener");
  const [tickerA, setTickerA] = useState<string>(activeTicker || "GME");
  const [tickerB, setTickerB] = useState<string>(() => {
    const other = entries.find((e) => e.ticker.toUpperCase() !== (activeTicker || "GME").toUpperCase());
    return other?.ticker ?? "NVDA";
  });
  const [compareData, setCompareData] = useState<{ a: CompareBundle | null; b: CompareBundle | null }>({
    a: null,
    b: null,
  });

  useEffect(() => {
    if (!open || viewMode !== "compare") return;
    let cancelled = false;
    const loadOne = async (sym: string): Promise<CompareBundle> => {
      const slug = sym.toLowerCase();
      const [mRes, sRes] = await Promise.all([
        fetch(`/data/${slug}/market.json`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch(`/data/${slug}/sotp.json`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      return { market: mRes, sotp: sRes };
    };
    Promise.all([loadOne(tickerA), loadOne(tickerB)]).then(([a, b]) => {
      if (!cancelled) setCompareData({ a, b });
    });
    return () => {
      cancelled = true;
    };
  }, [open, viewMode, tickerA, tickerB]);

  const sorted = useMemo(() => {
    const copy = [...entries];
    copy.sort((a, b) => {
      if (sortKey === "ticker" || sortKey === "next_earnings_date") {
        const va = String(a[sortKey] ?? "9999-99-99");
        const vb = String(b[sortKey] ?? "9999-99-99");
        return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
      }
      const na = a[sortKey] ?? -Infinity;
      const nb = b[sortKey] ?? -Infinity;
      return sortAsc ? Number(na) - Number(nb) : Number(nb) - Number(na);
    });
    return copy;
  }, [entries, sortKey, sortAsc]);

  const rebasedCompareOption = useMemo<EChartsCoreOption>(() => {
    const hA = compareData.a?.market?.data?.history.slice(-126) ?? [];
    const hB = compareData.b?.market?.data?.history.slice(-126) ?? [];
    if (hA.length < 2 || hB.length < 2) return {};
    const mapB = new Map(hB.map((pt) => [pt.time, pt.close]));
    const aligned = hA
      .filter((pt) => mapB.has(pt.time) && pt.close > 0 && (mapB.get(pt.time) ?? 0) > 0)
      .map((pt) => ({ time: pt.time, a: pt.close, b: mapB.get(pt.time)! }));
    if (aligned.length < 2) return {};

    const baseA = aligned[0].a;
    const baseB = aligned[0].b;
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#262C36",
        textStyle: { color: "#F3F4F6", fontSize: 11 },
      },
      legend: { top: 0, textStyle: { color: "#9CA3AF", fontSize: 11 } },
      grid: { left: 46, right: 18, top: 32, bottom: 26 },
      xAxis: {
        type: "category",
        data: aligned.map((p) => p.time.slice(5)),
        axisLabel: { color: "#9CA3AF", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLabel: { color: "#9CA3AF", fontSize: 10 },
        splitLine: { lineStyle: { color: "#1F242D" } },
      },
      series: [
        {
          name: `${tickerA} (Rebased = 100)`,
          type: "line",
          showSymbol: false,
          lineStyle: { width: 2.2, color: "#F59E0B" },
          data: aligned.map((p) => Number(((p.a / baseA) * 100).toFixed(2))),
        },
        {
          name: `${tickerB} (Rebased = 100)`,
          type: "line",
          showSymbol: false,
          lineStyle: { width: 2.2, color: "#10B981" },
          data: aligned.map((p) => Number(((p.b / baseB) * 100).toFixed(2))),
        },
      ],
    };
  }, [compareData, tickerA, tickerB]);

  if (!open) return null;

  const entryA = entries.find((e) => e.ticker.toUpperCase() === tickerA.toUpperCase()) ?? entries[0];
  const entryB = entries.find((e) => e.ticker.toUpperCase() === tickerB.toUpperCase()) ?? entries[1] ?? entries[0];

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(key === "ticker" || key === "next_earnings_date");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Multi-Ticker Institutional Watchlist Screener"
      data-testid="watchlist-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-6"
    >
      <div className="w-full max-w-5xl rounded-2xl border border-[#262C36] bg-[#111317] shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F242D] px-4 py-3 bg-[#090A0C]">
          <div className="flex items-center gap-2">
            <LayoutGrid className="h-4 w-4 text-amber-400" />
            <div>
              <h2 className="text-sm font-semibold text-gray-100">
                Institutional Multi-Ticker Watchlist & Compare ({entries.length})
              </h2>
              <p className="text-[11px] text-gray-400">
                Live SEC + FINRA + Options regime matrix · screen all tickers or compare two side-by-side
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Watchlist Mode"
              className="inline-flex rounded-lg border border-[#1F242D] bg-[#111317] p-0.5 text-[11px] font-mono"
            >
              <button
                type="button"
                onClick={() => setViewMode("screener")}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  viewMode === "screener"
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                    : "text-gray-400 hover:text-gray-200 border border-transparent"
                }`}
              >
                Screener
              </button>
              <button
                type="button"
                data-testid="watchlist-compare-tab"
                onClick={() => setViewMode("compare")}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded cursor-pointer ${
                  viewMode === "compare"
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                    : "text-gray-400 hover:text-gray-200 border border-transparent"
                }`}
              >
                <GitCompare className="h-3 w-3" />
                <span>Compare 2</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close watchlist modal"
              className="rounded-lg border border-[#1F242D] bg-[#111317] p-1.5 text-gray-400 hover:text-gray-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {viewMode === "compare" ? (
          <div data-testid="watchlist-compare-view" className="overflow-y-auto p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block rounded-lg border border-[#1F242D] bg-[#090A0C] p-2.5 text-xs">
                <span className="text-[10px] font-mono uppercase text-amber-300">Primary Issuer (Amber)</span>
                <select
                  aria-label="Compare Ticker A"
                  value={tickerA}
                  onChange={(e) => setTickerA(e.target.value)}
                  className="mt-1 w-full rounded border border-[#1F242D] bg-[#111317] px-2.5 py-1.5 font-mono text-gray-100"
                >
                  {entries.map((e) => (
                    <option key={e.ticker} value={e.ticker}>
                      {e.ticker} — {e.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block rounded-lg border border-[#1F242D] bg-[#090A0C] p-2.5 text-xs">
                <span className="text-[10px] font-mono uppercase text-emerald-300">Comparison Issuer (Emerald)</span>
                <select
                  aria-label="Compare Ticker B"
                  value={tickerB}
                  onChange={(e) => setTickerB(e.target.value)}
                  className="mt-1 w-full rounded border border-[#1F242D] bg-[#111317] px-2.5 py-1.5 font-mono text-gray-100"
                >
                  {entries.map((e) => (
                    <option key={e.ticker} value={e.ticker}>
                      {e.ticker} — {e.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="rounded-xl border border-[#1F242D] bg-[#090A0C] p-3 space-y-2">
              <div className="text-xs font-mono text-gray-300">
                Normalized 6-Month Relative Performance (Rebased = 100)
              </div>
              <EChartBox option={rebasedCompareOption} height={240} />
            </div>

            {entryA && entryB && (
              <div className="overflow-x-auto rounded-xl border border-[#1F242D] bg-[#090A0C]">
                <table className="w-full text-xs font-mono-num">
                  <thead className="border-b border-[#1F242D] text-[10px] uppercase text-gray-500">
                    <tr>
                      <th className="py-2 px-3 text-left font-sans">Metric</th>
                      <th className="py-2 px-3 text-right text-amber-300">{entryA.ticker}</th>
                      <th className="py-2 px-3 text-right text-emerald-300">{entryB.ticker}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F242D]">
                    <tr>
                      <td className="py-2 px-3 font-sans text-gray-300">Spot Price</td>
                      <td className="py-2 px-3 text-right text-gray-100">{formatUsd(entryA.spot_price)}</td>
                      <td className="py-2 px-3 text-right text-gray-100">{formatUsd(entryB.spot_price)}</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans text-gray-300">SOTP Floor (MTM)</td>
                      <td className="py-2 px-3 text-right text-amber-300">{formatUsd(entryA.sotp_floor_mtm)}</td>
                      <td className="py-2 px-3 text-right text-emerald-300">{formatUsd(entryB.sotp_floor_mtm)}</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans text-gray-300">SOTP Margin of Safety</td>
                      <td className="py-2 px-3 text-right">{formatPct(entryA.margin_of_safety_pct ?? 0, 1, true)}</td>
                      <td className="py-2 px-3 text-right">{formatPct(entryB.margin_of_safety_pct ?? 0, 1, true)}</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans text-gray-300">Net Dealer GEX</td>
                      <td className="py-2 px-3 text-right">{formatCompactUsd(entryA.net_gex_total_usd, 1)}</td>
                      <td className="py-2 px-3 text-right">{formatCompactUsd(entryB.net_gex_total_usd, 1)}</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans text-gray-300">Front ATM IV</td>
                      <td className="py-2 px-3 text-right">{entryA.front_atm_iv ? `${entryA.front_atm_iv.toFixed(1)}%` : "—"}</td>
                      <td className="py-2 px-3 text-right">{entryB.front_atm_iv ? `${entryB.front_atm_iv.toFixed(1)}%` : "—"}</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans text-gray-300">FINRA Short Vol %</td>
                      <td className="py-2 px-3 text-right">{entryA.finra_short_vol_pct ? `${entryA.finra_short_vol_pct.toFixed(1)}%` : "—"}</td>
                      <td className="py-2 px-3 text-right">{entryB.finra_short_vol_pct ? `${entryB.finra_short_vol_pct.toFixed(1)}%` : "—"}</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans text-gray-300">Short % of Float</td>
                      <td className="py-2 px-3 text-right text-amber-300">
                        {entryA.short_pct_float ? `${entryA.short_pct_float.toFixed(2)}%` : "—"}
                      </td>
                      <td className="py-2 px-3 text-right text-emerald-300">
                        {entryB.short_pct_float ? `${entryB.short_pct_float.toFixed(2)}%` : "—"}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden sm:block overflow-auto p-4">
              <table className="w-full text-xs text-left font-mono-num">
                <thead className="border-b border-[#1F242D] text-[10px] uppercase tracking-wider text-gray-400">
                  <tr>
                    {[
                      ["ticker", "Ticker / Issuer"],
                      ["spot_price", "Spot"],
                      ["margin_of_safety_pct", "SOTP Floor / MoS"],
                      ["net_gex_total_usd", "GEX Regime"],
                      ["front_atm_iv", "Front ATM IV"],
                      ["finra_short_vol_pct", "FINRA Short Vol"],
                      ["next_earnings_date", "Next Earnings"],
                    ].map(([key, lbl]) => (
                      <th key={key} className="py-2 pr-3">
                        <button
                          type="button"
                          onClick={() => toggleSort(key as SortKey)}
                          className="inline-flex items-center gap-1 hover:text-amber-300 cursor-pointer uppercase"
                        >
                          <span>{lbl}</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" />
                        </button>
                      </th>
                    ))}
                    <th className="py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F242D]/70">
                  {sorted.map((e) => {
                    const isActive = e.ticker.toUpperCase() === activeTicker.toUpperCase();
                    const isLongGex = (e.net_gex_total_usd ?? 0) >= 0;
                    return (
                      <tr
                        key={e.ticker}
                        onClick={() => {
                          onSelectTicker(e.ticker);
                          onClose();
                        }}
                        className={`cursor-pointer transition-colors ${
                          isActive ? "bg-amber-500/10" : "hover:bg-[#171B22]"
                        }`}
                      >
                        <td className="py-3 pr-3 font-sans">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-amber-300">{e.ticker}</span>
                            {isActive && (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-mono text-amber-200 border border-amber-500/40">
                                ACTIVE
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-gray-400 truncate max-w-[180px]">{e.name}</div>
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-semibold text-gray-100">{formatUsd(e.spot_price)}</div>
                          {e.change_pct !== null && e.change_pct !== undefined && (
                            <div className={e.change_pct >= 0 ? "text-emerald-400 text-[11px]" : "text-rose-400 text-[11px]"}>
                              {formatPct(e.change_pct, 2, true)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-semibold text-amber-200">{formatUsd(e.sotp_floor_mtm)}</div>
                          <div
                            className={`text-[11px] ${
                              (e.margin_of_safety_pct ?? 0) >= 0 ? "text-emerald-300" : "text-gray-400"
                            }`}
                          >
                            MoS {e.margin_of_safety_pct !== null && e.margin_of_safety_pct !== undefined ? formatPct(e.margin_of_safety_pct, 1, true) : "—"}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <div className={isLongGex ? "font-semibold text-emerald-300" : "font-semibold text-rose-300"}>
                            {formatCompactUsd(e.net_gex_total_usd, 1)}
                          </div>
                          <div className="text-[10px] font-sans text-gray-400">
                            {e.net_gex_total_usd !== null && e.net_gex_total_usd !== undefined
                              ? isLongGex
                                ? "Long Gamma"
                                : "Short Gamma"
                              : "—"}
                          </div>
                        </td>
                        <td className="py-3 pr-3 text-gray-200">
                          {e.front_atm_iv !== null && e.front_atm_iv !== undefined ? `${e.front_atm_iv.toFixed(1)}%` : "—"}
                        </td>
                        <td className="py-3 pr-3 text-amber-300">
                          {e.finra_short_vol_pct !== null && e.finra_short_vol_pct !== undefined
                            ? `${e.finra_short_vol_pct.toFixed(1)}%`
                            : "—"}
                        </td>
                        <td className="py-3 pr-3 text-gray-300 whitespace-nowrap">
                          {e.next_earnings_date ?? "—"}
                        </td>
                        <td className="py-3 text-right">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[10px] border ${
                              e.overall_status === "LIVE"
                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                                : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                            }`}
                          >
                            {e.overall_status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards (< 640px) */}
            <div className="sm:hidden overflow-y-auto p-3 space-y-2.5">
              {sorted.map((e) => {
                const isActive = e.ticker.toUpperCase() === activeTicker.toUpperCase();
                const isLongGex = (e.net_gex_total_usd ?? 0) >= 0;
                return (
                  <button
                    key={e.ticker}
                    type="button"
                    onClick={() => {
                      onSelectTicker(e.ticker);
                      onClose();
                    }}
                    className={`w-full text-left rounded-xl border p-3 space-y-2 transition-colors cursor-pointer ${
                      isActive
                        ? "border-amber-500/50 bg-amber-500/10"
                        : "border-[#1F242D] bg-[#090A0C] hover:border-gray-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-sm text-amber-300">{e.ticker}</span>
                          <span className="text-xs text-gray-300 truncate">{e.name}</span>
                        </div>
                      </div>
                      <div className="text-right font-mono-num shrink-0">
                        <span className="text-sm font-bold text-gray-100">{formatUsd(e.spot_price)}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] font-mono-num">
                      <div className="rounded bg-[#111317] px-2 py-1">
                        <span className="text-gray-500 block text-[10px]">SOTP Floor</span>
                        <span className="text-amber-200 font-semibold">
                          {formatUsd(e.sotp_floor_mtm)} ({formatPct(e.margin_of_safety_pct ?? 0, 1, true)})
                        </span>
                      </div>
                      <div className="rounded bg-[#111317] px-2 py-1">
                        <span className="text-gray-500 block text-[10px]">GEX Regime</span>
                        <span className={isLongGex ? "text-emerald-300 font-semibold" : "text-rose-300 font-semibold"}>
                          {formatCompactUsd(e.net_gex_total_usd, 1)} ({isLongGex ? "+Γ" : "-Γ"})
                        </span>
                      </div>
                      <div className="rounded bg-[#111317] px-2 py-1">
                        <span className="text-gray-500 block text-[10px]">Front IV · Short Vol</span>
                        <span className="text-gray-200">
                          {e.front_atm_iv ? `${e.front_atm_iv.toFixed(1)}%` : "—"} ·{" "}
                          <span className="text-amber-300">
                            {e.finra_short_vol_pct ? `${e.finra_short_vol_pct.toFixed(1)}%` : "—"}
                          </span>
                        </span>
                      </div>
                      <div className="rounded bg-[#111317] px-2 py-1">
                        <span className="text-gray-500 block text-[10px] inline-flex items-center gap-1">
                          <Calendar className="h-2.5 w-2.5" /> Next Earnings
                        </span>
                        <span className="text-gray-200 block">{e.next_earnings_date ?? "—"}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
