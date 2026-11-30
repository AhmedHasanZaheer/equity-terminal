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
import { EChartBox } from "../charts/EChartBox";
import { getMonographPalette, type MonographTheme } from "./theme";
import { XRayTag } from "./XRayTag";

export type OscillatorId = "rsi" | "macd" | "obv" | "spy";

interface MonographPriceCanvasProps {
  ticker: string;
  bars: OhlcvBar[];
  benchmark?: BenchmarkPoint[];
  sotpFloor?: number | null;
  zeroGammaFlip?: number | null;
  callWall?: number | null;
  putWall?: number | null;
  filings?: SecFilingRecord[];
  theme: MonographTheme;
  xrayMode: boolean;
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

export function MonographPriceCanvas({
  ticker,
  bars,
  benchmark = [],
  sotpFloor,
  zeroGammaFlip,
  callWall,
  putWall,
  filings = [],
  theme,
  xrayMode,
  height = 420,
}: MonographPriceCanvasProps) {
  const pal = useMemo(() => getMonographPalette(theme), [theme]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  const [timeframe, setTimeframe] = useState<Timeframe>("6M");
  const [showSotp, setShowSotp] = useState(true);
  const [showWalls, setShowWalls] = useState(true);
  const [showSmas, setShowSmas] = useState(true);
  const [showFilings, setShowFilings] = useState(true);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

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

  const visibleBars = useMemo(() => (bars.length ? bars.slice(-lookbackDays) : []), [bars, lookbackDays]);
  const visibleDateSet = useMemo(() => new Set(visibleBars.map((b) => b.time)), [visibleBars]);

  // Refinement #3: Sync ECharts oscillator sub-panes with exact Paper/Ink palette
  const rsiOption = useMemo<EChartsCoreOption | null>(() => {
    if (!activeOscillators.includes("rsi")) return null;
    const pts = computeRsiSeries(bars, 14).filter((p) => visibleDateSet.has(p.time));
    if (!pts.length) return null;
    return {
      backgroundColor: pal.surface,
      grid: { left: 40, right: 16, top: 18, bottom: 20 },
      tooltip: {
        trigger: "axis",
        backgroundColor: pal.tooltipBg,
        borderColor: pal.tooltipBorder,
        textStyle: { color: pal.tooltipText, fontSize: 11 },
      },
      xAxis: {
        type: "category",
        data: pts.map((p) => p.time),
        axisLine: { lineStyle: { color: pal.border } },
        axisLabel: { color: pal.muted, fontSize: 10 },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: 100,
        interval: 30,
        splitLine: { lineStyle: { color: pal.grid } },
        axisLabel: { color: pal.muted, fontSize: 10 },
      },
      series: [
        {
          name: "RSI(14)",
          type: "line",
          showSymbol: false,
          lineStyle: { width: 1.8, color: pal.accent },
          data: pts.map((p) => p.value),
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { type: "dashed", color: pal.subtle, width: 1 },
            label: { show: false },
            data: [{ yAxis: 70 }, { yAxis: 30 }],
          },
        },
      ],
    };
  }, [activeOscillators, bars, visibleDateSet, pal]);

  const macdOption = useMemo<EChartsCoreOption | null>(() => {
    if (!activeOscillators.includes("macd")) return null;
    const pts = computeMacdSeries(bars, 12, 26, 9).filter((p) => visibleDateSet.has(p.time));
    if (!pts.length) return null;
    return {
      backgroundColor: pal.surface,
      grid: { left: 44, right: 16, top: 18, bottom: 20 },
      tooltip: {
        trigger: "axis",
        backgroundColor: pal.tooltipBg,
        borderColor: pal.tooltipBorder,
        textStyle: { color: pal.tooltipText, fontSize: 11 },
      },
      xAxis: {
        type: "category",
        data: pts.map((p) => p.time),
        axisLine: { lineStyle: { color: pal.border } },
        axisLabel: { color: pal.muted, fontSize: 10 },
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: pal.grid } },
        axisLabel: { color: pal.muted, fontSize: 10 },
      },
      series: [
        {
          name: "Hist",
          type: "bar",
          data: pts.map((p) => ({
            value: p.histogram,
            itemStyle: { color: p.histogram >= 0 ? pal.pos : pal.neg, opacity: 0.65 },
          })),
        },
        {
          name: "MACD",
          type: "line",
          showSymbol: false,
          lineStyle: { width: 1.5, color: pal.accent },
          data: pts.map((p) => p.macd),
        },
        {
          name: "Signal",
          type: "line",
          showSymbol: false,
          lineStyle: { width: 1.3, color: pal.neutral },
          data: pts.map((p) => p.signal),
        },
      ],
    };
  }, [activeOscillators, bars, visibleDateSet, pal]);

  const obvOption = useMemo<EChartsCoreOption | null>(() => {
    if (!activeOscillators.includes("obv")) return null;
    const pts = computeObvSeries(visibleBars);
    if (!pts.length) return null;
    return {
      backgroundColor: pal.surface,
      grid: { left: 52, right: 16, top: 18, bottom: 20 },
      tooltip: {
        trigger: "axis",
        backgroundColor: pal.tooltipBg,
        borderColor: pal.tooltipBorder,
        textStyle: { color: pal.tooltipText, fontSize: 11 },
      },
      xAxis: {
        type: "category",
        data: pts.map((p) => p.time),
        axisLine: { lineStyle: { color: pal.border } },
        axisLabel: { color: pal.muted, fontSize: 10 },
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: pal.grid } },
        axisLabel: {
          color: pal.muted,
          fontSize: 10,
          formatter: (v: number) => `${(v / 1e6).toFixed(0)}M`,
        },
      },
      series: [
        {
          name: "OBV",
          type: "line",
          showSymbol: false,
          lineStyle: { width: 1.7, color: pal.pos },
          areaStyle: { color: pal.posSoft },
          data: pts.map((p) => p.value),
        },
      ],
    };
  }, [activeOscillators, visibleBars, pal]);

  const spyOverlay = useMemo(
    () => computeRebasedBenchmarkOverlay(bars, benchmark, lookbackDays),
    [bars, benchmark, lookbackDays],
  );

  const spyOption = useMemo<EChartsCoreOption | null>(() => {
    if (!activeOscillators.includes("spy") || !spyOverlay.stock.length) return null;
    return {
      backgroundColor: pal.surface,
      grid: { left: 44, right: 16, top: 24, bottom: 20 },
      tooltip: {
        trigger: "axis",
        backgroundColor: pal.tooltipBg,
        borderColor: pal.tooltipBorder,
        textStyle: { color: pal.tooltipText, fontSize: 11 },
      },
      legend: { top: 0, right: 8, textStyle: { color: pal.muted, fontSize: 10 } },
      xAxis: {
        type: "category",
        data: spyOverlay.stock.map((p) => p.time),
        axisLine: { lineStyle: { color: pal.border } },
        axisLabel: { color: pal.muted, fontSize: 10 },
      },
      yAxis: {
        type: "value",
        scale: true,
        splitLine: { lineStyle: { color: pal.grid } },
        axisLabel: { color: pal.muted, fontSize: 10 },
      },
      series: [
        {
          name: `${ticker} (Base 100)`,
          type: "line",
          showSymbol: false,
          lineStyle: { width: 2, color: pal.accent },
          data: spyOverlay.stock.map((p) => p.value),
        },
        {
          name: "SPY (Base 100)",
          type: "line",
          showSymbol: false,
          lineStyle: { width: 1.5, type: "dashed", color: pal.neutral },
          data: spyOverlay.spy.map((p) => p.value),
        },
      ],
    };
  }, [activeOscillators, spyOverlay, ticker, pal]);

  useEffect(() => {
    if (!containerRef.current || visibleBars.length === 0) return;

    const chart = createChart(containerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: pal.surface },
        textColor: pal.muted,
        fontFamily: "var(--font-jetbrains-mono), monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: pal.grid },
        horzLines: { color: pal.grid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: pal.subtle, labelBackgroundColor: pal.crosshairLabelBg },
        horzLine: { color: pal.subtle, labelBackgroundColor: pal.crosshairLabelBg },
      },
      rightPriceScale: { borderColor: pal.border },
      timeScale: { borderColor: pal.border, timeVisible: false },
      width: containerRef.current.clientWidth,
      height,
    });
    chartRef.current = chart;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: pal.pos,
      downColor: pal.neg,
      borderUpColor: pal.pos,
      borderDownColor: pal.neg,
      wickUpColor: pal.pos,
      wickDownColor: pal.neg,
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
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    volumeSeries.setData(
      visibleBars.map((b) => ({
        time: b.time as Time,
        value: b.volume,
        color: b.close >= b.open ? pal.posSoft : pal.negSoft,
      })),
    );

    if (showSmas) {
      const sma20 = computeSma(bars, 20).filter((p) => visibleDateSet.has(String(p.time)));
      const sma50 = computeSma(bars, 50).filter((p) => visibleDateSet.has(String(p.time)));
      if (sma20.length > 0) {
        const s20 = chart.addSeries(LineSeries, {
          color: pal.accent,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        s20.setData(sma20);
      }
      if (sma50.length > 0) {
        const s50 = chart.addSeries(LineSeries, {
          color: pal.neutral,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        s50.setData(sma50);
      }
    }

    if (showSotp && sotpFloor != null && sotpFloor > 0) {
      candleSeries.createPriceLine({
        price: sotpFloor,
        color: pal.accent,
        lineWidth: 2,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `SOTP Floor $${sotpFloor.toFixed(2)}`,
      });
    }

    if (showWalls) {
      if (zeroGammaFlip != null && zeroGammaFlip > 0) {
        candleSeries.createPriceLine({
          price: zeroGammaFlip,
          color: pal.accent,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: `Flip $${zeroGammaFlip.toFixed(2)}`,
        });
      }
      if (callWall != null && callWall > 0) {
        candleSeries.createPriceLine({
          price: callWall,
          color: pal.pos,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: `Call Wall $${callWall.toFixed(2)}`,
        });
      }
      if (putWall != null && putWall > 0) {
        candleSeries.createPriceLine({
          price: putWall,
          color: pal.neg,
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
          color: f.form.startsWith("10") ? pal.accent : pal.pos,
          shape: "arrowDown",
          text: f.form,
        });
      }
      markers.sort((a, b) => String(a.time).localeCompare(String(b.time)));
      if (markers.length > 0) createSeriesMarkers(candleSeries, markers);
    }

    chart.timeScale().fitContent();
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        chart.applyOptions({ width: Math.max(260, entry.contentRect.width) });
      }
    });
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [bars, visibleBars, visibleDateSet, sotpFloor, zeroGammaFlip, callWall, putWall, filings, showSotp, showWalls, showSmas, showFilings, height, pal]);

  return (
    <div className="space-y-2.5" data-testid="monograph-price-canvas">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center rounded border m-surface p-0.5 text-xs font-mono">
          {(["1M", "3M", "6M", "1Y", "2Y"] as Timeframe[]).map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                timeframe === tf
                  ? "bg-[var(--m-accent-soft)] text-[var(--m-accent)] font-semibold"
                  : "text-[var(--m-muted)] hover:text-[var(--m-ink)]"
              }`}
            >
              {tf}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          {[
            { label: "SOTP Floor", active: showSotp, toggle: () => setShowSotp((v) => !v) },
            { label: "Gamma Walls", active: showWalls, toggle: () => setShowWalls((v) => !v) },
            { label: "SMA 20/50", active: showSmas, toggle: () => setShowSmas((v) => !v) },
            { label: "SEC Filings", active: showFilings, toggle: () => setShowFilings((v) => !v) },
          ].map((btn) => (
            <button
              key={btn.label}
              type="button"
              onClick={btn.toggle}
              className={`px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                btn.active
                  ? "border-[var(--m-accent)] bg-[var(--m-accent-soft)] text-[var(--m-accent)]"
                  : "m-surface text-[var(--m-muted)]"
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {/* Oscillator Strip (Guardrail #5: mobile radio defaulting to None) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border m-surface-alt px-2.5 py-1.5">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--m-muted)]">
            {isMobileViewport ? "Oscillator (Single)" : "Oscillators & Benchmark"}
          </span>
          <XRayTag active={xrayMode} tag="Yahoo_OHLCV + SPY" formula="Wilder RSI(14) / EMA(12,26,9)" />
        </div>

        {isMobileViewport ? (
          <div
            role="radiogroup"
            aria-label="Mobile Oscillator Selector"
            data-testid="monograph-mobile-oscillators"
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
                  className={`px-2 py-0.5 rounded text-[11px] font-mono whitespace-nowrap cursor-pointer disabled:opacity-40 border ${
                    selected
                      ? "border-[var(--m-accent)] bg-[var(--m-accent-soft)] text-[var(--m-accent)] font-semibold"
                      : "m-surface text-[var(--m-muted)]"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
            {OSCILLATOR_META.map((osc) => {
              const selected = desktopOscillators.includes(osc.id);
              const disabled = osc.id === "spy" && benchmark.length === 0;
              return (
                <button
                  key={osc.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() =>
                    setDesktopOscillators((prev) =>
                      prev.includes(osc.id) ? prev.filter((x) => x !== osc.id) : [...prev, osc.id],
                    )
                  }
                  className={`px-2 py-0.5 rounded border cursor-pointer disabled:opacity-40 ${
                    selected
                      ? "border-[var(--m-accent)] bg-[var(--m-accent-soft)] text-[var(--m-accent)] font-semibold"
                      : "m-surface text-[var(--m-muted)] hover:text-[var(--m-ink)]"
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
        className="w-full rounded border m-hairline overflow-hidden bg-[var(--m-surface)]"
        style={{ height }}
      />

      {rsiOption && (
        <div className="rounded border m-surface p-2">
          <div className="text-[10px] font-mono text-[var(--m-muted)] mb-1">
            RSI(14) · Momentum Oscillator (30 / 70 Bounds)
          </div>
          <EChartBox option={rsiOption} height={115} />
        </div>
      )}
      {macdOption && (
        <div className="rounded border m-surface p-2">
          <div className="text-[10px] font-mono text-[var(--m-muted)] mb-1">
            MACD(12, 26, 9) · Signal Convergence
          </div>
          <EChartBox option={macdOption} height={120} />
        </div>
      )}
      {obvOption && (
        <div className="rounded border m-surface p-2">
          <div className="text-[10px] font-mono text-[var(--m-muted)] mb-1">
            On-Balance Volume (OBV) · Accumulation Flow
          </div>
          <EChartBox option={obvOption} height={115} />
        </div>
      )}
      {spyOption && (
        <div className="rounded border m-surface p-2">
          <div className="flex items-center justify-between text-[10px] font-mono text-[var(--m-muted)] mb-1">
            <span>{ticker} vs SPY Relative Curve (Rebased = 100)</span>
            {spyOverlay.excessReturnPct !== null && (
              <span
                className={
                  spyOverlay.excessReturnPct >= 0 ? "text-[var(--m-pos)]" : "text-[var(--m-neg)]"
                }
              >
                Alpha {spyOverlay.excessReturnPct >= 0 ? "+" : ""}
                {spyOverlay.excessReturnPct.toFixed(1)}%
              </span>
            )}
          </div>
          <EChartBox option={spyOption} height={135} />
        </div>
      )}
    </div>
  );
}
