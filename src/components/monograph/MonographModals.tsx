"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  ExternalLink,
  FileText,
  GitCompare,
  Layers,
  Moon,
  ScanLine,
  Search,
  Send,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import type { EChartsCoreOption } from "echarts";
import type {
  MarketSnapshot,
  ReadingLens,
  RegistryEntry,
  SecFilingRecord,
  SotpSnapshot,
  TickerBundle,
} from "@/types/terminal";
import { computeOptionsImpliedMove } from "@/lib/earnings";
import { formatCompactNumber, formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { EChartBox } from "../charts/EChartBox";
import { getMonographPalette, type MonographTheme, type MonographViewId } from "./theme";

/* -------------------------------------------------------------------------- */
/* Command Palette (Cmd+K / Ctrl+K)                                           */
/* -------------------------------------------------------------------------- */

interface MonographCommandPaletteProps {
  open: boolean;
  onClose: () => void;
  tickers: RegistryEntry[];
  activeTicker: string;
  filings: SecFilingRecord[];
  theme: MonographTheme;
  xrayMode: boolean;
  onSelectTicker: (ticker: string) => void;
  onSelectView: (view: MonographViewId) => void;
  onToggleTheme: () => void;
  onToggleXray: () => void;
  onOpenCompare: () => void;
  onOpenCopilot: () => void;
  onSwitchToV3: () => void;
}

export function MonographCommandPalette({
  open,
  onClose,
  tickers,
  activeTicker,
  filings,
  theme,
  xrayMode,
  onSelectTicker,
  onSelectView,
  onToggleTheme,
  onToggleXray,
  onOpenCompare,
  onOpenCopilot,
  onSwitchToV3,
}: MonographCommandPaletteProps) {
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

  const items = useMemo(() => {
    const out: Array<{
      id: string;
      kind: "ticker" | "view" | "tool" | "filing";
      title: string;
      subtitle: string;
      badge: string;
      action: () => void;
    }> = [];

    for (const entry of tickers) {
      out.push({
        id: `t-${entry.ticker}`,
        kind: "ticker",
        title: `${entry.ticker} — ${entry.name}`,
        subtitle: `Spot ${formatUsd(entry.spot_price)} · SOTP Floor ${formatUsd(entry.sotp_floor_mtm)} (${formatPct(entry.margin_of_safety_pct ?? 0, 1, true)})`,
        badge: entry.ticker.toUpperCase() === activeTicker.toUpperCase() ? "ACTIVE" : entry.exchange,
        action: () => {
          onSelectTicker(entry.ticker);
          onClose();
        },
      });
    }

    const views: Array<{ id: MonographViewId; label: string; desc: string }> = [
      { id: "desk", label: "Desk Canvas (Chart + Butterfly Effect)", desc: "Candles, Oscillators & Causality Simulator" },
      { id: "gravity", label: "3D Market Gravity Field", desc: "WebGL Call/Put/Convert Planes & SOTP Bedrock" },
      { id: "valuation", label: "Valuation Dossier (Football Field & DCF)", desc: "8-Model Football Field, DCF & Convertible Schedule" },
      { id: "options", label: "Options, GEX & Earnings IV Crush", desc: "Dealer Exposure, Strike OI Deltas & Earnings Simulator" },
      { id: "market", label: "Market Structure & Ownership", desc: "Tension Gauge, Float Ring, 13F/Mutual Funds & FTD T+35" },
      { id: "filings", label: "Filings, Margins, Supply Chain & News", desc: "8Q Rev/Margin, EPS Surprise, Sankey, Insiders & RSS" },
    ];
    for (const v of views) {
      out.push({
        id: `v-${v.id}`,
        kind: "view",
        title: v.label,
        subtitle: v.desc,
        badge: "VIEW",
        action: () => {
          onSelectView(v.id);
          onClose();
        },
      });
    }

    out.push(
      {
        id: "cmd-theme",
        kind: "tool",
        title: `Switch Theme -> ${theme === "paper" ? "Obsidian Ink" : "Paper Daylight"}`,
        subtitle: "Toggle architectural Paper Daylight (#F6F4EF) vs Obsidian Ink (#090A0C)",
        badge: "THEME",
        action: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: "cmd-xray",
        kind: "tool",
        title: `${xrayMode ? "Disable" : "Enable"} Blueprint X-Ray Provenance`,
        subtitle: "Reveal inline XBRL tags, SEC accessions & CUSIPs across figures",
        badge: "X-RAY",
        action: () => {
          onToggleXray();
          onClose();
        },
      },
      {
        id: "cmd-compare",
        kind: "tool",
        title: "Watchlist & Compare 2 Tickers",
        subtitle: "Side-by-side comparison + Normalized 6M curve (Rebased = 100)",
        badge: "COMPARE",
        action: () => {
          onClose();
          onOpenCompare();
        },
      },
      {
        id: "cmd-copilot",
        kind: "tool",
        title: `Open Grounded Copilot (${activeTicker})`,
        subtitle: "Ask questions strictly grounded in verified JSON & EDGAR snapshots",
        badge: "AI",
        action: () => {
          onClose();
          onOpenCopilot();
        },
      },
      {
        id: "cmd-v3",
        kind: "tool",
        title: "Switch Shell -> v3.0 Classic Terminal",
        subtitle: "Revert side-by-side to the Obsidian/Amber v3.0 layout (?ui=v3)",
        badge: "SHELL",
        action: () => {
          onClose();
          onSwitchToV3();
        },
      },
    );

    for (const fl of filings.slice(0, 10)) {
      out.push({
        id: `f-${fl.accession}`,
        kind: "filing",
        title: `${activeTicker} Form ${fl.form} (${fl.filing_date})`,
        subtitle: `${fl.description || fl.primary_document} · ${fl.accession}`,
        badge: fl.form,
        action: () => {
          window.open(fl.edgar_url, "_blank", "noopener,noreferrer");
          onClose();
        },
      });
    }

    return out;
  }, [tickers, activeTicker, filings, theme, xrayMode, onSelectTicker, onSelectView, onToggleTheme, onToggleXray, onOpenCompare, onOpenCopilot, onSwitchToV3, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 16);
    return items.filter(
      (i) => i.title.toLowerCase().includes(q) || i.subtitle.toLowerCase().includes(q),
    );
  }, [items, query]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Monograph Command Palette"
      data-testid="monograph-command-palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-12 sm:pt-20 px-3 backdrop-blur-xs"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-lg border m-surface shadow-2xl">
        <div className="flex items-center gap-2.5 border-b m-hairline px-3.5 py-2.5 m-surface-alt">
          <Search className="h-4 w-4 text-[var(--m-accent)] shrink-0" />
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
            placeholder="Jump ticker, view, calculator, theme, X-Ray, or SEC filing..."
            className="w-full bg-transparent text-xs sm:text-sm text-[var(--m-ink)] placeholder:text-[var(--m-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded border m-surface p-1 text-[var(--m-muted)] hover:text-[var(--m-ink)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="max-h-[62vh] overflow-y-auto divide-y m-hairline p-1.5">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.action}
              className="w-full flex items-center justify-between gap-3 rounded px-3 py-2 text-left hover:bg-[var(--m-surface-2)] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border m-hairline text-[var(--m-accent)]">
                  {item.kind === "ticker" && <Layers className="h-3.5 w-3.5" />}
                  {item.kind === "view" && <ArrowRight className="h-3.5 w-3.5" />}
                  {item.kind === "filing" && <FileText className="h-3.5 w-3.5" />}
                  {item.kind === "tool" &&
                    (item.id === "cmd-theme" ? (
                      theme === "paper" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />
                    ) : item.id === "cmd-xray" ? (
                      <ScanLine className="h-3.5 w-3.5" />
                    ) : (
                      <Calculator className="h-3.5 w-3.5" />
                    ))}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--m-ink)] truncate">{item.title}</div>
                  <div className="text-[11px] font-mono text-[var(--m-muted)] truncate">{item.subtitle}</div>
                </div>
              </div>
              <span className="shrink-0 rounded border border-[var(--m-border)] bg-[var(--m-accent-soft)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--m-accent)]">
                {item.badge}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Watchlist & Compare 2 Modal                                                */
/* -------------------------------------------------------------------------- */

interface MonographWatchlistModalProps {
  open: boolean;
  onClose: () => void;
  entries: RegistryEntry[];
  activeTicker: string;
  theme: MonographTheme;
  onSelectTicker: (ticker: string) => void;
}

export function MonographWatchlistModal({
  open,
  onClose,
  entries,
  activeTicker,
  theme,
  onSelectTicker,
}: MonographWatchlistModalProps) {
  const pal = useMemo(() => getMonographPalette(theme), [theme]);
  const [mode, setMode] = useState<"screener" | "compare">("screener");
  const [tickerA, setTickerA] = useState(activeTicker || "GME");
  const [tickerB, setTickerB] = useState(() => entries.find((e) => e.ticker !== activeTicker)?.ticker ?? "NVDA");
  const [compareData, setCompareData] = useState<{
    a: { market: MarketSnapshot | null; sotp: SotpSnapshot | null } | null;
    b: { market: MarketSnapshot | null; sotp: SotpSnapshot | null } | null;
  }>({ a: null, b: null });

  useEffect(() => {
    if (!open || mode !== "compare") return;
    let cancelled = false;
    const loadOne = async (sym: string) => {
      const slug = sym.toLowerCase();
      const [market, sotp] = await Promise.all([
        fetch(`/data/${slug}/market.json`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch(`/data/${slug}/sotp.json`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      return { market, sotp };
    };
    Promise.all([loadOne(tickerA), loadOne(tickerB)]).then(([a, b]) => {
      if (!cancelled) setCompareData({ a, b });
    });
    return () => {
      cancelled = true;
    };
  }, [open, mode, tickerA, tickerB]);

  const compareOption = useMemo<EChartsCoreOption>(() => {
    const hA = compareData.a?.market?.data?.history.slice(-126) ?? [];
    const hB = compareData.b?.market?.data?.history.slice(-126) ?? [];
    if (hA.length < 2 || hB.length < 2) return {};
    const mapB = new Map(hB.map((pt) => [pt.time, pt.close]));
    const aligned = hA
      .filter((pt) => mapB.has(pt.time) && pt.close > 0 && (mapB.get(pt.time) ?? 0) > 0)
      .map((pt) => ({ time: pt.time, a: pt.close, b: mapB.get(pt.time)! }));
    if (aligned.length < 2) return {};
    const bA = aligned[0].a;
    const bB = aligned[0].b;
    return {
      backgroundColor: pal.surface,
      tooltip: {
        trigger: "axis",
        backgroundColor: pal.tooltipBg,
        borderColor: pal.tooltipBorder,
        textStyle: { color: pal.tooltipText, fontSize: 11 },
      },
      legend: { top: 0, textStyle: { color: pal.muted, fontSize: 11 } },
      grid: { left: 46, right: 16, top: 30, bottom: 24 },
      xAxis: {
        type: "category",
        data: aligned.map((p) => p.time.slice(5)),
        axisLabel: { color: pal.muted, fontSize: 10 },
        axisLine: { lineStyle: { color: pal.border } },
      },
      yAxis: {
        type: "value",
        scale: true,
        axisLabel: { color: pal.muted, fontSize: 10 },
        splitLine: { lineStyle: { color: pal.grid } },
      },
      series: [
        {
          name: `${tickerA} (Base 100)`,
          type: "line",
          showSymbol: false,
          lineStyle: { width: 2.2, color: pal.accent },
          data: aligned.map((p) => Number(((p.a / bA) * 100).toFixed(2))),
        },
        {
          name: `${tickerB} (Base 100)`,
          type: "line",
          showSymbol: false,
          lineStyle: { width: 2.2, color: pal.pos },
          data: aligned.map((p) => Number(((p.b / bB) * 100).toFixed(2))),
        },
      ],
    };
  }, [compareData, tickerA, tickerB, pal]);

  if (!open) return null;
  const entryA = entries.find((e) => e.ticker.toUpperCase() === tickerA.toUpperCase()) ?? entries[0];
  const entryB = entries.find((e) => e.ticker.toUpperCase() === tickerB.toUpperCase()) ?? entries[1] ?? entries[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Monograph Watchlist & Compare"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-6"
    >
      <div className="w-full max-w-4xl rounded-lg border m-surface shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b m-hairline px-4 py-3 m-surface-alt">
          <div>
            <h2 className="font-editorial text-2xl text-[var(--m-ink)]">Watchlist & Relative Compare</h2>
            <p className="text-[11px] font-mono text-[var(--m-muted)]">
              Screen live SOTP/GEX regimes or rebase two tickers to 100
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded border m-surface p-0.5 text-[11px] font-mono">
              <button
                type="button"
                onClick={() => setMode("screener")}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  mode === "screener"
                    ? "bg-[var(--m-accent-soft)] text-[var(--m-accent)] font-semibold"
                    : "text-[var(--m-muted)]"
                }`}
              >
                Screener
              </button>
              <button
                type="button"
                onClick={() => setMode("compare")}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded cursor-pointer ${
                  mode === "compare"
                    ? "bg-[var(--m-accent-soft)] text-[var(--m-accent)] font-semibold"
                    : "text-[var(--m-muted)]"
                }`}
              >
                <GitCompare className="h-3 w-3" /> Compare 2
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close watchlist"
              className="rounded border m-surface p-1.5 text-[var(--m-muted)] hover:text-[var(--m-ink)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-4 space-y-4">
          {mode === "compare" ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  aria-label="Primary Ticker"
                  value={tickerA}
                  onChange={(e) => setTickerA(e.target.value)}
                  className="rounded border m-surface px-3 py-2 text-xs font-mono text-[var(--m-ink)]"
                >
                  {entries.map((e) => (
                    <option key={e.ticker} value={e.ticker}>
                      {e.ticker} — {e.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Comparison Ticker"
                  value={tickerB}
                  onChange={(e) => setTickerB(e.target.value)}
                  className="rounded border m-surface px-3 py-2 text-xs font-mono text-[var(--m-ink)]"
                >
                  {entries.map((e) => (
                    <option key={e.ticker} value={e.ticker}>
                      {e.ticker} — {e.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="rounded border m-surface p-3">
                <EChartBox option={compareOption} height={240} />
              </div>
              {entryA && entryB && (
                <div className="overflow-x-auto rounded border m-surface">
                  <table className="w-full text-xs font-mono-num">
                    <thead className="border-b m-hairline text-[10px] uppercase text-[var(--m-muted)]">
                      <tr>
                        <th className="py-2 px-3 text-left font-sans">Metric</th>
                        <th className="py-2 px-3 text-right text-[var(--m-accent)]">{entryA.ticker}</th>
                        <th className="py-2 px-3 text-right text-[var(--m-pos)]">{entryB.ticker}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y m-hairline">
                      <tr>
                        <td className="py-2 px-3 font-sans">Spot</td>
                        <td className="py-2 px-3 text-right">{formatUsd(entryA.spot_price)}</td>
                        <td className="py-2 px-3 text-right">{formatUsd(entryB.spot_price)}</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">SOTP Floor</td>
                        <td className="py-2 px-3 text-right">{formatUsd(entryA.sotp_floor_mtm)}</td>
                        <td className="py-2 px-3 text-right">{formatUsd(entryB.sotp_floor_mtm)}</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">Net Dealer GEX</td>
                        <td className="py-2 px-3 text-right">{formatCompactUsd(entryA.net_gex_total_usd, 1)}</td>
                        <td className="py-2 px-3 text-right">{formatCompactUsd(entryB.net_gex_total_usd, 1)}</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans">Short % Float</td>
                        <td className="py-2 px-3 text-right">{entryA.short_pct_float ? `${entryA.short_pct_float.toFixed(2)}%` : "—"}</td>
                        <td className="py-2 px-3 text-right">{entryB.short_pct_float ? `${entryB.short_pct_float.toFixed(2)}%` : "—"}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left font-mono-num">
                <thead className="border-b m-hairline text-[10px] uppercase text-[var(--m-muted)]">
                  <tr>
                    <th className="py-2 pr-3 font-sans">Issuer</th>
                    <th className="py-2 pr-3 text-right">Spot</th>
                    <th className="py-2 pr-3 text-right">SOTP Floor</th>
                    <th className="py-2 pr-3 text-right">Net GEX</th>
                    <th className="py-2 text-right">Short % Float</th>
                  </tr>
                </thead>
                <tbody className="divide-y m-hairline">
                  {entries.map((e) => (
                    <tr
                      key={e.ticker}
                      onClick={() => {
                        onSelectTicker(e.ticker);
                        onClose();
                      }}
                      className="cursor-pointer hover:bg-[var(--m-surface-2)]"
                    >
                      <td className="py-2.5 pr-3 font-sans">
                        <span className="font-mono font-bold text-[var(--m-accent)]">{e.ticker}</span>{" "}
                        <span className="text-[var(--m-muted)]">{e.name}</span>
                      </td>
                      <td className="py-2.5 pr-3 text-right">{formatUsd(e.spot_price)}</td>
                      <td className="py-2.5 pr-3 text-right">{formatUsd(e.sotp_floor_mtm)}</td>
                      <td className="py-2.5 pr-3 text-right">{formatCompactUsd(e.net_gex_total_usd, 1)}</td>
                      <td className="py-2.5 text-right">{e.short_pct_float ? `${e.short_pct_float.toFixed(2)}%` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Grounded AI Filing Copilot Drawer                                          */
/* -------------------------------------------------------------------------- */

interface MonographCopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  bundle: TickerBundle | null;
  lens: ReadingLens;
}

export function MonographCopilotDrawer({
  open,
  onClose,
  bundle,
  lens,
}: MonographCopilotDrawerProps) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [modelName, setModelName] = useState("gemini-4-hydrogen");
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<Array<{ id: string; role: "user" | "assistant"; text: string }>>([]);

  useEffect(() => {
    if (!open) return;
    fetch("/api/copilot", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { configured?: boolean; model?: string }) => {
        setConfigured(Boolean(d.configured));
        if (d.model) setModelName(d.model);
      })
      .catch(() => setConfigured(false));
  }, [open]);

  if (!open) return null;
  const ticker = bundle?.ticker ?? "GME";

  const quickSummary = (kind: "sotp" | "gex" | "earnings") => {
    if (!bundle) return;
    let answer = "";
    if (kind === "sotp" && bundle.sotp?.data) {
      const s = bundle.sotp.data;
      answer = `${ticker} SOTP Floor: ${formatUsd(s.sotp_floor_mtm)} (${s.default_capital_structure}) on ${formatCompactNumber(s.shares_count, 2)} shares · Pro-Forma Debt ${formatCompactUsd(s.total_debt_adjusted_par_usd, 2)}.`;
    } else if (kind === "gex" && bundle.options?.data) {
      const o = bundle.options.data.summary;
      answer = `${ticker} Net GEX: ${formatCompactUsd(o.net_gex_total_usd, 2)} · Call Wall ${formatUsd(o.call_wall)} · Put Wall ${formatUsd(o.put_wall)} · Front IV ${o.front_atm_iv?.toFixed(1) ?? "—"}%.`;
    } else {
      const imp = computeOptionsImpliedMove(bundle.options?.data, bundle.manifest?.manifest?.earnings?.next_earnings_date);
      answer = imp
        ? `Next Earnings (${bundle.manifest?.manifest?.earnings?.next_earnings_date ?? "TBD"}): Options imply ±${formatUsd(imp.expectedMoveUsd)} (±${imp.expectedMovePct.toFixed(2)}%) via ${imp.expiration} $${imp.strike} straddle.`
        : "Earnings straddle data unavailable.";
    }
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", text: `Quick check: ${kind.toUpperCase()}` },
      { id: `a-${Date.now() + 1}`, role: "assistant", text: answer },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || sending) return;
    setQuestion("");
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text: q }]);
    setSending(true);
    try {
      const res = await fetch("/api/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticker, question: q, lens }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: data.mode === "live" ? data.answer : data.message ?? "Configure GEMINI_API_KEY for free-form AI.",
        },
      ]);
    } catch {
      setMessages((prev) => [...prev, { id: `a-${Date.now()}`, role: "assistant", text: "Copilot request failed." }]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Monograph AI Copilot"
      className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l m-surface shadow-2xl">
        <div className="flex items-center justify-between border-b m-hairline px-4 py-3 m-surface-alt">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--m-pos)]" />
            <div>
              <h2 className="font-editorial text-xl text-[var(--m-ink)]">Copilot · {ticker}</h2>
              <p className="text-[10px] font-mono text-[var(--m-muted)]">
                {modelName} · {lens.toUpperCase()} lens
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Copilot"
            className="rounded border m-surface p-1 text-[var(--m-muted)] hover:text-[var(--m-ink)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {configured === false && (
          <div className="m-3 rounded border border-[var(--m-accent)] bg-[var(--m-accent-soft)] p-2.5 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--m-accent)]">
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Optional: Set free GEMINI_API_KEY</span>
            </div>
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-mono underline text-[var(--m-ink)]"
            >
              Google AI Studio <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        <div className="px-3 py-2 border-b m-hairline flex flex-wrap gap-1.5">
          {(["sotp", "gex", "earnings"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => quickSummary(k)}
              className="rounded border m-surface-alt px-2 py-1 text-[11px] font-mono text-[var(--m-ink)] hover:border-[var(--m-accent)] cursor-pointer uppercase"
            >
              {k} Snapshot
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`rounded border p-2.5 whitespace-pre-wrap leading-relaxed ${
                m.role === "user" ? "ml-6 m-surface-alt" : "mr-2 m-surface"
              }`}
            >
              {m.text}
            </div>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="border-t m-hairline p-3 m-surface-alt flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={`Ask about ${ticker} filings, SOTP, GEX...`}
            className="flex-1 rounded border m-surface px-3 py-1.5 text-xs text-[var(--m-ink)] focus:outline-none focus:border-[var(--m-accent)]"
          />
          <button
            type="submit"
            disabled={sending || !question.trim()}
            className="rounded border border-[var(--m-accent)] bg-[var(--m-accent)] px-3 py-1.5 text-white cursor-pointer disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
}
