"use client";

import React from "react";
import {
  ArrowLeftRight,
  LayoutGrid,
  Moon,
  RefreshCw,
  ScanLine,
  Search,
  Sparkles,
  Sun,
} from "lucide-react";
import type {
  MarketSnapshot,
  ProvenanceMeta,
  ReadingLens,
  RegistryEntry,
  SotpSnapshot,
  TickerManifest,
} from "@/types/terminal";
import { buildCatalystCountdowns } from "@/lib/catalysts";
import { formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import type { ProvenanceInspectTarget } from "../ProvenancePill";
import type { MonographTheme } from "./theme";
import { XRayTag } from "./XRayTag";

interface MonographHeaderProps {
  registryTickers: RegistryEntry[];
  activeTicker: string;
  onSelectTicker: (ticker: string) => void;
  manifest: TickerManifest | null;
  market: MarketSnapshot | null;
  sotp: SotpSnapshot | null;
  overallMeta: ProvenanceMeta | null;
  theme: MonographTheme;
  onToggleTheme: () => void;
  xrayMode: boolean;
  onToggleXray: () => void;
  lens: ReadingLens;
  onChangeLens: (lens: ReadingLens) => void;
  onRefreshLive: () => void;
  isRefreshingLive: boolean;
  onOpenCommandPalette: () => void;
  onOpenWatchlist: () => void;
  onOpenCopilot: () => void;
  onInspectProvenance: (target: ProvenanceInspectTarget) => void;
  onSwitchToV3: () => void;
}

export function MonographHeader({
  registryTickers,
  activeTicker,
  onSelectTicker,
  manifest,
  market,
  sotp,
  overallMeta,
  theme,
  onToggleTheme,
  xrayMode,
  onToggleXray,
  lens,
  onChangeLens,
  onRefreshLive,
  isRefreshingLive,
  onOpenCommandPalette,
  onOpenWatchlist,
  onOpenCopilot,
  onInspectProvenance,
  onSwitchToV3,
}: MonographHeaderProps) {
  const quote = market?.data?.quote;
  const rfr = market?.data?.risk_free_rate;
  const chg = quote?.change ?? 0;
  const chgPct = quote?.change_pct ?? 0;
  const isUp = chg >= 0;
  const countdowns = buildCatalystCountdowns(manifest?.earnings);

  const pulseColor =
    overallMeta?.status === "LIVE"
      ? "bg-[var(--m-pos)]"
      : overallMeta?.status === "UNAVAILABLE"
        ? "bg-[var(--m-neg)]"
        : "bg-[var(--m-accent)]";

  return (
    <header className="border-b m-hairline bg-[var(--m-bg)]">
      {/* Top Utility Strip — Refinement #4: X-Ray, Paper/Ink, Cmd+K, v3 always reachable on 390px & desktop */}
      <div className="border-b m-hairline">
        <div className="mx-auto max-w-[1460px] px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 overflow-x-auto no-scrollbar">
            <span className="text-[11px] font-mono font-bold tracking-[0.18em] text-[var(--m-muted)] whitespace-nowrap">
              MONOGRAPH <span className="text-[var(--m-accent)]">//</span>
            </span>
            <div className="flex items-center gap-1" role="group" aria-label="Select Ticker">
              {registryTickers.map((entry) => {
                const selected = entry.ticker.toUpperCase() === activeTicker.toUpperCase();
                return (
                  <button
                    key={entry.ticker}
                    type="button"
                    onClick={() => onSelectTicker(entry.ticker)}
                    className={`px-2 py-0.5 text-xs font-mono transition-colors cursor-pointer rounded border ${
                      selected
                        ? "border-[var(--m-accent)] bg-[var(--m-accent-soft)] text-[var(--m-accent)] font-semibold"
                        : "border-transparent text-[var(--m-muted)] hover:text-[var(--m-ink)]"
                    }`}
                  >
                    {entry.ticker}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleXray}
              data-testid="xray-toggle"
              aria-pressed={xrayMode}
              title="Toggle Blueprint X-Ray Provenance (or hold X key on desktop)"
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-mono transition-colors cursor-pointer ${
                xrayMode
                  ? "xray-callout font-semibold"
                  : "m-surface text-[var(--m-muted)] hover:text-[var(--m-ink)]"
              }`}
            >
              <ScanLine className="h-3 w-3 shrink-0" />
              <span>X-Ray</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              data-testid="theme-toggle"
              title="Switch Paper Daylight / Obsidian Ink theme"
              className="inline-flex items-center gap-1 rounded border m-surface px-2 py-1 text-[11px] font-mono text-[var(--m-ink)] hover:border-[var(--m-accent)] transition-colors cursor-pointer"
            >
              {theme === "paper" ? (
                <Sun className="h-3 w-3 text-[var(--m-accent)] shrink-0" />
              ) : (
                <Moon className="h-3 w-3 text-[var(--m-accent)] shrink-0" />
              )}
              <span>{theme === "paper" ? "Paper" : "Ink"}</span>
            </button>

            <button
              type="button"
              onClick={onOpenCommandPalette}
              data-testid="monograph-cmdk"
              title="Open Quick Jump (Cmd+K / Ctrl+K)"
              className="inline-flex items-center gap-1 rounded border m-surface px-2 py-1 text-[11px] font-mono text-[var(--m-muted)] hover:text-[var(--m-ink)] hover:border-[var(--m-accent)] transition-colors cursor-pointer"
            >
              <Search className="h-3 w-3 text-[var(--m-accent)] shrink-0" />
              <span className="hidden sm:inline">⌘K</span>
            </button>

            <button
              type="button"
              onClick={onOpenWatchlist}
              title="Multi-Ticker Watchlist & Compare"
              className="inline-flex items-center gap-1 rounded border m-surface px-2 py-1 text-[11px] font-mono text-[var(--m-muted)] hover:text-[var(--m-ink)] cursor-pointer"
            >
              <LayoutGrid className="h-3 w-3 text-[var(--m-accent)] shrink-0" />
              <span>{registryTickers.length}</span>
            </button>

            <button
              type="button"
              onClick={onOpenCopilot}
              title="Open Grounded Filing Copilot"
              className="inline-flex items-center gap-1 rounded border m-surface px-2 py-1 text-[11px] font-mono text-[var(--m-ink)] hover:border-[var(--m-pos)] cursor-pointer"
            >
              <Sparkles className="h-3 w-3 text-[var(--m-pos)] shrink-0" />
              <span className="hidden sm:inline">Copilot</span>
            </button>

            <button
              type="button"
              onClick={onSwitchToV3}
              data-testid="switch-to-v3"
              title="Switch to v3.0 Classic Terminal side-by-side"
              className="inline-flex items-center gap-1 rounded border m-surface-alt px-2 py-1 text-[11px] font-mono text-[var(--m-muted)] hover:text-[var(--m-ink)] hover:border-[var(--m-accent)] cursor-pointer"
            >
              <ArrowLeftRight className="h-3 w-3 shrink-0" />
              <span>v3</span>
            </button>
          </div>
        </div>
      </div>

      {/* Editorial Hero Title + Giant Serif Price */}
      <div className="mx-auto max-w-[1460px] px-3 sm:px-6 py-4 sm:py-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2 text-[11px] font-mono text-[var(--m-muted)] flex-wrap">
            {overallMeta && (
              <button
                type="button"
                onClick={() =>
                  onInspectProvenance({
                    label: `${activeTicker} Monograph Feed`,
                    meta: overallMeta,
                    cik: manifest?.cik,
                  })
                }
                title={`Data status: ${overallMeta.status} — click to inspect provenance`}
                className="inline-flex items-center gap-1.5 hover:text-[var(--m-ink)] cursor-pointer"
              >
                <span className={`h-2 w-2 rounded-full ${pulseColor}`} />
                <span className="uppercase tracking-wider">{overallMeta.status}</span>
              </button>
            )}
            <span>·</span>
            <span>{manifest?.exchange ?? "US"}</span>
            {manifest?.naics && <span>· NAICS {manifest.naics}</span>}
            {manifest?.common_cusip && <span>· CUSIP {manifest.common_cusip}</span>}
            {rfr && <span>· Rf {rfr.rate_pct.toFixed(2)}%</span>}
          </div>

          <h1 className="font-editorial text-3xl sm:text-5xl tracking-tight text-[var(--m-ink)] leading-none">
            {manifest?.name ?? activeTicker}
          </h1>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="text-xs text-[var(--m-muted)]">
              {manifest?.sector} · MCap {formatCompactUsd(quote?.market_cap, 2)}
            </span>
            <XRayTag
              active={xrayMode}
              tag={sotp?.data ? "EntityCommonStockSharesOutstanding" : undefined}
              accession={manifest?.cik ? `CIK:${manifest.cik}` : undefined}
              timestamp={market?._meta.fetched_at}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between md:justify-end gap-4">
          <div>
            <div className="flex items-baseline gap-2.5">
              <span
                data-testid="monograph-spot-price"
                className="font-editorial text-4xl sm:text-5xl leading-none text-[var(--m-ink)]"
              >
                {formatUsd(quote?.price)}
              </span>
              {quote && quote.change !== null && quote.change !== undefined && (
                <span
                  className={`text-xs sm:text-sm font-mono-num font-semibold ${
                    isUp ? "text-[var(--m-pos)]" : "text-[var(--m-neg)]"
                  }`}
                >
                  {isUp ? "+" : ""}
                  {chg.toFixed(2)} ({formatPct(chgPct, 2, true)})
                </span>
              )}
            </div>
            <div className="mt-1 flex items-center gap-2 text-[11px] font-mono-num text-[var(--m-muted)]">
              {quote?.fifty_two_week_low && quote?.fifty_two_week_high && (
                <span>
                  52W {formatUsd(quote.fifty_two_week_low, 0)}–{formatUsd(quote.fifty_two_week_high, 0)}
                </span>
              )}
              {sotp?.data && (
                <span>
                  · Floor{" "}
                  <strong className="text-[var(--m-accent)]">
                    {formatUsd(sotp.data.sotp_floor_mtm)}
                  </strong>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Reading Lens"
              data-testid="monograph-lens-toggle"
              className="inline-flex rounded border m-surface p-0.5 text-[11px] font-mono"
            >
              {(["thesis", "quant"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeLens(mode)}
                  className={`px-2 py-1 rounded capitalize cursor-pointer transition-colors ${
                    lens === mode
                      ? "bg-[var(--m-accent-soft)] text-[var(--m-accent)] font-semibold"
                      : "text-[var(--m-muted)] hover:text-[var(--m-ink)]"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onRefreshLive}
              disabled={isRefreshingLive}
              className="inline-flex items-center gap-1 rounded border m-surface px-2.5 py-1.5 text-[11px] font-mono text-[var(--m-ink)] hover:border-[var(--m-accent)] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 text-[var(--m-accent)] ${isRefreshingLive ? "animate-spin" : ""}`} />
              <span>{isRefreshingLive ? "Syncing" : "Refresh"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Slim Catalyst Countdown Bar */}
      <div className="border-t m-hairline bg-[var(--m-surface-2)]/60">
        <div className="mx-auto max-w-[1460px] px-3 sm:px-6 py-1.5 flex items-center gap-3 overflow-x-auto no-scrollbar text-[11px] font-mono">
          <span className="text-[10px] uppercase tracking-[0.14em] text-[var(--m-muted)] shrink-0">
            Clock
          </span>
          {countdowns.map((c) => (
            <div key={c.id} className="inline-flex items-center gap-1.5 shrink-0">
              <span className="text-[var(--m-muted)]">{c.label}</span>
              <span
                className={`font-mono-num font-semibold ${
                  c.urgency === "imminent" ? "text-[var(--m-accent)]" : "text-[var(--m-ink)]"
                }`}
              >
                {c.daysRemaining !== null ? `T-${c.daysRemaining}d` : "TBD"}
              </span>
              {c.targetDate && (
                <span className="hidden md:inline text-[10px] text-[var(--m-subtle)]">
                  ({c.targetDate})
                </span>
              )}
              <span className="text-[var(--m-border)]">·</span>
            </div>
          ))}
        </div>
      </div>
    </header>
  );
}
