"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  BarChart3,
  BookOpen,
  FileSpreadsheet,
  Layers,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Zap,
} from "lucide-react";
import { formatCompactNumber, formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { computeInteractiveSotp } from "@/lib/sotp";
import { computePositioningTension } from "@/lib/tension";
import { XRayChip, type ShowroomUiId } from "./shared/DeepAnalyticsDrawer";
import type { DrawerTabId, useTerminalData } from "./shared/useTerminalData";

interface ExecutiveDossierShellProps {
  td: ReturnType<typeof useTerminalData>;
  onSwitchUi: (ui: ShowroomUiId) => void;
}

type ScrubTargetId = "spot" | "opco" | string;

interface InlineScrubPillProps {
  id: ScrubTargetId;
  testId: string;
  label: string;
  displayValue: string;
  value: number;
  min: number;
  max: number;
  step: number;
  isOpen: boolean;
  onSelect: () => void;
  onChange: (next: number) => void;
}

function InlineScrubPill({
  testId,
  label,
  displayValue,
  value,
  min,
  max,
  step,
  isOpen,
  onSelect,
  onChange,
}: InlineScrubPillProps) {
  const dragRef = useRef<{ startX: number; startVal: number; moved: boolean } | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startVal: value, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    if (Math.abs(dx) > 4) dragRef.current.moved = true;
    const span = max - min;
    const delta = (dx / 180) * span;
    const raw = Math.max(min, Math.min(max, dragRef.current.startVal + delta));
    const snapped = Math.round(raw / step) * step;
    onChange(Number(snapped.toFixed(4)));
  };

  const onPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current) return;
    const wasTap = !dragRef.current.moved;
    dragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    if (wasTap) onSelect();
  };

  return (
    <button
      type="button"
      data-testid={testId}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      title={`Drag horizontally or click to adjust ${label}`}
      className={`sr-pill-scrub font-mono text-[0.82em] align-baseline ${
        isOpen ? "ring-1 ring-amber-400/70 bg-amber-500/25" : ""
      }`}
    >
      <span className="text-[0.76em] uppercase tracking-wider text-amber-300/75 mr-1">{label}</span>
      <span className="font-semibold text-amber-200 tabular-nums">{displayValue}</span>
    </button>
  );
}

export function ExecutiveDossierShell({ td }: ExecutiveDossierShellProps) {
  const {
    registry,
    activeTicker,
    selectTicker,
    bundle,
    loading,
    isRefreshingLive,
    refreshLive,
    lens,
    setLens,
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

  const [openScrub, setOpenScrub] = useState<ScrubTargetId | null>("spot");

  const manifest = bundle?.manifest?.manifest;
  const sotp = bundle?.sotp?.data;
  const opts = bundle?.options?.data;
  const ms = bundle?.marketStructure?.data;
  const quote = bundle?.market?.data?.quote;
  const filings = bundle?.fundamentals?.data?.filings ?? [];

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

  const anyConvertItm = useMemo(
    () =>
      convertTranches.some(
        (d) => scenario?.trancheStatuses[d.id] === "CONVERTED" || simulatedSpot >= (d.conversion_price ?? Infinity),
      ),
    [convertTranches, scenario, simulatedSpot],
  );

  const effectiveShares = (scenario?.sharesUsed ?? sotp?.shares_count ?? 1) + extraDilutionShares;

  const recentFtdMax = useMemo(
    () => (ms?.ftd.records ?? []).reduce((mx, r) => Math.max(mx, r.notional_usd || 0), 0),
    [ms],
  );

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

  const variableAsset = useMemo(
    () =>
      (sotp?.components ?? []).find(
        (c) => (c.category === "equity_stake" || c.category === "crypto") && (c.live_price ?? 0) > 0,
      ) ?? null,
    [sotp],
  );

  const floorPerShare = scenario?.impliedFloorPerShare ?? sotp?.sotp_floor_mtm ?? 0;
  const floorGapPct = floorPerShare > 0 ? ((simulatedSpot - floorPerShare) / floorPerShare) * 100 : 0;

  const spotMin = Math.max(1, Math.floor((liveSpot || 20) * 0.45));
  const spotMax = Math.max(
    spotMin + 25,
    Math.ceil(Math.max(liveSpot || 25, firstConvertStrike, opts?.summary.call_wall ?? 35) * 1.55),
  );

  const assetVal = variableAsset
    ? controls?.assetPriceOverrides[variableAsset.id] ?? variableAsset.live_price ?? 100
    : 0;

  // Architectural SVG geometry values
  const svgGeom = useMemo(() => {
    const rows = scenario?.rows ?? [];
    const cash = rows.filter((r) => r.category === "cash").reduce((s, r) => s + r.valueUsd, 0);
    const mktSec = rows.filter((r) => r.category === "marketable_securities").reduce((s, r) => s + r.valueUsd, 0);
    const stakes = rows
      .filter((r) => r.category === "equity_stake" || r.category === "crypto")
      .reduce((s, r) => s + r.valueUsd, 0);
    const opco = rows.filter((r) => r.category === "opco").reduce((s, r) => s + r.valueUsd, 0);
    const gross = Math.max(1, cash + mktSec + stakes + opco);
    const debt = Math.max(0, scenario?.totalDebtUsd ?? 0);
    const maxScale = Math.max(gross, debt * 1.15);

    const barH = 260;
    const hCash = (cash / maxScale) * barH;
    const hSec = (mktSec / maxScale) * barH;
    const hStakes = (stakes / maxScale) * barH;
    const hOpco = (opco / maxScale) * barH;
    const hDebt = (debt / maxScale) * barH;

    // Gamma boundary arc mapping
    const putW = opts?.summary.put_wall ?? floorPerShare * 0.85;
    const callW = opts?.summary.call_wall ?? Math.max(firstConvertStrike * 1.15, simulatedSpot * 1.25);
    const zg = opts?.summary.zero_gamma_flip ?? null;
    const lo = Math.max(0.5, Math.min(putW, floorPerShare || putW, simulatedSpot) * 0.85);
    const hi = Math.max(lo + 5, Math.max(callW, firstConvertStrike, simulatedSpot) * 1.12);

    const ptOnArc = (price: number) => {
      const t = Math.max(0, Math.min(1, (price - lo) / (hi - lo)));
      // Quadratic Bezier curve from (260, 310) -> control (390, 175) -> (260, 40)
      const p0 = { x: 255, y: 310 };
      const p1 = { x: 378, y: 175 };
      const p2 = { x: 255, y: 40 };
      const omt = 1 - t;
      return {
        x: omt * omt * p0.x + 2 * omt * t * p1.x + t * t * p2.x,
        y: omt * omt * p0.y + 2 * omt * t * p1.y + t * t * p2.y,
        t,
      };
    };

    return {
      cash,
      mktSec,
      stakes,
      opco,
      gross,
      debt,
      barH,
      hCash,
      hSec,
      hStakes,
      hOpco,
      hDebt,
      putW,
      callW,
      zg,
      ptOnArc,
    };
  }, [scenario, opts, floorPerShare, firstConvertStrike, simulatedSpot]);

  const spotPt = svgGeom.ptOnArc(simulatedSpot);
  const floorPt = floorPerShare > 0 ? svgGeom.ptOnArc(floorPerShare) : null;
  const putPt = svgGeom.ptOnArc(svgGeom.putW);
  const callPt = svgGeom.ptOnArc(svgGeom.callW);
  const convPt = convertTranches.length ? svgGeom.ptOnArc(firstConvertStrike) : null;

  const isSpotModified = Math.abs(simulatedSpot - (liveSpot || simulatedSpot)) > 0.05;

  return (
    <div
      data-testid="executive-dossier-shell"
      className={`showroom-root bg-[#141413] text-[#F5F1E8] font-sans min-h-screen flex flex-col justify-between ${
        xrayMode ? "showroom-xray" : ""
      }`}
    >
      {/* Quiet Editorial Header */}
      <header className="px-4 sm:px-10 pt-11 sm:pt-12 lg:pt-5 pb-3 flex flex-wrap items-center justify-between gap-3 lg:pr-72">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-mono tracking-[0.22em] text-[#B8B0A0] uppercase">
            <BookOpen className="h-3.5 w-3.5 text-amber-400/90" />
            <span>{activeTicker} DOSSIER</span>
          </div>

          <div className="flex items-center gap-1 rounded-full bg-white/[0.04] px-1.5 py-0.5">
            {(registry?.tickers ?? []).map((e) => (
              <button
                key={e.ticker}
                type="button"
                onClick={() => selectTicker(e.ticker)}
                className={`px-2 py-0.5 rounded-full text-[10px] font-mono cursor-pointer transition-colors ${
                  e.ticker === activeTicker
                    ? "bg-[#F5F1E8] text-[#141413] font-semibold"
                    : "text-[#B8B0A0] hover:text-[#F5F1E8]"
                }`}
              >
                {e.ticker}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-mono text-[#B8B0A0]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span className="tabular-nums text-[#F5F1E8]">{formatUsd(liveSpot)}</span>
            {quote?.change_pct != null && (
              <span className={quote.change_pct >= 0 ? "text-emerald-400" : "text-rose-400"}>
                ({formatPct(quote.change_pct, 2, true)})
              </span>
            )}
          </span>
          <button
            type="button"
            onClick={() => void refreshLive()}
            disabled={isRefreshingLive}
            className="inline-flex items-center gap-1 text-[#B8B0A0] hover:text-[#F5F1E8] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${isRefreshingLive ? "animate-spin text-amber-400" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </header>

      {/* Open Asymmetric 55% / 45% Split Canvas */}
      <main className="flex-1 px-5 sm:px-10 pt-2 pb-28 max-w-[1440px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Left 55% (7 cols): Living Narrative */}
        <section className="lg:col-span-7 space-y-6">
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono uppercase tracking-[0.22em] text-[#B8B0A0]">
            <span>{lens === "thesis" ? "Executive Thesis" : "Quantitative Mechanics"}</span>
            <span>·</span>
              <span className="text-[#B8B0A0]">{manifest?.exchange ?? "NYSE"}</span>
              <span>·</span>
              <span className="text-amber-300/90">
                {manifest?.sector ?? "Public Equity"}
              </span>
          </div>

          <h1 className="font-editorial text-4xl sm:text-5xl xl:text-[54px] leading-[1.06] tracking-[-0.01em] text-[#F5F1E8]">
            {manifest?.name ?? activeTicker}{" "}
            <span className="text-[#B8B0A0] italic">
              trades {floorGapPct <= 0 ? "below" : "at"}{" "}
              {formatPct(Math.abs(floorGapPct), 1)} {floorGapPct <= 0 ? "discount to" : "over"}{" "}
              <span className="text-amber-300 not-italic">{formatUsd(floorPerShare)}</span> liquid floor.
            </span>
          </h1>

          {/* Living Scrubbable Prose */}
          <div className="text-base sm:text-[18px] leading-[1.78] text-[#DED8CA] space-y-4 max-w-2xl">
            {lens === "thesis" ? (
              <p>
                At a simulated tape of{" "}
                <InlineScrubPill
                  id="spot"
                  testId="dossier-scrubber-spot"
                  label="Spot"
                  displayValue={formatUsd(simulatedSpot)}
                  value={simulatedSpot}
                  min={spotMin}
                  max={spotMax}
                  step={0.25}
                  isOpen={openScrub === "spot"}
                  onSelect={() => setOpenScrub(openScrub === "spot" ? null : "spot")}
                  onChange={setSimulatedSpot}
                />
                , enterprise balance-sheet backing yields a hard net equity floor of{" "}
                <span className="font-mono text-[#F5F1E8] underline decoration-amber-400/50 underline-offset-4">
                  {formatUsd(floorPerShare)}
                </span>{" "}
                when valuing{" "}
                {(sotp?.opco_metric_name ?? "operating earnings")
                  .replace("operating_income_ttm", "TTM Operating Income")
                  .replace("ebitda_ttm", "TTM EBITDA")
                  .replace(/_/g, " ")}{" "}
                at{" "}
                <InlineScrubPill
                  id="opco"
                  testId="dossier-scrubber-opco"
                  label="OpCo"
                  displayValue={`${(controls?.opcoMultiple ?? sotp?.opco_default_multiple ?? 6).toFixed(1)}×`}
                  value={controls?.opcoMultiple ?? sotp?.opco_default_multiple ?? 6}
                  min={sotp?.opco_min_multiple ?? 0}
                  max={sotp?.opco_max_multiple ?? 25}
                  step={0.5}
                  isOpen={openScrub === "opco"}
                  onSelect={() => setOpenScrub(openScrub === "opco" ? null : "opco")}
                  onChange={(next) => controls && setControls({ ...controls, opcoMultiple: next })}
                />
                {variableAsset ? (
                  <>
                    {" "}
                    alongside {variableAsset.label} marked at{" "}
                    <InlineScrubPill
                      id={variableAsset.id}
                      testId={`dossier-scrubber-${variableAsset.id}`}
                      label={variableAsset.quote_symbol ?? variableAsset.label}
                      displayValue={
                        assetVal >= 1000
                          ? `$${Math.round(assetVal).toLocaleString()}`
                          : formatUsd(assetVal)
                      }
                      value={assetVal}
                      min={Math.max(1, Math.round((variableAsset.live_price ?? 100) * 0.4))}
                      max={Math.round((variableAsset.live_price ?? 100) * 1.9)}
                      step={assetVal >= 1000 ? 500 : 1}
                      isOpen={openScrub === variableAsset.id}
                      onSelect={() =>
                        setOpenScrub(openScrub === variableAsset.id ? null : variableAsset.id)
                      }
                      onChange={(next) =>
                        controls &&
                        setControls({
                          ...controls,
                          assetPriceOverrides: {
                            ...controls.assetPriceOverrides,
                            [variableAsset.id]: next,
                          },
                        })
                      }
                    />
                  </>
                ) : null}
                .{" "}
                {convertTranches.length > 0 ? (
                  anyConvertItm ? (
                    <span className="text-emerald-300">
                      Because price clears the {formatUsd(firstConvertStrike)} conversion trigger, convertible principal dissolves into{" "}
                      {formatCompactNumber(effectiveShares)} effective shares.
                    </span>
                  ) : (
                    <span>
                      Convertible debt remains safely out of the money below {formatUsd(firstConvertStrike)}, preserving anti-dilutive par structure.
                    </span>
                  )
                ) : (
                  <span>
                    Dealer positioning registers {tension.score}/100 tension ({tension.regime}) inside a{" "}
                    {formatUsd(svgGeom.putW)}–{formatUsd(svgGeom.callW)} gamma corridor.
                  </span>
                )}
              </p>
            ) : (
              <p className="font-mono text-[14px] leading-[1.85]">
                SIM_SPOT{" "}
                <InlineScrubPill
                  id="spot"
                  testId="dossier-scrubber-spot"
                  label="SPOT"
                  displayValue={formatUsd(simulatedSpot)}
                  value={simulatedSpot}
                  min={spotMin}
                  max={spotMax}
                  step={0.25}
                  isOpen={openScrub === "spot"}
                  onSelect={() => setOpenScrub(openScrub === "spot" ? null : "spot")}
                  onChange={setSimulatedSpot}
                />{" "}
                · GROSS_ASSETS {formatCompactUsd(svgGeom.gross)} − DEBT {formatCompactUsd(svgGeom.debt)} = NET_EQ{" "}
                {formatCompactUsd(scenario?.netEquityUsd)} / {formatCompactNumber(effectiveShares)} SH ⇒{" "}
                <span className="text-amber-300 font-semibold">{formatUsd(floorPerShare)}</span> FLOOR. OPCO_MULT{" "}
                <InlineScrubPill
                  id="opco"
                  testId="dossier-scrubber-opco"
                  label="MULT"
                  displayValue={`${(controls?.opcoMultiple ?? 6).toFixed(1)}×`}
                  value={controls?.opcoMultiple ?? 6}
                  min={sotp?.opco_min_multiple ?? 0}
                  max={sotp?.opco_max_multiple ?? 25}
                  step={0.5}
                  isOpen={openScrub === "opco"}
                  onSelect={() => setOpenScrub(openScrub === "opco" ? null : "opco")}
                  onChange={(next) => controls && setControls({ ...controls, opcoMultiple: next })}
                />{" "}
                · NET_GEX {formatCompactUsd(opts?.summary.net_gex_total_usd)} · TENSION {tension.score}/100 ·{" "}
                {convertTranches.length
                  ? `CONVERT_GATE ${formatUsd(firstConvertStrike)} [${anyConvertItm ? "ITM" : "OTM"}]`
                  : `WALLS ${formatUsd(svgGeom.putW)}/${formatUsd(svgGeom.callW)}`}
                .
              </p>
            )}
          </div>

          <XRayChip
            active={xrayMode}
            tag="us-gaap:CashAndCashEquivalentsAtCarryingValue · StockholdersEquity"
            accession={filings[0]?.accession ?? manifest?.cik ?? "SEC EDGAR"}
            formula="Net Equity Floor = (Cash + Sec + MTM Stakes + OpCo × Mult − Debt) / Effective Shares"
          />

          {/* Quiet Inline Slider Bar for Active Scrub Target (accessible on iPhone + Playwright click) */}
          {openScrub && (
            <div className="max-w-xl pt-2 border-t border-[#F5F1E8]/10 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#B8B0A0]">
                <span className="inline-flex items-center gap-1.5 text-amber-300">
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>
                    {openScrub === "spot"
                      ? `Adjusting Spot (${formatUsd(simulatedSpot)})`
                      : openScrub === "opco"
                        ? `Adjusting OpCo Multiple (${(controls?.opcoMultiple ?? 6).toFixed(1)}×)`
                        : `Adjusting ${variableAsset?.label ?? openScrub}`}
                  </span>
                </span>
                <div className="flex items-center gap-2">
                  {convertTranches.length > 0 && (
                    <button
                      type="button"
                      data-testid="dossier-test-convert-btn"
                      onClick={() => setSimulatedSpot(testStrike)}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-mono text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                    >
                      <Zap className="h-2.5 w-2.5" />
                      Test ${testStrike} Convert
                    </button>
                  )}
                  {(isSpotModified || openScrub !== "spot") && (
                    <button
                      type="button"
                      onClick={resetSimulation}
                      className="inline-flex items-center gap-1 text-[10px] font-mono text-[#B8B0A0] hover:text-[#F5F1E8] cursor-pointer"
                    >
                      <RotateCcw className="h-2.5 w-2.5" />
                      Reset
                    </button>
                  )}
                </div>
              </div>

              {openScrub === "spot" && (
                <input
                  data-testid="dossier-slider-spot"
                  type="range"
                  min={spotMin}
                  max={spotMax}
                  step={0.25}
                  value={simulatedSpot}
                  onChange={(e) => setSimulatedSpot(Number(e.target.value))}
                  className="sr-slider"
                />
              )}
              {openScrub === "opco" && controls && sotp && (
                <input
                  data-testid="dossier-slider-opco"
                  type="range"
                  min={sotp.opco_min_multiple}
                  max={sotp.opco_max_multiple}
                  step={0.5}
                  value={controls.opcoMultiple}
                  onChange={(e) => setControls({ ...controls, opcoMultiple: Number(e.target.value) })}
                  className="sr-slider"
                />
              )}
              {openScrub !== "spot" && openScrub !== "opco" && variableAsset && controls && (
                <input
                  type="range"
                  min={Math.max(1, Math.round((variableAsset.live_price ?? 100) * 0.4))}
                  max={Math.round((variableAsset.live_price ?? 100) * 1.9)}
                  step={assetVal >= 1000 ? 500 : 1}
                  value={assetVal}
                  onChange={(e) =>
                    setControls({
                      ...controls,
                      assetPriceOverrides: {
                        ...controls.assetPriceOverrides,
                        [variableAsset.id]: Number(e.target.value),
                      },
                    })
                  }
                  className="sr-slider"
                />
              )}
            </div>
          )}

          {/* Quiet Horizon Strip (Zero Borders) */}
          <div className="pt-2 grid grid-cols-3 gap-4 max-w-xl text-xs">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#B8B0A0]">
                Net Equity
              </div>
              <div className="font-editorial text-2xl text-[#F5F1E8] mt-0.5">
                {formatCompactUsd(scenario?.netEquityUsd)}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#B8B0A0]">
                Dealer Regime
              </div>
              <div className="font-editorial text-2xl text-[#F5F1E8] mt-0.5">
                {(opts?.summary.net_gex_total_usd ?? 0) >= 0 ? "Long Pin" : "Short Squeeze"}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#B8B0A0]">
                Tension Index
              </div>
              <div className="font-editorial text-2xl text-amber-300 mt-0.5">
                {tension.score}
                <span className="text-sm font-mono text-[#B8B0A0]">/100</span>
              </div>
            </div>
          </div>
        </section>

        {/* Right 45% (5 cols): Borderless Continuous Architectural Graphic */}
        <section className="lg:col-span-5 flex items-center justify-center">
          {loading && !bundle ? (
            <div className="h-[340px] flex items-center justify-center text-xs font-mono text-[#B8B0A0]">
              Rendering Vault &amp; Gamma Arc...
            </div>
          ) : (
            <svg
              viewBox="0 0 430 355"
              data-testid="dossier-architectural-svg"
              className="w-full max-w-[440px] h-auto overflow-visible"
            >
              {/* Subtle Architectural Axis Lines */}
              <line x1="28" y1="312" x2="210" y2="312" stroke="rgba(245,241,232,0.16)" strokeWidth="1" />
              <text x="28" y="330" fill="#B8B0A0" fontSize="9.5" fontFamily="monospace" letterSpacing="1.8">
                BALANCE SHEET VAULT
              </text>
              <text x="242" y="330" fill="#B8B0A0" fontSize="9.5" fontFamily="monospace" letterSpacing="1.8">
                GAMMA BOUNDARY ARC
              </text>

              {/* Stacked Assets Pillar (x=42..98, bottom y=312) */}
              {(() => {
                const base = 312;
                const yCash = base - svgGeom.hCash;
                const ySec = yCash - svgGeom.hSec;
                const yStakes = ySec - svgGeom.hStakes;
                const yOpco = yStakes - svgGeom.hOpco;
                return (
                  <g>
                    <rect
                      x="42"
                      y={yCash}
                      width="52"
                      height={Math.max(1, svgGeom.hCash)}
                      fill="rgba(16,185,129,0.28)"
                      stroke="#10B981"
                      strokeWidth="0.9"
                    />
                    <rect
                      x="42"
                      y={ySec}
                      width="52"
                      height={Math.max(0, svgGeom.hSec)}
                      fill="rgba(52,211,153,0.14)"
                      stroke="rgba(52,211,153,0.65)"
                      strokeWidth="0.8"
                    />
                    <rect
                      x="42"
                      y={yStakes}
                      width="52"
                      height={Math.max(0, svgGeom.hStakes)}
                      fill="rgba(245,158,11,0.22)"
                      stroke="#F59E0B"
                      strokeWidth="0.85"
                    />
                    <rect
                      x="42"
                      y={yOpco}
                      width="52"
                      height={Math.max(0, svgGeom.hOpco)}
                      fill="rgba(245,241,232,0.08)"
                      stroke="rgba(245,241,232,0.55)"
                      strokeWidth="0.85"
                    />
                    <text x="42" y={Math.max(18, yOpco - 8)} fill="#F5F1E8" fontSize="10" fontFamily="monospace">
                      ASSETS {formatCompactUsd(svgGeom.gross)}
                    </text>
                  </g>
                );
              })()}

              {/* Debt Pillar (x=124..176) */}
              {(() => {
                const base = 312;
                const yDebt = base - svgGeom.hDebt;
                const col = anyConvertItm ? "#10B981" : "#F43F5E";
                const fill = anyConvertItm ? "rgba(16,185,129,0.18)" : "rgba(244,63,94,0.18)";
                return (
                  <g>
                    <rect
                      x="124"
                      y={yDebt}
                      width="52"
                      height={Math.max(2, svgGeom.hDebt)}
                      fill={fill}
                      stroke={col}
                      strokeWidth="0.9"
                      strokeDasharray={anyConvertItm ? "4 3" : undefined}
                    />
                    <text x="124" y={Math.max(18, yDebt - 8)} fill={col} fontSize="10" fontFamily="monospace">
                      {anyConvertItm ? "CONVERTED" : "DEBT"} {formatCompactUsd(svgGeom.debt)}
                    </text>
                  </g>
                );
              })()}

              {/* Curved Gamma Boundary Arc */}
              <path
                d="M 255 310 Q 378 175 255 40"
                fill="none"
                stroke="rgba(245,241,232,0.22)"
                strokeWidth="1.5"
              />

              {/* Arc Reference Landmarks */}
              <g>
                <circle cx={putPt.x} cy={putPt.y} r="3.5" fill="#F43F5E" />
                <text x={putPt.x + 10} y={putPt.y + 3} fill="#FDA4AF" fontSize="9.5" fontFamily="monospace">
                  PUT {formatUsd(svgGeom.putW)}
                </text>
              </g>

              {floorPt && (
                <g>
                  <circle cx={floorPt.x} cy={floorPt.y} r="4" fill="#F5F1E8" />
                  <text x={floorPt.x + 10} y={floorPt.y + 3} fill="#F5F1E8" fontSize="9.5" fontFamily="monospace">
                    FLOOR {formatUsd(floorPerShare)}
                  </text>
                </g>
              )}

              {convPt && (
                <g>
                  <circle
                    cx={convPt.x}
                    cy={convPt.y}
                    r="4"
                    fill={anyConvertItm ? "#10B981" : "#F59E0B"}
                  />
                  <text
                    x={convPt.x + 10}
                    y={convPt.y + 3}
                    fill={anyConvertItm ? "#6EE7B7" : "#FCD34D"}
                    fontSize="9.5"
                    fontFamily="monospace"
                  >
                    CONV {formatUsd(firstConvertStrike)}
                  </text>
                </g>
              )}

              <g>
                <circle cx={callPt.x} cy={callPt.y} r="3.5" fill="#10B981" />
                <text x={callPt.x + 10} y={callPt.y + 3} fill="#6EE7B7" fontSize="9.5" fontFamily="monospace">
                  CALL {formatUsd(svgGeom.callW)}
                </text>
              </g>

              {/* Animated Spot Beacon on the Curve */}
              <g>
                <circle cx={spotPt.x} cy={spotPt.y} r="10" fill="rgba(245,158,11,0.2)" />
                <circle cx={spotPt.x} cy={spotPt.y} r="5" fill="#F59E0B" stroke="#F5F1E8" strokeWidth="1.5" />
                <line
                  x1={spotPt.x - 28}
                  y1={spotPt.y}
                  x2={spotPt.x - 7}
                  y2={spotPt.y}
                  stroke="#F59E0B"
                  strokeWidth="1.2"
                />
                <text
                  x={spotPt.x - 32}
                  y={spotPt.y + 3}
                  textAnchor="end"
                  fill="#FCD34D"
                  fontSize="10.5"
                  fontWeight="600"
                  fontFamily="monospace"
                >
                  SPOT {formatUsd(simulatedSpot)}
                </text>
              </g>
            </svg>
          )}
        </section>
      </main>

      {/* Calm Floating Bottom Pill Bar */}
      <nav
        aria-label="Dossier controls"
        className="sr-dock fixed left-1/2 -translate-x-1/2 bottom-3 z-40 rounded-full px-1.5 py-1 sm:px-2 sm:py-1.5 flex items-center gap-0.5 sm:gap-1 max-w-[calc(100vw-0.5rem)] overflow-x-auto no-scrollbar"
      >
        <div className="flex items-center rounded-full bg-white/[0.05] p-0.5 shrink-0">
          {(["thesis", "quant"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setLens(m)}
              className={`px-1.5 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-[9px] sm:text-[10px] font-mono uppercase tracking-wider cursor-pointer transition-colors ${
                lens === m ? "bg-[#F5F1E8] text-[#141413] font-semibold" : "text-[#B8B0A0] hover:text-[#F5F1E8]"
              }`}
            >
              {m}
            </button>
          ))}
        </div>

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
              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-1 sm:px-2.5 sm:py-1.5 text-[10px] sm:text-[11px] font-mono cursor-pointer shrink-0 transition-colors ${
                active ? "bg-amber-500/20 text-amber-300 border border-amber-400/40" : "text-[#DED8CA] hover:bg-white/10"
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
          className={`inline-flex items-center gap-1 rounded-full px-1.5 py-1 sm:px-2.5 sm:py-1.5 text-[10px] sm:text-[11px] font-mono cursor-pointer shrink-0 transition-colors ${
            xrayMode ? "bg-amber-500/25 text-amber-300 border border-amber-400/50" : "text-[#B8B0A0] hover:bg-white/10"
          }`}
        >
          <ScanLine className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
          <span>X-Ray</span>
        </button>

        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          aria-label="Open Command Palette"
          className="inline-flex items-center gap-1 rounded-full px-1.5 py-1 sm:px-2.5 sm:py-1.5 text-[10px] sm:text-[11px] font-mono text-[#DED8CA] hover:bg-white/10 cursor-pointer shrink-0"
        >
          <Search className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-amber-400" />
          <span className="hidden sm:inline">⌘K</span>
        </button>
      </nav>
    </div>
  );
}
