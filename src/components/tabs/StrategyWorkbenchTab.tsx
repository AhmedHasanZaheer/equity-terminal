"use client";

import React, { useEffect, useMemo, useState } from "react";
import { BookmarkPlus, Calendar, CheckSquare, ExternalLink, Flame, Plus, Square, Trash2 } from "lucide-react";
import type { EChartsCoreOption } from "echarts";
import type { TickerBundle } from "@/types/terminal";
import {
  buildStrategyFromTemplate,
  evaluateStrategy,
  type StrategyLeg,
  type StrategyTemplateId,
} from "@/lib/strategy";
import {
  computeHistoricalEarningsMoves,
  computeOptionsImpliedMove,
  computeTreasuryMtmEpsSensitivity,
  simulateEarningsIvCrush,
  type EarningsStrategyKind,
} from "@/lib/earnings";
import {
  loadRiskChecklist,
  loadSavedStrategies,
  saveRiskChecklist,
  saveSavedStrategies,
  type RiskChecklistItem,
  type SavedStrategyTrade,
} from "@/lib/storage";
import { formatCompactNumber, formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { ProvenancePill, type ProvenanceInspectTarget } from "../ProvenancePill";
import { EChartBox } from "../charts/EChartBox";

interface StrategyWorkbenchTabProps {
  bundle: TickerBundle;
  legs: StrategyLeg[];
  sharesOverlay: number;
  onUpdateLegs: (legs: StrategyLeg[], sharesOverlay: number) => void;
  onInspectProvenance: (target: ProvenanceInspectTarget) => void;
}

const TEMPLATES: Array<{ id: StrategyTemplateId; label: string }> = [
  { id: "bull_call_spread", label: "Bull Call Spread" },
  { id: "cash_secured_put", label: "Cash-Secured Put" },
  { id: "covered_call", label: "Covered Call" },
  { id: "long_call", label: "Long Call" },
  { id: "bear_put_spread", label: "Bear Put Spread" },
  { id: "long_straddle", label: "Long Straddle" },
  { id: "iron_condor", label: "Iron Condor" },
];

export function StrategyWorkbenchTab({
  bundle,
  legs,
  sharesOverlay,
  onUpdateLegs,
  onInspectProvenance,
}: StrategyWorkbenchTabProps) {
  const market = bundle.market?.data;
  const options = bundle.options?.data;
  const sotpData = bundle.sotp?.data;
  const sotpFloor = sotpData?.sotp_floor_mtm;
  const manifest = bundle.manifest?.manifest;
  const earningsCfg = manifest?.earnings;
  const ticker = bundle.ticker;
  const cik = manifest?.cik;

  const liveSpot = market?.quote.price ?? options?.summary.spot ?? 25;
  const rfr = market?.risk_free_rate.rate_decimal ?? options?.summary.risk_free_rate ?? 0.04;
  const divYield = market?.quote.dividend_yield ?? options?.summary.dividend_yield ?? 0;

  const impliedMove = useMemo(
    () => computeOptionsImpliedMove(options, earningsCfg?.next_earnings_date),
    [options, earningsCfg?.next_earnings_date]
  );
  const historicalMoves = useMemo(
    () =>
      computeHistoricalEarningsMoves(
        market?.history ?? [],
        bundle.fundamentals?.data?.filings ?? []
      ),
    [market?.history, bundle.fundamentals?.data?.filings]
  );

  const [scenarioSpot, setScenarioSpot] = useState<number>(liveSpot);
  const [daysForward, setDaysForward] = useState<number>(0);
  const [ivShiftPct, setIvShiftPct] = useState<number>(0);

  const [evStrategy, setEvStrategy] = useState<EarningsStrategyKind>("covered_call");
  const [evExpiration, setEvExpiration] = useState<string>(
    impliedMove?.expiration ?? options?.expirations[0] ?? ""
  );
  const [evSpotMovePct, setEvSpotMovePct] = useState<number>(0);
  const [evIvCrushPct, setEvIvCrushPct] = useState<number>(35);
  const [mtmSwings, setMtmSwings] = useState<Record<string, number>>({});
  const [mtmTaxRate, setMtmTaxRate] = useState<number>(21);

  const [tradeName, setTradeName] = useState("");
  const [savedTrades, setSavedTrades] = useState<SavedStrategyTrade[]>([]);
  const [checklist, setChecklist] = useState<RiskChecklistItem[]>([]);
  const [newCheckItem, setNewCheckItem] = useState("");

  useEffect(() => {
    setScenarioSpot(liveSpot);
    setDaysForward(0);
    setIvShiftPct(0);
    setEvExpiration(impliedMove?.expiration ?? options?.expirations[0] ?? "");
    setEvSpotMovePct(0);
    setEvIvCrushPct(35);
    setMtmSwings({});
    setSavedTrades(loadSavedStrategies(ticker));
    setChecklist(loadRiskChecklist(ticker));
  }, [ticker, liveSpot, impliedMove?.expiration, options?.expirations]);

  const evCrushSim = useMemo(() => {
    if (!options || !evExpiration) return null;
    return simulateEarningsIvCrush({
      strategy: evStrategy,
      contracts: options.contracts,
      expiration: evExpiration,
      spot: liveSpot,
      riskFreeRate: rfr,
      dividendYield: divYield,
      postMovePct: evSpotMovePct,
      ivCrushPct: evIvCrushPct,
    });
  }, [options, evStrategy, evExpiration, liveSpot, rfr, divYield, evSpotMovePct, evIvCrushPct]);

  const evCrushChartOption = useMemo<EChartsCoreOption>(() => {
    if (!evCrushSim || evCrushSim.curve.length === 0) return {};
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 11 },
      },
      legend: { top: 0, textStyle: { color: "#94A3B8", fontSize: 10 } },
      grid: { left: 56, right: 18, top: 34, bottom: 26 },
      xAxis: {
        type: "category",
        data: evCrushSim.curve.map((c) => `${c.movePct >= 0 ? "+" : ""}${c.movePct}% ($${c.postSpot})`),
        axisLabel: { color: "#94A3B8", fontSize: 9, interval: 1 },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: "#94A3B8", fontSize: 10, formatter: "${value}" },
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: [
        {
          name: `Post-Crush (-${evIvCrushPct}% IV) P&L`,
          type: "line",
          smooth: true,
          lineStyle: { color: "#F59E0B", width: 2.5 },
          itemStyle: { color: "#F59E0B" },
          data: evCrushSim.curve.map((c) => c.crushedPnlUsd),
        },
        {
          name: "Un-Crushed IV P&L",
          type: "line",
          smooth: true,
          lineStyle: { color: "#F59E0B", width: 1.75, type: "dashed" },
          itemStyle: { color: "#F59E0B" },
          data: evCrushSim.curve.map((c) => c.noCrushPnlUsd),
        },
      ],
    };
  }, [evCrushSim, evIvCrushPct]);

  const treasuryEpsSens = useMemo(
    () => computeTreasuryMtmEpsSensitivity(sotpData, mtmSwings, mtmTaxRate),
    [sotpData, mtmSwings, mtmTaxRate]
  );

  const maxDte = useMemo(
    () => Math.max(1, ...legs.map((l) => l.dte)),
    [legs]
  );

  const metrics = useMemo(
    () =>
      evaluateStrategy({
        legs,
        spot: scenarioSpot,
        riskFreeRate: rfr,
        dividendYield: divYield,
        daysForward,
        ivShiftPct,
        sharesOverlay,
        sharesEntryPrice: liveSpot,
      }),
    [legs, scenarioSpot, rfr, divYield, daysForward, ivShiftPct, sharesOverlay, liveSpot]
  );

  const payoffOption = useMemo<EChartsCoreOption>(() => {
    if (metrics.curve.length === 0) return {};
    const spots = metrics.curve.map((p) => p.spot);
    const nearestIdx = (target: number) =>
      spots.reduce((best, s, idx) => (Math.abs(s - target) < Math.abs(spots[best] - target) ? idx : best), 0);

    const markLines: Array<Record<string, unknown>> = [
      {
        xAxis: nearestIdx(liveSpot),
        lineStyle: { color: "#F8FAFC", type: "dashed", width: 1.5 },
        label: { color: "#F8FAFC", formatter: `Spot $${liveSpot.toFixed(2)}` },
      },
    ];
    if (sotpFloor && sotpFloor > 0) {
      markLines.push({
        xAxis: nearestIdx(sotpFloor),
        lineStyle: { color: "#F59E0B", type: "dashed", width: 1.5 },
        label: { color: "#67E8F9", formatter: `SOTP Floor $${sotpFloor.toFixed(2)}` },
      });
    }

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
        formatter: (params: Array<{ axisValue: string; seriesName: string; value: number }>) => {
          if (!params.length) return "";
          const lines = params.map(
            (p) => `${p.seriesName}: <b>${p.value >= 0 ? "+" : "-"}$${Math.abs(p.value).toFixed(2)}</b>`
          );
          return `Spot $${params[0].axisValue}<br/>${lines.join("<br/>")}`;
        },
      },
      legend: { top: 2, textStyle: { color: "#94A3B8", fontSize: 11 } },
      grid: { left: 60, right: 24, top: 40, bottom: 32 },
      xAxis: {
        type: "category",
        data: spots.map((s) => s.toFixed(2)),
        axisLabel: { color: "#94A3B8", fontSize: 10, interval: 11 },
      },
      yAxis: {
        type: "value",
        name: "P&L ($)",
        nameTextStyle: { color: "#94A3B8", fontSize: 10 },
        axisLabel: { color: "#94A3B8", fontSize: 10, formatter: "${value}" },
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: [
        {
          name: "Expiration P&L",
          type: "line",
          showSymbol: false,
          lineStyle: { color: "#10B981", width: 2.5 },
          areaStyle: { color: "rgba(16, 185, 129, 0.08)" },
          data: metrics.curve.map((p) => p.expiryPnl),
          markLine: {
            symbol: "none",
            data: [{ yAxis: 0, lineStyle: { color: "#475569", type: "solid" } }, ...markLines],
          },
        },
        {
          name: `Theoretical P&L (T+${daysForward}d)`,
          type: "line",
          smooth: true,
          showSymbol: false,
          lineStyle: { color: "#F59E0B", width: 2, type: "dashed" },
          data: metrics.curve.map((p) => p.theoreticalPnl),
        },
      ],
    };
  }, [metrics.curve, liveSpot, sotpFloor, daysForward]);

  const applyTemplate = (id: StrategyTemplateId) => {
    const built = buildStrategyFromTemplate(id, options?.contracts ?? [], liveSpot);
    onUpdateLegs(built.legs, built.sharesOverlay);
  };

  const addCustomLeg = () => {
    const nextLeg: StrategyLeg = {
      id: `custom-${Date.now()}`,
      side: "buy",
      optionType: "call",
      strike: Math.round(liveSpot),
      expiration: options?.expirations[0] ?? "2026-12-18",
      dte: 30,
      qty: 1,
      premium: 1.5,
      iv: (options?.summary.front_atm_iv ?? 45) / 100,
    };
    onUpdateLegs([...legs, nextLeg], sharesOverlay);
  };

  const updateLeg = (id: string, patch: Partial<StrategyLeg>) => {
    onUpdateLegs(
      legs.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      sharesOverlay
    );
  };

  const removeLeg = (id: string) => {
    onUpdateLegs(
      legs.filter((l) => l.id !== id),
      sharesOverlay
    );
  };

  const handleSaveTrade = () => {
    const clean = tradeName.trim() || `${ticker} Strategy ${savedTrades.length + 1}`;
    const next: SavedStrategyTrade[] = [
      {
        id: `${Date.now()}`,
        name: clean,
        createdAt: new Date().toISOString(),
        legs,
        sharesOverlay,
      },
      ...savedTrades.slice(0, 9),
    ];
    setSavedTrades(next);
    saveSavedStrategies(ticker, next);
    setTradeName("");
  };

  const toggleCheck = (id: string) => {
    const next = checklist.map((c) => (c.id === id ? { ...c, checked: !c.checked } : c));
    setChecklist(next);
    saveRiskChecklist(ticker, next);
  };

  const addCheckItem = () => {
    const label = newCheckItem.trim();
    if (!label) return;
    const next = [...checklist, { id: `chk-${Date.now()}`, label, checked: false }];
    setChecklist(next);
    saveRiskChecklist(ticker, next);
    setNewCheckItem("");
  };

  return (
    <div className="space-y-4">
      {/* Templates & KPI Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1F242D] bg-[#111317] p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-mono uppercase text-slate-500 mr-1">Templates:</span>
          {TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => applyTemplate(t.id)}
              className="rounded-md border border-slate-700 bg-[#090A0C] px-2.5 py-1 text-xs font-mono text-slate-300 hover:border-amber-500/50 hover:text-amber-300 cursor-pointer"
            >
              {t.label}
            </button>
          ))}
        </div>
        <ProvenancePill
          label="Live Option Marks & BSM Greeks"
          meta={bundle.options?._meta}
          cik={cik}
          onInspect={onInspectProvenance}
          compact
        />
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <MetricBox
          label="Net Entry Cashflow"
          value={`${metrics.netEntryCashflow >= 0 ? "+" : ""}${formatUsd(metrics.netEntryCashflow)}`}
          sub={metrics.netEntryCashflow >= 0 ? "Net Credit" : "Net Debit"}
          tone={metrics.netEntryCashflow >= 0 ? "emerald" : "amber"}
        />
        <MetricBox
          label="Max Profit"
          value={metrics.maxProfit === "Unlimited" ? "Unlimited" : formatUsd(metrics.maxProfit)}
          tone="emerald"
        />
        <MetricBox
          label="Max Loss"
          value={metrics.maxLoss === "Unlimited" ? "Unlimited" : formatUsd(metrics.maxLoss)}
          tone="rose"
        />
        <MetricBox
          label="Breakeven(s)"
          value={metrics.breakevens.length ? metrics.breakevens.map((b) => formatUsd(b)).join(" / ") : "—"}
          tone="cyan"
        />
        <MetricBox
          label="Prob. of Profit (Lognormal)"
          value={formatPct(metrics.probOfProfitPct, 1)}
          tone="cyan"
        />
        <MetricBox
          label="Theo P&L @ Scenario"
          value={`${metrics.currentTheoreticalPnl >= 0 ? "+" : ""}${formatUsd(metrics.currentTheoreticalPnl)}`}
          tone={metrics.currentTheoreticalPnl >= 0 ? "emerald" : "rose"}
        />
      </div>

      {/* Main Chart + Scenario Sliders */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <section className="xl:col-span-8 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Expiration & T+{daysForward}d Theoretical Payoff Diagram
              </h2>
              <p className="text-xs text-slate-400">
                Includes vertical SOTP Floor ({sotpFloor ? formatUsd(sotpFloor) : "N/A"}) & Current Spot ({formatUsd(liveSpot)}) reference lines
              </p>
            </div>
          </div>
          <EChartBox option={payoffOption} height={340} />
        </section>

        <section className="xl:col-span-4 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3.5">
          <h2 className="text-sm font-semibold text-slate-100">Scenario Stress & Position Greeks</h2>

          <div className="space-y-2.5 text-xs">
            <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2.5 space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Target Spot Price</span>
                <span className="font-mono-num font-semibold text-slate-100">{formatUsd(scenarioSpot)}</span>
              </div>
              <input
                type="range"
                min={Math.max(1, Number((liveSpot * 0.5).toFixed(1)))}
                max={Number((liveSpot * 1.6).toFixed(1))}
                step={0.25}
                value={scenarioSpot}
                onChange={(e) => setScenarioSpot(Number(e.target.value))}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>

            <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2.5 space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Days Forward (T+N)</span>
                <span className="font-mono-num font-semibold text-amber-300">T+{daysForward}d</span>
              </div>
              <input
                type="range"
                min={0}
                max={maxDte}
                step={1}
                value={daysForward}
                onChange={(e) => setDaysForward(Number(e.target.value))}
                className="w-full accent-amber-400 cursor-pointer"
              />
            </div>

            <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2.5 space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">IV Regime Shift</span>
                <span className="font-mono-num font-semibold text-amber-300">
                  {ivShiftPct >= 0 ? "+" : ""}
                  {ivShiftPct}%
                </span>
              </div>
              <input
                type="range"
                min={-40}
                max={60}
                step={1}
                value={ivShiftPct}
                onChange={(e) => setIvShiftPct(Number(e.target.value))}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs font-mono-num pt-1">
            <GreekBox label="Delta (sh eq)" value={metrics.aggregateGreeks.delta.toFixed(1)} />
            <GreekBox label="Gamma" value={metrics.aggregateGreeks.gamma.toFixed(2)} />
            <GreekBox label="Theta / day" value={formatUsd(metrics.aggregateGreeks.theta)} />
            <GreekBox label="Vega / 1% IV" value={formatUsd(metrics.aggregateGreeks.vega)} />
            <GreekBox label="Vanna" value={metrics.aggregateGreeks.vanna.toFixed(2)} />
            <GreekBox label="Charm / day" value={metrics.aggregateGreeks.charm.toFixed(2)} />
          </div>
        </section>
      </div>

      {/* Multi-Leg Editor */}
      <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-100">Position Legs</h2>
            <label className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400">
              <span>Underlying Shares:</span>
              <input
                type="number"
                step={100}
                value={sharesOverlay}
                onChange={(e) => onUpdateLegs(legs, Number(e.target.value) || 0)}
                className="w-20 rounded border border-slate-700 bg-[#090A0C] px-2 py-1 text-xs text-slate-100"
              />
            </label>
          </div>
          <button
            type="button"
            onClick={addCustomLeg}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Add Leg
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left font-mono-num">
            <thead className="border-b border-[#1F242D] text-[10px] uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-2">Side</th>
                <th className="py-2 pr-2">Type</th>
                <th className="py-2 pr-2">Strike ($)</th>
                <th className="py-2 pr-2">DTE</th>
                <th className="py-2 pr-2">Qty</th>
                <th className="py-2 pr-2">Entry ($)</th>
                <th className="py-2 pr-2">IV (%)</th>
                <th className="py-2 text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F242D]">
              {legs.map((leg) => (
                <tr key={leg.id}>
                  <td className="py-2 pr-2">
                    <select
                      value={leg.side}
                      onChange={(e) => updateLeg(leg.id, { side: e.target.value as "buy" | "sell" })}
                      className="rounded border border-slate-700 bg-[#090A0C] px-2 py-1 text-slate-100"
                    >
                      <option value="buy">BUY</option>
                      <option value="sell">SELL</option>
                    </select>
                  </td>
                  <td className="py-2 pr-2">
                    <select
                      value={leg.optionType}
                      onChange={(e) => updateLeg(leg.id, { optionType: e.target.value as "call" | "put" })}
                      className="rounded border border-slate-700 bg-[#090A0C] px-2 py-1 text-slate-100"
                    >
                      <option value="call">CALL</option>
                      <option value="put">PUT</option>
                    </select>
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      type="number"
                      step={0.5}
                      value={leg.strike}
                      onChange={(e) => updateLeg(leg.id, { strike: Math.max(0.5, Number(e.target.value)) })}
                      className="w-24 rounded border border-slate-700 bg-[#090A0C] px-2 py-1 text-slate-100"
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      type="number"
                      min={1}
                      value={leg.dte}
                      onChange={(e) => updateLeg(leg.id, { dte: Math.max(1, Number(e.target.value)) })}
                      className="w-20 rounded border border-slate-700 bg-[#090A0C] px-2 py-1 text-slate-100"
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      type="number"
                      min={1}
                      value={leg.qty}
                      onChange={(e) => updateLeg(leg.id, { qty: Math.max(1, Number(e.target.value)) })}
                      className="w-16 rounded border border-slate-700 bg-[#090A0C] px-2 py-1 text-slate-100"
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      type="number"
                      step={0.05}
                      min={0.01}
                      value={leg.premium}
                      onChange={(e) => updateLeg(leg.id, { premium: Math.max(0.01, Number(e.target.value)) })}
                      className="w-24 rounded border border-slate-700 bg-[#090A0C] px-2 py-1 text-slate-100"
                    />
                  </td>
                  <td className="py-2 pr-2">
                    <input
                      type="number"
                      step={1}
                      min={2}
                      value={Math.round(leg.iv * 100)}
                      onChange={(e) => updateLeg(leg.id, { iv: Math.max(0.02, Number(e.target.value) / 100) })}
                      className="w-20 rounded border border-slate-700 bg-[#090A0C] px-2 py-1 text-slate-100"
                    />
                  </td>
                  <td className="py-2 text-right">
                    <button
                      type="button"
                      onClick={() => removeLeg(leg.id)}
                      aria-label="Remove leg"
                      className="rounded p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Saved Strategies & Risk Checklist (localStorage) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100">Saved Strategy Overlays (Local Storage)</h2>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder={`Name (e.g. ${ticker} Jan Call Spread)`}
              value={tradeName}
              onChange={(e) => setTradeName(e.target.value)}
              className="flex-1 rounded-lg border border-slate-700 bg-[#090A0C] px-2.5 py-1.5 text-xs text-slate-100"
            />
            <button
              type="button"
              onClick={handleSaveTrade}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 cursor-pointer"
            >
              <BookmarkPlus className="h-3.5 w-3.5" /> Save Trade
            </button>
          </div>
          {savedTrades.length > 0 ? (
            <div className="space-y-1.5">
              {savedTrades.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between rounded-lg border border-[#1F242D] bg-[#090A0C] px-3 py-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onUpdateLegs(t.legs, t.sharesOverlay)}
                    className="text-left text-slate-200 hover:text-amber-300 font-medium cursor-pointer"
                  >
                    {t.name}{" "}
                    <span className="font-mono text-[11px] text-slate-500">({t.legs.length} legs)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = savedTrades.filter((x) => x.id !== t.id);
                      setSavedTrades(next);
                      saveSavedStrategies(ticker, next);
                    }}
                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">No saved trade overlays yet for {ticker}.</p>
          )}
        </section>

        <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
          <h2 className="text-sm font-semibold text-slate-100">Institutional Risk Checklist</h2>
          <div className="space-y-1.5">
            {checklist.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => toggleCheck(item.id)}
                className="w-full flex items-center gap-2 rounded-lg border border-[#1F242D] bg-[#090A0C] px-3 py-2 text-left text-xs hover:border-slate-700 cursor-pointer"
              >
                {item.checked ? (
                  <CheckSquare className="h-4 w-4 text-emerald-400 shrink-0" />
                ) : (
                  <Square className="h-4 w-4 text-slate-500 shrink-0" />
                )}
                <span className={item.checked ? "line-through text-slate-500" : "text-slate-200"}>
                  {item.label}
                </span>
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Add custom risk check..."
              value={newCheckItem}
              onChange={(e) => setNewCheckItem(e.target.value)}
              className="flex-1 rounded-lg border border-slate-700 bg-[#090A0C] px-2.5 py-1.5 text-xs text-slate-100"
            />
            <button
              type="button"
              onClick={addCheckItem}
              className="rounded-lg border border-slate-700 bg-[#171B22] px-3 py-1.5 text-xs text-slate-200 hover:border-amber-500/40 cursor-pointer"
            >
              Add
            </button>
          </div>
        </section>
      </div>

      {/* Earnings Event Mode: Expected Move, IV Crush Simulator & Unrealized MTM EPS Sensitivity */}
      <section
        data-testid="earnings-event-mode"
        className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-amber-400 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Earnings Event Mode · {earningsCfg?.fiscal_quarter_label ?? `${ticker} Upcoming Event`}
              </h2>
              <p className="text-xs text-slate-400">
                {earningsCfg?.next_earnings_date
                  ? `Target Date: ${earningsCfg.next_earnings_date} · Consensus EPS ${
                      earningsCfg.consensus_eps !== null && earningsCfg.consensus_eps !== undefined
                        ? formatUsd(earningsCfg.consensus_eps)
                        : "—"
                    } · Consensus Rev ${formatCompactUsd(earningsCfg.consensus_revenue_usd, 2)}`
                  : "Options-implied event move, historical SEC report reactions, and post-earnings IV crush simulation"}
              </p>
            </div>
          </div>
          <ProvenancePill
            label="Options & EDGAR Filings"
            meta={bundle.options?._meta}
            cik={cik}
            onInspect={onInspectProvenance}
            compact
          />
        </div>

        {/* Expected Move vs Historical Realized Move KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <MetricBox
            label="Options-Implied 1σ Move"
            value={
              impliedMove
                ? `±${formatUsd(impliedMove.expectedMoveUsd)} (±${impliedMove.expectedMovePct.toFixed(2)}%)`
                : "—"
            }
            sub={
              impliedMove
                ? `${impliedMove.expiration} $${impliedMove.strike} straddle @ ${impliedMove.atmIvPct}% IV`
                : "No chain match"
            }
            tone="amber"
          />
          <MetricBox
            label="ATM Straddle Cost"
            value={impliedMove ? `${formatUsd(impliedMove.straddleUsd)} (±${impliedMove.rawStraddlePct.toFixed(2)}%)` : "—"}
            sub={impliedMove ? `Call ${formatUsd(impliedMove.callMid)} + Put ${formatUsd(impliedMove.putMid)}` : "—"}
            tone="cyan"
          />
          <MetricBox
            label="Hist. Avg |1D| Reaction"
            value={
              historicalMoves.avgAbs1dPct !== null ? `±${historicalMoves.avgAbs1dPct.toFixed(2)}%` : "—"
            }
            sub={`${historicalMoves.events.length} verified 10-Q/10-K reports`}
            tone="slate"
          />
          <MetricBox
            label="Hist. Avg |5D| Drift"
            value={
              historicalMoves.avgAbs5dPct !== null ? `±${historicalMoves.avgAbs5dPct.toFixed(2)}%` : "—"
            }
            sub={
              earningsCfg?.next_earnings_date
                ? `Next Print: ${earningsCfg.next_earnings_date}`
                : "Filing date + 4 sessions"
            }
            tone="slate"
          />
        </div>

        {earningsCfg?.source_note && (
          <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] px-3 py-2 text-[11px] text-slate-400">
            {earningsCfg.source_note}
          </div>
        )}

        {/* Multi-Expiry IV Crush Simulator */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-5 space-y-3 rounded-xl border border-[#1F242D] bg-[#090A0C] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-amber-400" />
                <span>Multi-Expiry IV Crush Simulator</span>
              </div>
              {options && options.expirations.length > 0 && (
                <select
                  aria-label="Earnings simulator expiration"
                  value={evExpiration}
                  onChange={(e) => setEvExpiration(e.target.value)}
                  className="rounded-md border border-slate-700 bg-[#111317] px-2 py-1 text-[11px] font-mono text-slate-200"
                >
                  {options.expirations.map((exp) => (
                    <option key={exp} value={exp}>
                      {exp}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5 font-mono text-[11px]">
              {(
                [
                  ["covered_call", "Covered Call"],
                  ["cash_secured_put", "Cash-Sec Put"],
                  ["long_straddle", "Long Straddle"],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setEvStrategy(k)}
                  className={`rounded-lg border px-2 py-1.5 cursor-pointer ${
                    evStrategy === k
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                      : "border-[#1F242D] bg-[#111317] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="space-y-2 text-xs">
              <div className="rounded-lg border border-[#1F242D] bg-[#111317] p-2.5 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-400">Post-Earnings Spot Move</span>
                  <span className="font-mono-num font-semibold text-slate-100">
                    {evSpotMovePct >= 0 ? "+" : ""}
                    {evSpotMovePct}% ({evCrushSim ? formatUsd(evCrushSim.postSpot) : formatUsd(liveSpot)})
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Post-earnings spot move percent"
                  min={-25}
                  max={25}
                  step={1}
                  value={evSpotMovePct}
                  onChange={(e) => setEvSpotMovePct(Number(e.target.value))}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </div>

              <div className="rounded-lg border border-[#1F242D] bg-[#111317] p-2.5 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-400">Post-Earnings IV Crush</span>
                  <span className="font-mono-num font-semibold text-amber-300">
                    -{evIvCrushPct}% ({evCrushSim ? `${evCrushSim.avgEntryIvPct}% → ${evCrushSim.postCrushIvPct}%` : "—"})
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Post-earnings IV crush percent"
                  min={0}
                  max={70}
                  step={5}
                  value={evIvCrushPct}
                  onChange={(e) => setEvIvCrushPct(Number(e.target.value))}
                  className="w-full accent-amber-400 cursor-pointer"
                />
              </div>
            </div>

            {evCrushSim && (
              <div className="grid grid-cols-2 gap-2 text-xs font-mono-num pt-1">
                <div className="rounded-lg border border-[#1F242D] bg-[#111317] p-2">
                  <div className="text-[10px] text-slate-500">Vega Crush Impact</div>
                  <div className={`font-bold ${evCrushSim.vegaCrushPnlUsd >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                    {evCrushSim.vegaCrushPnlUsd >= 0 ? "+" : "-"}${Math.abs(evCrushSim.vegaCrushPnlUsd).toFixed(2)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#1F242D] bg-[#111317] p-2">
                  <div className="text-[10px] text-slate-500">Net Est. P&L (100sh)</div>
                  <div className={`font-bold ${evCrushSim.netPnlUsd >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                    {evCrushSim.netPnlUsd >= 0 ? "+" : "-"}${Math.abs(evCrushSim.netPnlUsd).toFixed(2)}
                  </div>
                </div>
                <div className="col-span-2 text-[11px] font-mono text-slate-400">
                  Leg Structure: {evCrushSim.strikesLabel} ({evCrushSim.dte}d)
                </div>
              </div>
            )}
          </div>

          <div className="xl:col-span-7 rounded-xl border border-[#1F242D] bg-[#090A0C] p-3.5 space-y-2">
            <div className="text-xs font-semibold text-slate-200">
              Post-Earnings Strategy P&L Curve (With vs Without -{evIvCrushPct}% IV Crush)
            </div>
            {evCrushSim ? (
              <EChartBox option={evCrushChartOption} height={245} />
            ) : (
              <div className="h-[245px] flex items-center justify-center text-xs font-mono text-slate-500">
                Select an expiration with both calls and puts to simulate IV crush.
              </div>
            )}
          </div>
        </div>

        {/* Historical Realized Reactions + Unrealized MTM EPS Sensitivity */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className={`${treasuryEpsSens ? "xl:col-span-6" : "xl:col-span-12"} rounded-xl border border-[#1F242D] bg-[#090A0C] p-3.5 space-y-2`}>
            <h3 className="text-xs font-semibold text-slate-200">
              Historical Post-Filing Realized Reactions (10-Q / 10-K Dates vs 2Y OHLCV)
            </h3>
            <div className="overflow-x-auto max-h-56 overflow-y-auto">
              <table className="w-full text-xs text-left font-mono-num">
                <thead className="border-b border-[#1F242D] text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="py-1.5 pr-2">Filed</th>
                    <th className="py-1.5 pr-2">Form</th>
                    <th className="py-1.5 pr-2 text-right">Prior Close</th>
                    <th className="py-1.5 pr-2 text-right">1D Move</th>
                    <th className="py-1.5 pr-2 text-right">5D Move</th>
                    <th className="py-1.5 text-right">EDGAR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F242D]">
                  {historicalMoves.events.map((ev) => (
                    <tr key={`${ev.accession}-${ev.filingDate}`} className="hover:bg-slate-800/30">
                      <td className="py-1.5 pr-2 text-slate-300">{ev.filingDate}</td>
                      <td className="py-1.5 pr-2 text-amber-300">{ev.form}</td>
                      <td className="py-1.5 pr-2 text-right text-slate-400">{formatUsd(ev.priorClose)}</td>
                      <td className={`py-1.5 pr-2 text-right font-semibold ${ev.move1dPct >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                        {formatPct(ev.move1dPct, 2, true)}
                      </td>
                      <td className={`py-1.5 pr-2 text-right font-semibold ${ev.move5dPct >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                        {formatPct(ev.move5dPct, 2, true)}
                      </td>
                      <td className="py-1.5 text-right">
                        <a
                          href={ev.edgarUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-amber-400 hover:underline"
                        >
                          SEC <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      </td>
                    </tr>
                  ))}
                  {historicalMoves.events.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-4 text-center text-slate-500 font-sans">
                        No 10-Q/10-K filing dates matched inside current 2Y OHLCV history.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {treasuryEpsSens && (
            <div
              data-testid="treasury-eps-sensitivity"
              className="xl:col-span-6 rounded-xl border border-[#1F242D] bg-[#090A0C] p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-200">
                    Unrealized MTM GAAP EPS Sensitivity ({formatCompactNumber(treasuryEpsSens.sharesUsed, 1)} sh)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Quarter-end fair-value swings on equity/crypto treasury holdings flow directly into GAAP EPS
                  </p>
                </div>
                <div className="flex rounded-lg border border-[#1F242D] bg-[#111317] p-0.5 font-mono text-[10px]">
                  {[21, 0].map((tr) => (
                    <button
                      key={tr}
                      type="button"
                      onClick={() => setMtmTaxRate(tr)}
                      className={`rounded px-2 py-0.5 cursor-pointer ${
                        mtmTaxRate === tr ? "bg-amber-500/20 text-amber-200" : "text-slate-400"
                      }`}
                    >
                      {tr === 0 ? "Pre-Tax" : "21% Tax"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                {treasuryEpsSens.rows.map((row) => (
                  <div key={row.id} className="rounded-lg border border-[#1F242D] bg-[#111317] p-2.5 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-medium text-slate-200">
                        {row.label} ({formatCompactUsd(row.currentMtmUsd, 2)})
                      </span>
                      <span
                        className={`font-mono-num font-semibold ${
                          row.afterTaxEpsDelta >= 0 ? "text-emerald-300" : "text-rose-300"
                        }`}
                      >
                        {row.swingPct >= 0 ? "+" : ""}
                        {row.swingPct}% → {row.afterTaxEpsDelta >= 0 ? "+" : ""}
                        {formatUsd(row.afterTaxEpsDelta)}/sh
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      step={2}
                      value={row.swingPct}
                      onChange={(e) =>
                        setMtmSwings((prev) => ({ ...prev, [row.id]: Number(e.target.value) }))
                      }
                      className="w-full accent-emerald-400 cursor-pointer"
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-mono-num">
                <span className="text-slate-200">
                  Combined MTM Delta ({mtmTaxRate === 0 ? "Pre-Tax" : "After 21% Tax"})
                </span>
                <span className="font-bold text-amber-200">
                  {treasuryEpsSens.totalAfterTaxEpsDelta >= 0 ? "+" : ""}
                  {formatUsd(treasuryEpsSens.totalAfterTaxEpsDelta)}/sh EPS
                  {earningsCfg?.consensus_eps !== null && earningsCfg?.consensus_eps !== undefined
                    ? ` (Adj. GAAP EPS ${formatUsd(
                        earningsCfg.consensus_eps + treasuryEpsSens.totalAfterTaxEpsDelta
                      )})`
                    : ""}
                </span>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function MetricBox({
  label,
  value,
  sub,
  tone = "slate",
}: {
  label: string;
  value: string;
  sub?: string;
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
      {sub && <div className="text-[11px] font-mono text-slate-400 mt-0.5">{sub}</div>}
    </div>
  );
}

function GreekBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2">
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className="text-xs font-semibold text-slate-100 mt-0.5">{value}</div>
    </div>
  );
}
