"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type SeriesMarker,
  type Time,
} from "lightweight-charts";
import type { EChartsCoreOption } from "echarts";
import type { BenchmarkPoint, OhlcvBar, SecFilingRecord } from "@/types/terminal";
import {
  computeMacdSeries,
  computeObvSeries,
  computeRebasedBenchmarkOverlay,
  computeRsiSeries,
} from "@/lib/technicals";
import { EChartBox } from "./EChartBox";

export type OscillatorId = "rsi" | "macd" | "obv" | "spy";

interface PriceActionChartProps {
  ticker?: string;
  bars: OhlcvBar[];
  benchmark?: BenchmarkPoint[];
  sotpFloor?: number | null;
  zeroGammaFlip?: number | null;
  callWall?: number | null;
  putWall?: number | null;
  filings?: SecFilingRecord[];
  height?: number;
}

type Timeframe = "1M" | "3M" | "6M" | "1Y" | "2Y";

const OSCILLATOR_META: Array<{ id: OscillatorId; shortLabel: string; label: string }> = [
  { id: "rsi", shortLabel: "RSI", label: "RSI(14)" },
  { id: "macd", shortLabel: "MACD", label: "MACD(12,26,9)" },
  { id: "obv", shortLabel: "OBV", label: "OBV" },
  { id: "spy", shortLabel: "vs SPY", label: "vs SPY" },
];

function computeSma(bars: OhlcvBar[], period: number): Array<{ time: Time; value: number }> {
  const out: Array<{ time: Time; value: number }> = [];
  if (bars.length < period) return out;
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].close;
    if (i >= period) sum -= bars[i - period].close;
    if (i >= period - 1) {
      out.push({ time: bars[i].time as Time, value: Number((sum / period).toFixed(2)) });
    }
  }
  return out;
}

export function PriceActionChart({
  ticker = "STOCK",
  bars,
  benchmark = [],
  sotpFloor,
  zeroGammaFlip,
  callWall,
  putWall,
  filings = [],
  height = 400,
}: PriceActionChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  const [timeframe, setTimeframe] = useState<Timeframe>("6M");
  const [showSotp, setShowSotp] = useState(true);
  const [showWalls, setShowWalls] = useState(true);
  const [showSmas, setShowSmas] = useState(true);
  const [showFilings, setShowFilings] = useState(true);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  // Desktop: multi-select array; Mobile (< 640px): Guardrail #5 single-select radio defaulting to None.
  const [desktopOscillators, setDesktopOscillators] = useState<OscillatorId[]>(["rsi"]);
  const [mobileOscillator, setMobileOscillator] = useState<OscillatorId | "none">("none");

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const activeOscillators: OscillatorId[] = useMemo(() => {
    if (isMobileViewport) {
      return mobileOscillator === "none" ? [] : [mobileOscillator];
    }
    return desktopOscillators;
  }, [isMobileViewport, mobileOscillator, desktopOscillators]);

  const toggleDesktopOscillator = (id: OscillatorId) => {
    setDesktopOscillators((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const lookbackDays = useMemo(() => {
    const map: Record<Timeframe, number> = {
      "1M": 22,
      "3M": 64,
      "6M": 128,
      "1Y": 252,
      "2Y": Math.max(2, bars.length),
    };
    return map[timeframe];
  }, [timeframe, bars.length]);

  const visibleBars = useMemo(() => {
    if (!bars.length) return [];
    return bars.slice(-lookbackDays);
  }, [bars, lookbackDays]);

  const visibleDateSet = useMemo(() => new Set(visibleBars.map((b) => b.time)), [visibleBars]);

  const rsiOption = useMemo<EChartsCoreOption | null>(() => {
    if (!activeOscillators.includes("rsi")) return null;
    const pts = computeRsiSeries(bars, 14).filter((p) => visibleDateSet.has(p.time));
    if (pts.length === 0) return null;
    return {
      backgroundColor: "transparent",
      grid: { left: 40, right: 16, top: 22, bottom: 20 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#262C36",
        textStyle: { color: "#F3F4F6", fontSize: 11 },
      },
      xAxis: {
        type: "category",
        data: pts.map((p) => p.time),
        axisLine: { lineStyle: { color: "#1F242D" } },
        axisLabel: { color: "#6B7280", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: 100,
        interval: 30,
        splitLine: { lineStyle: { color: "#1F242D" } },
        axisLabel: { color: "#9CA3AF", fontSize: 10 },
      },
      series: [
        {
          name: "RSI(14)",
          type: "line",
          showSymbol: false,
          smooth: false,
          lineStyle: { width: 1.75, color: "#F59E0B" },
          data: pts.map((p) => p.value),
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { type: "dashed", color: "#4B5563", width: 1 },
            label: { show: false },
            data: [{ yAxis: 70 }, { yAxis: 30 }],
          },
        },
      ],
    };
  }, [activeOscillators, bars, visibleDateSet]);

  const macdOption = useMemo<EChartsCoreOption | null>(() => {
    if (!activeOscillators.includes("macd")) return null;
    const pts = computeMacdSeries(bars, 12, 26, 9).filter((p) => visibleDateSet.has(p.time));
    if (pts.length === 0) return null;
    return {
      backgroundColor: "transparent",
      grid: { left: 44, right: 16, top: 22, bottom: 20 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#262C36",
        textStyle: { color: "#F3F4F6", fontSize: 11 },
      },
      xAxis: {
        type: "category",
        data: pts.map((p) => p.time),
        axisLine: { lineStyle: { color: "#1F242D" } },
        axisLabel: { color: "#6B7280", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "#1F242D" } },
        axisLabel: { color: "#9CA3AF", fontSize: 10 },
      },
      series: [
        {
          name: "Hist",
          type: "bar",
          data: pts.map((p) => ({
            value: p.histogram,
            itemStyle: { color: p.histogram >= 0 ? "rgba(16, 185, 129, 0.55)" : "rgba(244, 63, 94, 0.55)" },
          })),
        },
        {
          name: "MACD",
          type: "line",
          showSymbol: false,
          lineStyle: { width: 1.5, color: "#F59E0B" },
          data: pts.map((p) => p.macd),
        },
        {
          name: "Signal",
          type: "line",
          showSymbol: false,
          lineStyle: { width: 1.3, color: "#94A3B8" },
          data: pts.map((p) => p.signal),
        },
      ],
    };
  }, [activeOscillators, bars, visibleDateSet]);

  const obvOption = useMemo<EChartsCoreOption | null>(() => {
    if (!activeOscillators.includes("obv")) return null;
    const pts = computeObvSeries(visibleBars);
    if (pts.length === 0) return null;
    return {
      backgroundColor: "transparent",
      grid: { left: 52, right: 16, top: 20, bottom: 20 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#262C36",
        textStyle: { color: "#F3F4F6", fontSize: 11 },
      },
      xAxis: {
        type: "category",
        data: pts.map((p) => p.time),
        axisLine: { lineStyle: { color: "#1F242D" } },
        axisLabel: { color: "#6B7280", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: "#1F242D" } },
        axisLabel: {
          color: "#9CA3AF",
          fontSize: 10,
          formatter: (v: number) => `${(v / 1e6).toFixed(0)}M`,
        },
      },
      series: [
        {
          name: "OBV",
          type: "line",
          showSymbol: false,
          lineStyle: { width: 1.7, color: "#10B981" },
          areaStyle: { color: "rgba(16, 185, 129, 0.09)" },
          data: pts.map((p) => p.value),
        },
      ],
    };
  }, [activeOscillators, visibleBars]);

  const spyOverlay = useMemo(
    () => computeRebasedBenchmarkOverlay(bars, benchmark, lookbackDays),
    [bars, benchmark, lookbackDays],
  );

  const spyOption = useMemo<EChartsCoreOption | null>(() => {
    if (!activeOscillators.includes("spy") || spyOverlay.stock.length === 0) return null;
    return {
      backgroundColor: "transparent",
      grid: { left: 44, right: 16, top: 24, bottom: 20 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#262C36",
        textStyle: { color: "#F3F4F6", fontSize: 11 },
      },
      legend: {
        top: 0,
        right: 8,
        textStyle: { color: "#9CA3AF", fontSize: 10 },
      },
      xAxis: {
        type: "category",
        data: spyOverlay.stock.map((p) => p.time),
        axisLine: { lineStyle: { color: "#1F242D" } },
        axisLabel: { color: "#6B7280", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        scale: true,
        splitLine: { lineStyle: { color: "#1F242D" } },
        axisLabel: { color: "#9CA3AF", fontSize: 10 },
      },
      series: [
        {
          name: `${ticker} (Base 100)`,
          type: "line",
          showSymbol: false,
          lineStyle: { width: 2, color: "#F59E0B" },
          data: spyOverlay.stock.map((p) => p.value),
        },
        {
          name: "SPY (Base 100)",
          type: "line",
          showSymbol: false,
          lineStyle: { width: 1.5, type: "dashed", color: "#94A3B8" },
          data: spyOverlay.spy.map((p) => p.value),
        },
      ],
    };
  }, [activeOscillators, spyOverlay, ticker]);

  useEffect(() => {
    if (!containerRef.current || visibleBars.length === 0) return;

    const chart = createChart(containerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: "#090A0C" },
        textColor: "#9CA3AF",
        fontFamily: "var(--font-jetbrains-mono), monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: "rgba(31, 36, 45, 0.7)" },
        horzLines: { color: "rgba(31, 36, 45, 0.7)" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "#4B5563", labelBackgroundColor: "#171B22" },
        horzLine: { color: "#4B5563", labelBackgroundColor: "#171B22" },
      },
      rightPriceScale: {
        borderColor: "#1F242D",
      },
      timeScale: {
        borderColor: "#1F242D",
        timeVisible: false,
      },
      width: containerRef.current.clientWidth,
      height,
    });
    chartRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#10B981",
      downColor: "#F43F5E",
      borderUpColor: "#10B981",
      borderDownColor: "#F43F5E",
      wickUpColor: "#10B981",
      wickDownColor: "#F43F5E",
    });

    candleSeries.setData(
      visibleBars.map((b) => ({
        time: b.time as Time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      })),
    );

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });
    volumeSeries.setData(
      visibleBars.map((b) => ({
        time: b.time as Time,
        value: b.volume,
        color: b.close >= b.open ? "rgba(16, 185, 129, 0.24)" : "rgba(244, 63, 94, 0.24)",
      })),
    );

    if (showSmas) {
      const visibleDates = new Set(visibleBars.map((b) => b.time));
      const sma20 = computeSma(bars, 20).filter((p) => visibleDates.has(String(p.time)));
      const sma50 = computeSma(bars, 50).filter((p) => visibleDates.has(String(p.time)));
      if (sma20.length > 0) {
        const s20 = chart.addSeries(LineSeries, {
          color: "#FBBF24",
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        s20.setData(sma20);
      }
      if (sma50.length > 0) {
        const s50 = chart.addSeries(LineSeries, {
          color: "#94A3B8",
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        s50.setData(sma50);
      }
    }

    if (showSotp && sotpFloor !== null && sotpFloor !== undefined && sotpFloor > 0) {
      candleSeries.createPriceLine({
        price: sotpFloor,
        color: "#F59E0B",
        lineWidth: 2,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `SOTP Floor $${sotpFloor.toFixed(2)}`,
      });
    }

    if (showWalls) {
      if (zeroGammaFlip !== null && zeroGammaFlip !== undefined && zeroGammaFlip > 0) {
        candleSeries.createPriceLine({
          price: zeroGammaFlip,
          color: "#D97706",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `Gamma Flip $${zeroGammaFlip.toFixed(2)}`,
        });
      }
      if (callWall !== null && callWall !== undefined && callWall > 0) {
        candleSeries.createPriceLine({
          price: callWall,
          color: "#10B981",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: `Call Wall $${callWall.toFixed(2)}`,
        });
      }
      if (putWall !== null && putWall !== undefined && putWall > 0) {
        candleSeries.createPriceLine({
          price: putWall,
          color: "#F43F5E",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: `Put Wall $${putWall.toFixed(2)}`,
        });
      }
    }

    if (showFilings && filings.length > 0) {
      const barDates = visibleBars.map((b) => b.time);
      const markers: SeriesMarker<Time>[] = [];
      const seenDates = new Set<string>();
      for (const f of filings) {
        if (!["10-K", "10-Q", "8-K", "SC 13D", "SC 13D/A"].includes(f.form)) continue;
        const snap = barDates.find((d) => d >= f.filing_date);
        if (!snap || seenDates.has(snap)) continue;
        seenDates.add(snap);
        markers.push({
          time: snap as Time,
          position: "aboveBar",
          color: f.form.startsWith("10") ? "#F59E0B" : "#10B981",
          shape: "arrowDown",
          text: f.form,
        });
      }
      markers.sort((a, b) => String(a.time).localeCompare(String(b.time)));
      if (markers.length > 0) {
        createSeriesMarkers(candleSeries, markers);
      }
    }

    chart.timeScale().fitContent();

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        chart.applyOptions({ width: Math.max(280, entry.contentRect.width) });
      }
    });
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [bars, visibleBars, sotpFloor, zeroGammaFlip, callWall, putWall, filings, showSotp, showWalls, showSmas, showFilings, height]);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center rounded-lg border border-[#1F242D] bg-[#090A0C] p-0.5">
          {(["1M", "3M", "6M", "1Y", "2Y"] as Timeframe[]).map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              className={`px-2.5 py-1 rounded-md text-xs font-mono transition-colors cursor-pointer ${
                timeframe === tf
                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/45"
                  : "text-gray-400 hover:text-gray-200 border border-transparent"
              }`}
            >
              {tf}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          <button
            type="button"
            onClick={() => setShowSotp((v) => !v)}
            className={`px-2 py-1 rounded border cursor-pointer transition-colors ${
              showSotp
                ? "border-amber-500/45 bg-amber-500/15 text-amber-300"
                : "border-[#1F242D] bg-[#090A0C] text-gray-500"
            }`}
          >
            SOTP Floor
          </button>
          <button
            type="button"
            onClick={() => setShowWalls((v) => !v)}
            className={`px-2 py-1 rounded border cursor-pointer transition-colors ${
              showWalls
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-[#1F242D] bg-[#090A0C] text-gray-500"
            }`}
          >
            Gamma Walls
          </button>
          <button
            type="button"
            onClick={() => setShowSmas((v) => !v)}
            className={`px-2 py-1 rounded border cursor-pointer transition-colors ${
              showSmas
                ? "border-gray-500/50 bg-[#171B22] text-gray-200"
                : "border-[#1F242D] bg-[#090A0C] text-gray-500"
            }`}
          >
            SMA 20/50
          </button>
          <button
            type="button"
            onClick={() => setShowFilings((v) => !v)}
            className={`px-2 py-1 rounded border cursor-pointer transition-colors ${
              showFilings
                ? "border-amber-500/35 bg-amber-500/10 text-amber-200"
                : "border-[#1F242D] bg-[#090A0C] text-gray-500"
            }`}
          >
            SEC Filings
          </button>
        </div>
      </div>

      {/* Oscillator / Benchmark Sub-Pane Controls (Guardrail #5: single-select radio on <640px, multi-select on desktop) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1F242D] bg-[#090A0C] px-2.5 py-1.5">
        <span className="text-[10px] font-mono uppercase tracking-wider text-gray-500">
          {isMobileViewport ? "Sub-Pane (Single)" : "Oscillators & Benchmark"}
        </span>

        {isMobileViewport ? (
          <div
            role="radiogroup"
            aria-label="Mobile Oscillator Pane"
            data-testid="mobile-oscillator-radios"
            className="flex items-center gap-1 overflow-x-auto no-scrollbar"
          >
            {(["none", "rsi", "macd", "obv", "spy"] as const).map((choice) => {
              const selected = mobileOscillator === choice;
              const disabled = choice === "spy" && benchmark.length === 0;
              const label =
                choice === "none"
                  ? "None"
                  : OSCILLATOR_META.find((o) => o.id === choice)?.shortLabel ?? choice;
              return (
                <button
                  key={choice}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => setMobileOscillator(choice)}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                    selected
                      ? "bg-amber-500/20 text-amber-300 border border-amber-500/45"
                      : "text-gray-400 border border-[#1F242D] bg-[#111317]"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        ) : (
          <div
            role="group"
            aria-label="Desktop Oscillator Sub-Panes"
            data-testid="desktop-oscillator-toggles"
            className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono"
          >
            {OSCILLATOR_META.map((osc) => {
              const selected = desktopOscillators.includes(osc.id);
              const disabled = osc.id === "spy" && benchmark.length === 0;
              return (
                <button
                  key={osc.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() => toggleDesktopOscillator(osc.id)}
                  className={`px-2 py-0.5 rounded border cursor-pointer transition-colors disabled:opacity-40 ${
                    selected
                      ? "border-amber-500/45 bg-amber-500/15 text-amber-300"
                      : "border-[#1F242D] bg-[#111317] text-gray-400 hover:text-gray-200"
                  }`}
                >
                  {osc.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div
        ref={containerRef}
        className="w-full rounded-lg border border-[#1F242D] overflow-hidden bg-[#090A0C]"
        style={{ height }}
      />

      {rsiOption && (
        <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2">
          <div className="flex items-center justify-between text-[10px] font-mono text-gray-400 px-1 mb-1">
            <span>RSI(14) · Wilder&apos;s Momentum (30 / 70 Thresholds)</span>
            <span className="text-amber-300">Active</span>
          </div>
          <EChartBox option={rsiOption} height={115} />
        </div>
      )}

      {macdOption && (
        <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2">
          <div className="flex items-center justify-between text-[10px] font-mono text-gray-400 px-1 mb-1">
            <span>MACD(12, 26, 9) · Signal Convergence</span>
            <span className="text-amber-300">Active</span>
          </div>
          <EChartBox option={macdOption} height={125} />
        </div>
      )}

      {obvOption && (
        <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2">
          <div className="flex items-center justify-between text-[10px] font-mono text-gray-400 px-1 mb-1">
            <span>On-Balance Volume (OBV) · Accumulation Flow</span>
            <span className="text-emerald-300">Active</span>
          </div>
          <EChartBox option={obvOption} height={115} />
        </div>
      )}

      {spyOption && (
        <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2">
          <div className="flex items-center justify-between text-[10px] font-mono text-gray-400 px-1 mb-1">
            <span>{ticker} vs SPY Relative Performance (Rebased = 100)</span>
            {spyOverlay.excessReturnPct !== null && (
              <span
                className={
                  spyOverlay.excessReturnPct >= 0 ? "text-emerald-400" : "text-rose-400"
                }
              >
                Alpha {spyOverlay.excessReturnPct >= 0 ? "+" : ""}
                {spyOverlay.excessReturnPct.toFixed(1)}%
              </span>
            )}
          </div>
          <EChartBox option={spyOption} height={140} />
        </div>
      )}
    </div>
  );
}
