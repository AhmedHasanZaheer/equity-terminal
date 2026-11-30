"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { EChartsCoreOption } from "echarts";
import type { ReadingLens, TickerBundle } from "@/types/terminal";
import { evaluateDcf } from "@/lib/dcf";
import { formatCompactNumber, formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { computeInteractiveSotp, defaultSotpControls } from "@/lib/sotp";
import { buildFootballFieldModels } from "@/lib/valuation";
import { EChartBox } from "../charts/EChartBox";
import { getMonographPalette, type MonographTheme } from "./theme";
import { XRayTag } from "./XRayTag";

interface MonographValuationViewProps {
  bundle: TickerBundle;
  theme: MonographTheme;
  lens: ReadingLens;
  xrayMode: boolean;
}

export function MonographValuationView({
  bundle,
  theme,
  lens,
  xrayMode,
}: MonographValuationViewProps) {
  const pal = useMemo(() => getMonographPalette(theme), [theme]);
  const sData = bundle.sotp?.data;
  const fData = bundle.fundamentals?.data;
  const manifest = bundle.manifest?.manifest;
  const spot = bundle.market?.data?.quote.price ?? sData?.spot_price ?? 0;

  const ttmRevenue = useMemo(() => {
    const qs = (fData?.quarterly_statements ?? []).filter((r) => r.revenue != null);
    if (qs.length >= 4) return qs.slice(0, 4).reduce((s, r) => s + (r.revenue ?? 0), 0);
    return fData?.annual_statements?.[0]?.revenue ?? 1_000_000_000;
  }, [fData]);

  const defaultFcfMargin = useMemo(() => {
    if (fData?.ttm_fcf_usd && ttmRevenue > 0) {
      return Number(Math.min(45, Math.max(2, (fData.ttm_fcf_usd / ttmRevenue) * 100)).toFixed(1));
    }
    return 10.0;
  }, [fData, ttmRevenue]);

  const [waccPct, setWaccPct] = useState(9.5);
  const [tgPct, setTgPct] = useState(2.5);
  const [revCagrPct, setRevCagrPct] = useState(4.0);
  const [fcfMarginPct, setFcfMarginPct] = useState(defaultFcfMargin);

  useEffect(() => {
    setFcfMarginPct(defaultFcfMargin);
  }, [defaultFcfMargin, bundle.ticker]);

  const baseControls = useMemo(() => (sData ? defaultSotpControls(sData) : null), [sData]);
  const scenario = useMemo(
    () => (sData && baseControls ? computeInteractiveSotp(sData, baseControls, spot) : null),
    [sData, baseControls, spot],
  );

  const nonOpNetCashUsd = useMemo(() => {
    if (!scenario) return 0;
    const opcoVal = scenario.rows.find((r) => r.category === "opco")?.valueUsd ?? 0;
    return scenario.grossAssetsUsd - opcoVal - scenario.totalDebtUsd;
  }, [scenario]);

  const dcfResult = useMemo(() => {
    if (!scenario) return null;
    return evaluateDcf({
      baseRevenueUsd: ttmRevenue,
      revenueCagrPct: revCagrPct,
      fcfMarginPct,
      waccPct,
      terminalGrowthPct: tgPct,
      nonOpNetCashUsd,
      sharesCount: scenario.sharesUsed,
      spotPrice: spot,
      includeNonOpAssets: true,
    });
  }, [scenario, ttmRevenue, revCagrPct, fcfMarginPct, waccPct, tgPct, nonOpNetCashUsd, spot]);

  const footballRows = useMemo(
    () =>
      buildFootballFieldModels({
        manifest,
        market: bundle.market?.data,
        fundamentals: fData,
        sotp: sData,
        dcfInputs: scenario
          ? {
              baseRevenueUsd: ttmRevenue,
              revenueCagrPct: revCagrPct,
              fcfMarginPct,
              waccPct,
              terminalGrowthPct: tgPct,
              nonOpNetCashUsd,
              sharesCount: scenario.sharesUsed,
              spotPrice: spot,
              includeNonOpAssets: true,
            }
          : null,
      }),
    [manifest, bundle.market?.data, fData, sData, scenario, ttmRevenue, revCagrPct, fcfMarginPct, waccPct, tgPct, nonOpNetCashUsd, spot],
  );

  const applicable = useMemo(
    () => footballRows.filter((r) => r.applicable && r.low !== null && r.high !== null),
    [footballRows],
  );
  const excluded = useMemo(() => footballRows.filter((r) => !r.applicable), [footballRows]);

  const footballOption = useMemo<EChartsCoreOption>(() => {
    if (!applicable.length) return {};
    const ordered = [...applicable].reverse();
    const maxVal = Math.max(spot * 1.15, ...ordered.map((r) => r.high ?? 0), 10);
    return {
      backgroundColor: pal.surface,
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: pal.tooltipBg,
        borderColor: pal.tooltipBorder,
        textStyle: { color: pal.tooltipText, fontSize: 11 },
      },
      grid: { left: 138, right: 24, top: 30, bottom: 24 },
      xAxis: {
        type: "value",
        min: 0,
        max: Number((maxVal * 1.08).toFixed(0)),
        axisLabel: { color: pal.muted, fontSize: 10, formatter: "${value}" },
        splitLine: { lineStyle: { color: pal.grid } },
      },
      yAxis: {
        type: "category",
        data: ordered.map((r) => r.method),
        axisLabel: { color: pal.ink, fontSize: 10, fontFamily: "var(--font-jetbrains-mono)" },
        axisLine: { lineStyle: { color: pal.border } },
      },
      series: [
        {
          type: "bar",
          stack: "ff",
          silent: true,
          itemStyle: { color: "transparent", borderColor: "transparent" },
          data: ordered.map((r) => r.low ?? 0),
        },
        {
          type: "bar",
          stack: "ff",
          barWidth: 15,
          data: ordered.map((r) => ({
            value: Number(((r.high ?? 0) - (r.low ?? 0)).toFixed(2)),
            itemStyle: {
              color:
                r.id === "sotp_range" ? pal.accent : r.id === "dcf_5y" ? pal.pos : pal.neutral,
              opacity: 0.8,
              borderRadius: 3,
            },
          })),
          label: {
            show: true,
            position: "right",
            color: pal.ink,
            fontSize: 10,
            fontFamily: "var(--font-jetbrains-mono)",
            formatter: (p: { dataIndex: number }) => {
              const row = ordered[p.dataIndex];
              return row ? `$${row.low?.toFixed(0)}–$${row.high?.toFixed(0)}` : "";
            },
          },
          markLine:
            spot > 0
              ? {
                  symbol: "none",
                  lineStyle: { color: pal.accent, type: "dashed", width: 1.5 },
                  label: { position: "end", distance: 4, color: pal.accent, fontSize: 10, formatter: `Spot $${spot.toFixed(2)}` },
                  data: [{ xAxis: spot }],
                }
              : undefined,
        },
        {
          type: "scatter",
          symbol: "diamond",
          symbolSize: 8,
          itemStyle: { color: pal.ink },
          data: ordered.map((r) => r.mid ?? 0),
        },
      ],
    };
  }, [applicable, spot, pal]);

  if (!sData || !scenario) {
    return <div className="rounded border m-surface p-6 text-xs font-mono">SOTP valuation unavailable.</div>;
  }

  return (
    <div className="space-y-4" data-testid="monograph-valuation-view">
      {/* 8-Model Valuation Football Field */}
      <section className="rounded border m-surface p-4 space-y-3" data-testid="monograph-football-field">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-editorial text-2xl text-[var(--m-ink)]">
              Multi-Model Valuation &quot;Football Field&quot;
            </h2>
            <p className="text-xs text-[var(--m-muted)]">
              {lens === "quant"
                ? "Comparing 52W Band, SOTP, 5Y Unlevered DCF, Consensus Targets, EV/EBIT, EV/Rev, P/FCF & NAV"
                : "Intrinsic value cross-check across balance sheet, DCF, market & peer multiples"}
            </p>
          </div>
          <span className="rounded border m-hairline m-surface-alt px-2 py-0.5 text-[11px] font-mono text-[var(--m-accent)]">
            {applicable.length}/{footballRows.length} Active Models
          </span>
        </div>

        <XRayTag active={xrayMode} tag="SEC_XBRL + DCF + SOTP" timestamp={bundle.sotp?._meta.fetched_at} />

        {applicable.length > 0 && (
          <EChartBox option={footballOption} height={Math.max(210, applicable.length * 36 + 50)} />
        )}

        {excluded.length > 0 && (
          <div data-testid="monograph-football-excluded" className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t m-hairline">
            {excluded.map((ex) => (
              <div key={ex.id} className="flex items-start justify-between gap-2 rounded border m-surface-alt px-3 py-2 text-[11px]">
                <span className="font-mono font-semibold text-[var(--m-ink)] shrink-0">{ex.method}</span>
                <span className="text-[var(--m-muted)] text-right">{ex.naReason}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Interactive 5Y DCF + 5x5 WACC/TG Matrix */}
      {dcfResult && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 rounded border m-surface p-4 space-y-3">
            <div className="flex items-baseline justify-between">
              <h3 className="font-editorial text-2xl text-[var(--m-ink)]">5-Year Unlevered DCF</h3>
              <span className="font-editorial text-3xl text-[var(--m-accent)]">
                {formatUsd(dcfResult.impliedSharePrice)}
              </span>
            </div>
            <div className="space-y-2.5 text-xs font-mono-num">
              <label className="block">
                <div className="flex justify-between mb-1">
                  <span className="text-[var(--m-muted)]">WACC (%)</span>
                  <span>{waccPct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={6}
                  max={16}
                  step={0.5}
                  value={waccPct}
                  onChange={(e) => setWaccPct(Number(e.target.value))}
                  className="w-full accent-[var(--m-accent)] cursor-pointer"
                />
              </label>
              <label className="block">
                <div className="flex justify-between mb-1">
                  <span className="text-[var(--m-muted)]">Terminal Growth (%)</span>
                  <span>{tgPct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={4.5}
                  step={0.5}
                  value={tgPct}
                  onChange={(e) => setTgPct(Number(e.target.value))}
                  className="w-full accent-[var(--m-accent)] cursor-pointer"
                />
              </label>
              <label className="block">
                <div className="flex justify-between mb-1">
                  <span className="text-[var(--m-muted)]">5Y Revenue CAGR (%)</span>
                  <span>{revCagrPct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={-5}
                  max={25}
                  step={1}
                  value={revCagrPct}
                  onChange={(e) => setRevCagrPct(Number(e.target.value))}
                  className="w-full accent-[var(--m-accent)] cursor-pointer"
                />
              </label>
              <label className="block">
                <div className="flex justify-between mb-1">
                  <span className="text-[var(--m-muted)]">FCF Margin (%)</span>
                  <span>{fcfMarginPct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={45}
                  step={0.5}
                  value={fcfMarginPct}
                  onChange={(e) => setFcfMarginPct(Number(e.target.value))}
                  className="w-full accent-[var(--m-accent)] cursor-pointer"
                />
              </label>
            </div>
          </div>

          <div className="lg:col-span-7 rounded border m-surface p-4 space-y-3 overflow-x-auto">
            <h3 className="font-editorial text-2xl text-[var(--m-ink)]">
              5×5 WACC / Terminal Growth Sensitivity
            </h3>
            <table className="w-full text-xs font-mono-num">
              <thead className="border-b m-hairline text-[10px] text-[var(--m-muted)]">
                <tr>
                  <th className="py-2 pr-2 text-left">WACC \ TG</th>
                  {dcfResult.tgValues.map((tg) => (
                    <th key={tg} className="py-2 px-2 text-right">{tg.toFixed(1)}%</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y m-hairline">
                {dcfResult.waccValues.map((w, ri) => (
                  <tr key={w}>
                    <td className="py-2 pr-2 font-semibold">{w.toFixed(1)}%</td>
                    {dcfResult.sensitivityMatrix[ri].map((val, ci) => (
                      <td
                        key={ci}
                        className={`py-2 px-2 text-right ${
                          val >= spot ? "text-[var(--m-pos)] font-semibold" : "text-[var(--m-muted)]"
                        }`}
                      >
                        {formatUsd(val)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Convertible Capital Stack & Explicit 144A / Reg CUSIP Schedule */}
      <section className="rounded border m-surface p-4 space-y-3 overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-editorial text-2xl text-[var(--m-ink)]">
              Capital Structure & Convertible Indenture Schedule
            </h3>
            <p className="text-xs text-[var(--m-muted)]">
              {formatCompactNumber(scenario.sharesUsed, 2)} shares · Gross Assets {formatCompactUsd(scenario.grossAssetsUsd, 2)} · Pro-Forma Debt {formatCompactUsd(scenario.totalDebtUsd, 2)}
            </p>
          </div>
          {manifest?.common_cusip && (
            <span className="rounded border m-hairline m-surface-alt px-2 py-0.5 text-[11px] font-mono">
              Common CUSIP {manifest.common_cusip}
            </span>
          )}
        </div>

        <table className="w-full text-xs text-left font-mono-num">
          <thead className="border-b m-hairline text-[10px] uppercase text-[var(--m-muted)]">
            <tr>
              <th className="py-2 pr-3 font-sans">Tranche</th>
              <th className="py-2 pr-3">144A / Reg CUSIPs</th>
              <th className="py-2 pr-3 text-right">Pro-Forma Par</th>
              <th className="py-2 pr-3 text-right">Conv Price</th>
              <th className="py-2 pr-3">Put / Maturity</th>
              <th className="py-2 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y m-hairline">
            {sData.debt_items.map((d) => {
              const converted = spot > 0 && d.conversion_price ? spot >= d.conversion_price : false;
              return (
                <tr key={d.id}>
                  <td className="py-2 pr-3 font-sans font-medium">{d.label}</td>
                  <td className="py-2 pr-3">
                    {d.cusip_or_ref?.includes("/") ? (
                      <div className="flex flex-wrap gap-1">
                        {d.cusip_or_ref.split("/").map((p) => (
                          <span key={p} className="rounded border m-hairline m-surface-alt px-1.5 py-0.5 text-[10px]">
                            {p.trim()}
                          </span>
                        ))}
                      </div>
                    ) : (
                      d.cusip_or_ref ?? "—"
                    )}
                  </td>
                  <td className="py-2 pr-3 text-right text-[var(--m-neg)] font-semibold">
                    {formatCompactUsd(d.adjusted_par_value_usd, 2)}
                  </td>
                  <td className="py-2 pr-3 text-right">{d.conversion_price ? formatUsd(d.conversion_price) : "—"}</td>
                  <td className="py-2 pr-3 whitespace-nowrap text-[var(--m-muted)]">
                    {d.put_date ?? "—"} / {d.maturity_date ?? "—"}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap">
                    {d.edgar_url ? (
                      <a
                        href={d.edgar_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[var(--m-accent)] hover:underline"
                      >
                        {converted ? "CONVERTED" : "OTM Debt"} <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : converted ? (
                      "CONVERTED"
                    ) : (
                      "OTM Debt"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </div>
  );
}
