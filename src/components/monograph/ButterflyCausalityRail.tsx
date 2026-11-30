"use client";

import React, { useMemo } from "react";
import { ArrowDown, RotateCcw, Zap } from "lucide-react";
import type { SotpPayload } from "@/types/terminal";
import { bsmPrice } from "@/lib/bsm";
import { computeInteractiveSotp, type SotpScenarioControls } from "@/lib/sotp";
import { formatCompactNumber, formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { XRayTag } from "./XRayTag";

interface ButterflyCausalityRailProps {
  sotp: SotpPayload | null | undefined;
  liveSpot: number;
  frontAtmIvPct: number;
  frontDte: number;
  riskFreeRate: number;
  dividendYield: number;
  controls: SotpScenarioControls | null;
  simulatedSpot: number;
  onChangeControls: (next: SotpScenarioControls) => void;
  onChangeSimulatedSpot: (spot: number) => void;
  onReset: () => void;
  xrayMode: boolean;
}

export function ButterflyCausalityRail({
  sotp,
  liveSpot,
  frontAtmIvPct,
  frontDte,
  riskFreeRate,
  dividendYield,
  controls,
  simulatedSpot,
  onChangeControls,
  onChangeSimulatedSpot,
  onReset,
  xrayMode,
}: ButterflyCausalityRailProps) {
  // Always evaluate Butterfly convertible gates with anti-dilutive if-converted math (never allowing OTM debt to inflate value)
  const scenario = useMemo(() => {
    if (!sotp || !controls) return null;
    return computeInteractiveSotp(
      sotp,
      { ...controls, capitalStructureMode: "diluted" },
      simulatedSpot,
    );
  }, [sotp, controls, simulatedSpot]);

  const impliedMultiple = useMemo(() => {
    if (!sotp || !scenario || sotp.opco_metric_ttm_usd <= 0) return null;
    const opcoVal = scenario.rows.find((r) => r.category === "opco")?.valueUsd ?? 0;
    const nonOpNetCash = scenario.grossAssetsUsd - opcoVal - scenario.totalDebtUsd;
    const impliedEv = simulatedSpot * scenario.sharesUsed - nonOpNetCash;
    return impliedEv / sotp.opco_metric_ttm_usd;
  }, [sotp, scenario, simulatedSpot]);

  const atmOptionShift = useMemo(() => {
    const baseS = Math.max(0.5, liveSpot || simulatedSpot);
    const strike = Math.round(baseS);
    const T = Math.max(7, frontDte || 30) / 365;
    const sigma = Math.max(0.15, (frontAtmIvPct || 45) / 100);
    const baseCall = bsmPrice(baseS, strike, T, riskFreeRate, sigma, "call", dividendYield);
    const simCall = bsmPrice(Math.max(0.5, simulatedSpot), strike, T, riskFreeRate, sigma, "call", dividendYield);
    const pct = baseCall > 0.01 ? ((simCall - baseCall) / baseCall) * 100 : 0;
    return { strike, baseCall, simCall, pct };
  }, [liveSpot, simulatedSpot, frontDte, frontAtmIvPct, riskFreeRate, dividendYield]);

  if (!sotp || !controls || !scenario) {
    return (
      <aside className="rounded border m-surface p-4 text-xs font-mono text-[var(--m-muted)]">
        SOTP causality inputs unavailable.
      </aside>
    );
  }

  const variableAssets = sotp.components.filter(
    (c) => (c.category === "equity_stake" || c.category === "crypto") && (c.live_price ?? 0) > 0,
  );
  const convertTranches = sotp.debt_items.filter((d) => d.conversion_price && d.conversion_price > 0);
  const minSpotSlider = Number(Math.max(1, liveSpot * 0.4).toFixed(2));
  const maxSpotSlider = Number(Math.max(liveSpot * 2.0, 45).toFixed(2));

  const firstConvertStrike = convertTranches.length
    ? Math.min(...convertTranches.map((c) => c.conversion_price ?? 30))
    : 30;

  return (
    <aside
      data-testid="butterfly-causality-rail"
      className="rounded border m-surface p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2 border-b m-hairline pb-2.5">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[var(--m-accent)]">
            Causality Simulator
          </div>
          <h2 className="font-editorial text-2xl text-[var(--m-ink)] leading-tight">
            Butterfly Effect
          </h2>
        </div>
        <div className="flex items-center gap-1.5">
          {convertTranches.length > 0 && (
            <button
              type="button"
              data-testid="butterfly-test-convert"
              onClick={() => onChangeSimulatedSpot(Number((firstConvertStrike + 1.5).toFixed(2)))}
              title="Snap Simulated Spot above conversion price to see debt convert"
              className="inline-flex items-center gap-1 rounded border border-[var(--m-accent)] bg-[var(--m-accent-soft)] px-2 py-1 text-[10px] font-mono text-[var(--m-accent)] hover:opacity-90 cursor-pointer"
            >
              <Zap className="h-3 w-3" />
              <span>Test ${(firstConvertStrike + 1.5).toFixed(0)}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onReset}
            title="Reset Butterfly Effect inputs"
            className="inline-flex items-center gap-1 rounded border m-hairline bg-[var(--m-surface-2)] px-2 py-1 text-[10px] font-mono text-[var(--m-muted)] hover:text-[var(--m-ink)] cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Node 1: Tactile Variable Inputs */}
      <div className="rounded border m-surface-alt p-3 space-y-2.5">
        <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[var(--m-muted)]">
          <span>1. Macro & Spot Inputs</span>
          <XRayTag active={xrayMode} formula="Live SOTP Shock" />
        </div>

        <div>
          <div className="flex justify-between text-xs font-mono-num mb-1">
            <span className="text-[var(--m-muted)]">Simulated Spot</span>
            <span className="font-bold text-[var(--m-accent)]">{formatUsd(simulatedSpot)}</span>
          </div>
          <input
            type="range"
            aria-label="Simulated Spot Price"
            data-testid="butterfly-spot-slider"
            min={minSpotSlider}
            max={maxSpotSlider}
            step={0.25}
            value={simulatedSpot}
            onChange={(e) => onChangeSimulatedSpot(Number(e.target.value))}
            className="w-full accent-[var(--m-accent)] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs font-mono-num mb-1">
            <span className="text-[var(--m-muted)]">OpCo EBIT Multiple</span>
            <span className="font-semibold text-[var(--m-ink)]">{controls.opcoMultiple.toFixed(1)}x</span>
          </div>
          <input
            type="range"
            aria-label="OpCo EBIT Multiple"
            min={sotp.opco_min_multiple}
            max={sotp.opco_max_multiple}
            step={0.5}
            value={controls.opcoMultiple}
            onChange={(e) =>
              onChangeControls({ ...controls, opcoMultiple: Number(e.target.value) })
            }
            className="w-full accent-[var(--m-accent)] cursor-pointer"
          />
        </div>

        {variableAssets.map((asset) => {
          const basePrice = asset.live_price ?? 1;
          const val = controls.assetPriceOverrides[asset.id] ?? basePrice;
          return (
            <div key={asset.id}>
              <div className="flex justify-between text-xs font-mono-num mb-1">
                <span className="text-[var(--m-muted)] truncate">{asset.quote_symbol} Price</span>
                <span className="font-semibold text-[var(--m-ink)]">{formatUsd(val)}</span>
              </div>
              <input
                type="range"
                aria-label={`${asset.quote_symbol} Price`}
                min={Number((basePrice * 0.4).toFixed(2))}
                max={Number((basePrice * 1.8).toFixed(2))}
                step={basePrice > 500 ? 500 : 1}
                value={val}
                onChange={(e) =>
                  onChangeControls({
                    ...controls,
                    assetPriceOverrides: {
                      ...controls.assetPriceOverrides,
                      [asset.id]: Number(e.target.value),
                    },
                  })
                }
                className="w-full accent-[var(--m-accent)] cursor-pointer"
              />
            </div>
          );
        })}
      </div>

      <div className="flex justify-center text-[var(--m-border)]">
        <ArrowDown className="h-4 w-4 text-[var(--m-accent)]" />
      </div>

      {/* Node 2: SOTP Floor Output */}
      <div className="rounded border m-surface-alt p-3 space-y-1">
        <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[var(--m-muted)]">
          <span>2. Anti-Dilutive SOTP Floor</span>
          <span className={scenario.marginOfSafetyPct >= 0 ? "text-[var(--m-pos)]" : "text-[var(--m-muted)]"}>
            MoS {formatPct(scenario.marginOfSafetyPct, 1, true)}
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="font-editorial text-3xl text-[var(--m-ink)]" data-testid="butterfly-floor-value">
            {formatUsd(scenario.impliedFloorPerShare)}
          </span>
          <span className="text-xs font-mono-num text-[var(--m-muted)]">
            {formatCompactUsd(scenario.netEquityUsd, 2)} net equity
          </span>
        </div>
        <XRayTag active={xrayMode} formula="Anti-dilutive: OTM notes stay as debt" />
      </div>

      <div className="flex justify-center text-[var(--m-border)]">
        <ArrowDown className="h-4 w-4 text-[var(--m-accent)]" />
      </div>

      {/* Node 3: Convertible Conversion Gates */}
      <div className="rounded border m-surface-alt p-3 space-y-2">
        {(() => {
          const extraDilutionShares = convertTranches.reduce((sum, d) => {
            const sotpConv = scenario.trancheStatuses[d.id] === "CONVERTED";
            const spotItm = simulatedSpot >= (d.conversion_price ?? Infinity);
            if (!sotpConv && spotItm) {
              const par = d.adjusted_par_value_usd;
              const addSh = d.if_converted_shares && d.if_converted_shares > 0
                ? d.if_converted_shares
                : (par / 1000) * (d.conversion_rate ?? 0);
              return sum + addSh;
            }
            return sum;
          }, 0);
          const effectiveSharesAtSpot = scenario.sharesUsed + extraDilutionShares;

          return (
            <>
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-[var(--m-muted)]">
                <span>3. Convertible Debt Gates</span>
                <span className="font-mono-num text-[var(--m-ink)]">
                  {formatCompactNumber(effectiveSharesAtSpot, 1)} sh
                </span>
              </div>

              {convertTranches.length === 0 ? (
                <div className="text-xs font-mono text-[var(--m-muted)]">
                  No convertible debt tranches configured.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {convertTranches.map((d) => {
                    const sotpConv = scenario.trancheStatuses[d.id] === "CONVERTED";
                    const spotItm = simulatedSpot >= (d.conversion_price ?? Infinity);
                    const converted = sotpConv || spotItm;
                    return (
                      <div
                        key={d.id}
                        data-testid={`butterfly-gate-${d.id}`}
                        className="flex items-center justify-between gap-2 rounded border m-surface px-2 py-1.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] font-semibold text-[var(--m-ink)] truncate">
                            {d.maturity_date?.slice(0, 4)} @ {formatUsd(d.conversion_price)}
                          </div>
                          <XRayTag active={xrayMode} cusip={d.cusip_or_ref} />
                        </div>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold shrink-0 border ${
                            converted
                              ? "border-[var(--m-pos)] bg-[var(--m-pos-soft)] text-[var(--m-pos)]"
                              : "m-surface-alt text-[var(--m-muted)]"
                          }`}
                        >
                          {sotpConv ? "CONVERTED" : spotItm ? "CONVERTED · ITM" : "OTM · DEBT"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          );
        })()}
      </div>

      <div className="flex justify-center text-[var(--m-border)]">
        <ArrowDown className="h-4 w-4 text-[var(--m-accent)]" />
      </div>

      {/* Node 4: Implied Multiple & ATM Option Impact */}
      <div className="rounded border m-surface-alt p-3 space-y-2">
        <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--m-muted)]">
          4. Implied Multiple & Options Shift
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs font-mono-num">
          <div className="rounded border m-surface p-2">
            <div className="text-[10px] text-[var(--m-muted)]">Implied OpCo</div>
            <div className="text-sm font-bold text-[var(--m-ink)] mt-0.5">
              {impliedMultiple !== null ? `${impliedMultiple.toFixed(1)}x` : "N/A"}
            </div>
          </div>
          <div className="rounded border m-surface p-2">
            <div className="text-[10px] text-[var(--m-muted)]">${atmOptionShift.strike} Call Δ</div>
            <div
              className={`text-sm font-bold mt-0.5 ${
                atmOptionShift.pct >= 0 ? "text-[var(--m-pos)]" : "text-[var(--m-neg)]"
              }`}
            >
              {formatUsd(atmOptionShift.simCall)} ({formatPct(atmOptionShift.pct, 0, true)})
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
