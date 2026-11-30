"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Box,
  Calculator,
  ChevronRight,
  FileSpreadsheet,
  Layers,
  LayoutGrid,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import type {
  MarketSnapshot,
  ProvenanceMeta,
  ReadingLens,
  RegistryEntry,
  SotpSnapshot,
  TerminalTabId,
  TickerManifest,
} from "@/types/terminal";
import { formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { ProvenancePill, type ProvenanceInspectTarget } from "./ProvenancePill";

interface TopCommandBarProps {
  registryTickers: RegistryEntry[];
  activeTicker: string;
  onSelectTicker: (ticker: string) => void;
  manifest: TickerManifest | null;
  market: MarketSnapshot | null;
  sotp: SotpSnapshot | null;
  activeTab: TerminalTabId;
  onSelectTab: (tab: TerminalTabId) => void;
  overallMeta: ProvenanceMeta | null;
  onInspectProvenance: (target: ProvenanceInspectTarget) => void;
  onRefreshLive: () => void;
  isRefreshingLive: boolean;
  liveRefreshNote?: string | null;
  onOpenWatchlist: () => void;
  onOpenCopilot: () => void;
  onOpenCommandPalette: () => void;
  lens: ReadingLens;
  onChangeLens: (lens: ReadingLens) => void;
}

const TABS: Array<{ id: TerminalTabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "sotp", label: "SOTP & Valuation", icon: ShieldCheck },
  { id: "options", label: "Options & GEX", icon: BarChart3 },
  { id: "surface", label: "3D Surface", icon: Box },
  { id: "structure", label: "Market Structure", icon: Layers },
  { id: "strategy", label: "Strategy Workbench", icon: Calculator },
  { id: "fundamentals", label: "Fundamentals & Insiders", icon: FileSpreadsheet },
];

export function TopCommandBar({
  registryTickers,
  activeTicker,
  onSelectTicker,
  manifest,
  market,
  sotp,
  activeTab,
  onSelectTab,
  overallMeta,
  onInspectProvenance,
  onRefreshLive,
  isRefreshingLive,
  liveRefreshNote,
  onOpenWatchlist,
  onOpenCopilot,
  onOpenCommandPalette,
  lens,
  onChangeLens,
}: TopCommandBarProps) {
  const quote = market?.data?.quote;
  const rfr = market?.data?.risk_free_rate;
  const sotpData = sotp?.data;
  const chg = quote?.change ?? 0;
  const chgPct = quote?.change_pct ?? 0;
  const isUp = chg >= 0;

  const navRef = useRef<HTMLElement | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });

  const updateScrollEdges = useCallback(() => {
    const el = navRef.current;
    if (!el) return;
    setScrollEdges({
      left: el.scrollLeft > 4,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
    });
  }, []);

  useEffect(() => {
    updateScrollEdges();
    window.addEventListener("resize", updateScrollEdges);
    return () => window.removeEventListener("resize", updateScrollEdges);
  }, [updateScrollEdges]);

  useEffect(() => {
    const activeEl = tabRefs.current[activeTab];
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }, [activeTab]);

  return (
    <header className="sticky top-0 z-40 border-b border-[#1F242D] bg-[#090A0C]/95 backdrop-blur-md">
      <div className="mx-auto max-w-[1520px] px-3 sm:px-5 pt-2.5 pb-2 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-amber-300">
              <Terminal className="h-4 w-4 shrink-0" />
              <span className="text-xs font-mono font-bold tracking-wider">OBSIDIAN $0</span>
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-[#1F242D] bg-[#111317] p-1">
              {registryTickers.map((entry) => {
                const selected = entry.ticker.toUpperCase() === activeTicker.toUpperCase();
                return (
                  <button
                    key={entry.ticker}
                    type="button"
                    onClick={() => onSelectTicker(entry.ticker)}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono font-semibold transition-colors cursor-pointer ${
                      selected
                        ? "bg-amber-500/20 text-amber-200 border border-amber-500/45"
                        : "text-gray-400 hover:text-gray-100 hover:bg-[#171B22]"
                    }`}
                  >
                    {entry.ticker}
                  </button>
                );
              })}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-base font-semibold text-gray-100 truncate">
                  {manifest?.name ?? activeTicker}
                </h1>
                {manifest && (
                  <span className="rounded bg-[#111317] px-1.5 py-0.5 text-[10px] font-mono text-gray-300 border border-[#1F242D]">
                    {manifest.exchange} · NAICS {manifest.naics}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right metrics strip */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <div className="flex items-baseline gap-2">
              <span className="text-lg sm:text-xl font-bold font-mono-num text-gray-50" data-testid="live-spot-price">
                {formatUsd(quote?.price)}
              </span>
              {quote && quote.change !== null && quote.change !== undefined && (
                <span
                  className={`text-xs font-mono-num font-semibold ${
                    isUp ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {isUp ? "+" : ""}
                  {chg.toFixed(2)} ({formatPct(chgPct, 2, true)})
                </span>
              )}
            </div>

            {sotpData && (
              <div className="hidden md:flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1">
                <span className="text-[10px] uppercase tracking-wider text-amber-300/80">SOTP Floor</span>
                <span className="text-xs font-mono-num font-bold text-amber-300" data-testid="live-sotp-floor">
                  {formatUsd(sotpData.sotp_floor_mtm)}
                </span>
                <span
                  className={`text-[11px] font-mono-num ${
                    sotpData.margin_of_safety_pct >= 0 ? "text-emerald-300" : "text-gray-300"
                  }`}
                >
                  ({formatPct(sotpData.margin_of_safety_pct, 1, true)})
                </span>
              </div>
            )}

            <div className="hidden xl:flex items-center gap-3 text-[11px] font-mono text-gray-400">
              <span>MCap {formatCompactUsd(quote?.market_cap, 2)}</span>
              {rfr && <span>Rf (3M) {rfr.rate_pct.toFixed(2)}%</span>}
            </div>

            {/* Reading Lens Toggle (Thesis | Quant) */}
            <div
              role="group"
              aria-label="Reading Lens"
              data-testid="reading-lens-toggle"
              className="inline-flex items-center rounded-lg border border-[#1F242D] bg-[#111317] p-0.5 text-[11px] font-mono"
            >
              {(["thesis", "quant"] as const).map((mode) => {
                const active = lens === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onChangeLens(mode)}
                    className={`px-2 py-0.5 rounded-md capitalize transition-colors cursor-pointer ${
                      active
                        ? "bg-amber-500/20 text-amber-300 font-semibold border border-amber-500/40"
                        : "text-gray-400 hover:text-gray-200 border border-transparent"
                    }`}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onOpenCommandPalette}
              data-testid="cmd-k-trigger"
              title="Open Quick Jump Palette (Cmd+K / Ctrl+K)"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F242D] bg-[#111317] px-2.5 py-1 text-[11px] font-mono text-gray-300 hover:border-amber-500/45 hover:text-amber-300 transition-colors cursor-pointer"
            >
              <Search className="h-3 w-3 shrink-0 text-amber-400" />
              <span className="hidden sm:inline">Jump</span>
              <kbd className="rounded bg-[#090A0C] border border-[#1F242D] px-1 text-[10px] text-gray-400">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={onRefreshLive}
              disabled={isRefreshingLive}
              title={liveRefreshNote ?? "Fetch 60s-cached live intraday spot & SOTP asset quotes"}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-mono font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 shrink-0 ${isRefreshingLive ? "animate-spin" : ""}`} />
              <span>{isRefreshingLive ? "Refreshing" : "Refresh Live"}</span>
            </button>

            <button
              type="button"
              onClick={onOpenWatchlist}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F242D] bg-[#111317] px-2.5 py-1 text-[11px] font-mono font-semibold text-gray-200 hover:border-amber-500/45 hover:text-amber-200 transition-colors cursor-pointer"
            >
              <LayoutGrid className="h-3 w-3 shrink-0 text-amber-400" />
              <span>Watchlist ({registryTickers.length})</span>
            </button>

            <button
              type="button"
              onClick={onOpenCopilot}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-mono font-semibold text-emerald-200 hover:bg-emerald-500/20 transition-colors cursor-pointer"
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              <span>Copilot</span>
            </button>

            <ProvenancePill
              label={`${activeTicker} Terminal Feed`}
              meta={overallMeta}
              cik={manifest?.cik}
              onInspect={onInspectProvenance}
            />
          </div>
        </div>

        {/* Tab navigation */}
        <div className="relative">
          <nav
            ref={navRef}
            onScroll={updateScrollEdges}
            aria-label="Terminal Modules"
            className="flex items-center gap-1 overflow-x-auto pb-0.5 pr-8 lg:pr-0 no-scrollbar"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el;
                  }}
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                    active
                      ? "bg-[#171B22] text-amber-300 border border-amber-500/40 shadow-xs"
                      : "text-gray-400 hover:text-gray-100 hover:bg-[#111317] border border-transparent"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {scrollEdges.left && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-7 bg-gradient-to-r from-[#090A0C] via-[#090A0C]/85 to-transparent"
            />
          )}
          {scrollEdges.right && (
            <div
              aria-hidden="true"
              data-testid="tab-scroll-right-fade"
              className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-[#090A0C] via-[#090A0C]/90 to-transparent flex items-center justify-end pr-0.5"
            >
              <ChevronRight className="h-3.5 w-3.5 text-amber-400/85" />
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
