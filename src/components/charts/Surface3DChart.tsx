"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { ECharts, EChartsCoreOption } from "echarts";
import type { Surface3DData } from "@/types/terminal";

export type SurfaceMetric = "iv_matrix" | "gex_matrix" | "vanna_matrix";
export type CameraPreset = "iso" | "skew" | "term" | "top";

interface Surface3DChartProps {
  surface: Surface3DData;
  metric: SurfaceMetric;
  camera: CameraPreset;
  minMoneyness: number;
  maxMoneyness: number;
  force2D?: boolean;
  height?: number;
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

const CAMERA_ANGLES: Record<CameraPreset, { alpha: number; beta: number; distance: number }> = {
  iso: { alpha: 26, beta: 38, distance: 205 },
  skew: { alpha: 8, beta: 2, distance: 215 },
  term: { alpha: 8, beta: 88, distance: 215 },
  top: { alpha: 85, beta: 0, distance: 210 },
};

export function Surface3DChart({
  surface,
  metric,
  camera,
  minMoneyness,
  maxMoneyness,
  force2D = false,
  height = 500,
}: Surface3DChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ECharts | null>(null);
  const [webglOk, setWebglOk] = useState<boolean | null>(null);
  const [glFailed, setGlFailed] = useState(false);

  useEffect(() => {
    setWebglOk(detectWebGLSupport());
  }, []);

  const filtered = useMemo(() => {
    const indices: number[] = [];
    surface.moneyness_grid.forEach((m, idx) => {
      if (m >= minMoneyness - 1e-4 && m <= maxMoneyness + 1e-4) indices.push(idx);
    });
    const mLabels = indices.map((i) => `${(surface.moneyness_grid[i] * 100).toFixed(0)}%`);
    const sLabels = indices.map((i) => `$${surface.strike_grid[i].toFixed(1)}`);
    const dLabels = surface.dte_grid.map((d, idx) => `${d}d (${surface.expirations[idx] ?? ""})`);
    const rawMat = surface[metric] ?? surface.iv_matrix;

    const pts: Array<[number, number, number]> = [];
    let minVal = Infinity;
    let maxVal = -Infinity;

    for (let y = 0; y < surface.dte_grid.length; y++) {
      const row = rawMat[y] ?? [];
      for (let xi = 0; xi < indices.length; xi++) {
        const origX = indices[xi];
        const v = Number(row[origX] ?? 0);
        pts.push([xi, y, v]);
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }
    }

    if (!Number.isFinite(minVal) || minVal === maxVal) {
      minVal = 0;
      maxVal = 1;
    }

    return { mLabels, sLabels, dLabels, pts, minVal, maxVal };
  }, [surface, metric, minMoneyness, maxMoneyness]);

  const use2D = force2D || webglOk === false || glFailed;

  const option = useMemo<EChartsCoreOption>(() => {
    const unitLabel = metric === "iv_matrix" ? "IV (%)" : metric === "gex_matrix" ? "Net GEX ($M)" : "Net Vanna ($M)";
    const palette =
      metric === "iv_matrix"
        ? ["#0F172A", "#0E7490", "#F59E0B", "#F59E0B", "#EF4444"]
        : ["#EF4444", "#F87171", "#1E293B", "#34D399", "#10B981"];

    if (use2D) {
      return {
        backgroundColor: "#090A0C",
        tooltip: {
          position: "top",
          backgroundColor: "#111317",
          borderColor: "#334155",
          textStyle: { color: "#F1F5F9", fontSize: 12 },
          formatter: (params: { value: [number, number, number] }) => {
            const [xi, yi, val] = params.value;
            return `Strike: ${filtered.sLabels[xi]} (${filtered.mLabels[xi]})<br/>Expiry: ${filtered.dLabels[yi]}<br/>${unitLabel}: <b>${val.toFixed(2)}</b>`;
          },
        },
        grid: { left: 95, right: 24, top: 24, bottom: 56 },
        xAxis: {
          type: "category",
          data: filtered.sLabels,
          axisLabel: { color: "#94A3B8", fontSize: 11 },
          axisLine: { lineStyle: { color: "#334155" } },
        },
        yAxis: {
          type: "category",
          data: filtered.dLabels,
          axisLabel: { color: "#94A3B8", fontSize: 11 },
          axisLine: { lineStyle: { color: "#334155" } },
        },
        visualMap: {
          min: filtered.minVal,
          max: filtered.maxVal,
          calculable: true,
          orient: "horizontal",
          left: "center",
          bottom: 8,
          textStyle: { color: "#94A3B8", fontSize: 11 },
          inRange: { color: palette },
        },
        series: [
          {
            name: unitLabel,
            type: "heatmap",
            data: filtered.pts,
            emphasis: { itemStyle: { borderColor: "#F8FAFC", borderWidth: 1 } },
          },
        ],
      };
    }

    const cam = CAMERA_ANGLES[camera];
    return {
      backgroundColor: "#090A0C",
      tooltip: {
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
        formatter: (params: { value: [number, number, number] }) => {
          const [xi, yi, val] = params.value;
          return `Strike: ${filtered.sLabels[xi]} (${filtered.mLabels[xi]})<br/>Expiry: ${filtered.dLabels[yi]}<br/>${unitLabel}: <b>${val.toFixed(2)}</b>`;
        },
      },
      visualMap: {
        show: true,
        min: filtered.minVal,
        max: filtered.maxVal,
        dimension: 2,
        textStyle: { color: "#94A3B8", fontSize: 11 },
        left: 12,
        bottom: 16,
        inRange: { color: palette },
      },
      xAxis3D: {
        type: "category",
        name: "Strike",
        data: filtered.sLabels,
        nameTextStyle: { color: "#94A3B8", fontSize: 11 },
        axisLabel: { color: "#94A3B8", fontSize: 10 },
      },
      yAxis3D: {
        type: "category",
        name: "DTE",
        data: surface.dte_grid.map((d) => `${d}d`),
        nameTextStyle: { color: "#94A3B8", fontSize: 11 },
        axisLabel: { color: "#94A3B8", fontSize: 10 },
      },
      zAxis3D: {
        type: "value",
        name: unitLabel,
        nameTextStyle: { color: "#94A3B8", fontSize: 11 },
        axisLabel: { color: "#94A3B8", fontSize: 10 },
      },
      grid3D: {
        boxWidth: 130,
        boxDepth: 90,
        boxHeight: 65,
        axisLine: { lineStyle: { color: "#334155" } },
        axisPointer: { lineStyle: { color: "#F59E0B" } },
        splitLine: { lineStyle: { color: "#1E293B" } },
        viewControl: {
          projection: "perspective",
          alpha: cam.alpha,
          beta: cam.beta,
          distance: cam.distance,
        },
      },
      series: [
        {
          type: "surface",
          wireframe: { show: true, lineStyle: { color: "rgba(255,255,255,0.14)", width: 0.7 } },
          shading: "color",
          data: filtered.pts,
        },
      ],
    };
  }, [filtered, metric, camera, use2D, surface.dte_grid]);

  useEffect(() => {
    if (webglOk === null) return;
    let active = true;
    let observer: ResizeObserver | null = null;

    async function render() {
      try {
        const echarts = await import("echarts");
        if (!use2D) {
          await import("echarts-gl");
        }
        if (!active || !containerRef.current) return;
        chartRef.current?.dispose();
        const chart = echarts.init(containerRef.current, undefined, { renderer: "canvas" });
        chartRef.current = chart;
        chart.setOption(option, true);
        observer = new ResizeObserver(() => {
          chartRef.current?.resize();
        });
        observer.observe(containerRef.current);
      } catch {
        if (active && !use2D) {
          setGlFailed(true);
        }
      }
    }

    render();
    return () => {
      active = false;
      observer?.disconnect();
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, [option, use2D, webglOk]);

  return (
    <div className="relative w-full">
      <div
        ref={containerRef}
        style={{ height }}
        className="w-full rounded-lg border border-[#1F242D] bg-[#090A0C] overflow-hidden"
      />
      {use2D && (
        <div className="mt-1.5 text-[11px] font-mono text-slate-400">
          Rendering 2D contour heatmap mode ({webglOk === false ? "WebGL context unavailable — auto-fallback" : "manual 2D mode"}).
        </div>
      )}
    </div>
  );
}
