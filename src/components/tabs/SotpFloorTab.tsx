"use client";

import React, { useEffect, useMemo, useState } from "react";
import { BookmarkPlus, ExternalLink, RotateCcw, ShieldAlert, TrendingDown, TrendingUp, Trash2 } from "lucide-react";
import type { EChartsCoreOption } from "echarts";
import type { ReadingLens, TickerBundle } from "@/types/terminal";
import {
  computeInteractiveSotp,
  defaultSotpControls,
  type CapitalStructureMode,
  type DebtBasisMode,
  type SotpScenarioControls,
} from "@/lib/sotp";
import { evaluateDcf } from "@/lib/dcf";
import { buildFootballFieldModels } from "@/lib/valuation";
import { loadSotpPresets, saveSotpPresets, type SavedSotpPreset } from "@/lib/storage";
import { buildSecAccessionUrl, formatCompactNumber, formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { ProvenancePill, type ProvenanceInspectTarget } from "../ProvenancePill";
import { EChartBox } from "../charts/EChartBox";
import { RegimeHistoryCard } from "../RegimeHistoryCard";

interface SotpFloorTabProps {
  bundle: TickerBundle;
  lens?: ReadingLens;
  onInspectProvenance: (target: ProvenanceInspectTarget) => void;
}

type ValuationSubTab = "sotp" | "dcf" | "stress";

export function SotpFloorTab({ bundle, lens = "thesis", onInspectProvenance }: SotpFloorTabProps) {
  const sotp = bundle.sotp;
  const sData = sotp?.data;
  const fundData = bundle.fundamentals?.data;
  const manifest = bundle.manifest?.manifest;
  const cik = manifest?.cik;
  const liveSpot = bundle.market?.data?.quote.price ?? sData?.spot_price ?? 0;

  const [subTab, setSubTab] = useState<ValuationSubTab>("sotp");
  const [controls, setControls] = useState<SotpScenarioControls | null>(null);
  const [presets, setPresets] = useState<SavedSotpPreset[]>([]);
  const [presetName, setPresetName] = useState("");

  // DCF interactive parameters
  const ttmRevenue = useMemo(() => {
    const qs = (fundData?.quarterly_statements ?? []).filter((r) => r.revenue !== null && r.revenue !== undefined);
    if (qs.length >= 4) return qs.slice(0, 4).reduce((s, r) => s + (r.revenue ?? 0), 0);
    const ans = (fundData?.annual_statements ?? []).filter((r) => r.revenue !== null && r.revenue !== undefined);
    return ans[0]?.revenue ?? 1_000_000_000;
  }, [fundData]);

  const defaultFcfMargin = useMemo(() => {
    if (fundData?.ttm_fcf_usd && ttmRevenue > 0) {
      return Number(Math.min(45, Math.max(2, (fundData.ttm_fcf_usd / ttmRevenue) * 100)).toFixed(1));
    }
    return 12.0;
  }, [fundData, ttmRevenue]);

  const [waccPct, setWaccPct] = useState<number>(9.5);
  const [tgPct, setTgPct] = useState<number>(2.5);
  const [revCagrPct, setRevCagrPct] = useState<number>(4.0);
  const [fcfMarginPct, setFcfMarginPct] = useState<number>(defaultFcfMargin);
  const [includeNonOp, setIncludeNonOp] = useState<boolean>(true);

  useEffect(() => {
    setFcfMarginPct(defaultFcfMargin);
  }, [defaultFcfMargin, bundle.ticker]);

  useEffect(() => {
    if (sData) {
      setControls(defaultSotpControls(sData));
      setPresets(loadSotpPresets(sData.ticker));
    } else {
      setControls(null);
    }
  }, [sData]);

  const scenario = useMemo(() => {
    if (!sData || !controls) return null;
    return computeInteractiveSotp(sData, controls, liveSpot);
  }, [sData, controls, liveSpot]);

  const nonOpNetCashUsd = useMemo(() => {
    if (!scenario) return 0;
    const opcoVal = scenario.rows.find((r) => r.category === "opco")?.valueUsd ?? 0;
    return scenario.grossAssetsUsd - opcoVal - scenario.totalDebtUsd;
  }, [scenario]);

  const dcfResult = useMemo(() => {
    if (!scenario) return null;
    return evaluateDcf({
      baseRevenueUsd: ttmRevenue,
      revenueCagrPct: revCagrPct,
      fcfMarginPct,
      waccPct,
      terminalGrowthPct: tgPct,
      nonOpNetCashUsd,
      sharesCount: scenario.sharesUsed,
      spotPrice: liveSpot,
      includeNonOpAssets: includeNonOp,
    });
  }, [scenario, ttmRevenue, revCagrPct, fcfMarginPct, waccPct, tgPct, nonOpNetCashUsd, liveSpot, includeNonOp]);

  // Stress Test Scenarios
  const stressScenarios = useMemo(() => {
    if (!sData || !controls) return [];
    const base = computeInteractiveSotp(sData, controls, liveSpot);
    const liq = computeInteractiveSotp(
      sData,
      { ...controls, opcoMultiple: manifest?.sotp.opco.liquidation_floor_multiple ?? 0 },
      liveSpot
    );
    const shockedOverrides: Record<string, number> = {};
    for (const c of sData.components) {
      if (c.category === "equity_stake" && c.live_price) {
        shockedOverrides[c.id] = c.live_price * 0.7; // -30% equity shock
      } else if (c.category === "crypto" && c.live_price) {
        shockedOverrides[c.id] = c.live_price * 0.5; // -50% crypto shock
      }
    }
    const mktShock = computeInteractiveSotp(
      sData,
      {
        ...controls,
        opcoMultiple: manifest?.sotp.opco.liquidation_floor_multiple ?? 0,
        assetPriceOverrides: shockedOverrides,
      },
      liveSpot
    );
    const severePutStress = computeInteractiveSotp(
      sData,
      {
        ...controls,
        opcoMultiple: manifest?.sotp.opco.liquidation_floor_multiple ?? 0,
        cashHaircutPct: 15,
        debtBasis: "par",
        assetPriceOverrides: shockedOverrides,
      },
      liveSpot
    );

    return [
      {
        name: "Base Pro-Forma (Selected)",
        detail: `${controls.opcoMultiple.toFixed(1)}x EBIT + Live MTM Assets`,
        floor: base.impliedFloorPerShare,
        netEquity: base.netEquityUsd,
        diffPct: base.marginOfSafetyPct,
      },
      {
        name: "Pure Asset Liquidation Floor",
        detail: "0x OpCo EBIT (Cash + Holdings - Debt only)",
        floor: liq.impliedFloorPerShare,
        netEquity: liq.netEquityUsd,
        diffPct: liq.marginOfSafetyPct,
      },
      {
        name: "Market Drawdown (-30% Eq / -50% BTC)",
        detail: "0x OpCo + Severe MTM Asset Shock",
        floor: mktShock.impliedFloorPerShare,
        netEquity: mktShock.netEquityUsd,
        diffPct: mktShock.marginOfSafetyPct,
      },
      {
        name: "2028 Put & Liquidity Haircut Stress",
        detail: "0x OpCo + Asset Shock + 15% Cash Haircut @ Par Debt",
        floor: severePutStress.impliedFloorPerShare,
        netEquity: severePutStress.netEquityUsd,
        diffPct: severePutStress.marginOfSafetyPct,
      },
    ];
  }, [sData, controls, liveSpot, manifest]);

  const waterfallOption = useMemo<EChartsCoreOption>(() => {
    if (!scenario || !sData) return {};
    const names = [...scenario.rows.map((r) => r.label.replace(" (4,710 BTC)", "")), "Debt", "Net Equity Floor"];
    const positives = scenario.rows.map((r) => r.perShare);
    const debtPerSh = scenario.sharesUsed > 0 ? scenario.totalDebtUsd / scenario.sharesUsed : 0;

    const baseData: number[] = [];
    const posData: Array<number | "-"> = [];
    const negData: Array<number | "-"> = [];
    const finalData: Array<number | "-"> = [];

    let running = 0;
    for (const v of positives) {
      baseData.push(Number(running.toFixed(2)));
      posData.push(Number(v.toFixed(2)));
      negData.push("-");
      finalData.push("-");
      running += v;
    }
    const afterDebt = Math.max(0, running - debtPerSh);
    baseData.push(Number(afterDebt.toFixed(2)));
    posData.push("-");
    negData.push(Number(debtPerSh.toFixed(2)));
    finalData.push("-");

    baseData.push(0);
    posData.push("-");
    negData.push("-");
    finalData.push(Number(scenario.impliedFloorPerShare.toFixed(2)));

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
      },
      grid: { left: 68, right: 24, top: 38, bottom: 72 },
      xAxis: {
        type: "category",
        data: names,
        axisLabel: { color: "#94A3B8", fontSize: 10, interval: 0, rotate: 15 },
        axisLine: { lineStyle: { color: "#334155" } },
      },
      yAxis: {
        type: "value",
        name: "$ / Share",
        nameTextStyle: { color: "#94A3B8", fontSize: 10 },
        axisLabel: { color: "#94A3B8", fontSize: 11, formatter: "${value}" },
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: [
        {
          name: "Base",
          type: "bar",
          stack: "total",
          silent: true,
          itemStyle: { borderColor: "transparent", color: "transparent" },
          emphasis: { itemStyle: { borderColor: "transparent", color: "transparent" } },
          data: baseData,
        },
        {
          name: "Asset Contribution ($/sh)",
          type: "bar",
          stack: "total",
          label: { show: true, position: "top", color: "#A5F3FC", fontSize: 10, formatter: "${c}" },
          itemStyle: { color: "#F59E0B", borderRadius: [3, 3, 0, 0] },
          data: posData,
        },
        {
          name: "Debt Deduction ($/sh)",
          type: "bar",
          stack: "total",
          label: { show: true, position: "bottom", color: "#FCA5A5", fontSize: 10, formatter: "-${c}" },
          itemStyle: { color: "#EF4444", borderRadius: [0, 0, 3, 3] },
          data: negData,
        },
        {
          name: "Implied SOTP Floor ($/sh)",
          type: "bar",
          stack: "total",
          label: { show: true, position: "top", color: "#6EE7B7", fontSize: 11, fontWeight: "bold", formatter: "${c}" },
          itemStyle: { color: "#10B981", borderRadius: [3, 3, 0, 0] },
          data: finalData,
          markLine: {
            symbol: "none",
            lineStyle: { color: "#F59E0B", type: "dashed", width: 1.5 },
            label: { position: "insideEndTop", color: "#FCD34D", formatter: `Spot $${liveSpot.toFixed(2)}` },
            data: [{ yAxis: liveSpot }],
          },
        },
      ],
    };
  }, [scenario, sData, liveSpot]);

  const dcfChartOption = useMemo<EChartsCoreOption>(() => {
    if (!dcfResult) return {};
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
      },
      legend: { top: 2, textStyle: { color: "#94A3B8", fontSize: 11 } },
      grid: { left: 56, right: 20, top: 38, bottom: 28 },
      xAxis: {
        type: "category",
        data: dcfResult.projections.map((p) => `Year ${p.year}`),
        axisLabel: { color: "#94A3B8", fontSize: 11 },
      },
      yAxis: {
        type: "value",
        name: "$ Millions",
        nameTextStyle: { color: "#94A3B8", fontSize: 10 },
        axisLabel: { color: "#94A3B8", fontSize: 10 },
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: [
        {
          name: "Projected Unlevered FCF ($M)",
          type: "bar",
          itemStyle: { color: "#F59E0B", borderRadius: [3, 3, 0, 0] },
          data: dcfResult.projections.map((p) => Number((p.fcfUsd / 1e6).toFixed(1))),
        },
        {
          name: "Present Value of FCF ($M)",
          type: "bar",
          itemStyle: { color: "#10B981", borderRadius: [3, 3, 0, 0] },
          data: dcfResult.projections.map((p) => Number((p.pvFcfUsd / 1e6).toFixed(1))),
        },
      ],
    };
  }, [dcfResult]);

  const stressChartOption = useMemo<EChartsCoreOption>(() => {
    if (stressScenarios.length === 0) return {};
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
      },
      grid: { left: 60, right: 24, top: 32, bottom: 54 },
      xAxis: {
        type: "category",
        data: stressScenarios.map((s) => s.name),
        axisLabel: { color: "#94A3B8", fontSize: 10, interval: 0, rotate: 10 },
      },
      yAxis: {
        type: "value",
        name: "Implied Floor ($/sh)",
        nameTextStyle: { color: "#94A3B8", fontSize: 10 },
        axisLabel: { color: "#94A3B8", fontSize: 11, formatter: "${value}" },
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: [
        {
          name: "Stressed Floor ($/sh)",
          type: "bar",
          barMaxWidth: 58,
          label: { show: true, position: "top", color: "#E2E8F0", fontSize: 11, formatter: "${c}" },
          data: stressScenarios.map((s, idx) => ({
            value: s.floor,
            itemStyle: {
              color: idx === 0 ? "#F59E0B" : idx === 1 ? "#10B981" : idx === 2 ? "#F59E0B" : "#EF4444",
              borderRadius: [4, 4, 0, 0],
            },
          })),
          markLine: {
            symbol: "none",
            lineStyle: { color: "#F8FAFC", type: "dashed", width: 1.5 },
            label: { position: "insideEndTop", color: "#F8FAFC", formatter: `Live Spot $${liveSpot.toFixed(2)}` },
            data: [{ yAxis: liveSpot }],
          },
        },
      ],
    };
  }, [stressScenarios, liveSpot]);

  const footballRows = useMemo(() => {
    return buildFootballFieldModels({
      manifest,
      market: bundle.market?.data,
      fundamentals: fundData,
      sotp: sData,
      dcfInputs: scenario
        ? {
            baseRevenueUsd: ttmRevenue,
            revenueCagrPct: revCagrPct,
            fcfMarginPct,
            waccPct,
            terminalGrowthPct: tgPct,
            nonOpNetCashUsd,
            sharesCount: scenario.sharesUsed,
            spotPrice: liveSpot,
            includeNonOpAssets: includeNonOp,
          }
        : null,
    });
  }, [manifest, bundle.market?.data, fundData, sData, scenario, ttmRevenue, revCagrPct, fcfMarginPct, waccPct, tgPct, nonOpNetCashUsd, liveSpot, includeNonOp]);

  const applicableFootball = useMemo(() => footballRows.filter((r) => r.applicable && r.low !== null && r.high !== null), [footballRows]);
  const excludedFootball = useMemo(() => footballRows.filter((r) => !r.applicable), [footballRows]);

  const footballChartOption = useMemo<EChartsCoreOption>(() => {
    if (applicableFootball.length === 0) return {};
    const ordered = [...applicableFootball].reverse();
    const maxVal = Math.max(liveSpot * 1.15, ...ordered.map((r) => r.high ?? 0), 10);
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: "#111317",
        borderColor: "#262C36",
        textStyle: { color: "#F3F4F6", fontSize: 11 },
        formatter: (params: Array<{ dataIndex?: number }>) => {
          const idx = params?.[0]?.dataIndex ?? 0;
          const row = ordered[idx];
          if (!row) return "";
          return `<b>${row.method}</b><br/>Low: $${row.low?.toFixed(2)} · Mid: $${row.mid?.toFixed(2)} · High: $${row.high?.toFixed(2)}<br/><span style="color:#9CA3AF">${row.methodologyNote}</span>`;
        },
      },
      grid: { left: 145, right: 24, top: 28, bottom: 26 },
      xAxis: {
        type: "value",
        min: 0,
        max: Number((maxVal * 1.08).toFixed(0)),
        axisLabel: { color: "#9CA3AF", fontSize: 10, formatter: "${value}" },
        splitLine: { lineStyle: { color: "#1F242D" } },
      },
      yAxis: {
        type: "category",
        data: ordered.map((r) => r.method),
        axisLabel: { color: "#D1D5DB", fontSize: 10, fontFamily: "var(--font-jetbrains-mono)" },
        axisLine: { lineStyle: { color: "#1F242D" } },
      },
      series: [
        {
          name: "BaseOffset",
          type: "bar",
          stack: "ff",
          silent: true,
          itemStyle: { borderColor: "transparent", color: "transparent" },
          emphasis: { itemStyle: { borderColor: "transparent", color: "transparent" } },
          data: ordered.map((r) => r.low ?? 0),
        },
        {
          name: "Valuation Range",
          type: "bar",
          stack: "ff",
          barWidth: 16,
          data: ordered.map((r) => ({
            value: Number(((r.high ?? 0) - (r.low ?? 0)).toFixed(2)),
            itemStyle: {
              color:
                r.id === "sotp_range"
                  ? "rgba(245, 158, 11, 0.78)"
                  : r.id === "dcf_5y"
                    ? "rgba(16, 185, 129, 0.75)"
                    : "rgba(148, 163, 184, 0.55)",
              borderRadius: 4,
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
          markLine: liveSpot > 0
            ? {
                symbol: "none",
                lineStyle: { color: "#F59E0B", type: "dashed", width: 1.5 },
                label: {
                  position: "end",
                  distance: 4,
                  color: "#FCD34D",
                  fontSize: 10,
                  formatter: `Spot $${liveSpot.toFixed(2)}`,
                },
                data: [{ xAxis: liveSpot }],
              }
            : undefined,
        },
        {
          name: "Midpoint",
          type: "scatter",
          symbol: "diamond",
          symbolSize: 8,
          itemStyle: { color: "#F3F4F6" },
          data: ordered.map((r) => r.mid ?? 0),
        },
      ],
    };
  }, [applicableFootball, liveSpot]);

  if (!sData || !controls || !scenario) {
    return (
      <div className="rounded-xl border border-[#1F242D] bg-[#111317] p-8 text-center text-xs font-mono text-slate-400">
        SOTP valuation snapshot unavailable.
      </div>
    );
  }

  const handleSavePreset = () => {
    const clean = presetName.trim() || `Scenario ${presets.length + 1}`;
    const next: SavedSotpPreset[] = [
      { id: `${Date.now()}`, name: clean, createdAt: new Date().toISOString(), controls },
      ...presets.slice(0, 7),
    ];
    setPresets(next);
    saveSotpPresets(sData.ticker, next);
    setPresetName("");
  };

  const handleDeletePreset = (id: string) => {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    saveSotpPresets(sData.ticker, next);
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation for Valuation Suite */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1F242D] bg-[#111317] p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "sotp", label: "SOTP Valuation Floor" },
              { id: "dcf", label: "DCF Model & Sensitivity" },
              { id: "stress", label: "Downside Stress Test" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-mono font-semibold cursor-pointer transition-colors ${
                subTab === tab.id
                  ? "bg-amber-500/20 text-amber-200 border border-amber-500/45"
                  : "bg-[#090A0C] text-gray-400 border border-[#1F242D] hover:text-gray-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
          {manifest?.common_cusip && (
            <span className="rounded-md border border-[#1F242D] bg-[#090A0C] px-2 py-1 text-[10px] font-mono text-gray-400">
              Common CUSIP: <span className="text-gray-200">{manifest.common_cusip}</span>
            </span>
          )}
        </div>
        <ProvenancePill
          label="Multi-Model Valuation Suite"
          meta={sotp?._meta}
          cik={cik}
          onInspect={onInspectProvenance}
        />
      </div>

      {/* ================= 8-MODEL VALUATION FOOTBALL FIELD (VISIBLE ON SOTP) ================= */}
      {subTab === "sotp" && (
        <section
          data-testid="valuation-football-field"
          className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-gray-100">
                Multi-Model Valuation &quot;Football Field&quot; ($ / Share)
              </h2>
              <p className="text-xs text-gray-400">
                {lens === "quant"
                  ? "52W Range, SOTP, Unlevered 5Y DCF (+/-1.5% WACC), Consensus, EV/EBIT, EV/Rev, P/FCF & NAV"
                  : "Cross-checking intrinsic value bands against current market price (excluding distorted/N/A multiples)"}
              </p>
            </div>
            <span className="rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[11px] font-mono text-amber-300">
              {applicableFootball.length}/{footballRows.length} Active Models
            </span>
          </div>

          {applicableFootball.length > 0 && (
            <EChartBox option={footballChartOption} height={Math.max(210, applicableFootball.length * 36 + 50)} />
          )}

          {excludedFootball.length > 0 && (
            <div
              data-testid="football-field-excluded"
              className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1 border-t border-[#1F242D]"
            >
              {excludedFootball.map((ex) => (
                <div
                  key={ex.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-[#1F242D] bg-[#090A0C] px-3 py-2 text-[11px]"
                >
                  <span className="font-mono font-semibold text-gray-300 shrink-0">{ex.method}</span>
                  <span className="text-gray-400 text-right">{ex.naReason}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ================= SUB-TAB 1: SOTP FLOOR ================= */}
      {subTab === "sotp" && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-amber-300/80">Interactive SOTP Floor</div>
              <div className="text-2xl font-bold font-mono-num text-amber-200 mt-1">
                {formatUsd(scenario.impliedFloorPerShare)}
              </div>
              <div className="text-[11px] font-mono-num text-slate-300 mt-0.5">
                vs Spot {formatUsd(liveSpot)} ({formatPct(scenario.marginOfSafetyPct, 1, true)})
              </div>
            </div>
            <div className="rounded-xl border border-[#1F242D] bg-[#111317] p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Gross Asset Value</div>
              <div className="text-xl font-bold font-mono-num text-slate-100 mt-1">
                {formatCompactUsd(scenario.grossAssetsUsd, 2)}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                {controls.valuationMode === "mtm" ? "Live MTM" : "10-Q Carrying"}
              </div>
            </div>
            <div className="rounded-xl border border-[#1F242D] bg-[#111317] p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Debt Deduction ({controls.debtBasis === "par" ? "Par" : "Carrying"})
              </div>
              <div className="text-xl font-bold font-mono-num text-rose-300 mt-1">
                -{formatCompactUsd(scenario.totalDebtUsd, 2)}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                {controls.capitalStructureMode === "pro_forma"
                  ? "Post-Exchange Remaining"
                  : controls.capitalStructureMode === "diluted"
                  ? scenario.convertedDebtIds.length > 0
                    ? `${scenario.convertedDebtIds.length}/${sData.debt_items.filter((d) => d.conversion_rate).length} Tranches Converted`
                    : "OTM - Held as Debt"
                  : "10-Q Reported"}
              </div>
            </div>
            <div className="rounded-xl border border-[#1F242D] bg-[#111317] p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Net Implied Equity</div>
              <div className="text-xl font-bold font-mono-num text-emerald-300 mt-1">
                {formatCompactUsd(scenario.netEquityUsd, 2)}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                Divisor: {formatCompactNumber(scenario.sharesUsed, 2)} sh
              </div>
            </div>
            <div className="col-span-2 lg:col-span-1 rounded-xl border border-[#1F242D] bg-[#111317] p-3.5 flex flex-col justify-between">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Capital Structure</div>
              <div className="text-xs font-mono text-amber-300 mt-1">{scenario.sharesLabel}</div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                0x Floor: {formatUsd(computeInteractiveSotp(sData, { ...controls, opcoMultiple: 0 }, liveSpot).impliedFloorPerShare)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <section className="xl:col-span-5 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">Interactive Valuation Controls</h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setControls({
                        ...defaultSotpControls(sData),
                        opcoMultiple: manifest?.sotp.opco.liquidation_floor_multiple ?? 0,
                      })
                    }
                    className="rounded border border-slate-700 bg-[#171B22] px-2 py-1 text-[11px] font-mono text-amber-300 hover:border-amber-500/50 cursor-pointer"
                  >
                    Liquidation Floor
                  </button>
                  <button
                    type="button"
                    onClick={() => setControls(defaultSotpControls(sData))}
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#171B22] px-2 py-1 text-[11px] font-mono text-slate-300 hover:border-amber-500/50 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" /> Reset
                  </button>
                </div>
              </div>

              {/* Capital Structure Coherence Switcher */}
              <div className="space-y-1 text-xs">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">
                  Capital Structure Basis (Coupled Cash, Debt & Shares)
                </div>
                <div className="grid grid-cols-3 rounded-lg border border-[#1F242D] bg-[#090A0C] p-0.5 font-mono">
                  {(
                    [
                      { id: "pro_forma", label: "Pro-Forma" },
                      { id: "reported", label: "10-Q Reported" },
                      { id: "diluted", label: "If-Converted" },
                    ] as Array<{ id: CapitalStructureMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setControls({ ...controls, capitalStructureMode: m.id })}
                      className={`py-1.5 rounded text-[11px] cursor-pointer ${
                        controls.capitalStructureMode === m.id
                          ? "bg-amber-500/20 text-amber-300"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">Asset Valuation</div>
                  <div className="flex rounded-lg border border-[#1F242D] bg-[#090A0C] p-0.5 font-mono">
                    {(["mtm", "carrying"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setControls({ ...controls, valuationMode: mode })}
                        className={`flex-1 py-1 rounded text-[11px] cursor-pointer ${
                          controls.valuationMode === mode ? "bg-amber-500/20 text-amber-300" : "text-slate-400"
                        }`}
                      >
                        {mode === "mtm" ? "Live MTM" : "10-Q Carrying"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">Debt Accounting</div>
                  <div className="flex rounded-lg border border-[#1F242D] bg-[#090A0C] p-0.5 font-mono">
                    {(
                      [
                        { id: "par", label: "Par Principal" },
                        { id: "carrying", label: "Carrying Value" },
                      ] as Array<{ id: DebtBasisMode; label: string }>
                    ).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setControls({ ...controls, debtBasis: b.id })}
                        className={`flex-1 py-1 rounded text-[11px] cursor-pointer ${
                          controls.debtBasis === b.id ? "bg-rose-500/20 text-rose-300" : "text-slate-400"
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* OpCo Multiple Slider */}
              <div className="space-y-1.5 rounded-lg border border-[#1F242D] bg-[#090A0C] p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">
                    {sData.opco_metric_name === "revenue_ttm" ? "OpCo Revenue Multiple" : "OpCo EBIT Multiple"}
                  </span>
                  <span className="font-mono-num font-semibold text-amber-300">
                    {controls.opcoMultiple.toFixed(1)}x ({sData.opco_metric_name === "revenue_ttm" ? "TTM Rev" : "TTM EBIT"}{" "}
                    {formatCompactUsd(sData.opco_metric_ttm_usd, 1)})
                  </span>
                </div>
                <input
                  type="range"
                  min={sData.opco_min_multiple}
                  max={sData.opco_max_multiple}
                  step={0.5}
                  value={controls.opcoMultiple}
                  onChange={(e) => setControls({ ...controls, opcoMultiple: Number(e.target.value) })}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </div>

              {/* Live Asset Stress Sliders */}
              {sData.components
                .filter((c) => (c.category === "equity_stake" || c.category === "crypto") && c.live_price)
                .map((asset) => {
                  const basePrice = asset.live_price ?? 100;
                  const cur = controls.assetPriceOverrides[asset.id] ?? basePrice;
                  const minP = Math.max(1, Math.round(basePrice * 0.4));
                  const maxP = Math.round(basePrice * 1.8);
                  const stepP = basePrice > 1000 ? 500 : 1;
                  return (
                    <div key={asset.id} className="space-y-1.5 rounded-lg border border-[#1F242D] bg-[#090A0C] p-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-300">{asset.quote_symbol ?? asset.label} Stress Price</span>
                        <span className="font-mono-num font-semibold text-emerald-300">
                          {formatUsd(cur, basePrice > 1000 ? 0 : 2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={minP}
                        max={maxP}
                        step={stepP}
                        value={cur}
                        disabled={controls.valuationMode === "carrying"}
                        onChange={(e) =>
                          setControls({
                            ...controls,
                            assetPriceOverrides: {
                              ...controls.assetPriceOverrides,
                              [asset.id]: Number(e.target.value),
                            },
                          })
                        }
                        className="w-full accent-emerald-400 cursor-pointer disabled:opacity-40"
                      />
                    </div>
                  );
                })}

              <div className="space-y-1.5 rounded-lg border border-[#1F242D] bg-[#090A0C] p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">Cash & Securities Haircut</span>
                  <span className="font-mono-num font-semibold text-amber-300">{controls.cashHaircutPct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={35}
                  step={1}
                  value={controls.cashHaircutPct}
                  onChange={(e) => setControls({ ...controls, cashHaircutPct: Number(e.target.value) })}
                  className="w-full accent-amber-400 cursor-pointer"
                />
              </div>

              {sData.post_filing_cash_adjustment_usd !== 0 && sData.post_filing_cash_note && (
                <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-2.5 text-[11px] text-slate-300">
                  <span className="font-mono font-semibold text-amber-300">Audit Note:</span>{" "}
                  {sData.post_filing_cash_note}
                </div>
              )}

              <div className="border-t border-[#1F242D] pt-3 space-y-2">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                  Saved Scenario Presets (Local Browser State)
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Preset name (e.g. Bull Case)"
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-700 bg-[#090A0C] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSavePreset}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" /> Save
                  </button>
                </div>
                {presets.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {presets.map((p) => (
                      <div
                        key={p.id}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#171B22] px-2 py-1 text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => setControls(p.controls)}
                          className="text-slate-200 hover:text-amber-300 cursor-pointer"
                        >
                          {p.name}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${p.name}`}
                          onClick={() => handleDeletePreset(p.id)}
                          className="text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            <section className="xl:col-span-7 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Per-Share Sum-of-the-Parts Waterfall ($ / Share)
                </h2>
                <p className="text-xs text-slate-400">
                  Component build from liquid cash & treasury holdings through OpCo EV less debt vs live Spot
                </p>
              </div>
              <EChartBox option={waterfallOption} height={410} />
            </section>
          </div>

          {/* Accounting Ledger & SOTP Sensitivity */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <section className="xl:col-span-7 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-100">Component Accounting & XBRL Ledger</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-[#1F242D] text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Component</th>
                      <th className="py-2 pr-3">Units / Quote</th>
                      <th className="py-2 pr-3 text-right">10-Q Carrying</th>
                      <th className="py-2 pr-3 text-right">Scenario Value</th>
                      <th className="py-2 pr-3 text-right">$ / Share</th>
                      <th className="py-2 text-right">XBRL / Filing</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F242D]">
                    {sData.components.map((comp) => {
                      const scRow = scenario.rows.find((r) => r.id === comp.id);
                      return (
                        <tr key={comp.id} className="hover:bg-slate-800/30">
                          <td className="py-2.5 pr-3 font-medium text-slate-200">{comp.label}</td>
                          <td className="py-2.5 pr-3 font-mono-num text-slate-400">
                            {comp.units !== null && comp.units !== undefined && comp.live_price !== null && comp.live_price !== undefined
                              ? `${formatCompactNumber(comp.units, 2)} × ${
                                  comp.category === "opco" ? `${controls.opcoMultiple.toFixed(1)}x` : formatUsd(comp.live_price)
                                }`
                              : comp.unit_label ?? "—"}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num text-slate-400">
                            {formatCompactUsd(comp.carrying_value_usd, 2)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num text-slate-100 font-semibold">
                            {formatCompactUsd(scRow?.valueUsd, 2)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num text-amber-300 font-semibold">
                            {formatUsd(scRow?.perShare)}
                          </td>
                          <td className="py-2.5 text-right font-mono text-[11px] text-slate-400">
                            {cik && comp.filing_accession ? (
                              <a
                                href={buildSecAccessionUrl(cik, comp.filing_accession)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-amber-400 hover:underline"
                              >
                                {comp.xbrl_tag ?? comp.filing_accession}
                              </a>
                            ) : (
                              <span>{comp.xbrl_tag ?? "—"}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {sData.debt_items.map((d) => {
                      const isPost = controls.capitalStructureMode !== "reported";
                      const trancheStatus =
                        scenario.trancheStatuses[d.id] ??
                        (d.conversion_rate ? "OTM_DEBT" : "NON_CONVERTIBLE");
                      const isConverted =
                        controls.capitalStructureMode === "diluted" && trancheStatus === "CONVERTED";
                      const val = isConverted
                        ? 0
                        : controls.debtBasis === "par"
                        ? isPost
                          ? d.adjusted_par_value_usd
                          : d.par_value_usd
                        : isPost
                        ? d.adjusted_value_usd
                        : d.carrying_value_usd;
                      return (
                        <tr key={d.id} className="bg-rose-500/5 hover:bg-rose-500/10">
                          <td className="py-2.5 pr-3 font-medium text-rose-200">{d.label}</td>
                          <td className="py-2.5 pr-3 font-mono-num text-slate-400">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>
                                {d.conversion_price ? `Conv @ ${formatUsd(d.conversion_price)}` : "Debt"}
                              </span>
                              {d.conversion_rate ? (
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                    isConverted
                                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                                      : trancheStatus === "CONVERTED"
                                      ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                                      : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                                  }`}
                                >
                                  {isConverted
                                    ? "Converted"
                                    : trancheStatus === "CONVERTED"
                                    ? "ITM (Diluted Converts)"
                                    : "OTM - Held as Debt"}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num text-rose-300">
                            -{formatCompactUsd(d.carrying_value_usd, 2)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num text-rose-300 font-semibold">
                            -{formatCompactUsd(val, 2)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono-num text-rose-300 font-semibold">
                            -{formatUsd(scenario.sharesUsed > 0 ? val / scenario.sharesUsed : 0)}
                          </td>
                          <td className="py-2.5 text-right font-mono text-[11px] text-slate-400">
                            {d.xbrl_tag ?? "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="xl:col-span-5 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">SOTP Sensitivity Matrix ($ / Share)</h2>
                <p className="text-xs text-slate-400">
                  {sData.sensitivity_grid.row_label} (rows) vs {sData.sensitivity_grid.col_label} (cols)
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono-num border-collapse">
                  <thead>
                    <tr>
                      <th className="p-2 text-left text-[10px] text-slate-500 border-b border-[#1F242D]">Row \ Col</th>
                      {sData.sensitivity_grid.col_values.map((cv, ci) => (
                        <th key={ci} className="p-2 text-right text-[11px] text-slate-300 border-b border-[#1F242D]">
                          {cv > 1000 ? `$${(cv / 1000).toFixed(1)}k` : `${cv}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sData.sensitivity_grid.row_values.map((rv, ri) => (
                      <tr key={ri}>
                        <td className="p-2 font-semibold text-slate-300 border-r border-[#1F242D]">
                          {rv > 100 ? `$${rv}` : rv}
                        </td>
                        {sData.sensitivity_grid.matrix[ri].map((val, ci) => {
                          const aboveSpot = val >= liveSpot;
                          return (
                            <td
                              key={ci}
                              className={`p-2 text-right rounded-xs border border-[#111317] ${
                                aboveSpot
                                  ? "bg-emerald-500/20 text-emerald-200 font-semibold"
                                  : ri === 2 && ci === 2
                                  ? "bg-amber-500/20 text-amber-200 font-semibold"
                                  : "bg-slate-800/60 text-slate-200"
                              }`}
                            >
                              {formatUsd(val)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Convertible Notes Maturity / Put Schedule */}
          {sData.debt_items.some((d) => d.maturity_date || d.put_date) && (
            <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Convertible Debt Maturity, Put & Conversion Schedule
                </h2>
                <p className="text-xs text-slate-400">
                  Verified SEC Indenture terms tracking par principal, Sept 2026 exchange retirements, 2028 investor put dates & conversion triggers
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left font-mono-num">
                  <thead className="border-b border-[#1F242D] text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Tranche</th>
                      <th className="py-2 pr-3">CUSIP / Indenture</th>
                      <th className="py-2 pr-3 text-right">Orig Par</th>
                      <th className="py-2 pr-3 text-right">Pro-Forma Par</th>
                      <th className="py-2 pr-3 text-right">Conv Price</th>
                      <th className="py-2 pr-3 text-right">Rate / $1K</th>
                      <th className="py-2 pr-3">Put Date</th>
                      <th className="py-2 pr-3">First Call</th>
                      <th className="py-2 pr-3">Maturity</th>
                      <th className="py-2 pr-3">If-Converted Status</th>
                      <th className="py-2 text-right">Filing</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F242D]">
                    {sData.debt_items.map((d) => {
                      const trancheStatus =
                        scenario.trancheStatuses[d.id] ??
                        (d.conversion_rate ? "OTM_DEBT" : "NON_CONVERTIBLE");
                      const isConvertedInMode =
                        controls.capitalStructureMode === "diluted" && trancheStatus === "CONVERTED";
                      return (
                        <tr key={d.id} className="hover:bg-slate-800/30">
                          <td className="py-2 pr-3 font-sans font-medium text-gray-200">{d.label}</td>
                          <td className="py-2 pr-3 text-gray-300">
                            {d.cusip_or_ref && d.cusip_or_ref.includes("/") ? (
                              <div className="flex flex-wrap gap-1">
                                {d.cusip_or_ref.split("/").map((part) => (
                                  <span
                                    key={part.trim()}
                                    className="inline-block rounded border border-[#1F242D] bg-[#090A0C] px-1.5 py-0.5 text-[10px] font-mono text-amber-200"
                                  >
                                    {part.trim()}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              d.cusip_or_ref ?? "—"
                            )}
                          </td>
                          <td className="py-2 pr-3 text-right text-slate-400">{formatCompactUsd(d.par_value_usd, 2)}</td>
                          <td className="py-2 pr-3 text-right font-semibold text-rose-300">
                            {formatCompactUsd(d.adjusted_par_value_usd, 2)}
                          </td>
                          <td className="py-2 pr-3 text-right text-amber-300">
                            {d.conversion_price ? formatUsd(d.conversion_price) : "—"}
                          </td>
                          <td className="py-2 pr-3 text-right text-slate-300">
                            {d.conversion_rate ? `${d.conversion_rate.toFixed(4)} sh` : "—"}
                          </td>
                          <td className="py-2 pr-3 text-amber-300 whitespace-nowrap">{d.put_date ?? "—"}</td>
                          <td className="py-2 pr-3 text-slate-300 whitespace-nowrap">{d.call_date ?? "—"}</td>
                          <td className="py-2 pr-3 text-slate-200 whitespace-nowrap">{d.maturity_date ?? "—"}</td>
                          <td className="py-2 pr-3 whitespace-nowrap">
                            {d.conversion_rate ? (
                              <span
                                className={`inline-block rounded border px-1.5 py-0.5 font-sans text-[10px] font-medium ${
                                  isConvertedInMode
                                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                                    : trancheStatus === "CONVERTED"
                                    ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                                    : "border-amber-500/40 bg-amber-500/10 text-amber-300"
                                }`}
                              >
                                {isConvertedInMode
                                  ? "Converted"
                                  : trancheStatus === "CONVERTED"
                                  ? "ITM (Diluted Converts)"
                                  : "OTM - Held as Debt"}
                              </span>
                            ) : (
                              <span className="font-sans text-[10px] text-slate-500">Non-Convertible</span>
                            )}
                          </td>
                          <td className="py-2 text-right">
                            {d.edgar_url ? (
                              <a
                                href={d.edgar_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-amber-400 hover:underline"
                              >
                                Ex. 4.1 <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Bull vs Bear Thesis Matrix */}
          {sData.thesis && (sData.thesis.bull.length > 0 || sData.thesis.bear.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-emerald-300">
                  <TrendingUp className="h-4 w-4" />
                  <h2 className="text-sm font-semibold">Bull Thesis & Fundamental Catalysts</h2>
                </div>
                <ul className="space-y-2 text-xs text-slate-200">
                  {sData.thesis.bull.map((pt, i) => (
                    <li key={i} className="flex gap-2 leading-relaxed">
                      <span className="font-mono text-emerald-400 shrink-0">0{i + 1}.</span>
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-rose-300">
                  <TrendingDown className="h-4 w-4" />
                  <h2 className="text-sm font-semibold">Bear Thesis & Key Risk Factors</h2>
                </div>
                <ul className="space-y-2 text-xs text-slate-200">
                  {sData.thesis.bear.map((pt, i) => (
                    <li key={i} className="flex gap-2 leading-relaxed">
                      <span className="font-mono text-rose-400 shrink-0">0{i + 1}.</span>
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}

          {/* NAICS Peer Benchmarks & Sector KPIs */}
          {(sData.sector_kpis.length > 0 || sData.naics_benchmarks.length > 0) && (
            <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  NAICS {manifest?.naics} Peer Benchmarks & Sector KPIs
                </h2>
                <p className="text-xs text-slate-400">{manifest?.naics_label}</p>
              </div>
              {sData.sector_kpis.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  {sData.sector_kpis.map((kpi) => (
                    <div key={kpi.id} className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-3 space-y-1">
                      <div className="text-[11px] text-slate-400">{kpi.label}</div>
                      <div className="text-lg font-bold font-mono-num text-slate-100">
                        {kpi.value !== null && kpi.value !== undefined
                          ? kpi.format === "percent"
                            ? formatPct(kpi.value, 2)
                            : kpi.value.toFixed(2)
                          : "—"}
                      </div>
                      <div className="text-[10px] font-mono text-amber-300/80">Ref: {kpi.benchmark_range}</div>
                      <div className="text-[10px] text-slate-500">{kpi.naics_reference}</div>
                    </div>
                  ))}
                </div>
              )}
              {sData.naics_benchmarks.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                  {sData.naics_benchmarks.map((b) => (
                    <div key={b.metric} className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-200">{b.metric}</span>
                        <span className="font-mono text-amber-300">
                          Peer Median: {b.peer_median} ({b.peer_range})
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed">{b.note}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Regime History Ledger */}
          <RegimeHistoryCard
            history={bundle.history}
            mode="sotp"
            cik={cik}
            onInspectProvenance={onInspectProvenance}
          />
        </>
      )}

      {/* ================= SUB-TAB 2: DCF VALUATION ================= */}
      {subTab === "dcf" && dcfResult && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-amber-300/80">DCF Fair Value / Share</div>
              <div className="text-2xl font-bold font-mono-num text-amber-200 mt-1">
                {formatUsd(dcfResult.impliedSharePrice)}
              </div>
              <div className="text-[11px] font-mono text-slate-300 mt-0.5">
                vs Spot {formatUsd(liveSpot)} ({formatPct(dcfResult.upsidePct, 1, true)})
              </div>
            </div>
            <div className="rounded-xl border border-[#1F242D] bg-[#111317] p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">OpCo Enterprise Value</div>
              <div className="text-xl font-bold font-mono-num text-slate-100 mt-1">
                {formatCompactUsd(dcfResult.opCoEnterpriseValueUsd, 2)}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                PV(FCF) {formatCompactUsd(dcfResult.sumPvFcfUsd, 2)}
              </div>
            </div>
            <div className="rounded-xl border border-[#1F242D] bg-[#111317] p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">PV of Terminal Value</div>
              <div className="text-xl font-bold font-mono-num text-emerald-300 mt-1">
                {formatCompactUsd(dcfResult.pvTerminalValueUsd, 2)}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                Undiscounted {formatCompactUsd(dcfResult.terminalValueUsd, 2)}
              </div>
            </div>
            <div className="rounded-xl border border-[#1F242D] bg-[#111317] p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Non-Op Net Assets</div>
              <div className="text-xl font-bold font-mono-num text-amber-300 mt-1">
                {formatCompactUsd(dcfResult.nonOpContributionUsd, 2)}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                {includeNonOp ? "Included in Equity Bridge" : "Excluded (OpCo Only)"}
              </div>
            </div>
            <div className="col-span-2 lg:col-span-1 rounded-xl border border-[#1F242D] bg-[#111317] p-3.5">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">Implied Equity Value</div>
              <div className="text-xl font-bold font-mono-num text-slate-100 mt-1">
                {formatCompactUsd(dcfResult.impliedEquityValueUsd, 2)}
              </div>
              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                TTM Rev {formatCompactUsd(ttmRevenue, 2)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <section className="xl:col-span-5 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3.5">
              <h2 className="text-sm font-semibold text-slate-100">5-Year DCF Parameter Sliders</h2>

              <DcfSlider label="WACC (Discount Rate)" value={waccPct} min={5.5} max={16.0} step={0.25} suffix="%" onChange={setWaccPct} />
              <DcfSlider label="Terminal Growth Rate" value={tgPct} min={0.0} max={4.5} step={0.25} suffix="%" onChange={setTgPct} />
              <DcfSlider label="5Y Revenue CAGR" value={revCagrPct} min={-10.0} max={20.0} step={0.5} suffix="%" onChange={setRevCagrPct} />
              <DcfSlider label="Unlevered FCF Margin" value={fcfMarginPct} min={1.0} max={40.0} step={0.5} suffix="%" onChange={setFcfMarginPct} />

              <label className="flex items-center gap-2.5 rounded-lg border border-[#1F242D] bg-[#090A0C] p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeNonOp}
                  onChange={(e) => setIncludeNonOp(e.target.checked)}
                  className="accent-cyan-400"
                />
                <span className="text-slate-200">
                  Add Net Liquid Non-Operating Assets ({formatCompactUsd(nonOpNetCashUsd, 2)}) to Equity Value
                </span>
              </label>
            </section>

            <section className="xl:col-span-7 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
              <h2 className="text-sm font-semibold text-slate-100">5-Year Projected Free Cash Flow & PV ($M)</h2>
              <EChartBox option={dcfChartOption} height={310} />
            </section>
          </div>

          {/* 5x5 WACC x Terminal Growth Sensitivity Matrix */}
          <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                DCF 5×5 Sensitivity Matrix: WACC (%) vs Terminal Growth (%)
              </h2>
              <p className="text-xs text-slate-400">
                Implied equity value per share ($); cells exceeding Spot ({formatUsd(liveSpot)}) highlighted in emerald
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono-num border-collapse">
                <thead>
                  <tr>
                    <th className="p-2 text-left text-[10px] text-slate-500 border-b border-[#1F242D]">
                      WACC \ Term. Growth
                    </th>
                    {dcfResult.tgValues.map((tg) => (
                      <th key={tg} className="p-2 text-right text-slate-300 border-b border-[#1F242D]">
                        {tg.toFixed(1)}%
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {dcfResult.waccValues.map((w, ri) => (
                    <tr key={w}>
                      <td className="p-2 font-semibold text-slate-300 border-r border-[#1F242D]">{w.toFixed(1)}%</td>
                      {dcfResult.sensitivityMatrix[ri].map((val, ci) => {
                        const isCenter = ri === 2 && ci === 2;
                        const aboveSpot = val >= liveSpot;
                        return (
                          <td
                            key={ci}
                            className={`p-2 text-right border border-[#111317] ${
                              isCenter
                                ? "bg-amber-500/25 text-amber-200 font-bold"
                                : aboveSpot
                                ? "bg-emerald-500/20 text-emerald-200 font-semibold"
                                : "bg-slate-800/60 text-slate-300"
                            }`}
                          >
                            {formatUsd(val)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ================= SUB-TAB 3: DOWNSIDE STRESS TEST ================= */}
      {subTab === "stress" && (
        <div className="space-y-4">
          <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Cash-Floor & Capital Structure Downside Stress Test
                </h2>
                <p className="text-xs text-slate-400">
                  Evaluates equity downside support across OpCo zero-value liquidation, mark-to-market asset shocks, and par debt coverage
                </p>
              </div>
            </div>
            <EChartBox option={stressChartOption} height={320} />
          </section>

          <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left font-mono-num">
                <thead className="border-b border-[#1F242D] text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Stress Scenario</th>
                    <th className="py-2 pr-3 font-sans">Assumptions</th>
                    <th className="py-2 pr-3 text-right">Net Implied Equity</th>
                    <th className="py-2 pr-3 text-right">Implied Floor / sh</th>
                    <th className="py-2 text-right">vs Spot ({formatUsd(liveSpot)})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F242D]">
                  {stressScenarios.map((sc) => (
                    <tr key={sc.name} className="hover:bg-slate-800/30">
                      <td className="py-2.5 pr-3 font-sans font-semibold text-slate-200">{sc.name}</td>
                      <td className="py-2.5 pr-3 font-sans text-slate-400">{sc.detail}</td>
                      <td className="py-2.5 pr-3 text-right text-slate-200">{formatCompactUsd(sc.netEquity, 2)}</td>
                      <td className="py-2.5 pr-3 text-right font-bold text-amber-300">{formatUsd(sc.floor)}</td>
                      <td
                        className={`py-2.5 text-right font-semibold ${
                          sc.diffPct >= 0 ? "text-emerald-300" : "text-amber-300"
                        }`}
                      >
                        {formatPct(sc.diffPct, 1, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function DcfSlider({
  label,
  value,
  min,
  max,
  step,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1.5 rounded-lg border border-[#1F242D] bg-[#090A0C] p-3">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-300">{label}</span>
        <span className="font-mono-num font-semibold text-amber-300">
          {value.toFixed(2).replace(/\.00$/, "")}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-cyan-400 cursor-pointer"
      />
    </div>
  );
}
