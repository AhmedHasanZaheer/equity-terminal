"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type SeriesMarker,
  type Time,
} from "lightweight-charts";
import type { EChartsCoreOption } from "echarts";
import type { OhlcvBar, SecFilingRecord, SotpDebtLine } from "@/types/terminal";
import { computeMacdSeries, computeObvSeries, computeRsiSeries } from "@/lib/technicals";
import { formatUsd } from "@/lib/format";
import { EChartBox } from "../charts/EChartBox";

export type GravityTimeframe = "3M" | "6M" | "1Y";
export type GravityOscId = "rsi" | "macd" | "obv";

interface GravityCandlesCanvasProps {
  ticker: string;
  bars: OhlcvBar[];
  filings: SecFilingRecord[];
  sotpFloor?: number | null;
  putWall?: number | null;
  zeroGammaFlip?: number | null;
  callWall?: number | null;
  convertTranches: SotpDebtLine[];
  simulatedSpot: number;
  liveSpot: number;
}

export function GravityCandlesCanvas({
  ticker,
  bars,
  filings,
  sotpFloor,
  putWall,
  zeroGammaFlip,
  callWall,
  convertTranches,
  simulatedSpot,
  liveSpot,
}: GravityCandlesCanvasProps) {
  const [timeframe, setTimeframe] = useState<GravityTimeframe>("6M");
  const [isMobile, setIsMobile] = useState(false);
  const [mobileOsc, setMobileOsc] = useState<GravityOscId | "none">("none");
  const [desktopOscs, setDesktopOscs] = useState<GravityOscId[]>(["rsi"]);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const activeOscs: GravityOscId[] = useMemo(
    () => (isMobile ? (mobileOsc === "none" ? [] : [mobileOsc]) : desktopOscs),
    [isMobile, mobileOsc, desktopOscs],
  );

  const visibleBars = useMemo(() => {
    if (!bars.length) return [];
    const n = timeframe === "3M" ? 64 : timeframe === "6M" ? 128 : 252;
    return bars.slice(-n);
  }, [bars, timeframe]);

  const visibleDateSet = useMemo(() => new Set(visibleBars.map((b) => b.time)), [visibleBars]);

  const chartHostRef = useRef<HTMLDivElement | null>(null);
  const chartApiRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    const host = chartHostRef.current;
    if (!host || !visibleBars.length) return;

    const h = isMobile ? 310 : 450;
    const chart = createChart(host, {
      layout: {
        background: { type: ColorType.Solid, color: "#050608" },
        textColor: "#8B949E",
        fontFamily: "var(--font-jetbrains-mono), monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: "rgba(255, 255, 255, 0.04)" },
        horzLines: { color: "rgba(255, 255, 255, 0.04)" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "rgba(255, 255, 255, 0.22)", labelBackgroundColor: "#141820" },
        horzLine: { color: "rgba(255, 255, 255, 0.22)", labelBackgroundColor: "#141820" },
      },
      rightPriceScale: { borderColor: "rgba(255, 255, 255, 0.09)" },
      timeScale: { borderColor: "rgba(255, 255, 255, 0.09)", timeVisible: false },
      width: host.clientWidth,
      height: h,
    });
    chartApiRef.current = chart;

    const candle = chart.addSeries(CandlestickSeries, {
      upColor: "#10B981",
      downColor: "#F43F5E",
      borderUpColor: "#10B981",
      borderDownColor: "#F43F5E",
      wickUpColor: "#10B981",
      wickDownColor: "#F43F5E",
    });
    candle.setData(
      visibleBars.map((b) => ({
        time: b.time as Time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      })),
    );

    const vol = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
    vol.setData(
      visibleBars.map((b) => ({
        time: b.time as Time,
        value: b.volume,
        color: b.close >= b.open ? "rgba(16,185,129,0.2)" : "rgba(244,63,94,0.2)",
      })),
    );

    // Matching Structural Levels from 3D Field
    if (sotpFloor && sotpFloor > 0) {
      candle.createPriceLine({
        price: sotpFloor,
        color: "#F59E0B",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `SOTP Floor $${sotpFloor.toFixed(2)}`,
      });
    }
    if (putWall && putWall > 0) {
      candle.createPriceLine({
        price: putWall,
        color: "#F43F5E",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `Put Wall $${putWall.toFixed(2)}`,
      });
    }
    if (zeroGammaFlip && zeroGammaFlip > 0) {
      candle.createPriceLine({
        price: zeroGammaFlip,
        color: "#38BDF8",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: `0-Gamma $${zeroGammaFlip.toFixed(2)}`,
      });
    }
    for (const tr of convertTranches) {
      if (!tr.conversion_price || tr.conversion_price <= 0) continue;
      const isItm = simulatedSpot >= tr.conversion_price;
      candle.createPriceLine({
        price: tr.conversion_price,
        color: isItm ? "#10B981" : "#F59E0B",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `Convert $${tr.conversion_price.toFixed(2)} ${isItm ? "ITM" : "OTM"}`,
      });
    }
    if (callWall && callWall > 0) {
      candle.createPriceLine({
        price: callWall,
        color: "#10B981",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `Call Wall $${callWall.toFixed(2)}`,
      });
    }
    if (Math.abs(simulatedSpot - liveSpot) > 0.05) {
      candle.createPriceLine({
        price: simulatedSpot,
        color: "#FBBF24",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: `Sim Spot $${simulatedSpot.toFixed(2)}`,
      });
    }

    // SEC Filing markers on matching bars
    const markers: SeriesMarker<Time>[] = [];
    const seenDates = new Set<string>();
    for (const fl of filings) {
      if (!fl.filing_date || seenDates.has(fl.filing_date) || !visibleDateSet.has(fl.filing_date)) {
        continue;
      }
      if (!["10-K", "10-Q", "8-K"].includes(fl.form)) continue;
      seenDates.add(fl.filing_date);
      markers.push({
        time: fl.filing_date as Time,
        position: "aboveBar",
        color: "#F59E0B",
        shape: "arrowDown",
        text: fl.form,
      });
    }
    if (markers.length) {
      markers.sort((a, b) => String(a.time).localeCompare(String(b.time)));
      createSeriesMarkers(candle, markers);
    }

    chart.timeScale().fitContent();

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 10 && chartApiRef.current) {
        chartApiRef.current.applyOptions({ width: rect.width });
      }
    });
    ro.observe(host);

    return () => {
      ro.disconnect();
      chart.remove();
      chartApiRef.current = null;
    };
  }, [
    ticker,
    visibleBars,
    visibleDateSet,
    filings,
    sotpFloor,
    putWall,
    zeroGammaFlip,
    callWall,
    convertTranches,
    simulatedSpot,
    liveSpot,
    isMobile,
  ]);

  const rsiOption = useMemo<EChartsCoreOption | null>(() => {
    if (!activeOscs.includes("rsi")) return null;
    const pts = computeRsiSeries(bars, 14).filter((p) => visibleDateSet.has(p.time));
    if (!pts.length) return null;
    return {
      backgroundColor: "transparent",
      grid: { left: 40, right: 12, top: 14, bottom: 18 },
      xAxis: {
        type: "category",
        data: pts.map((p) => p.time),
        axisLabel: { color: "#6B7280", fontSize: 9.5 },
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.08)" } },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: 100,
        interval: 30,
        axisLabel: { color: "#6B7280", fontSize: 9.5 },
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.05)" } },
      },
      series: [{ type: "line", showSymbol: false, lineStyle: { color: "#F59E0B", width: 1.5 }, data: pts.map((p) => p.value) }],
    };
  }, [activeOscs, bars, visibleDateSet]);

  const macdOption = useMemo<EChartsCoreOption | null>(() => {
    if (!activeOscs.includes("macd")) return null;
    const pts = computeMacdSeries(bars, 12, 26, 9).filter((p) => visibleDateSet.has(p.time));
    if (!pts.length) return null;
    return {
      backgroundColor: "transparent",
      grid: { left: 40, right: 12, top: 14, bottom: 18 },
      xAxis: {
        type: "category",
        data: pts.map((p) => p.time),
        axisLabel: { color: "#6B7280", fontSize: 9.5 },
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.08)" } },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: "#6B7280", fontSize: 9.5 },
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.05)" } },
      },
      series: [
        {
          type: "bar",
          data: pts.map((p) => ({
            value: p.histogram,
            itemStyle: { color: p.histogram >= 0 ? "rgba(16,185,129,0.6)" : "rgba(244,63,94,0.6)" },
          })),
        },
        { type: "line", showSymbol: false, lineStyle: { color: "#F59E0B", width: 1.4 }, data: pts.map((p) => p.macd) },
      ],
    };
  }, [activeOscs, bars, visibleDateSet]);

  const obvOption = useMemo<EChartsCoreOption | null>(() => {
    if (!activeOscs.includes("obv")) return null;
    const pts = computeObvSeries(visibleBars);
    if (!pts.length) return null;
    return {
      backgroundColor: "transparent",
      grid: { left: 46, right: 12, top: 14, bottom: 18 },
      xAxis: {
        type: "category",
        data: pts.map((p) => p.time),
        axisLabel: { color: "#6B7280", fontSize: 9.5 },
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.08)" } },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: "#6B7280", fontSize: 9.5, formatter: (v: number) => `${(v / 1e6).toFixed(0)}M` },
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.05)" } },
      },
      series: [{ type: "line", showSymbol: false, lineStyle: { color: "#10B981", width: 1.5 }, data: pts.map((p) => p.value) }],
    };
  }, [activeOscs, visibleBars]);

  const toggleDesktopOsc = (id: GravityOscId) => {
    setDesktopOscs((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div
      data-testid="gravity-candles-stage"
      className="w-full h-full px-3 pt-2 pb-4 lg:pt-16 lg:pl-4 lg:pr-[344px] lg:pb-20 overflow-y-auto"
    >
      <div className="gr-glass rounded-2xl p-3 sm:p-4 space-y-3 bg-[#050608]/95">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <span className="text-gray-100 font-semibold">{ticker}</span>
            {sotpFloor && <span className="text-amber-300">Floor {formatUsd(sotpFloor)}</span>}
            {putWall && <span className="text-rose-400">Put {formatUsd(putWall)}</span>}
            {callWall && <span className="text-emerald-400">Call {formatUsd(callWall)}</span>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Timeframes */}
            <div className="inline-flex items-center rounded-full border border-white/10 p-0.5 text-[10px] font-mono">
              {(["3M", "6M", "1Y"] as GravityTimeframe[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`px-2 py-0.5 rounded-full cursor-pointer transition-colors ${
                    timeframe === tf ? "bg-amber-500/25 text-amber-200" : "text-gray-400 hover:text-gray-200"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            {/* Oscillator toggles: single-select radio on mobile, multi-select on desktop */}
            {isMobile ? (
              <div
                role="radiogroup"
                aria-label="Gravity Mobile Oscillator"
                data-testid="gravity-mobile-oscillators"
                className="flex items-center gap-1 text-[10px] font-mono"
              >
                {(["none", "rsi", "macd", "obv"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mobileOsc === m}
                    onClick={() => setMobileOsc(m)}
                    className={`rounded-full px-2 py-0.5 uppercase cursor-pointer border ${
                      mobileOsc === m
                        ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                        : "border-white/10 text-gray-400"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-1 text-[10px] font-mono">
                {(["rsi", "macd", "obv"] as const).map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => toggleDesktopOsc(id)}
                    className={`rounded-full px-2.5 py-0.5 uppercase cursor-pointer border ${
                      desktopOscs.includes(id)
                        ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                        : "border-white/10 text-gray-400 hover:text-gray-200"
                    }`}
                  >
                    {id}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div
          ref={chartHostRef}
          data-testid="gravity-candles-chart-host"
          className="w-full rounded-xl overflow-hidden bg-[#050608]"
          style={{ minHeight: isMobile ? 310 : 450 }}
        />

        {rsiOption && (
          <div className="border-t border-white/[0.06] pt-2" data-testid="gravity-osc-rsi">
            <div className="text-[10px] font-mono text-gray-500 mb-0.5">RSI(14)</div>
            <EChartBox option={rsiOption} height={105} />
          </div>
        )}
        {macdOption && (
          <div className="border-t border-white/[0.06] pt-2" data-testid="gravity-osc-macd">
            <div className="text-[10px] font-mono text-gray-500 mb-0.5">MACD(12,26,9)</div>
            <EChartBox option={macdOption} height={105} />
          </div>
        )}
        {obvOption && (
          <div className="border-t border-white/[0.06] pt-2" data-testid="gravity-osc-obv">
            <div className="text-[10px] font-mono text-gray-500 mb-0.5">ON-BALANCE VOLUME</div>
            <EChartBox option={obvOption} height={105} />
          </div>
        )}
      </div>
    </div>
  );
}
