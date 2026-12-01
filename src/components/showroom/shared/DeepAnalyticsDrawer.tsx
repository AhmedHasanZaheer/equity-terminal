"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  FileText,
  Layers,
  Newspaper,
  ScanLine,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import type { EChartsCoreOption } from "echarts";
import type {
  BucketKey,
  CatalystTimelineItem,
  MarketSnapshot,
  ReadingLens,
  RegistryEntry,
  SecFilingRecord,
  SotpSnapshot,
  TickerBundle,
} from "@/types/terminal";
import { computeFtdT35Deadline } from "@/lib/catalysts";
import { evaluateDcf } from "@/lib/dcf";
import { computeOptionsImpliedMove, simulateEarningsIvCrush } from "@/lib/earnings";
import {
  buildSecAccessionUrl,
  formatCompactNumber,
  formatCompactUsd,
  formatPct,
  formatUsd,
} from "@/lib/format";
import { computeInteractiveSotp, defaultSotpControls } from "@/lib/sotp";
import { computeFloatLockupBreakdown, computePositioningTension } from "@/lib/tension";
import { buildFootballFieldModels } from "@/lib/valuation";
import { EChartBox } from "../../charts/EChartBox";
import { Surface3DChart } from "../../charts/Surface3DChart";
import type { DrawerTabId } from "./useTerminalData";

export type ShowroomUiId = "desk" | "gravity" | "dossier" | "v3";

export function XRayChip({
  active,
  tag,
  accession,
  cusip,
  timestamp,
  formula,
}: {
  active: boolean;
  tag?: string | null;
  accession?: string | null;
  cusip?: string | null;
  timestamp?: string | null;
  formula?: string | null;
}) {
  if (!active) return null;
  const parts: string[] = [];
  if (tag) parts.push(`XBRL:${tag}`);
  if (accession) parts.push(`ACC:${accession}`);
  if (cusip) parts.push(`CUSIP:${cusip}`);
  if (timestamp) parts.push(`TS:${timestamp.slice(0, 16)}`);
  if (formula) parts.push(formula);
  if (!parts.length) return null;

  return (
    <span
      data-testid="showroom-xray-chip"
      className="sr-xray-chip inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-mono leading-tight max-w-full break-all"
    >
      {parts.join(" · ")}
    </span>
  );
}

const DARK_TOOLTIP = {
  backgroundColor: "rgba(11, 13, 17, 0.96)",
  borderColor: "rgba(255, 255, 255, 0.14)",
  textStyle: { color: "#F3F4F6", fontSize: 11 },
};

const DRAWER_TABS: Array<{ id: DrawerTabId; label: string }> = [
  { id: "valuation", label: "Valuation" },
  { id: "options", label: "Options" },
  { id: "market", label: "Market" },
  { id: "filings", label: "Filings" },
  { id: "watchlist", label: "Watchlist" },
  { id: "copilot", label: "Copilot" },
];

interface DeepAnalyticsDrawerProps {
  openTab: DrawerTabId | null;
  onChangeTab: (tab: DrawerTabId | null) => void;
  bundle: TickerBundle | null;
  entries: RegistryEntry[];
  activeTicker: string;
  onSelectTicker: (ticker: string) => void;
  lens: ReadingLens;
  xrayMode: boolean;
}

export function DeepAnalyticsDrawer({
  openTab,
  onChangeTab,
  bundle,
  entries,
  activeTicker,
  onSelectTicker,
  lens,
  xrayMode,
}: DeepAnalyticsDrawerProps) {
  useEffect(() => {
    if (!openTab) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onChangeTab(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openTab, onChangeTab]);

  if (!openTab) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Deep Institutional Analytics"
      data-testid="deep-analytics-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onChangeTab(null);
      }}
    >
      <div className="flex h-full w-full max-w-4xl flex-col bg-[#0B0D11]/95 border-l border-white/10 text-gray-100 shadow-2xl backdrop-blur-xl">
        {/* Drawer Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3 bg-white/[0.02]">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <span className="text-[11px] font-mono font-semibold text-amber-400 mr-1 shrink-0">
              {activeTicker} // DEEP
            </span>
            {DRAWER_TABS.map((t) => {
              const active = openTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`drawer-tab-${t.id}`}
                  onClick={() => onChangeTab(t.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono whitespace-nowrap cursor-pointer transition-colors border ${
                    active
                      ? "border-amber-500/45 bg-amber-500/15 text-amber-300 font-semibold"
                      : "border-transparent text-gray-400 hover:text-gray-100 hover:bg-white/[0.04]"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => onChangeTab(null)}
            data-testid="close-deep-drawer"
            aria-label="Close deep analytics drawer"
            className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-gray-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {!bundle ? (
            <div className="text-xs font-mono text-gray-400 py-10 text-center">
              Loading institutional snapshot...
            </div>
          ) : openTab === "valuation" ? (
            <DrawerValuationPanel bundle={bundle} lens={lens} xrayMode={xrayMode} />
          ) : openTab === "options" ? (
            <DrawerOptionsPanel bundle={bundle} lens={lens} xrayMode={xrayMode} />
          ) : openTab === "market" ? (
            <DrawerMarketPanel bundle={bundle} xrayMode={xrayMode} />
          ) : openTab === "filings" ? (
            <DrawerFilingsPanel bundle={bundle} xrayMode={xrayMode} />
          ) : openTab === "watchlist" ? (
            <DrawerWatchlistPanel
              entries={entries}
              activeTicker={activeTicker}
              onSelectTicker={(t) => {
                onSelectTicker(t);
                onChangeTab(null);
              }}
            />
          ) : (
            <DrawerCopilotPanel bundle={bundle} lens={lens} />
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 1. VALUATION PANEL (Football Field, 5Y DCF & CUSIPs)                       */
/* -------------------------------------------------------------------------- */

function DrawerValuationPanel({
  bundle,
  lens,
  xrayMode,
}: {
  bundle: TickerBundle;
  lens: ReadingLens;
  xrayMode: boolean;
}) {
  const sData = bundle.sotp?.data;
  const fData = bundle.fundamentals?.data;
  const manifest = bundle.manifest?.manifest;
  const spot = bundle.market?.data?.quote.price ?? sData?.spot_price ?? 0;

  const ttmRevenue = useMemo(() => {
    const qs = (fData?.quarterly_statements ?? []).filter((r) => r.revenue != null);
    if (qs.length >= 4) return qs.slice(0, 4).reduce((s, r) => s + (r.revenue ?? 0), 0);
    return fData?.annual_statements?.[0]?.revenue ?? 1_000_000_000;
  }, [fData]);

  const defaultFcfMargin = useMemo(() => {
    if (fData?.ttm_fcf_usd && ttmRevenue > 0) {
      return Number(Math.min(45, Math.max(2, (fData.ttm_fcf_usd / ttmRevenue) * 100)).toFixed(1));
    }
    return 10.0;
  }, [fData, ttmRevenue]);

  const [waccPct, setWaccPct] = useState(9.5);
  const [tgPct, setTgPct] = useState(2.5);
  const [fcfMarginPct, setFcfMarginPct] = useState(defaultFcfMargin);

  useEffect(() => {
    setFcfMarginPct(defaultFcfMargin);
  }, [defaultFcfMargin, bundle.ticker]);

  const scenario = useMemo(
    () => (sData ? computeInteractiveSotp(sData, defaultSotpControls(sData), spot) : null),
    [sData, spot],
  );

  const nonOpNetCashUsd = useMemo(() => {
    if (!scenario) return 0;
    const opcoVal = scenario.rows.find((r) => r.category === "opco")?.valueUsd ?? 0;
    return scenario.grossAssetsUsd - opcoVal - scenario.totalDebtUsd;
  }, [scenario]);

  const dcfResult = useMemo(() => {
    if (!scenario) return null;
    return evaluateDcf({
      baseRevenueUsd: ttmRevenue,
      revenueCagrPct: 4.0,
      fcfMarginPct,
      waccPct,
      terminalGrowthPct: tgPct,
      nonOpNetCashUsd,
      sharesCount: scenario.sharesUsed,
      spotPrice: spot,
      includeNonOpAssets: true,
    });
  }, [scenario, ttmRevenue, fcfMarginPct, waccPct, tgPct, nonOpNetCashUsd, spot]);

  const footballRows = useMemo(
    () =>
      buildFootballFieldModels({
        manifest,
        market: bundle.market?.data,
        fundamentals: fData,
        sotp: sData,
        dcfInputs: scenario
          ? {
              baseRevenueUsd: ttmRevenue,
              revenueCagrPct: 4.0,
              fcfMarginPct,
              waccPct,
              terminalGrowthPct: tgPct,
              nonOpNetCashUsd,
              sharesCount: scenario.sharesUsed,
              spotPrice: spot,
              includeNonOpAssets: true,
            }
          : null,
      }),
    [manifest, bundle.market?.data, fData, sData, scenario, ttmRevenue, fcfMarginPct, waccPct, tgPct, nonOpNetCashUsd, spot],
  );

  const applicable = useMemo(
    () => footballRows.filter((r) => r.applicable && r.low !== null && r.high !== null),
    [footballRows],
  );
  const excluded = useMemo(() => footballRows.filter((r) => !r.applicable), [footballRows]);

  const footballOption = useMemo<EChartsCoreOption>(() => {
    if (!applicable.length) return {};
    const ordered = [...applicable].reverse();
    const maxVal = Math.max(spot * 1.15, ...ordered.map((r) => r.high ?? 0), 10);
    return {
      backgroundColor: "transparent",
      tooltip: { ...DARK_TOOLTIP, trigger: "axis", axisPointer: { type: "shadow" } },
      grid: { left: 135, right: 24, top: 28, bottom: 24 },
      xAxis: {
        type: "value",
        min: 0,
        max: Number((maxVal * 1.08).toFixed(0)),
        axisLabel: { color: "#9CA3AF", fontSize: 10, formatter: "${value}" },
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.06)" } },
      },
      yAxis: {
        type: "category",
        data: ordered.map((r) => r.method),
        axisLabel: { color: "#D1D5DB", fontSize: 10, fontFamily: "var(--font-jetbrains-mono)" },
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.1)" } },
      },
      series: [
        {
          type: "bar",
          stack: "ff",
          silent: true,
          itemStyle: { color: "transparent", borderColor: "transparent" },
          data: ordered.map((r) => r.low ?? 0),
        },
        {
          type: "bar",
          stack: "ff",
          barWidth: 14,
          data: ordered.map((r) => ({
            value: Number(((r.high ?? 0) - (r.low ?? 0)).toFixed(2)),
            itemStyle: {
              color: r.id === "sotp_range" ? "#F59E0B" : r.id === "dcf_5y" ? "#10B981" : "#64748B",
              opacity: 0.85,
              borderRadius: 3,
            },
          })),
          label: {
            show: true,
            position: "right",
            color: "#D1D5DB",
            fontSize: 10,
            fontFamily: "var(--font-jetbrains-mono)",
            formatter: (p: { dataIndex: number }) => {
              const row = ordered[p.dataIndex];
              return row ? `$${row.low?.toFixed(0)}–$${row.high?.toFixed(0)}` : "";
            },
          },
          markLine:
            spot > 0
              ? {
                  symbol: "none",
                  lineStyle: { color: "#F59E0B", type: "dashed", width: 1.5 },
                  label: { position: "end", distance: 4, color: "#FCD34D", fontSize: 10, formatter: `Spot $${spot.toFixed(2)}` },
                  data: [{ xAxis: spot }],
                }
              : undefined,
        },
        {
          type: "scatter",
          symbol: "diamond",
          symbolSize: 8,
          itemStyle: { color: "#F9FAFB" },
          data: ordered.map((r) => r.mid ?? 0),
        },
      ],
    };
  }, [applicable, spot]);

  if (!sData || !scenario) {
    return <div className="text-xs font-mono text-gray-500">SOTP snapshot unavailable.</div>;
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl sr-glass p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-gray-100">8-Model Valuation &quot;Football Field&quot;</h3>
            <p className="text-xs text-gray-400">
              {lens === "quant"
                ? "Comparing 52W Range, SOTP, Unlevered 5Y DCF, Consensus Targets, EV/EBIT, EV/Rev, P/FCF & NAV"
                : "Intrinsic value cross-check across balance sheet, DCF, market & peer multiples"}
            </p>
          </div>
          <XRayChip active={xrayMode} tag="SEC_XBRL + DCF" timestamp={bundle.sotp?._meta.fetched_at} />
        </div>
        {applicable.length > 0 && <EChartBox option={footballOption} height={Math.max(200, applicable.length * 34 + 44)} />}
        {excluded.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t border-white/[0.08]">
            {excluded.map((ex) => (
              <div key={ex.id} className="flex items-start justify-between gap-2 rounded-lg bg-white/[0.03] px-3 py-2 text-[11px]">
                <span className="font-mono font-semibold text-gray-200 shrink-0">{ex.method}</span>
                <span className="text-gray-400 text-right">{ex.naReason}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {dcfResult && (
        <section className="grid grid-cols-1 md:grid-cols-12 gap-4 rounded-xl sr-glass p-4">
          <div className="md:col-span-5 space-y-2.5">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-semibold">5Y Unlevered DCF</span>
              <span className="font-mono-num text-xl font-bold text-amber-400">
                {formatUsd(dcfResult.impliedSharePrice)}
              </span>
            </div>
            <div className="space-y-2 text-xs font-mono-num">
              <label className="block">
                <div className="flex justify-between text-gray-400">
                  <span>WACC</span>
                  <span className="text-gray-200">{waccPct.toFixed(1)}%</span>
                </div>
                <input type="range" min={6} max={16} step={0.5} value={waccPct} onChange={(e) => setWaccPct(Number(e.target.value))} className="w-full sr-slider cursor-pointer" />
              </label>
              <label className="block">
                <div className="flex justify-between text-gray-400">
                  <span>Terminal Growth</span>
                  <span className="text-gray-200">{tgPct.toFixed(1)}%</span>
                </div>
                <input type="range" min={0} max={4.5} step={0.5} value={tgPct} onChange={(e) => setTgPct(Number(e.target.value))} className="w-full sr-slider cursor-pointer" />
              </label>
              <label className="block">
                <div className="flex justify-between text-gray-400">
                  <span>FCF Margin</span>
                  <span className="text-gray-200">{fcfMarginPct.toFixed(1)}%</span>
                </div>
                <input type="range" min={2} max={45} step={0.5} value={fcfMarginPct} onChange={(e) => setFcfMarginPct(Number(e.target.value))} className="w-full sr-slider cursor-pointer" />
              </label>
            </div>
          </div>

          <div className="md:col-span-7 overflow-x-auto">
            <table className="w-full text-xs font-mono-num">
              <thead className="border-b border-white/[0.08] text-[10px] text-gray-400">
                <tr>
                  <th className="py-1.5 pr-2 text-left">WACC \ TG</th>
                  {dcfResult.tgValues.map((tg) => (
                    <th key={tg} className="py-1.5 px-1.5 text-right">{tg.toFixed(1)}%</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {dcfResult.waccValues.map((w, ri) => (
                  <tr key={w}>
                    <td className="py-1.5 pr-2 font-semibold">{w.toFixed(1)}%</td>
                    {dcfResult.sensitivityMatrix[ri].map((val, ci) => (
                      <td key={ci} className={`py-1.5 px-1.5 text-right ${val >= spot ? "text-emerald-400 font-semibold" : "text-gray-400"}`}>
                        {formatUsd(val)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {sData.debt_items.length > 0 && (
        <section className="rounded-xl sr-glass p-4 overflow-x-auto space-y-2">
          <div className="text-sm font-semibold">Convertible Debt & Explicit 144A / Reg CUSIPs</div>
          <table className="w-full text-xs font-mono-num">
            <thead className="border-b border-white/[0.08] text-[10px] uppercase text-gray-400">
              <tr>
                <th className="py-1.5 pr-2 text-left font-sans">Tranche</th>
                <th className="py-1.5 pr-2 text-left">CUSIP</th>
                <th className="py-1.5 pr-2 text-right">Pro-Forma Par</th>
                <th className="py-1.5 pr-2 text-right">Conv Price</th>
                <th className="py-1.5 text-right">Put / Mat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {sData.debt_items.map((d) => (
                <tr key={d.id}>
                  <td className="py-1.5 pr-2 font-sans text-gray-200">{d.label}</td>
                  <td className="py-1.5 pr-2 text-[11px] text-amber-300">{d.cusip_or_ref ?? "—"}</td>
                  <td className="py-1.5 pr-2 text-right text-rose-400">{formatCompactUsd(d.adjusted_par_value_usd, 2)}</td>
                  <td className="py-1.5 pr-2 text-right">{d.conversion_price ? formatUsd(d.conversion_price) : "—"}</td>
                  <td className="py-1.5 text-right text-gray-400 whitespace-nowrap">{d.put_date ?? "—"} / {d.maturity_date ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. OPTIONS PANEL (GEX, IV Crush Simulator, Strike OI Deltas)               */
/* -------------------------------------------------------------------------- */

function DrawerOptionsPanel({
  bundle,
  lens,
  xrayMode,
}: {
  bundle: TickerBundle;
  lens: ReadingLens;
  xrayMode: boolean;
}) {
  const oData = bundle.options?.data;
  const manifest = bundle.manifest?.manifest;
  const rfr = bundle.market?.data?.risk_free_rate.rate_decimal ?? 0.045;
  const divY = bundle.market?.data?.quote.dividend_yield ?? 0;

  const [bucketKey, setBucketKey] = useState<BucketKey>("all");
  const [showSurface, setShowSurface] = useState(false);
  const [ivCrushPct, setIvCrushPct] = useState(35);
  const [postMovePct, setPostMovePct] = useState(0);

  const activeBucket = oData?.buckets[bucketKey] ?? oData?.buckets["all"];
  const filteredStrikes = useMemo(() => {
    if (!activeBucket || !oData) return [];
    const spot = oData.summary.spot;
    return activeBucket.by_strike.filter((s) => s.strike >= spot * 0.6 && s.strike <= spot * 1.5);
  }, [activeBucket, oData]);

  const gexOption = useMemo<EChartsCoreOption>(() => {
    if (!filteredStrikes.length) return {};
    return {
      backgroundColor: "transparent",
      tooltip: { ...DARK_TOOLTIP, trigger: "axis" },
      grid: { left: 50, right: 16, top: 20, bottom: 24 },
      xAxis: {
        type: "category",
        data: filteredStrikes.map((s) => `$${s.strike}`),
        axisLabel: { color: "#9CA3AF", fontSize: 10 },
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.1)" } },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: "#9CA3AF", fontSize: 10, formatter: (v: number) => `${(v / 1e6).toFixed(1)}M` },
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.06)" } },
      },
      series: [
        {
          name: "Net GEX ($)",
          type: "bar",
          data: filteredStrikes.map((s) => ({
            value: Number(s.net_gex_usd.toFixed(0)),
            itemStyle: { color: s.net_gex_usd >= 0 ? "#10B981" : "#F43F5E" },
          })),
        },
      ],
    };
  }, [filteredStrikes]);

  const impliedMove = useMemo(
    () => computeOptionsImpliedMove(oData, manifest?.earnings?.next_earnings_date),
    [oData, manifest?.earnings?.next_earnings_date],
  );

  const crushSim = useMemo(() => {
    if (!oData || !impliedMove) return null;
    return simulateEarningsIvCrush({
      strategy: "covered_call",
      contracts: oData.contracts,
      expiration: impliedMove.expiration,
      spot: oData.summary.spot,
      riskFreeRate: rfr,
      dividendYield: divY,
      postMovePct,
      ivCrushPct,
    });
  }, [oData, impliedMove, rfr, divY, postMovePct, ivCrushPct]);

  if (!oData) return <div className="text-xs font-mono text-gray-500">Options data unavailable.</div>;

  return (
    <div className="space-y-4">
      <section className="rounded-xl sr-glass p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Dealer Net Gamma Exposure (GEX)</h3>
            <p className="text-xs text-gray-400">
              {lens === "quant"
                ? "BSM strike gamma weighted by OI × 100 × Spot² × 0.01"
                : `Net GEX ${formatCompactUsd(oData.summary.net_gex_total_usd, 2)} · Call Wall ${formatUsd(oData.summary.call_wall)} · Put Wall ${formatUsd(oData.summary.put_wall)}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 text-[11px] font-mono">
            {(["all", "dte_0_7", "dte_0_30", "monthly", "leaps"] as BucketKey[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setBucketKey(k)}
                className={`px-2 py-0.5 rounded border cursor-pointer ${
                  bucketKey === k ? "border-amber-500/45 bg-amber-500/15 text-amber-300" : "border-white/10 text-gray-400"
                }`}
              >
                {k === "all" ? "All" : k === "dte_0_7" ? "0–7d" : k === "dte_0_30" ? "0–30d" : k}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowSurface((v) => !v)}
              className="px-2 py-0.5 rounded border border-white/10 text-gray-200 hover:border-amber-500/40 cursor-pointer"
            >
              {showSurface ? "Hide 3D" : "3D IV"}
            </button>
          </div>
        </div>
        <XRayChip active={xrayMode} tag="yfinance_options_chain" timestamp={bundle.options?._meta.fetched_at} />
        <EChartBox option={gexOption} height={240} />
      </section>

      {showSurface && (
        <section className="rounded-xl sr-glass p-4">
          <Surface3DChart surface={oData.surface_3d} metric="iv_matrix" camera="iso" minMoneyness={0.7} maxMoneyness={1.4} height={340} />
        </section>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-xl sr-glass p-4 space-y-3">
          <div className="text-sm font-semibold">Earnings IV Crush Simulator</div>
          <p className="text-xs text-gray-400">
            {impliedMove
              ? `Next Earnings: ${manifest?.earnings?.next_earnings_date ?? "TBD"} · ±${formatUsd(impliedMove.expectedMoveUsd)} (±${impliedMove.expectedMovePct.toFixed(2)}%)`
              : "Implied straddle move"}
          </p>
          <div className="space-y-2 text-xs font-mono-num">
            <label className="block">
              <div className="flex justify-between text-gray-400">
                <span>Post-Move %</span>
                <span className="text-gray-200">{postMovePct >= 0 ? "+" : ""}{postMovePct}%</span>
              </div>
              <input type="range" min={-25} max={25} step={1} value={postMovePct} onChange={(e) => setPostMovePct(Number(e.target.value))} className="w-full sr-slider cursor-pointer" />
            </label>
            <label className="block">
              <div className="flex justify-between text-gray-400">
                <span>IV Crush %</span>
                <span className="text-gray-200">-{ivCrushPct}%</span>
              </div>
              <input type="range" min={0} max={75} step={5} value={ivCrushPct} onChange={(e) => setIvCrushPct(Number(e.target.value))} className="w-full sr-slider cursor-pointer" />
            </label>
          </div>
          {crushSim && (
            <div className="grid grid-cols-3 gap-2 text-xs font-mono-num">
              <div className="rounded bg-white/[0.03] p-2">
                <div className="text-[10px] text-gray-500">Post IV</div>
                <div className="font-semibold">{crushSim.postCrushIvPct.toFixed(1)}%</div>
              </div>
              <div className="rounded bg-white/[0.03] p-2">
                <div className="text-[10px] text-gray-500">Vega Crush</div>
                <div className={crushSim.vegaCrushPnlUsd >= 0 ? "text-emerald-400 font-semibold" : "text-rose-400 font-semibold"}>{formatUsd(crushSim.vegaCrushPnlUsd)}</div>
              </div>
              <div className="rounded bg-white/[0.03] p-2">
                <div className="text-[10px] text-gray-500">Net P&L</div>
                <div className={crushSim.netPnlUsd >= 0 ? "text-emerald-400 font-semibold" : "text-rose-400 font-semibold"}>{formatUsd(crushSim.netPnlUsd)}</div>
              </div>
            </div>
          )}
        </section>

        <section className="rounded-xl sr-glass p-4 space-y-2 overflow-x-auto">
          <div className="text-sm font-semibold">Daily Top Strike OI Deltas</div>
          {(oData.top_oi_deltas ?? []).length > 0 ? (
            <table className="w-full text-xs font-mono-num">
              <thead className="border-b border-white/[0.08] text-[10px] text-gray-400">
                <tr>
                  <th className="py-1 text-left">Type</th>
                  <th className="py-1 text-right">Strike</th>
                  <th className="py-1 text-right">Curr OI</th>
                  <th className="py-1 text-right">Δ OI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {(oData.top_oi_deltas ?? []).map((r) => (
                  <tr key={`${r.option_type}-${r.strike}`}>
                    <td className="py-1 uppercase">{r.option_type}</td>
                    <td className="py-1 text-right">{formatUsd(r.strike)}</td>
                    <td className="py-1 text-right">{r.curr_oi.toLocaleString()}</td>
                    <td className={`py-1 text-right ${r.delta_oi >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                      {r.delta_oi >= 0 ? "+" : ""}{r.delta_oi.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="text-xs font-mono text-gray-400 py-4">
              Baseline captured ({oData.oi_delta_curr_date ?? "latest"}). Overnight ΔOI populates on next session ingest.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. MARKET STRUCTURE PANEL (Tension Gauge, Float Ring, 13F/MF, FTD T+35)    */
/* -------------------------------------------------------------------------- */

function DrawerMarketPanel({ bundle, xrayMode }: { bundle: TickerBundle; xrayMode: boolean }) {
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
    if (si?.held_pct_institutions != null) return Math.round(totalSharesOut * (si.held_pct_institutions / 100));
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
          animation: false,
          progress: {
            show: true,
            width: 11,
            itemStyle: { color: tension.score >= 72 ? "#F43F5E" : tension.score >= 54 ? "#F59E0B" : "#10B981" },
          },
          axisLine: { lineStyle: { width: 11, color: [[1, "rgba(255,255,255,0.1)"]] } },
          pointer: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          detail: {
            valueAnimation: false,
            offsetCenter: [0, "-4%"],
            fontSize: 24,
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

  const lockupOption = useMemo<EChartsCoreOption>(
    () => ({
      backgroundColor: "transparent",
      tooltip: { ...DARK_TOOLTIP, trigger: "item" },
      legend: { bottom: 0, textStyle: { color: "#9CA3AF", fontSize: 10 } },
      series: [
        {
          type: "pie",
          radius: ["48%", "74%"],
          center: ["50%", "42%"],
          label: { show: false },
          itemStyle: { borderColor: "#0B0D11", borderWidth: 2 },
          data: [
            { name: "Institutions (13F)", value: lockup.institutionalShares, itemStyle: { color: "#F59E0B" } },
            { name: "Insiders", value: lockup.insiderShares, itemStyle: { color: "#38BDF8" } },
            ...(lockup.drsShares > 0
              ? [{ name: "DRS Registered", value: lockup.drsShares, itemStyle: { color: "#10B981" } }]
              : []),
            { name: "Free Float", value: lockup.freeFloatShares, itemStyle: { color: "#374151" } },
          ],
        },
      ],
    }),
    [lockup],
  );

  if (!ms) return <div className="text-xs font-mono text-gray-500">Market structure unavailable.</div>;
  const activeHolders = holderView === "institutional" ? instSection?.institutional ?? [] : instSection?.mutual_funds ?? [];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-xl sr-glass p-4 space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold">Short Interest & Positioning Tension</h3>
              <p className="text-xs text-gray-400">
                SI {si?.short_pct_float?.toFixed(2) ?? "—"}% · {si?.days_to_cover?.toFixed(2) ?? "—"}d DTC · {tension.regime}
              </p>
            </div>
            <XRayChip active={xrayMode} tag="FINRA_SI" timestamp={si?._meta.fetched_at} />
          </div>
          <EChartBox option={tensionOption} height={150} />
        </section>

        <section className="rounded-xl sr-glass p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">Float Lockup Ring ({lockup.effectiveLockupPct}%)</h3>
              <p className="text-xs text-gray-400">Denom: {formatCompactNumber(lockup.totalShares, 2)} total sh</p>
            </div>
            {manifest?.drs_disclosure && cik && (
              <a
                href={buildSecAccessionUrl(cik, manifest.drs_disclosure.accession)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-mono text-emerald-300"
              >
                <ShieldCheck className="h-3 w-3" />
                <span>DRS: {manifest.drs_disclosure.as_of_filing}</span>
              </a>
            )}
          </div>
          <EChartBox option={lockupOption} height={195} />
        </section>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {instSection && (
          <section className="rounded-xl sr-glass p-4 space-y-2 overflow-x-auto">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold">Ownership Concentration</div>
              <div className="inline-flex rounded border border-white/10 p-0.5 text-[10px] font-mono">
                <button
                  type="button"
                  onClick={() => setHolderView("institutional")}
                  className={`px-2 py-0.5 rounded cursor-pointer ${holderView === "institutional" ? "bg-amber-500/20 text-amber-300" : "text-gray-400"}`}
                >
                  Institutions (13F)
                </button>
                <button
                  type="button"
                  onClick={() => setHolderView("mutual_funds")}
                  className={`px-2 py-0.5 rounded cursor-pointer ${holderView === "mutual_funds" ? "bg-amber-500/20 text-amber-300" : "text-gray-400"}`}
                >
                  Mutual Funds
                </button>
              </div>
            </div>
            <table className="w-full text-xs font-mono-num">
              <thead className="border-b border-white/[0.08] text-[10px] text-gray-400">
                <tr>
                  <th className="py-1 text-left font-sans">Holder</th>
                  <th className="py-1 text-right">Shares</th>
                  <th className="py-1 text-right">% Held</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {activeHolders.map((h) => (
                  <tr key={h.holder}>
                    <td className="py-1.5 pr-2 font-sans truncate max-w-[180px]">{h.holder}</td>
                    <td className="py-1.5 pr-2 text-right">{formatCompactNumber(h.shares, 2)}</td>
                    <td className="py-1.5 text-right text-amber-300">{h.pct_held != null ? `${h.pct_held.toFixed(2)}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <section className="rounded-xl sr-glass p-4 space-y-2 overflow-x-auto">
          <div className="text-sm font-semibold">SEC CNS Fails-to-Deliver & T+35</div>
          <table className="w-full text-xs font-mono-num">
            <thead className="border-b border-white/[0.08] text-[10px] text-gray-400">
              <tr>
                <th className="py-1 text-left">Settlement</th>
                <th className="py-1 text-right">Qty</th>
                <th className="py-1 text-right">T+35 Deadline</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {[...ms.ftd.records].reverse().slice(0, 10).map((r) => {
                const t35 = computeFtdT35Deadline(r.settlement_date);
                return (
                  <tr key={r.settlement_date}>
                    <td className="py-1.5 pr-2">{r.settlement_date}</td>
                    <td className="py-1.5 pr-2 text-right">{r.quantity.toLocaleString()}</td>
                    <td className="py-1.5 text-right text-gray-300">{t35.deadlineDate} ({t35.status})</td>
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

/* -------------------------------------------------------------------------- */
/* 4. FILINGS PANEL (8Q Margins, EPS Surprise, Supply Chain, Insiders & News) */
/* -------------------------------------------------------------------------- */

function DrawerFilingsPanel({ bundle, xrayMode }: { bundle: TickerBundle; xrayMode: boolean }) {
  const fData = bundle.fundamentals?.data;
  const manifest = bundle.manifest?.manifest;
  const earningsHistory = bundle.market?.data?.earnings_history ?? [];
  const [newsFilter, setNewsFilter] = useState<"All" | CatalystTimelineItem["tag"]>("All");

  const marginOption = useMemo<EChartsCoreOption>(() => {
    const q8 = [...(fData?.quarterly_statements ?? []).slice(0, 8)].reverse();
    if (!q8.length) return {};
    return {
      backgroundColor: "transparent",
      tooltip: { ...DARK_TOOLTIP, trigger: "axis" },
      legend: { top: 0, textStyle: { color: "#9CA3AF", fontSize: 10 } },
      grid: { left: 46, right: 40, top: 30, bottom: 24 },
      xAxis: {
        type: "category",
        data: q8.map((r) => `${r.fiscal_period} (${r.period_end.slice(2, 7)})`),
        axisLabel: { color: "#9CA3AF", fontSize: 9.5 },
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.1)" } },
      },
      yAxis: [
        { type: "value", axisLabel: { color: "#9CA3AF", fontSize: 10 }, splitLine: { lineStyle: { color: "rgba(255,255,255,0.06)" } } },
        { type: "value", axisLabel: { color: "#9CA3AF", fontSize: 10, formatter: "{value}%" }, splitLine: { show: false } },
      ],
      series: [
        { name: "Rev ($M)", type: "bar", itemStyle: { color: "#F59E0B", opacity: 0.78 }, data: q8.map((r) => (r.revenue ? Number((r.revenue / 1e6).toFixed(1)) : null)) },
        {
          name: "Gross %",
          type: "line",
          yAxisIndex: 1,
          lineStyle: { color: "#10B981", width: 2 },
          itemStyle: { color: "#10B981" },
          data: q8.map((r) => (r.revenue && r.gross_profit != null ? Number(((r.gross_profit / r.revenue) * 100).toFixed(1)) : null)),
        },
      ],
    };
  }, [fData]);

  const epsOption = useMemo<EChartsCoreOption>(() => {
    if (!earningsHistory.length) return {};
    return {
      backgroundColor: "transparent",
      tooltip: { ...DARK_TOOLTIP, trigger: "axis" },
      legend: { top: 0, textStyle: { color: "#9CA3AF", fontSize: 10 } },
      grid: { left: 42, right: 14, top: 30, bottom: 24 },
      xAxis: {
        type: "category",
        data: earningsHistory.map((e) => e.quarter),
        axisLabel: { color: "#9CA3AF", fontSize: 10 },
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.1)" } },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: "#9CA3AF", fontSize: 10, formatter: "${value}" },
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.06)" } },
      },
      series: [
        { name: "Est", type: "bar", itemStyle: { color: "#64748B", opacity: 0.7 }, data: earningsHistory.map((e) => e.eps_estimate ?? null) },
        {
          name: "Actual",
          type: "bar",
          data: earningsHistory.map((e) => ({ value: e.eps_actual ?? null, itemStyle: { color: (e.eps_diff ?? 0) >= 0 ? "#10B981" : "#F43F5E" } })),
        },
      ],
    };
  }, [earningsHistory]);

  const filteredNews = useMemo(() => {
    const items = bundle.news?.data ?? [];
    if (newsFilter === "All") return items.slice(0, 12);
    return items.filter((i) => i.tag === newsFilter).slice(0, 12);
  }, [bundle.news?.data, newsFilter]);

  if (!fData) return <div className="text-xs font-mono text-gray-500">Fundamentals unavailable.</div>;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-xl sr-glass p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">8Q Revenue & Gross Margin %</span>
            <XRayChip active={xrayMode} tag="Revenues" accession={bundle.fundamentals?._meta.filing_accession} />
          </div>
          <EChartBox option={marginOption} height={220} />
        </section>

        <section className="rounded-xl sr-glass p-4 space-y-2">
          <span className="text-sm font-semibold">EPS Surprise History</span>
          {earningsHistory.length > 0 ? (
            <EChartBox option={epsOption} height={220} />
          ) : (
            <div className="h-[220px] flex items-center justify-center text-xs font-mono text-gray-500">No EPS history</div>
          )}
        </section>
      </div>

      {manifest?.supply_chain_shield && (
        <section className="rounded-xl sr-glass p-4 space-y-2">
          <div className="text-sm font-semibold">{manifest.supply_chain_shield.title}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            {(manifest.supply_chain_shield.vendors ?? []).map((v) => (
              <div key={v.name} className="rounded bg-white/[0.03] px-3 py-2 flex justify-between gap-2">
                <span className="truncate text-gray-200">{v.name}</span>
                <span className="font-mono text-[10px] text-amber-300 shrink-0">{v.concentration_risk}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-xl sr-glass p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
              <Newspaper className="h-4 w-4 text-amber-400" /> News & Catalysts
            </span>
            <div className="flex gap-1 text-[10px] font-mono">
              {(["All", "Filing", "Insider", "Earnings", "News"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setNewsFilter(t)}
                  className={`px-2 py-0.5 rounded border cursor-pointer ${
                    newsFilter === t ? "border-amber-500/45 bg-amber-500/15 text-amber-300" : "border-white/10 text-gray-400"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-white/[0.06]">
            {filteredNews.map((item) => (
              <a key={item.id} href={item.url} target="_blank" rel="noopener noreferrer" className="block py-2 hover:text-amber-300">
                <div className="text-[10px] font-mono text-gray-500">[{item.tag}] · {item.published_at.slice(0, 10)}</div>
                <div className="text-xs line-clamp-2">{item.title}</div>
              </a>
            ))}
          </div>
        </section>

        <section className="rounded-xl sr-glass p-4 space-y-2 overflow-x-auto">
          <div className="text-sm font-semibold">SEC Form 4 Insiders</div>
          <table className="w-full text-xs font-mono-num">
            <thead className="border-b border-white/[0.08] text-[10px] text-gray-400">
              <tr>
                <th className="py-1 text-left font-sans">Insider</th>
                <th className="py-1 text-center">Code</th>
                <th className="py-1 text-right">Shares</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {fData.insider_transactions.slice(0, 10).map((tx, i) => (
                <tr key={`${tx.accession}-${i}`}>
                  <td className="py-1.5 pr-2 font-sans truncate max-w-[150px]">{tx.owner_name}</td>
                  <td className="py-1.5 text-center text-amber-300">{tx.transaction_code}</td>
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

/* -------------------------------------------------------------------------- */
/* 5. WATCHLIST & COMPARE 2 PANEL                                             */
/* -------------------------------------------------------------------------- */

function DrawerWatchlistPanel({
  entries,
  activeTicker,
  onSelectTicker,
}: {
  entries: RegistryEntry[];
  activeTicker: string;
  onSelectTicker: (ticker: string) => void;
}) {
  const [tickerA, setTickerA] = useState(activeTicker || "GME");
  const [tickerB, setTickerB] = useState(() => entries.find((e) => e.ticker !== activeTicker)?.ticker ?? "NVDA");
  const [compareData, setCompareData] = useState<{
    a: { market: MarketSnapshot | null; sotp: SotpSnapshot | null } | null;
    b: { market: MarketSnapshot | null; sotp: SotpSnapshot | null } | null;
  }>({ a: null, b: null });

  useEffect(() => {
    let cancelled = false;
    const loadOne = async (sym: string) => {
      const slug = sym.toLowerCase();
      const [market, sotp] = await Promise.all([
        fetch(`/data/${slug}/market.json`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch(`/data/${slug}/sotp.json`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      return { market, sotp };
    };
    Promise.all([loadOne(tickerA), loadOne(tickerB)]).then(([a, b]) => {
      if (!cancelled) setCompareData({ a, b });
    });
    return () => {
      cancelled = true;
    };
  }, [tickerA, tickerB]);

  const compareOption = useMemo<EChartsCoreOption>(() => {
    const hA = compareData.a?.market?.data?.history.slice(-126) ?? [];
    const hB = compareData.b?.market?.data?.history.slice(-126) ?? [];
    if (hA.length < 2 || hB.length < 2) return {};
    const mapB = new Map(hB.map((pt) => [pt.time, pt.close]));
    const aligned = hA
      .filter((pt) => mapB.has(pt.time) && pt.close > 0 && (mapB.get(pt.time) ?? 0) > 0)
      .map((pt) => ({ time: pt.time, a: pt.close, b: mapB.get(pt.time)! }));
    if (aligned.length < 2) return {};
    const bA = aligned[0].a;
    const bB = aligned[0].b;
    return {
      backgroundColor: "transparent",
      tooltip: { ...DARK_TOOLTIP, trigger: "axis" },
      legend: { top: 0, textStyle: { color: "#9CA3AF", fontSize: 10 } },
      grid: { left: 42, right: 14, top: 28, bottom: 22 },
      xAxis: {
        type: "category",
        data: aligned.map((p) => p.time.slice(5)),
        axisLabel: { color: "#9CA3AF", fontSize: 10 },
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.1)" } },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLabel: { color: "#9CA3AF", fontSize: 10 },
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.06)" } },
      },
      series: [
        { name: `${tickerA} (100)`, type: "line", showSymbol: false, lineStyle: { width: 2, color: "#F59E0B" }, data: aligned.map((p) => Number(((p.a / bA) * 100).toFixed(2))) },
        { name: `${tickerB} (100)`, type: "line", showSymbol: false, lineStyle: { width: 2, color: "#10B981" }, data: aligned.map((p) => Number(((p.b / bB) * 100).toFixed(2))) },
      ],
    };
  }, [compareData, tickerA, tickerB]);

  return (
    <div className="space-y-4">
      <section className="rounded-xl sr-glass p-4 overflow-x-auto">
        <div className="text-sm font-semibold mb-2">Watchlist Screener (Click to Switch)</div>
        <table className="w-full text-xs font-mono-num">
          <thead className="border-b border-white/[0.08] text-[10px] text-gray-400">
            <tr>
              <th className="py-1.5 text-left font-sans">Ticker</th>
              <th className="py-1.5 text-right">Spot</th>
              <th className="py-1.5 text-right">SOTP Floor</th>
              <th className="py-1.5 text-right">Net GEX</th>
              <th className="py-1.5 text-right">SI % Float</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {entries.map((e) => (
              <tr key={e.ticker} onClick={() => onSelectTicker(e.ticker)} className="cursor-pointer hover:bg-white/[0.04]">
                <td className="py-2 pr-2 font-sans">
                  <span className="font-mono font-bold text-amber-400">{e.ticker}</span>{" "}
                  <span className="text-gray-400">{e.name}</span>
                </td>
                <td className="py-2 text-right">{formatUsd(e.spot_price)}</td>
                <td className="py-2 text-right text-amber-300">{formatUsd(e.sotp_floor_mtm)}</td>
                <td className="py-2 text-right">{formatCompactUsd(e.net_gex_total_usd, 1)}</td>
                <td className="py-2 text-right">{e.short_pct_float ? `${e.short_pct_float.toFixed(2)}%` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rounded-xl sr-glass p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold">Compare 2 Normalized 6M Curve (Rebased = 100)</span>
          <div className="flex gap-2">
            <select aria-label="Ticker A" value={tickerA} onChange={(e) => setTickerA(e.target.value)} className="rounded border border-white/10 bg-[#0B0D11] px-2 py-1 text-xs font-mono">
              {entries.map((e) => <option key={e.ticker} value={e.ticker}>{e.ticker}</option>)}
            </select>
            <select aria-label="Ticker B" value={tickerB} onChange={(e) => setTickerB(e.target.value)} className="rounded border border-white/10 bg-[#0B0D11] px-2 py-1 text-xs font-mono">
              {entries.map((e) => <option key={e.ticker} value={e.ticker}>{e.ticker}</option>)}
            </select>
          </div>
        </div>
        <EChartBox option={compareOption} height={220} />
      </section>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. GROUNDED AI COPILOT PANEL                                               */
/* -------------------------------------------------------------------------- */

function DrawerCopilotPanel({ bundle, lens }: { bundle: TickerBundle; lens: ReadingLens }) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [modelName, setModelName] = useState("gemini-4-hydrogen");
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<Array<{ id: string; role: "user" | "assistant"; text: string }>>([]);

  useEffect(() => {
    fetch("/api/copilot", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { configured?: boolean; model?: string }) => {
        setConfigured(Boolean(d.configured));
        if (d.model) setModelName(d.model);
      })
      .catch(() => setConfigured(false));
  }, []);

  const ticker = bundle.ticker;

  const quick = (kind: "sotp" | "gex") => {
    let ans = "";
    if (kind === "sotp" && bundle.sotp?.data) {
      const s = bundle.sotp.data;
      ans = `${ticker} Pro-Forma Floor: ${formatUsd(s.sotp_floor_mtm)} (${formatPct(s.margin_of_safety_pct, 1, true)}) · Shares ${formatCompactNumber(s.shares_count, 2)} · Par Debt ${formatCompactUsd(s.total_debt_adjusted_par_usd, 2)}`;
    } else if (bundle.options?.data) {
      const o = bundle.options.data.summary;
      ans = `${ticker} Net GEX: ${formatCompactUsd(o.net_gex_total_usd, 2)} · Call Wall ${formatUsd(o.call_wall)} · Put Wall ${formatUsd(o.put_wall)} · ATM IV ${o.front_atm_iv?.toFixed(1) ?? "—"}%`;
    }
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", text: `Quick: ${kind.toUpperCase()}` },
      { id: `a-${Date.now() + 1}`, role: "assistant", text: ans },
    ]);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || sending) return;
    setQuestion("");
    setMessages((p) => [...p, { id: `u-${Date.now()}`, role: "user", text: q }]);
    setSending(true);
    try {
      const res = await fetch("/api/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticker, question: q, lens }),
      });
      const data = await res.json();
      setMessages((p) => [
        ...p,
        { id: `a-${Date.now()}`, role: "assistant", text: data.mode === "live" ? data.answer : data.message ?? "Add GEMINI_API_KEY in Vercel env." },
      ]);
    } catch {
      setMessages((p) => [...p, { id: `a-${Date.now()}`, role: "assistant", text: "Copilot request failed." }]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col h-full space-y-3">
      <div className="flex items-center justify-between">
        <div className="inline-flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-emerald-400" />
          <span>Grounded Copilot ({modelName} · {lens})</span>
        </div>
        <div className="flex gap-1.5 text-[11px] font-mono">
          <button type="button" onClick={() => quick("sotp")} className="px-2 py-1 rounded border border-white/10 hover:border-amber-500/40 cursor-pointer">
            SOTP
          </button>
          <button type="button" onClick={() => quick("gex")} className="px-2 py-1 rounded border border-white/10 hover:border-amber-500/40 cursor-pointer">
            GEX
          </button>
        </div>
      </div>

      {configured === false && (
        <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-xs text-amber-200 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            Optional: Add `GEMINI_API_KEY` in Vercel env for free live Q&A.
          </span>
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline shrink-0">
            Key <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}

      <div className="flex-1 min-h-[260px] rounded-xl sr-glass p-3 space-y-2.5 overflow-y-auto text-xs">
        {messages.map((m) => (
          <div key={m.id} className={`rounded-lg p-2.5 whitespace-pre-wrap leading-relaxed ${m.role === "user" ? "ml-8 bg-amber-500/15 border border-amber-500/30" : "mr-2 bg-white/[0.04] border border-white/[0.08]"}`}>
            {m.text}
          </div>
        ))}
      </div>

      <form onSubmit={submit} className="flex gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={`Ask ${modelName} about ${ticker}...`}
          className="flex-1 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-gray-500 focus:border-amber-500/60 focus:outline-none"
        />
        <button type="submit" disabled={sending || !question.trim()} className="rounded-lg bg-amber-500 px-3 py-2 text-black font-semibold cursor-pointer disabled:opacity-40">
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* COMMAND PALETTE (Cmd+K)                                                    */
/* -------------------------------------------------------------------------- */

export function ShowroomCommandPalette({
  open,
  onClose,
  tickers,
  activeTicker,
  filings,
  xrayMode,
  onSelectTicker,
  onOpenDrawer,
  onToggleXray,
  onSwitchUi,
}: {
  open: boolean;
  onClose: () => void;
  tickers: RegistryEntry[];
  activeTicker: string;
  filings: SecFilingRecord[];
  xrayMode: boolean;
  onSelectTicker: (ticker: string) => void;
  onOpenDrawer: (tab: DrawerTabId) => void;
  onToggleXray: () => void;
  onSwitchUi: (ui: ShowroomUiId) => void;
}) {
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const items = useMemo(() => {
    const out: Array<{ id: string; kind: "ticker" | "ui" | "drawer" | "filing"; title: string; sub: string; badge: string; act: () => void }> = [];
    for (const t of tickers) {
      out.push({
        id: `t-${t.ticker}`,
        kind: "ticker",
        title: `${t.ticker} — ${t.name}`,
        sub: `Spot ${formatUsd(t.spot_price)} · Floor ${formatUsd(t.sotp_floor_mtm)}`,
        badge: t.ticker === activeTicker ? "ACTIVE" : "TICKER",
        act: () => {
          onSelectTicker(t.ticker);
          onClose();
        },
      });
    }
    for (const ui of [
      { id: "desk" as const, label: "Direction D — Tactile Desk OS" },
      { id: "gravity" as const, label: "Direction B — Market Gravity 3D" },
      { id: "dossier" as const, label: "Direction C — Executive Dossier" },
      { id: "v3" as const, label: "v3.0 Classic Terminal" },
    ]) {
      out.push({
        id: `ui-${ui.id}`,
        kind: "ui",
        title: ui.label,
        sub: `Switch Showroom workspace to ?ui=${ui.id}`,
        badge: "UI",
        act: () => {
          onSwitchUi(ui.id);
          onClose();
        },
      });
    }
    for (const t of DRAWER_TABS) {
      out.push({
        id: `d-${t.id}`,
        kind: "drawer",
        title: `Open ${t.label} Drawer`,
        sub: `Inspect ${activeTicker} ${t.label} analytics`,
        badge: "PANEL",
        act: () => {
          onClose();
          onOpenDrawer(t.id);
        },
      });
    }
    out.push({
      id: "xray",
      kind: "drawer",
      title: `${xrayMode ? "Disable" : "Enable"} X-Ray Provenance (or hold X)`,
      sub: "Reveal XBRL tags, SEC accessions & CUSIPs inline",
      badge: "X-RAY",
      act: () => {
        onToggleXray();
        onClose();
      },
    });
    for (const fl of filings.slice(0, 8)) {
      out.push({
        id: fl.accession,
        kind: "filing",
        title: `${activeTicker} Form ${fl.form} (${fl.filing_date})`,
        sub: fl.accession,
        badge: fl.form,
        act: () => {
          window.open(fl.edgar_url, "_blank", "noopener,noreferrer");
          onClose();
        },
      });
    }
    return out;
  }, [tickers, activeTicker, filings, xrayMode, onSelectTicker, onOpenDrawer, onToggleXray, onSwitchUi, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((i) => i.title.toLowerCase().includes(q) || i.sub.toLowerCase().includes(q)) : items.slice(0, 14);
  }, [items, query]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Showroom Command Palette"
      data-testid="showroom-command-palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-14 px-3 backdrop-blur-sm"
    >
      <div className="w-full max-w-xl rounded-xl border border-white/15 bg-[#0B0D11]/95 shadow-2xl overflow-hidden">
        <div className="flex items-center gap-2 border-b border-white/[0.08] px-3.5 py-2.5">
          <Search className="h-4 w-4 text-amber-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              else if (e.key === "Enter" && filtered[0]) filtered[0].act();
            }}
            placeholder="Jump ticker, Direction D/B/C, drawer, or SEC filing..."
            className="w-full bg-transparent text-xs sm:text-sm text-gray-100 placeholder:text-gray-500 focus:outline-none"
          />
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-white cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto divide-y divide-white/[0.06] p-1.5">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.act}
              className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-white/[0.05] cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-amber-400 shrink-0">
                  {item.kind === "ticker" && <Layers className="h-3.5 w-3.5" />}
                  {item.kind === "ui" && <ArrowRight className="h-3.5 w-3.5" />}
                  {item.kind === "filing" && <FileText className="h-3.5 w-3.5" />}
                  {item.kind === "drawer" && <ScanLine className="h-3.5 w-3.5" />}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-gray-100 truncate">{item.title}</div>
                  <div className="text-[11px] font-mono text-gray-400 truncate">{item.sub}</div>
                </div>
              </div>
              <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-mono text-amber-300 shrink-0">
                {item.badge}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
