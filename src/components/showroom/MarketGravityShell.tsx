"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  CandlestickChart,
  FileSpreadsheet,
  Layers,
  Orbit,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { formatCompactNumber, formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { computeInteractiveSotp } from "@/lib/sotp";
import { computePositioningTension } from "@/lib/tension";
import { XRayChip } from "./shared/DeepAnalyticsDrawer";
import type { DrawerTabId, useTerminalData } from "./shared/useTerminalData";
import { MarketGravityThreeScene, type GravityPlaneLevel } from "./MarketGravityThreeScene";
import { GravityCandlesCanvas } from "./GravityCandlesCanvas";

interface MarketGravityShellProps {
  td: ReturnType<typeof useTerminalData>;
  onSwitchToV3: () => void;
}

function MiniSparkline({
  values,
  stroke,
  fill,
}: {
  values: number[];
  stroke: string;
  fill: string;
}) {
  if (values.length < 2) {
    return <div className="h-7 flex items-center text-[10px] font-mono text-gray-600">Insufficient history</div>;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1e-6, max - min);
  const w = 128;
  const h = 28;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - 3 - ((v - min) / span) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `0,${h} ${pts.join(" ")} ${w},${h}`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-7 overflow-visible">
      <polygon points={area} fill={fill} />
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts.join(" ")}
      />
    </svg>
  );
}

export function MarketGravityShell({ td, onSwitchToV3 }: MarketGravityShellProps) {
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
    simulatedSpot,
    setSimulatedSpot,
    resetSimulation,
    liveSpot,
  } = td;

  const [canvasMode, setCanvasMode] = useState<"3d" | "candles">("3d");
  const [selectedPlaneId, setSelectedPlaneId] = useState<string | null>(null);
  const [ivTensionOverride, setIvTensionOverride] = useState<number | null>(null);

  const sotp = bundle?.sotp?.data;
  const opts = bundle?.options?.data;
  const ms = bundle?.marketStructure?.data;
  const hist = bundle?.history?.data ?? [];

  const scenario = useMemo(() => {
    if (!sotp || !controls) return null;
    return computeInteractiveSotp(sotp, { ...controls, capitalStructureMode: "diluted" }, simulatedSpot);
  }, [sotp, controls, simulatedSpot]);

  const convertTranches = useMemo(
    () => (sotp?.debt_items ?? []).filter((d) => d.conversion_price && d.conversion_price > 0),
    [sotp],
  );
  const firstConvertStrike = convertTranches.length
    ? Math.min(...convertTranches.map((d) => d.conversion_price ?? 30))
    : 30;
  const testStrike = Math.max(firstConvertStrike, Math.ceil(firstConvertStrike));

  const anyConvertItm = useMemo(
    () =>
      convertTranches.some(
        (d) => scenario?.trancheStatuses[d.id] === "CONVERTED" || simulatedSpot >= (d.conversion_price ?? Infinity),
      ),
    [convertTranches, scenario, simulatedSpot],
  );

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

  const recentFtdMax = useMemo(() => {
    const recs = ms?.ftd.records ?? [];
    return recs.reduce((mx, r) => Math.max(mx, r.notional_usd || 0), 0);
  }, [ms]);

  const tension = useMemo(() => {
    const latestSv = ms?.short_volume.days?.[ms.short_volume.days.length - 1]?.short_pct;
    return computePositioningTension({
      shortPctFloat: ms?.short_interest?.short_pct_float,
      daysToCover: ms?.short_interest?.days_to_cover,
      latestShortVolPct: latestSv,
      netGexTotalUsd: opts?.summary.net_gex_total_usd,
      pcrOi: opts?.summary.put_call_oi_ratio,
      recentFtdMaxUsd: recentFtdMax || null,
    });
  }, [ms, opts, recentFtdMax]);

  const effectiveIvTension = ivTensionOverride ?? tension.score;

  const levels = useMemo<GravityPlaneLevel[]>(() => {
    const out: GravityPlaneLevel[] = [];
    const floor = scenario?.impliedFloorPerShare ?? sotp?.sotp_floor_mtm;
    if (floor && floor > 0) {
      out.push({
        id: "sotp-floor",
        kind: "sotp",
        label: "SOTP Floor",
        price: floor,
        subtitle: `Bedrock Net Equity / ${(scenario?.sharesUsed ? formatCompactNumber(scenario.sharesUsed) : "shares")} sh`,
      });
    }
    if (opts?.summary.put_wall && opts.summary.put_wall > 0) {
      out.push({
        id: "put-wall",
        kind: "put_wall",
        label: "Put Wall",
        price: opts.summary.put_wall,
        subtitle: "Peak Dealer Put Open Interest Magnet",
      });
    }
    if (opts?.summary.zero_gamma_flip && opts.summary.zero_gamma_flip > 0) {
      out.push({
        id: "zero-gamma",
        kind: "zero_gamma",
        label: "0-Gamma Flip",
        price: opts.summary.zero_gamma_flip,
        subtitle: "Transition from Long Gamma Pin to Short Gamma Expansion",
      });
    }
    convertTranches.forEach((tr) => {
      if (!tr.conversion_price) return;
      const isItm = simulatedSpot >= tr.conversion_price;
      out.push({
        id: `convert-${tr.id}`,
        kind: "convert",
        label: "Convert",
        price: tr.conversion_price,
        converted: isItm,
        subtitle: `${tr.label} · ${formatCompactNumber(tr.if_converted_shares ?? 0)} sh (${isItm ? "DILUTIVE" : "OTM ANTI-DILUTIVE"})`,
      });
    });
    if (opts?.summary.call_wall && opts.summary.call_wall > 0) {
      out.push({
        id: "call-wall",
        kind: "call_wall",
        label: "Call Wall",
        price: opts.summary.call_wall,
        subtitle: "Dealer Call Resistance Ceiling",
      });
    }
    return out;
  }, [scenario, sotp, opts, convertTranches, simulatedSpot]);

  const selectedLevel = useMemo(
    () => levels.find((l) => l.id === selectedPlaneId) ?? null,
    [levels, selectedPlaneId],
  );

  const spotSeries = useMemo(
    () => hist.slice(-24).map((h) => h.spot).filter((v): v is number => typeof v === "number" && v > 0),
    [hist],
  );
  const gexSeries = useMemo(
    () => hist.slice(-24).map((h) => h.net_gex).filter((v): v is number => typeof v === "number"),
    [hist],
  );

  const netGex = opts?.summary.net_gex_total_usd ?? 0;
  const gammaRegime = netGex >= 0 ? "Long Gamma Pin" : "Short Gamma Squeeze";
  const spotMin = Math.max(1, Math.floor((liveSpot || 20) * 0.45));
  const spotMax = Math.max(spotMin + 25, Math.ceil(Math.max(liveSpot || 25, firstConvertStrike, opts?.summary.call_wall ?? 35) * 1.55));

  return (
    <div
      data-testid="market-gravity-shell"
      className={`gravity-root bg-[#050608] text-gray-100 font-sans relative min-h-screen lg:h-screen lg:overflow-hidden flex flex-col ${
        xrayMode ? "gravity-xray" : ""
      }`}
    >
      {/* Top Identity, Ticker & 3D ⇄ Candles Mode Bar */}
      <header className="relative lg:absolute lg:top-3 lg:left-4 z-30 flex flex-wrap items-center gap-2 px-3 pt-2.5 pb-1.5 lg:p-0">
        <div className="gr-glass rounded-full px-3 py-1.5 flex items-center gap-2">
          <Orbit className="h-3.5 w-3.5 text-amber-400" />
          <span className="text-[11px] font-mono tracking-[0.14em] text-gray-100 uppercase">
            {activeTicker} <span className="text-gray-500">//</span> GRAVITY
          </span>
        </div>

        <div className="gr-glass rounded-full p-0.5 flex items-center gap-0.5">
          {(registry?.tickers ?? []).map((e) => (
            <button
              key={e.ticker}
              type="button"
              onClick={() => selectTicker(e.ticker)}
              className={`px-2 py-1 rounded-full text-[10px] font-mono cursor-pointer transition-colors ${
                e.ticker === activeTicker
                  ? "bg-amber-500/25 text-amber-200 border border-amber-400/50"
                  : "text-gray-400 hover:text-gray-200"
              }`}
            >
              {e.ticker}
            </button>
          ))}
        </div>

        <div className="gr-glass rounded-full px-3 py-1 flex items-center gap-2 text-[11px] font-mono">
          <span className="text-gray-400">LIVE</span>
          <span className="text-gray-100 font-semibold tabular-nums">{formatUsd(liveSpot)}</span>
          <button
            type="button"
            onClick={() => void refreshLive()}
            disabled={isRefreshingLive}
            title="Refresh live quote & SOTP"
            className="text-gray-400 hover:text-amber-300 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${isRefreshingLive ? "animate-spin text-amber-400" : ""}`} />
          </button>
        </div>

        {/* 1-Tap 3D Field | Candles Stage Toggle */}
        <div
          data-testid="gravity-canvas-toggle"
          role="group"
          aria-label="Center Stage Mode"
          className="gr-glass rounded-full p-0.5 inline-flex items-center gap-0.5"
        >
          <button
            type="button"
            data-testid="gravity-mode-3d"
            onClick={() => setCanvasMode("3d")}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-mono cursor-pointer transition-colors ${
              canvasMode === "3d"
                ? "bg-amber-500/25 text-amber-200 border border-amber-400/50"
                : "text-gray-400 hover:text-gray-200"
            }`}
          >
            <Orbit className="h-3 w-3" />
            <span>3D Field</span>
          </button>
          <button
            type="button"
            data-testid="gravity-mode-candles"
            onClick={() => setCanvasMode("candles")}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-mono cursor-pointer transition-colors ${
              canvasMode === "candles"
                ? "bg-amber-500/25 text-amber-200 border border-amber-400/50"
                : "text-gray-400 hover:text-gray-200"
            }`}
          >
            <CandlestickChart className="h-3 w-3" />
            <span>Candles</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onSwitchToV3}
          title="Switch to Classic v3.0 Terminal (?ui=v3)"
          className="gr-glass rounded-full px-2.5 py-1 text-[10px] font-mono text-gray-400 hover:text-gray-200 cursor-pointer"
        >
          v3.0
        </button>
      </header>

      {/* Main Spatial 3D / Candles Stage */}
      <div className="relative flex-1 min-h-[430px] lg:min-h-0">
        {loading && !bundle ? (
          <div className="w-full h-full flex items-center justify-center text-xs font-mono text-gray-500">
            Hydrating {activeTicker} Gravity Field...
          </div>
        ) : canvasMode === "3d" ? (
          <MarketGravityThreeScene
            ticker={activeTicker}
            levels={levels}
            simulatedSpot={simulatedSpot}
            liveSpot={liveSpot}
            ivTension={effectiveIvTension}
            selectedPlaneId={selectedPlaneId}
            onSelectPlane={setSelectedPlaneId}
          />
        ) : (
          <GravityCandlesCanvas
            ticker={activeTicker}
            bars={bundle?.market?.data?.history ?? []}
            filings={bundle?.fundamentals?.data?.filings ?? []}
            sotpFloor={scenario?.impliedFloorPerShare ?? sotp?.sotp_floor_mtm}
            putWall={opts?.summary.put_wall}
            zeroGammaFlip={opts?.summary.zero_gamma_flip}
            callWall={opts?.summary.call_wall}
            convertTranches={convertTranches}
            simulatedSpot={simulatedSpot}
            liveSpot={liveSpot}
          />
        )}

        {/* Selected Plane Interactive Readout (bottom-left on desktop in 3D mode) */}
        {canvasMode === "3d" && selectedLevel && (
          <div className="gr-glass rounded-xl px-3.5 py-2.5 max-w-xs absolute left-3 bottom-3 lg:left-4 lg:bottom-20 z-20 text-xs">
            <div className="flex items-center justify-between gap-4">
              <span className="text-[10px] font-mono uppercase tracking-wider text-amber-300">
                {selectedLevel.label}
              </span>
              <button
                type="button"
                onClick={() => setSelectedPlaneId(null)}
                className="text-[10px] font-mono text-gray-500 hover:text-gray-200 cursor-pointer"
              >
                ESC
              </button>
            </div>
            <div className="text-sm font-mono font-semibold text-gray-100 tabular-nums mt-0.5">
              {formatUsd(selectedLevel.price)}
            </div>
            <p className="text-[11px] text-gray-400 mt-0.5 leading-snug">{selectedLevel.subtitle}</p>
          </div>
        )}
      </div>

      {/* Floating Frosted Inspector Rail (top-right on desktop, stacked cleanly below stage on mobile) */}
      <aside className="relative lg:absolute lg:top-14 lg:right-4 z-20 px-3 pb-24 lg:p-0 lg:w-[316px]">
        <div className="gr-glass rounded-2xl p-3.5 space-y-3 shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.14em] text-amber-300">
              <Activity className="h-3.5 w-3.5" />
              <span>Gravity Telemetry</span>
            </div>
            <button
              type="button"
              onClick={() => {
                resetSimulation();
                setIvTensionOverride(null);
              }}
              className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2 py-0.5 text-[10px] font-mono text-gray-400 hover:text-white cursor-pointer"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              Reset
            </button>
          </div>

          <XRayChip
            active={xrayMode}
            tag="us-gaap:ConvertibleNotes · OCC Option Chain"
            accession={bundle?.manifest?.manifest.cik ?? "SEC EDGAR"}
            formula="WorldY = Norm(Spot, SOTP Floor..Call Wall) · Convert Beam flips ITM @ Strike"
          />

          {/* 2x2 Key Regime Readouts */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-2.5 py-2">
              <div className="text-[9px] font-mono uppercase tracking-wider text-gray-500">NET GEX</div>
              <div
                className={`text-sm font-mono font-semibold tabular-nums mt-0.5 ${
                  netGex >= 0 ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                {formatCompactUsd(netGex)}
              </div>
              <div className="text-[10px] text-gray-400 truncate">{gammaRegime}</div>
            </div>

            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-2.5 py-2">
              <div className="text-[9px] font-mono uppercase tracking-wider text-gray-500">TENSION / 100</div>
              <div className="text-sm font-mono font-semibold text-amber-300 tabular-nums mt-0.5">
                {effectiveIvTension} <span className="text-[10px] text-gray-500">/ 100</span>
              </div>
              <div className="text-[10px] text-gray-400 truncate">{tension.regime}</div>
            </div>

            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-2.5 py-2">
              <div className="text-[9px] font-mono uppercase tracking-wider text-gray-500">SOTP FLOOR</div>
              <div className="text-sm font-mono font-semibold text-gray-100 tabular-nums mt-0.5">
                {formatUsd(scenario?.impliedFloorPerShare)}
              </div>
              <div className="text-[10px] text-gray-400 tabular-nums">
                {formatPct(((simulatedSpot - (scenario?.impliedFloorPerShare ?? simulatedSpot)) / Math.max(1, scenario?.impliedFloorPerShare ?? 1)) * 100)} vs Spot
              </div>
            </div>

            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] px-2.5 py-2">
              <div className="text-[9px] font-mono uppercase tracking-wider text-gray-500">CONVERT GATE</div>
              <div
                data-testid="gravity-convert-status"
                className={`text-xs font-mono font-semibold mt-0.5 ${
                  anyConvertItm ? "text-emerald-400" : "text-amber-300"
                }`}
              >
                {convertTranches.length === 0
                  ? "No Convert Debt"
                  : anyConvertItm
                    ? "ITM · DILUTIVE"
                    : "OTM · LOCKED"}
              </div>
              <div className="text-[10px] text-gray-400 tabular-nums">
                {extraDilutionShares > 0
                  ? `+${formatCompactNumber(extraDilutionShares)} sh`
                  : `Gate ${formatUsd(firstConvertStrike)}`}
              </div>
            </div>
          </div>

          {/* Interactive Beam Controls */}
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="gravity-spot-slider" className="text-[10px] font-mono text-gray-400 uppercase">
                Spot Beam: <span className="text-amber-300 font-semibold">{formatUsd(simulatedSpot)}</span>
              </label>
              {convertTranches.length > 0 && (
                <button
                  type="button"
                  data-testid="gravity-test-convert-btn"
                  onClick={() => setSimulatedSpot(testStrike)}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-mono text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                >
                  <Zap className="h-2.5 w-2.5" />
                  Test ${testStrike}
                </button>
              )}
            </div>
            <input
              id="gravity-spot-slider"
              data-testid="gravity-spot-slider"
              type="range"
              min={spotMin}
              max={spotMax}
              step={0.25}
              value={simulatedSpot}
              onChange={(e) => setSimulatedSpot(Number(e.target.value))}
              className="gr-slider"
            />

            <div>
              <div className="flex items-center justify-between text-[10px] font-mono text-gray-400 mb-1">
                <span>IV / FIELD TENSION</span>
                <span className="text-amber-300 tabular-nums">{effectiveIvTension}</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                step={1}
                value={effectiveIvTension}
                onChange={(e) => setIvTensionOverride(Number(e.target.value))}
                className="gr-slider"
              />
            </div>
          </div>

          {/* Minimal Inline Sparklines (Spot & Net GEX history) */}
          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <div className="rounded-xl bg-white/[0.02] border border-white/[0.05] p-2">
              <div className="flex items-center justify-between text-[9px] font-mono text-gray-500 mb-1">
                <span>24D SPOT</span>
                <span className="text-amber-300 tabular-nums">
                  {spotSeries.length ? formatUsd(spotSeries[spotSeries.length - 1]) : "—"}
                </span>
              </div>
              <MiniSparkline values={spotSeries} stroke="#F59E0B" fill="rgba(245,158,11,0.12)" />
            </div>
            <div className="rounded-xl bg-white/[0.02] border border-white/[0.05] p-2">
              <div className="flex items-center justify-between text-[9px] font-mono text-gray-500 mb-1">
                <span>24D GEX</span>
                <span className="text-emerald-300 tabular-nums">
                  {gexSeries.length ? formatCompactUsd(gexSeries[gexSeries.length - 1]) : "—"}
                </span>
              </div>
              <MiniSparkline values={gexSeries} stroke="#10B981" fill="rgba(16,185,129,0.12)" />
            </div>
          </div>
        </div>
      </aside>

      {/* Balanced Centered Floating Bottom Dock */}
      <div
        className="fixed inset-x-0 z-40 flex justify-center px-3 pointer-events-none"
        style={{ bottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <nav
          aria-label="Gravity dock"
          data-testid="gravity-dock"
          className="pointer-events-auto gr-dock rounded-full px-3 py-1.5 flex items-center justify-center gap-1 sm:gap-1.5 max-w-[calc(100vw-24px)]"
        >
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Open Command Palette"
            className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 sm:px-2.5 sm:py-1.5 text-[10px] sm:text-[11px] font-mono text-gray-200 hover:bg-white/10 cursor-pointer shrink-0"
          >
            <Search className="h-3.5 w-3.5 text-amber-400" />
            <span className="hidden sm:inline">⌘K</span>
          </button>

          <span className="hidden sm:inline-block h-4 w-px bg-white/10 shrink-0" />

          {(
            [
              { id: "valuation", label: "Val", icon: Layers },
              { id: "options", label: "Opt", icon: BarChart3 },
              { id: "market", label: "Mkt", icon: ShieldCheck },
              { id: "filings", label: "Docs", icon: FileSpreadsheet },
            ] as Array<{ id: DrawerTabId; label: string; icon: React.ComponentType<{ className?: string }> }>
          ).map((item) => {
            const Icon = item.icon;
            const active = td.drawerTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setDrawerTab(active ? null : item.id)}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-1 sm:px-2.5 sm:py-1.5 text-[10px] sm:text-[11px] font-mono cursor-pointer shrink-0 transition-colors ${
                  active ? "bg-amber-500/20 text-amber-300 border border-amber-400/40" : "text-gray-300 hover:bg-white/10"
                }`}
              >
                <Icon className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}

          <span className="hidden sm:inline-block h-4 w-px bg-white/10 shrink-0" />

          <button
            type="button"
            onClick={toggleXray}
            data-testid="gravity-xray-btn"
            className={`inline-flex items-center gap-1 rounded-full px-2 py-1 sm:px-2.5 sm:py-1.5 text-[10px] sm:text-[11px] font-mono cursor-pointer shrink-0 transition-colors ${
              xrayMode ? "bg-amber-500/25 text-amber-300 border border-amber-400/50" : "text-gray-400 hover:bg-white/10"
            }`}
          >
            <ScanLine className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
            <span>X-Ray</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
