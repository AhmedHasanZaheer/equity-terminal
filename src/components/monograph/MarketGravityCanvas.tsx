"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { ECharts, EChartsCoreOption } from "echarts";
import type { TickerBundle } from "@/types/terminal";
import { formatPct, formatUsd } from "@/lib/format";
import { getMonographPalette, type MonographTheme } from "./theme";
import { XRayTag } from "./XRayTag";

interface MarketGravityCanvasProps {
  bundle: TickerBundle;
  simulatedSpot?: number | null;
  simulatedFloor?: number | null;
  theme: MonographTheme;
  xrayMode: boolean;
  height?: number;
}

interface GravityLevel {
  id: string;
  label: string;
  price: number;
  kind: "call" | "convert" | "spot" | "put" | "floor" | "flip";
  xray?: string;
}

function detectWebGLSupport(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

function makePlaneData(price: number): number[][] {
  const pts: number[][] = [];
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      pts.push([x, y, Number(price.toFixed(2))]);
    }
  }
  return pts;
}

export function MarketGravityCanvas({
  bundle,
  simulatedSpot,
  simulatedFloor,
  theme,
  xrayMode,
  height = 420,
}: MarketGravityCanvasProps) {
  const pal = useMemo(() => getMonographPalette(theme), [theme]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ECharts | null>(null);
  const [webglOk, setWebglOk] = useState<boolean | null>(null);
  const [glFailed, setGlFailed] = useState(false);

  const spot = simulatedSpot ?? bundle.market?.data?.quote.price ?? bundle.sotp?.data?.spot_price ?? 0;
  const floor = simulatedFloor ?? bundle.sotp?.data?.sotp_floor_mtm ?? null;
  const opts = bundle.options?.data?.summary;
  const debtItems = bundle.sotp?.data?.debt_items ?? [];

  const levels = useMemo<GravityLevel[]>(() => {
    const list: GravityLevel[] = [];
    if (opts?.call_wall && opts.call_wall > 0) {
      list.push({ id: "call_wall", label: "Call Wall Resistance", price: opts.call_wall, kind: "call", xray: "Max Call GEX" });
    }
    for (const d of debtItems) {
      if (d.conversion_price && d.conversion_price > 0) {
        list.push({
          id: `conv_${d.id}`,
          label: `${d.maturity_date?.slice(0, 4) ?? ""} Convert Gate`,
          price: d.conversion_price,
          kind: "convert",
          xray: d.cusip_or_ref ?? d.filing_accession ?? "Indenture",
        });
      }
    }
    if (spot > 0) {
      list.push({ id: "spot", label: `${bundle.ticker} Live Spot`, price: spot, kind: "spot", xray: "Spot Equilibrium" });
    }
    if (opts?.zero_gamma_flip && opts.zero_gamma_flip > 0) {
      list.push({ id: "flip", label: "Zero-Gamma Flip", price: opts.zero_gamma_flip, kind: "flip", xray: "Dealer Neutral" });
    }
    if (opts?.put_wall && opts.put_wall > 0) {
      list.push({ id: "put_wall", label: "Put Wall Support", price: opts.put_wall, kind: "put", xray: "Max Put GEX" });
    }
    if (floor && floor > 0) {
      list.push({ id: "floor", label: "SOTP Bedrock Floor", price: floor, kind: "floor", xray: "Pro-Forma MTM" });
    }
    return list.sort((a, b) => b.price - a.price);
  }, [opts, debtItems, spot, floor, bundle.ticker]);

  const [zMin, zMax] = useMemo(() => {
    const prices = levels.map((l) => l.price).filter((p) => p > 0);
    if (!prices.length) return [0, 50];
    const lo = Math.min(...prices);
    const hi = Math.max(...prices);
    const pad = Math.max(2, (hi - lo) * 0.22);
    return [Number(Math.max(0, lo - pad).toFixed(1)), Number((hi + pad).toFixed(1))];
  }, [levels]);

  useEffect(() => {
    setWebglOk(detectWebGLSupport());
  }, []);

  const option3D = useMemo<EChartsCoreOption>(() => {
    const series: Record<string, unknown>[] = [];
    const gridSteps = [-1, 0, 1];

    const addPlane = (name: string, price: number, color: string, opacity: number) => {
      series.push({
        name,
        type: "surface",
        wireframe: { show: true, lineStyle: { color, width: 1, opacity: Math.min(1, opacity + 0.25) } },
        itemStyle: { color, opacity },
        data: makePlaneData(price),
      });
    };

    if (opts?.call_wall && opts.call_wall > 0) addPlane("Call Wall", opts.call_wall, pal.pos, 0.22);
    if (floor && floor > 0) addPlane("SOTP Bedrock", floor, pal.accent, 0.34);
    if (opts?.put_wall && opts.put_wall > 0) addPlane("Put Wall", opts.put_wall, pal.neg, 0.2);

    for (const lv of levels.filter((l) => l.kind === "convert").slice(0, 2)) {
      addPlane(lv.label, lv.price, pal.muted, 0.14);
    }

    if (spot > 0) {
      const bedrock = floor && floor > 0 ? floor : zMin;
      series.push({
        name: "Gravity Stem",
        type: "line3D",
        lineStyle: { color: pal.accent, width: 3 },
        data: [
          [0, 0, bedrock],
          [0, 0, spot],
        ],
      });
      series.push({
        name: "Spot Price",
        type: "scatter3D",
        symbolSize: 18,
        itemStyle: { color: pal.ink, borderColor: pal.accent, borderWidth: 3 },
        label: {
          show: true,
          position: "top",
          formatter: () => `${bundle.ticker} $${spot.toFixed(2)}`,
          textStyle: { color: pal.ink, fontFamily: "JetBrains Mono", fontSize: 11, backgroundColor: pal.planeGlass, padding: [2, 6] },
        },
        data: [[0, 0, spot]],
      });
    }

    void gridSteps;
    return {
      backgroundColor: pal.surface,
      tooltip: {
        backgroundColor: pal.tooltipBg,
        borderColor: pal.tooltipBorder,
        textStyle: { color: pal.tooltipText, fontSize: 11 },
      },
      xAxis3D: {
        type: "value",
        min: -1,
        max: 1,
        name: "Skew",
        nameTextStyle: { color: pal.muted, fontSize: 10 },
        axisLine: { lineStyle: { color: pal.border } },
        axisLabel: { show: false },
        splitLine: { lineStyle: { color: pal.grid } },
      },
      yAxis3D: {
        type: "value",
        min: -1,
        max: 1,
        name: "Tenor",
        nameTextStyle: { color: pal.muted, fontSize: 10 },
        axisLine: { lineStyle: { color: pal.border } },
        axisLabel: { show: false },
        splitLine: { lineStyle: { color: pal.grid } },
      },
      zAxis3D: {
        type: "value",
        min: zMin,
        max: zMax,
        name: "Price ($)",
        nameTextStyle: { color: pal.ink, fontSize: 10 },
        axisLine: { lineStyle: { color: pal.border } },
        axisLabel: { color: pal.muted, fontSize: 10, formatter: (v: number) => `$${v}` },
        splitLine: { lineStyle: { color: pal.grid } },
      },
      grid3D: {
        boxWidth: 95,
        boxDepth: 95,
        boxHeight: 82,
        viewControl: {
          alpha: 20,
          beta: 34,
          distance: 195,
          minDistance: 120,
          maxDistance: 300,
        },
        light: {
          main: { intensity: 1.1, shadow: false },
          ambient: { intensity: 0.6 },
        },
      },
      series,
    };
  }, [opts, floor, levels, spot, zMin, zMax, pal, bundle.ticker]);

  useEffect(() => {
    if (webglOk !== true || glFailed || !containerRef.current) return;
    let disposed = false;
    let observer: ResizeObserver | null = null;

    (async () => {
      try {
        const echarts = await import("echarts");
        await import("echarts-gl");
        if (disposed || !containerRef.current) return;

        const existing = echarts.getInstanceByDom(containerRef.current);
        const inst = existing ?? echarts.init(containerRef.current);
        chartRef.current = inst;
        inst.setOption(option3D, true);

        observer = new ResizeObserver(() => {
          chartRef.current?.resize();
        });
        observer.observe(containerRef.current);
      } catch {
        if (!disposed) setGlFailed(true);
      }
    })();

    return () => {
      disposed = true;
      observer?.disconnect();
      if (chartRef.current) {
        chartRef.current.dispose();
        chartRef.current = null;
      }
    };
  }, [webglOk, glFailed, option3D]);

  const span = Math.max(1, zMax - zMin);

  return (
    <div data-testid="market-gravity-canvas" className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      {/* Left: 3D WebGL Market Gravity Field (or automatic 2D structural fallback) */}
      <div className="lg:col-span-7 rounded border m-surface p-3 flex flex-col justify-between space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-editorial text-xl text-[var(--m-ink)]">
              3D Structural Gravity Field
            </h3>
            <p className="text-[11px] font-mono text-[var(--m-muted)]">
              Spot suspended between Call Wall, Convertible Gates, Put Wall & SOTP Floor Bedrock
            </p>
          </div>
          <XRayTag active={xrayMode} tag="WebGL grid3D" formula="Vertical Z = Price($)" />
        </div>

        {webglOk === false || glFailed ? (
          <div className="rounded border m-surface-alt p-4 space-y-2" style={{ minHeight: height - 56 }}>
            <div className="text-xs font-mono text-[var(--m-muted)]">
              2D Structural Plane Projection (WebGL fallback)
            </div>
            {levels.map((lv) => (
              <div key={lv.id} className="flex items-center justify-between border-b m-hairline py-2 text-xs font-mono-num">
                <span>{lv.label}</span>
                <span className="font-semibold">{formatUsd(lv.price)}</span>
              </div>
            ))}
          </div>
        ) : (
          <div
            ref={containerRef}
            className="w-full rounded border m-hairline overflow-hidden"
            style={{ height: height - 48 }}
          />
        )}
      </div>

      {/* Right: Synchronized Swiss 2D Structural Price Ladder */}
      <div
        data-testid="swiss-gravity-ladder"
        className="lg:col-span-5 rounded border m-surface p-3 flex flex-col justify-between space-y-3"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-editorial text-xl text-[var(--m-ink)]">Structural Price Ladder</h3>
            <p className="text-[11px] font-mono text-[var(--m-muted)]">
              Altitude & % distance from Spot ({formatUsd(spot)})
            </p>
          </div>
        </div>

        <div className="flex-1 flex flex-col justify-between divide-y m-hairline border-y m-hairline">
          {levels.map((lv) => {
            const distPct = spot > 0 ? ((lv.price - spot) / spot) * 100 : 0;
            const barPct = Math.min(100, Math.max(6, ((lv.price - zMin) / span) * 100));
            const colorCls =
              lv.kind === "spot"
                ? "text-[var(--m-accent)] font-bold"
                : lv.kind === "call"
                  ? "text-[var(--m-pos)]"
                  : lv.kind === "put"
                    ? "text-[var(--m-neg)]"
                    : lv.kind === "floor"
                      ? "text-[var(--m-accent)]"
                      : "text-[var(--m-ink)]";

            return (
              <div key={lv.id} className={`py-2.5 space-y-1 ${lv.kind === "spot" ? "bg-[var(--m-accent-soft)] px-2 -mx-2 rounded" : ""}`}>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className={`font-medium truncate ${colorCls}`}>{lv.label}</span>
                  <div className="flex items-center gap-2 font-mono-num shrink-0">
                    <span className={`font-semibold ${colorCls}`}>{formatUsd(lv.price)}</span>
                    <span className="text-[11px] text-[var(--m-muted)] w-14 text-right">
                      {lv.kind === "spot" ? "ACTIVE" : formatPct(distPct, 1, true)}
                    </span>
                  </div>
                </div>
                <div className="h-1 w-full rounded-full bg-[var(--m-surface-2)] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${barPct}%`,
                      backgroundColor:
                        lv.kind === "call"
                          ? pal.pos
                          : lv.kind === "put"
                            ? pal.neg
                            : lv.kind === "floor" || lv.kind === "spot"
                              ? pal.accent
                              : pal.neutral,
                    }}
                  />
                </div>
                {xrayMode && lv.xray && (
                  <XRayTag active={xrayMode} cusip={lv.kind === "convert" ? lv.xray : undefined} formula={lv.kind !== "convert" ? lv.xray : undefined} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
