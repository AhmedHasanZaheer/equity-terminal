"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Calculator,
  FileText,
  Layers,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import type { RegistryEntry, SecFilingRecord, TerminalTabId } from "@/types/terminal";
import { formatPct, formatUsd } from "@/lib/format";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  tickers: RegistryEntry[];
  activeTicker: string;
  filings: SecFilingRecord[];
  onSelectTicker: (ticker: string) => void;
  onSelectTab: (tab: TerminalTabId) => void;
  onOpenWatchlistCompare: () => void;
  onOpenCopilot: () => void;
}

interface CommandItem {
  id: string;
  group: "Tickers" | "Modules" | "Calculators" | "SEC Filings";
  title: string;
  subtitle: string;
  keywords: string;
  badge?: string;
  action: () => void;
}

const MODULE_ITEMS: Array<{ id: TerminalTabId; label: string; desc: string }> = [
  { id: "overview", label: "Overview & Technicals", desc: "Candlestick chart, RSI/MACD/OBV/SPY, News & SOTP Bridge" },
  { id: "sotp", label: "SOTP & Valuation", desc: "Football Field, Pro-Forma Balance Sheet, DCF & Convertibles" },
  { id: "options", label: "Options & GEX", desc: "Dealer Gamma/Vanna/Charm walls & Daily Strike OI Deltas" },
  { id: "surface", label: "3D Volatility Surface", desc: "Interactive Three-Dimensional IV, GEX & Vanna Surface" },
  { id: "structure", label: "Market Structure", desc: "Short Interest, Positioning Tension, Float Lockup, 13F & FTD T+35" },
  { id: "strategy", label: "Strategy Workbench", desc: "Payoff Simulator & Next-Earnings IV Crush Calculator" },
  { id: "fundamentals", label: "Fundamentals & Insiders", desc: "8Q Rev/Margin, EPS Surprise, Sankey, Supply Chain & Form 4" },
];

export function CommandPalette({
  open,
  onClose,
  tickers,
  activeTicker,
  filings,
  onSelectTicker,
  onSelectTab,
  onOpenWatchlistCompare,
  onOpenCopilot,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const items = useMemo<CommandItem[]>(() => {
    const out: CommandItem[] = [];

    for (const entry of tickers) {
      out.push({
        id: `ticker-${entry.ticker}`,
        group: "Tickers",
        title: `${entry.ticker} — ${entry.name}`,
        subtitle: `Spot ${formatUsd(entry.spot_price)} · SOTP Floor ${formatUsd(entry.sotp_floor_mtm)} (${formatPct(entry.margin_of_safety_pct, 1, true)})`,
        keywords: `${entry.ticker} ${entry.name} ${entry.sector} ${entry.naics}`,
        badge: entry.ticker.toUpperCase() === activeTicker.toUpperCase() ? "ACTIVE" : entry.exchange,
        action: () => {
          onSelectTicker(entry.ticker);
          onClose();
        },
      });
    }

    for (const mod of MODULE_ITEMS) {
      out.push({
        id: `tab-${mod.id}`,
        group: "Modules",
        title: mod.label,
        subtitle: mod.desc,
        keywords: `${mod.label} ${mod.desc} ${mod.id}`,
        badge: "TAB",
        action: () => {
          onSelectTab(mod.id);
          onClose();
        },
      });
    }

    out.push(
      {
        id: "calc-football",
        group: "Calculators",
        title: "8-Model Valuation Football Field & DCF",
        subtitle: "Compare SOTP, DCF, 52W Range, EV/EBIT, EV/Rev, P/FCF & NAV",
        keywords: "football field dcf wacc valuation sensitivity multiple",
        badge: "CALC",
        action: () => {
          onSelectTab("sotp");
          onClose();
        },
      },
      {
        id: "calc-ivcrush",
        group: "Calculators",
        title: "Earnings Event IV Crush Simulator",
        subtitle: "Straddle expected move, realized reaction & IV crush slider",
        keywords: "earnings iv crush straddle expected move simulator strategy",
        badge: "CALC",
        action: () => {
          onSelectTab("strategy");
          onClose();
        },
      },
      {
        id: "calc-compare",
        group: "Calculators",
        title: "2-Ticker Watchlist & Rebased Comparison",
        subtitle: "Side-by-side SOTP/GEX/Short% table + normalized 6M curve",
        keywords: "compare watchlist normalized curve rebased",
        badge: "MODAL",
        action: () => {
          onClose();
          onOpenWatchlistCompare();
        },
      },
      {
        id: "calc-copilot",
        group: "Calculators",
        title: `Ask AI Filing Copilot (${activeTicker})`,
        subtitle: "Grounded research assistant reading verified JSON & EDGAR snapshots",
        keywords: "ai copilot gemini assistant filings citations",
        badge: "AI",
        action: () => {
          onClose();
          onOpenCopilot();
        },
      },
    );

    for (const fl of filings.slice(0, 12)) {
      out.push({
        id: `filing-${fl.accession}`,
        group: "SEC Filings",
        title: `${activeTicker} Form ${fl.form} (${fl.filing_date})`,
        subtitle: `${fl.description || fl.primary_document} · ${fl.accession}`,
        keywords: `${fl.form} ${fl.filing_date} ${fl.accession} ${fl.description} sec edgar`,
        badge: fl.form,
        action: () => {
          window.open(fl.edgar_url, "_blank", "noopener,noreferrer");
          onClose();
        },
      });
    }

    return out;
  }, [tickers, activeTicker, filings, onSelectTicker, onSelectTab, onOpenWatchlistCompare, onOpenCopilot, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 18);
    return items.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        it.subtitle.toLowerCase().includes(q) ||
        it.keywords.toLowerCase().includes(q),
    );
  }, [items, query]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global Terminal Command Palette"
      data-testid="command-palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 pt-12 sm:pt-20 px-3 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-[#262C36] bg-[#111317] shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-[#1F242D] px-3.5 py-2.5 bg-[#090A0C]">
          <Search className="h-4 w-4 text-amber-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && filtered[0]) {
                e.preventDefault();
                filtered[0].action();
              }
            }}
            placeholder="Jump to ticker (GME, AAPL, MSTR, NVDA), tab, calculator, or SEC filing..."
            className="w-full bg-transparent text-xs sm:text-sm text-gray-100 placeholder:text-gray-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded-md border border-[#1F242D] bg-[#171B22] p-1 text-gray-400 hover:text-gray-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto divide-y divide-[#1F242D]/60 p-1.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs font-mono text-gray-500">
              No matching tickers, tabs, calculators, or filings for &quot;{query}&quot;.
            </div>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.action}
                className="w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-[#171B22] transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[#1F242D] bg-[#090A0C] text-amber-400">
                    {item.group === "Tickers" && <Layers className="h-3.5 w-3.5" />}
                    {item.group === "Modules" && <ArrowRight className="h-3.5 w-3.5" />}
                    {item.group === "Calculators" &&
                      (item.id === "calc-copilot" ? (
                        <Sparkles className="h-3.5 w-3.5" />
                      ) : (
                        <Calculator className="h-3.5 w-3.5" />
                      ))}
                    {item.group === "SEC Filings" && <FileText className="h-3.5 w-3.5" />}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-gray-100 group-hover:text-amber-300 truncate">
                      {item.title}
                    </div>
                    <div className="text-[11px] font-mono text-gray-400 truncate">
                      {item.subtitle}
                    </div>
                  </div>
                </div>
                {item.badge && (
                  <span className="shrink-0 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-mono text-amber-300">
                    {item.badge}
                  </span>
                )}
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#1F242D] bg-[#090A0C] px-3.5 py-1.5 text-[10px] font-mono text-gray-500">
          <span>Press Enter to run top match · Esc to close</span>
          <span>⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
