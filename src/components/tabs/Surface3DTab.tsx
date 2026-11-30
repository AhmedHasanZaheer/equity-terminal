"use client";

import React, { useState } from "react";
import type { TickerBundle } from "@/types/terminal";
import { formatUsd } from "@/lib/format";
import { ProvenancePill, type ProvenanceInspectTarget } from "../ProvenancePill";
import { Surface3DChart, type CameraPreset, type SurfaceMetric } from "../charts/Surface3DChart";

interface Surface3DTabProps {
  bundle: TickerBundle;
  onInspectProvenance: (target: ProvenanceInspectTarget) => void;
}

export function Surface3DTab({ bundle, onInspectProvenance }: Surface3DTabProps) {
  const options = bundle.options;
  const oData = options?.data;
  const cik = bundle.manifest?.manifest.cik;

  const [metric, setMetric] = useState<SurfaceMetric>("iv_matrix");
  const [camera, setCamera] = useState<CameraPreset>("iso");
  const [windowMode, setWindowMode] = useState<"full" | "core">("full");
  const [force2D, setForce2D] = useState(false);

  if (!oData) {
    return (
      <div className="rounded-xl border border-[#1F242D] bg-[#111317] p-8 text-center text-xs font-mono text-slate-400">
        3D Volatility & Gamma surface unavailable.
      </div>
    );
  }

  const minM = windowMode === "full" ? 0.7 : 0.85;
  const maxM = windowMode === "full" ? 1.35 : 1.15;

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              3D Volatility & Dealer Exposure Surface (Strike × DTE)
            </h2>
            <p className="text-xs text-slate-400">
              Interactive WebGL surface interpolated from live option chains (Spot {formatUsd(oData.surface_3d.spot)}) with automatic 2D contour fallback
            </p>
          </div>
          <ProvenancePill
            label="3D Quant Surface"
            meta={options?._meta}
            cik={cik}
            onInspect={onInspectProvenance}
          />
        </div>

        {/* Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-y border-[#1F242D] py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-mono uppercase text-slate-500 mr-1">Surface:</span>
            {(
              [
                { id: "iv_matrix", label: "Implied Vol (%)" },
                { id: "gex_matrix", label: "Net GEX ($M)" },
                { id: "vanna_matrix", label: "Net Vanna ($M)" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMetric(m.id)}
                className={`rounded-md px-2.5 py-1 font-mono cursor-pointer ${
                  metric === m.id
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                    : "bg-[#090A0C] text-slate-400 border border-[#1F242D] hover:text-slate-200"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!force2D && (
              <div className="flex items-center gap-1 rounded-lg border border-[#1F242D] bg-[#090A0C] p-0.5 font-mono">
                {(
                  [
                    { id: "iso", label: "Iso" },
                    { id: "skew", label: "Skew" },
                    { id: "term", label: "Term" },
                    { id: "top", label: "Top" },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCamera(c.id)}
                    className={`px-2 py-1 rounded text-[11px] cursor-pointer ${
                      camera === c.id ? "bg-slate-800 text-amber-300" : "text-slate-400"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setWindowMode((w) => (w === "full" ? "core" : "full"))}
              className="rounded-lg border border-slate-700 bg-[#090A0C] px-2.5 py-1 font-mono text-[11px] text-slate-300 hover:border-amber-500/40 cursor-pointer"
            >
              Moneyness: {windowMode === "full" ? "70%–135%" : "85%–115%"}
            </button>

            <button
              type="button"
              onClick={() => setForce2D((v) => !v)}
              className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] cursor-pointer ${
                force2D
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                  : "border-slate-700 bg-[#090A0C] text-slate-300 hover:border-amber-500/40"
              }`}
            >
              {force2D ? "Switch to 3D WebGL" : "2D Heatmap Mode"}
            </button>
          </div>
        </div>

        <Surface3DChart
          surface={oData.surface_3d}
          metric={metric}
          camera={camera}
          minMoneyness={minM}
          maxMoneyness={maxM}
          force2D={force2D}
          height={490}
        />
      </section>
    </div>
  );
}
