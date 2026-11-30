"use client";

import React, { useEffect, useRef } from "react";
import type { ECharts, EChartsCoreOption } from "echarts";

interface EChartBoxProps {
  option: EChartsCoreOption;
  height?: number | string;
  className?: string;
}

export function EChartBox({ option, height = 320, className = "" }: EChartBoxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ECharts | null>(null);

  useEffect(() => {
    let active = true;
    let observer: ResizeObserver | null = null;

    async function mount() {
      const echarts = await import("echarts");
      if (!active || !containerRef.current) return;
      const chart = echarts.init(containerRef.current, undefined, { renderer: "canvas" });
      chartRef.current = chart;
      chart.setOption(option, true);

      observer = new ResizeObserver(() => {
        chartRef.current?.resize();
      });
      observer.observe(containerRef.current);
    }

    mount();

    return () => {
      active = false;
      observer?.disconnect();
      chartRef.current?.dispose();
      chartRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (chartRef.current) {
      chartRef.current.setOption(option, true);
    }
  }, [option]);

  return (
    <div
      ref={containerRef}
      style={{ height: typeof height === "number" ? `${height}px` : height, width: "100%" }}
      className={className}
    />
  );
}
