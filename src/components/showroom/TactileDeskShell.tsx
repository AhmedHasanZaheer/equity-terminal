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
import {
  BarChart3,
  FileSpreadsheet,
  GitBranch,
  Layers,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { bsmPrice } from "@/lib/bsm";
import { formatCompactNumber, formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { computeInteractiveSotp } from "@/lib/sotp";
import { computeMacdSeries, computeObvSeries, computeRsiSeries } from "@/lib/technicals";
import { EChartBox } from "../charts/EChartBox";
import { XRayChip, type ShowroomUiId } from "./shared/DeepAnalyticsDrawer";
import type { DrawerTabId } from "./shared/useTerminalData";
import type { useTerminalData } from "./shared/useTerminalData";

interface TactileDeskShellProps {
  td: ReturnType<typeof useTerminalData>;
  onSwitchUi: (ui: ShowroomUiId) => void;
}

type DeskTimeframe = "3M" | "6M" | "1Y";
type OscId = "rsi" | "macd" | "obv";

export function TactileDeskShell({ td }: TactileDeskShellProps) {
  const {
    registry,
    activeTicker,
    selectTicker,
    bundle,
    loading,
    isRefreshingLive,
    refreshLive,
    xrayMode,
    toggleXray,
    setDrawerTab,
    setPaletteOpen,
    controls,
    setControls,
    simulatedSpot,
    setSimulatedSpot,
    resetSimulation,
    liveSpot,
  } = td;

  const [timeframe, setTimeframe] = useState<DeskTimeframe>("6M");
  const [showButterfly, setShowButterfly] = useState(true);
  const [isMobile, setIsMobile] = useState(false);
  const [mobileOsc, setMobileOsc] = useState<OscId | "none">("none");
  const [desktopOscs, setDesktopOscs] = useState<OscId[]>(["rsi"]);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const activeOscs: OscId[] = useMemo(
    () => (isMobile ? (mobileOsc === "none" ? [] : [mobileOsc]) : desktopOscs),
    [isMobile, mobileOsc, desktopOscs],
  );

  const sotp = bundle?.sotp?.data;
  const opts = bundle?.options?.data;
  const quote = bundle?.market?.data?.quote;
  const bars = useMemo(() => bundle?.market?.data?.history ?? [], [bundle?.market?.data?.history]);
  const filings = useMemo(() => bundle?.fundamentals?.data?.filings ?? [], [bundle?.fundamentals?.data?.filings]);

  const scenario = useMemo(() => {
    if (!sotp || !controls) return null;
    return computeInteractiveSotp(sotp, { ...controls, capitalStructureMode: "diluted" }, simulatedSpot);
  }, [sotp, controls, simulatedSpot]);

  const visibleBars = useMemo(() => {
    if (!bars.length) return [];
    const n = timeframe === "3M" ? 64 : timeframe === "6M" ? 128 : 252;
    return bars.slice(-n);
  }, [bars, timeframe]);

  const visibleDateSet = useMemo(() => new Set(visibleBars.map((b) => b.time)), [visibleBars]);

  // TradingView lightweight-charts v5 full-bleed matte carbon canvas
  const chartBoxRef = useRef<HTMLDivElement | null>(null);
  const chartApiRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!chartBoxRef.current || !visibleBars.length) return;
    const h = isMobile ? 330 : 470;
    const chart = createChart(chartBoxRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: "#0B0D11" },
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
        vertLine: { color: "rgba(255,255,255,0.22)", labelBackgroundColor: "#161B22" },
        horzLine: { color: "rgba(255,255,255,0.22)", labelBackgroundColor: "#161B22" },
      },
      rightPriceScale: { borderColor: "rgba(255, 255, 255, 0.08)" },
      timeScale: { borderColor: "rgba(255, 255, 255, 0.08)", timeVisible: false },
      width: chartBoxRef.current.clientWidth,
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

    const floorPrice = scenario?.impliedFloorPerShare ?? sotp?.sotp_floor_mtm;
    if (floorPrice && floorPrice > 0) {
      candle.createPriceLine({
        price: floorPrice,
        color: "#F59E0B",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `SOTP $${floorPrice.toFixed(2)}`,
      });
    }
    if (opts?.summary.call_wall && opts.summary.call_wall > 0) {
      candle.createPriceLine({
        price: opts.summary.call_wall,
        color: "#10B981",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: `Call Wall $${opts.summary.call_wall.toFixed(0)}`,
      });
    }
    if (opts?.summary.put_wall && opts.summary.put_wall > 0) {
      candle.createPriceLine({
        price: opts.summary.put_wall,
        color: "#F43F5E",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        title: `Put Wall $${opts.summary.put_wall.toFixed(0)}`,
      });
    }

    if (filings.length) {
      const barDates = visibleBars.map((b) => b.time);
      const markers: SeriesMarker<Time>[] = [];
      const seen = new Set<string>();
      for (const f of filings) {
        if (!["10-K", "10-Q", "8-K"].includes(f.form)) continue;
        const snap = barDates.find((d) => d >= f.filing_date);
        if (!snap || seen.has(snap)) continue;
        seen.add(snap);
        markers.push({
          time: snap as Time,
          position: "aboveBar",
          color: "#F59E0B",
          shape: "arrowDown",
          text: f.form,
        });
      }
      markers.sort((a, b) => String(a.time).localeCompare(String(b.time)));
      if (markers.length) createSeriesMarkers(candle, markers);
    }

    chart.timeScale().fitContent();
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        chart.applyOptions({ width: Math.max(260, entry.contentRect.width) });
      }
    });
    ro.observe(chartBoxRef.current);

    return () => {
      ro.disconnect();
      chart.remove();
      chartApiRef.current = null;
    };
  }, [visibleBars, sotp?.sotp_floor_mtm, scenario?.impliedFloorPerShare, opts?.summary.call_wall, opts?.summary.put_wall, filings, isMobile]);

  // Oscillator Sub-panes
  const rsiOption = useMemo<EChartsCoreOption | null>(() => {
    if (!activeOscs.includes("rsi")) return null;
    const pts = computeRsiSeries(bars, 14).filter((p) => visibleDateSet.has(p.time));
    if (!pts.length) return null;
    return {
      backgroundColor: "transparent",
      grid: { left: 38, right: 12, top: 14, bottom: 18 },
      xAxis: { type: "category", data: pts.map((p) => p.time), axisLabel: { color: "#6B7280", fontSize: 9.5 }, axisLine: { lineStyle: { color: "rgba(255,255,255,0.08)" } } },
      yAxis: { type: "value", min: 0, max: 100, interval: 30, axisLabel: { color: "#6B7280", fontSize: 9.5 }, splitLine: { lineStyle: { color: "rgba(255,255,255,0.05)" } } },
      series: [{ type: "line", showSymbol: false, lineStyle: { color: "#F59E0B", width: 1.6 }, data: pts.map((p) => p.value) }],
    };
  }, [activeOscs, bars, visibleDateSet]);

  const macdOption = useMemo<EChartsCoreOption | null>(() => {
    if (!activeOscs.includes("macd")) return null;
    const pts = computeMacdSeries(bars, 12, 26, 9).filter((p) => visibleDateSet.has(p.time));
    if (!pts.length) return null;
    return {
      backgroundColor: "transparent",
      grid: { left: 40, right: 12, top: 14, bottom: 18 },
      xAxis: { type: "category", data: pts.map((p) => p.time), axisLabel: { color: "#6B7280", fontSize: 9.5 }, axisLine: { lineStyle: { color: "rgba(255,255,255,0.08)" } } },
      yAxis: { type: "value", axisLabel: { color: "#6B7280", fontSize: 9.5 }, splitLine: { lineStyle: { color: "rgba(255,255,255,0.05)" } } },
      series: [
        { type: "bar", data: pts.map((p) => ({ value: p.histogram, itemStyle: { color: p.histogram >= 0 ? "rgba(16,185,129,0.6)" : "rgba(244,63,94,0.6)" } })) },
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
      xAxis: { type: "category", data: pts.map((p) => p.time), axisLabel: { color: "#6B7280", fontSize: 9.5 }, axisLine: { lineStyle: { color: "rgba(255,255,255,0.08)" } } },
      yAxis: { type: "value", axisLabel: { color: "#6B7280", fontSize: 9.5, formatter: (v: number) => `${(v / 1e6).toFixed(0)}M` }, splitLine: { lineStyle: { color: "rgba(255,255,255,0.05)" } } },
      series: [{ type: "line", showSymbol: false, lineStyle: { color: "#10B981", width: 1.5 }, data: pts.map((p) => p.value) }],
    };
  }, [activeOscs, visibleBars]);

  // Butterfly Effect Causality Math
  const convertTranches = useMemo(
    () => (sotp?.debt_items ?? []).filter((d) => d.conversion_price && d.conversion_price > 0),
    [sotp],
  );
  const firstConvertStrike = convertTranches.length
    ? Math.min(...convertTranches.map((d) => d.conversion_price ?? 30))
    : 30;

  const extraDilutionShares = useMemo(() => {
    if (!scenario) return 0;
    return convertTranches.reduce((sum, d) => {
      const sotpConv = scenario.trancheStatuses[d.id] === "CONVERTED";
      const spotItm = simulatedSpot >= (d.conversion_price ?? Infinity);
      if (!sotpConv && spotItm) {
        const addSh =
          d.if_converted_shares && d.if_converted_shares > 0
            ? d.if_converted_shares
            : (d.adjusted_par_value_usd / 1000) * (d.conversion_rate ?? 0);
        return sum + addSh;
      }
      return sum;
    }, 0);
  }, [scenario, convertTranches, simulatedSpot]);

  const anyConvertConverted = useMemo(
    () =>
      convertTranches.some(
        (d) => scenario?.trancheStatuses[d.id] === "CONVERTED" || simulatedSpot >= (d.conversion_price ?? Infinity),
      ),
    [convertTranches, scenario, simulatedSpot],
  );

  const effectiveShares = (scenario?.sharesUsed ?? sotp?.shares_count ?? 1) + extraDilutionShares;

  const impliedMultiple = useMemo(() => {
    if (!sotp || !scenario || sotp.opco_metric_ttm_usd <= 0) return null;
    const opcoVal = scenario.rows.find((r) => r.category === "opco")?.valueUsd ?? 0;
    const nonOp = scenario.grossAssetsUsd - opcoVal - scenario.totalDebtUsd;
    return (simulatedSpot * effectiveShares - nonOp) / sotp.opco_metric_ttm_usd;
  }, [sotp, scenario, simulatedSpot, effectiveShares]);

  const atmOptionShift = useMemo(() => {
    const baseS = Math.max(0.5, liveSpot || simulatedSpot);
    const strike = Math.round(baseS);
    const T = Math.max(7, opts?.summary.front_dte ?? 30) / 365;
    const sigma = Math.max(0.15, (opts?.summary.front_atm_iv ?? 45) / 100);
    const r = bundle?.market?.data?.risk_free_rate.rate_decimal ?? 0.045;
    const q = bundle?.market?.data?.quote.dividend_yield ?? 0;
    const baseCall = bsmPrice(baseS, strike, T, r, sigma, "call", q);
    const simCall = bsmPrice(Math.max(0.5, simulatedSpot), strike, T, r, sigma, "call", q);
    const pct = baseCall > 0.01 ? ((simCall - baseCall) / baseCall) * 100 : 0;
    return { strike, simCall, pct };
  }, [liveSpot, simulatedSpot, opts, bundle]);

  const variableAssets = useMemo(
    () =>
      (sotp?.components ?? []).filter(
        (c) => (c.category === "equity_stake" || c.category === "crypto") && (c.live_price ?? 0) > 0,
      ),
    [sotp],
  );

  const chg = quote?.change ?? 0;
  const chgPct = quote?.change_pct ?? 0;

  return (
    <div
      data-testid="tactile-desk-shell"
      className={`showroom-root bg-[#0B0D11] text-gray-100 font-sans ${xrayMode ? "showroom-xray" : ""}`}
    >
      {/* Slim Native Top Bar */}
      <header className="border-b border-white/[0.08] bg-[#0B0D11]/90 backdrop-blur-md">
        <div className="px-3 sm:px-5 pt-11 pb-2 lg:py-2 flex flex-wrap items-center justify-between gap-2 lg:pr-72">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div className="inline-flex items-center gap-2 rounded-lg sr-glass px-2.5 py-1">
              <span className="text-xs font-mono font-bold text-amber-400">{activeTicker}</span>
              <span className="text-xs font-mono-num font-semibold text-white" data-testid="desk-spot-price">
                {formatUsd(quote?.price)}
              </span>
              <span className={`text-[11px] font-mono-num ${chg >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                {chg >= 0 ? "+" : ""}{chg.toFixed(2)} ({formatPct(chgPct, 2, true)})
              </span>
            </div>

            <div className="flex items-center gap-0.5 rounded-lg sr-glass p-0.5">
              {(registry?.tickers ?? []).map((entry) => (
                <button
                  key={entry.ticker}
                  type="button"
                  onClick={() => selectTicker(entry.ticker)}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                    entry.ticker === activeTicker ? "bg-white/10 text-white font-semibold" : "text-gray-400 hover:text-gray-200"
                  }`}
                >
                  {entry.ticker}
                </button>
              ))}
            </div>

            <nav aria-label="Desk Drawer Links" className="hidden md:flex items-center gap-1 text-xs">
              {(
                [
                  [null, "Overview"],
                  ["valuation", "Valuation"],
                  ["options", "Options"],
                  ["market", "Market"],
                  ["filings", "Filings"],
                ] as Array<[DrawerTabId | null, string]>
              ).map(([tabId, label]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setDrawerTab(tabId)}
                  className="px-2 py-1 rounded text-gray-400 hover:text-white hover:bg-white/[0.04] cursor-pointer transition-colors"
                >
                  {label}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex rounded-md sr-glass p-0.5 text-[11px] font-mono">
              {(["3M", "6M", "1Y"] as DeskTimeframe[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`px-2 py-0.5 rounded cursor-pointer ${
                    timeframe === tf ? "bg-amber-500/20 text-amber-300 font-semibold" : "text-gray-400 hover:text-gray-200"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={refreshLive}
              disabled={isRefreshingLive}
              className="inline-flex items-center gap-1 rounded-md sr-glass px-2.5 py-1 text-[11px] font-mono text-gray-200 hover:border-white/20 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 text-amber-400 ${isRefreshingLive ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main 68% / 32% Full-Bleed Split */}
      <main className="px-3 sm:px-5 pt-3 pb-24">
        {loading || !bundle ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 animate-pulse">
            <div className="lg:col-span-8 h-[480px] rounded-xl sr-glass" />
            <div className="lg:col-span-4 h-[480px] rounded-xl sr-glass" />
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
            {/* Left 68% (or 100%): Full-Bleed Candlestick Canvas */}
            <section className={`${showButterfly ? "lg:col-span-8" : "lg:col-span-12"} rounded-xl sr-glass p-3 space-y-2.5`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-gray-200">{bundle.manifest?.manifest.name ?? activeTicker}</span>
                  <span className="font-mono-num text-[11px] text-amber-300">
                    Floor {formatUsd(scenario?.impliedFloorPerShare ?? sotp?.sotp_floor_mtm)}
                  </span>
                  <span className="font-mono-num text-[11px] text-emerald-400">
                    Call {formatUsd(opts?.summary.call_wall, 0)}
                  </span>
                  <span className="font-mono-num text-[11px] text-rose-400">
                    Put {formatUsd(opts?.summary.put_wall, 0)}
                  </span>
                  <XRayChip
                    active={xrayMode}
                    tag="OHLCV + SOTP_MTM"
                    accession={bundle.fundamentals?._meta.filing_accession}
                    timestamp={bundle.market?._meta.fetched_at}
                  />
                </div>

                {/* Single-select mobile oscillator radios (< 640px), multi-select on desktop */}
                {isMobile ? (
                  <div role="radiogroup" aria-label="Desk Mobile Oscillator" data-testid="desk-mobile-osc" className="flex gap-1 text-[10px] font-mono">
                    {(["none", "rsi", "macd", "obv"] as const).map((o) => (
                      <button
                        key={o}
                        type="button"
                        role="radio"
                        aria-checked={mobileOsc === o}
                        onClick={() => setMobileOsc(o)}
                        className={`px-2 py-0.5 rounded border uppercase cursor-pointer ${
                          mobileOsc === o ? "border-amber-500/50 bg-amber-500/15 text-amber-300" : "border-white/10 text-gray-400"
                        }`}
                      >
                        {o}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex gap-1 text-[10px] font-mono">
                    {(["rsi", "macd", "obv"] as const).map((o) => {
                      const on = desktopOscs.includes(o);
                      return (
                        <button
                          key={o}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setDesktopOscs((p) => (p.includes(o) ? p.filter((x) => x !== o) : [...p, o]))}
                          className={`px-2 py-0.5 rounded border uppercase cursor-pointer ${
                            on ? "border-amber-500/50 bg-amber-500/15 text-amber-300" : "border-white/10 text-gray-400"
                          }`}
                        >
                          {o}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div ref={chartBoxRef} className="w-full rounded-lg overflow-hidden bg-[#0B0D11]" />

              {rsiOption && (
                <div className="border-t border-white/[0.06] pt-2">
                  <div className="text-[10px] font-mono text-gray-500 mb-1">RSI(14)</div>
                  <EChartBox option={rsiOption} height={105} />
                </div>
              )}
              {macdOption && (
                <div className="border-t border-white/[0.06] pt-2">
                  <div className="text-[10px] font-mono text-gray-500 mb-1">MACD(12,26,9)</div>
                  <EChartBox option={macdOption} height={110} />
                </div>
              )}
              {obvOption && (
                <div className="border-t border-white/[0.06] pt-2">
                  <div className="text-[10px] font-mono text-gray-500 mb-1">OBV</div>
                  <EChartBox option={obvOption} height={105} />
                </div>
              )}
            </section>

            {/* Right 32%: Butterfly Effect SVG Causality Graph + Sliders */}
            {showButterfly && sotp && controls && scenario && (
              <aside
                data-testid="desk-butterfly-panel"
                className="lg:col-span-4 rounded-xl sr-glass p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-wider text-amber-400">
                      Causality Graph
                    </div>
                    <h2 className="text-sm font-semibold text-white">Butterfly Effect Simulator</h2>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {convertTranches.length > 0 && (
                      <button
                        type="button"
                        data-testid="desk-test-convert"
                        onClick={() => setSimulatedSpot(Number((firstConvertStrike + 1.5).toFixed(2)))}
                        className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[10px] font-mono text-amber-300 cursor-pointer hover:bg-amber-500/25"
                      >
                        <Zap className="h-3 w-3" /> Test ${(firstConvertStrike + 1.5).toFixed(0)}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={resetSimulation}
                      title="Reset sliders"
                      className="rounded border border-white/10 bg-white/[0.04] p-1.5 text-gray-400 hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Live SVG Node-and-Bezier-Edge Graph */}
                <div className="rounded-lg bg-black/30 border border-white/[0.06] p-2">
                  <svg
                    viewBox="0 0 360 176"
                    className="w-full h-auto"
                    role="img"
                    aria-label="Butterfly Effect Causality SVG Graph"
                    data-testid="desk-butterfly-svg"
                  >
                    {/* Bezier Causality Edges: Inputs -> Structural -> Outputs */}
                    <path d="M 96 32 C 122 32, 118 50, 138 50" fill="none" stroke="rgba(245,158,11,0.55)" strokeWidth="1.6" />
                    <path d="M 96 88 C 122 88, 118 54, 138 54" fill="none" stroke="rgba(245,158,11,0.55)" strokeWidth="1.6" />
                    <path d="M 96 144 C 122 144, 118 122, 138 122" fill="none" stroke={anyConvertConverted ? "#10B981" : "rgba(156,163,175,0.45)"} strokeWidth="1.8" />
                    <path d="M 224 52 C 244 52, 240 44, 260 44" fill="none" stroke="rgba(245,158,11,0.65)" strokeWidth="1.6" />
                    <path d="M 224 122 C 244 122, 240 130, 260 130" fill="none" stroke={anyConvertConverted ? "#10B981" : "rgba(244,63,94,0.55)"} strokeWidth="1.6" />

                    {/* Column 1: Inputs */}
                    <rect x="6" y="14" width="90" height="36" rx="6" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.12)" />
                    <text x="14" y="29" fill="#9CA3AF" fontSize="8.5" fontFamily="monospace">SPOT INPUT</text>
                    <text x="14" y="42" fill="#F59E0B" fontSize="10.5" fontWeight="bold" fontFamily="monospace">{formatUsd(simulatedSpot)}</text>

                    <rect x="6" y="70" width="90" height="36" rx="6" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.12)" />
                    <text x="14" y="85" fill="#9CA3AF" fontSize="8.5" fontFamily="monospace">ASSETS / OPCO</text>
                    <text x="14" y="98" fill="#F3F4F6" fontSize="10.5" fontWeight="bold" fontFamily="monospace">{controls.opcoMultiple.toFixed(1)}x EBIT</text>

                    <rect x="6" y="126" width="90" height="36" rx="6" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.12)" />
                    <text x="14" y="141" fill="#9CA3AF" fontSize="8.5" fontFamily="monospace">GROSS MTM</text>
                    <text x="14" y="154" fill="#F3F4F6" fontSize="10.5" fontWeight="bold" fontFamily="monospace">{formatCompactUsd(scenario.grossAssetsUsd, 1)}</text>

                    {/* Column 2: Structural Nodes */}
                    <rect x="138" y="28" width="86" height="44" rx="6" fill="rgba(245,158,11,0.1)" stroke="rgba(245,158,11,0.45)" />
                    <text x="146" y="44" fill="#FCD34D" fontSize="8.5" fontFamily="monospace">SOTP FLOOR</text>
                    <text x="146" y="61" fill="#FFFFFF" fontSize="12" fontWeight="bold" fontFamily="monospace">{formatUsd(scenario.impliedFloorPerShare)}</text>

                    <rect
                      x="138"
                      y="98"
                      width="86"
                      height="48"
                      rx="6"
                      fill={anyConvertConverted ? "rgba(16,185,129,0.14)" : "rgba(255,255,255,0.04)"}
                      stroke={anyConvertConverted ? "#10B981" : "rgba(255,255,255,0.14)"}
                    />
                    <text x="146" y="114" fill="#9CA3AF" fontSize="8" fontFamily="monospace">CONVERTS</text>
                    <text x="146" y="130" fill={anyConvertConverted ? "#34D399" : "#F3F4F6"} fontSize="10" fontWeight="bold" fontFamily="monospace">
                      {anyConvertConverted ? "CONVERTED" : "OTM · DEBT"}
                    </text>
                    <text x="146" y="141" fill="#9CA3AF" fontSize="7.5" fontFamily="monospace">{formatCompactNumber(effectiveShares, 1)} sh</text>

                    {/* Column 3: Outputs */}
                    <rect x="260" y="22" width="94" height="44" rx="6" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.12)" />
                    <text x="268" y="38" fill="#9CA3AF" fontSize="8" fontFamily="monospace">IMPLIED OPCO</text>
                    <text x="268" y="55" fill="#FFFFFF" fontSize="11.5" fontWeight="bold" fontFamily="monospace">
                      {impliedMultiple !== null ? `${impliedMultiple.toFixed(1)}x` : "N/A"}
                    </text>

                    <rect x="260" y="106" width="94" height="46" rx="6" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.12)" />
                    <text x="268" y="122" fill="#9CA3AF" fontSize="8" fontFamily="monospace">${atmOptionShift.strike} CALL Δ</text>
                    <text x="268" y="138" fill={atmOptionShift.pct >= 0 ? "#34D399" : "#FB7185"} fontSize="10.5" fontWeight="bold" fontFamily="monospace">
                      {formatPct(atmOptionShift.pct, 0, true)}
                    </text>
                  </svg>
                </div>

                {/* Sliders */}
                <div className="space-y-2.5 text-xs font-mono-num">
                  <label className="block">
                    <div className="flex justify-between text-gray-400 mb-1">
                      <span>Simulated Spot</span>
                      <span className="text-amber-300 font-semibold">{formatUsd(simulatedSpot)}</span>
                    </div>
                    <input
                      type="range"
                      aria-label="Desk Simulated Spot"
                      min={Number(Math.max(1, liveSpot * 0.4).toFixed(2))}
                      max={Number(Math.max(liveSpot * 2.0, 45).toFixed(2))}
                      step={0.25}
                      value={simulatedSpot}
                      onChange={(e) => setSimulatedSpot(Number(e.target.value))}
                      className="w-full sr-slider cursor-pointer"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between text-gray-400 mb-1">
                      <span>OpCo Multiple</span>
                      <span className="text-white font-semibold">{controls.opcoMultiple.toFixed(1)}x</span>
                    </div>
                    <input
                      type="range"
                      aria-label="Desk OpCo Multiple"
                      min={sotp.opco_min_multiple}
                      max={sotp.opco_max_multiple}
                      step={0.5}
                      value={controls.opcoMultiple}
                      onChange={(e) => setControls({ ...controls, opcoMultiple: Number(e.target.value) })}
                      className="w-full sr-slider cursor-pointer"
                    />
                  </label>

                  {variableAssets.map((asset) => {
                    const basePx = asset.live_price ?? 1;
                    const val = controls.assetPriceOverrides[asset.id] ?? basePx;
                    return (
                      <label key={asset.id} className="block">
                        <div className="flex justify-between text-gray-400 mb-1">
                          <span>{asset.quote_symbol} Spot</span>
                          <span className="text-white">{formatUsd(val)}</span>
                        </div>
                        <input
                          type="range"
                          aria-label={`${asset.quote_symbol} Override`}
                          min={Number((basePx * 0.4).toFixed(2))}
                          max={Number((basePx * 1.8).toFixed(2))}
                          step={basePx > 500 ? 500 : 1}
                          value={val}
                          onChange={(e) =>
                            setControls({
                              ...controls,
                              assetPriceOverrides: { ...controls.assetPriceOverrides, [asset.id]: Number(e.target.value) },
                            })
                          }
                          className="w-full sr-slider cursor-pointer"
                        />
                      </label>
                    );
                  })}
                </div>

                {/* Per-tranche convert status pills */}
                {convertTranches.length > 0 && (
                  <div className="space-y-1 pt-1 border-t border-white/[0.08]">
                    {convertTranches.map((d) => {
                      const conv =
                        scenario.trancheStatuses[d.id] === "CONVERTED" ||
                        simulatedSpot >= (d.conversion_price ?? Infinity);
                      return (
                        <div
                          key={d.id}
                          data-testid={`desk-gate-${d.id}`}
                          className="flex items-center justify-between text-[11px] font-mono"
                        >
                          <span className="text-gray-400">
                            {d.maturity_date?.slice(0, 4)} @ {formatUsd(d.conversion_price)}
                          </span>
                          <span className={conv ? "text-emerald-400 font-semibold" : "text-gray-400"}>
                            {conv ? "CONVERTED · ITM" : "OTM · DEBT"}
                          </span>
                        </div>
                      );
                    })}
                    <XRayChip active={xrayMode} formula="Anti-dilutive SOTP + Spot ITM trigger" />
                  </div>
                )}
              </aside>
            )}
          </div>
        )}
      </main>

      {/* Centered macOS Floating Glass Bottom Dock */}
      <div
        className="fixed inset-x-0 z-30 flex justify-center pointer-events-none px-2"
        style={{ bottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <div
          data-testid="desk-floating-dock"
          className="pointer-events-auto sr-dock rounded-full px-1.5 py-1 sm:px-2 sm:py-1.5 shadow-2xl flex items-center gap-0.5 sm:gap-1 max-w-[calc(100vw-0.75rem)] overflow-x-auto no-scrollbar"
        >
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open Command Palette"
            className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2 py-1 sm:px-2.5 text-[10px] sm:text-[11px] font-mono text-gray-200 hover:bg-white/[0.12] cursor-pointer shrink-0"
          >
            <Search className="h-3 w-3 text-amber-400" />
            <span className="hidden sm:inline">⌘K</span>
          </button>

          {(
            [
              ["valuation", "Val", ShieldCheck],
              ["options", "Opt", BarChart3],
              ["market", "Mkt", Layers],
              ["filings", "Docs", FileSpreadsheet],
            ] as const
          ).map(([id, lbl, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setDrawerTab(id)}
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 sm:px-2.5 text-[10px] sm:text-[11px] font-mono text-gray-300 hover:bg-white/[0.08] cursor-pointer shrink-0"
            >
              <Icon className="h-3 w-3 text-amber-400" />
              <span>{lbl}</span>
            </button>
          ))}

          <button
            type="button"
            onClick={() => setShowButterfly((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-1 sm:px-2.5 text-[10px] sm:text-[11px] font-mono cursor-pointer shrink-0 ${
              showButterfly ? "bg-amber-500/20 text-amber-300" : "text-gray-400 hover:bg-white/[0.08]"
            }`}
          >
            <GitBranch className="h-3 w-3" />
            <span className="hidden sm:inline">Butterfly</span>
          </button>

          <button
            type="button"
            onClick={toggleXray}
            data-testid="desk-xray-btn"
            className={`inline-flex items-center gap-1 rounded-full px-2 py-1 sm:px-2.5 text-[10px] sm:text-[11px] font-mono cursor-pointer shrink-0 transition-colors ${
              xrayMode ? "sr-xray-chip font-semibold" : "text-gray-300 hover:bg-white/[0.08]"
            }`}
          >
            <ScanLine className="h-3 w-3" />
            <span>X-Ray</span>
          </button>
        </div>
      </div>
    </div>
  );
}
