"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, ExternalLink, Send, Sparkles, X } from "lucide-react";
import type { ReadingLens, TickerBundle } from "@/types/terminal";
import { formatCompactNumber, formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { computeOptionsImpliedMove } from "@/lib/earnings";

interface CopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  bundle: TickerBundle | null;
  lens?: ReadingLens;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  citations?: Array<{ label: string; url?: string }>;
}

export function CopilotDrawer({ open, onClose, bundle, lens = "thesis" }: CopilotDrawerProps) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [modelName, setModelName] = useState<string>("gemini-4-hydrogen");
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);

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

  useEffect(() => {
    setMessages([]);
  }, [bundle?.ticker]);

  if (!open) return null;

  const ticker = bundle?.ticker ?? "GME";

  const runQuickAnswer = (kind: "sotp" | "gex" | "filings" | "earnings") => {
    if (!bundle) return;
    const m = bundle.market?.data;
    const s = bundle.sotp?.data;
    const o = bundle.options?.data;
    const f = bundle.fundamentals?.data;
    const mf = bundle.manifest?.manifest;
    const cikInt = mf ? String(Number(mf.cik)) : "";

    let qLabel = "";
    let answer = "";
    const citations: Array<{ label: string; url?: string }> = [];

    if (kind === "sotp") {
      qLabel = `Summarize ${ticker} Pro-Forma SOTP Floor & debt tranches.`;
      if (s) {
        const comps = s.components
          .map((c) => `• **${c.label}**: ${formatCompactUsd(c.mtm_value_usd, 2)} (${formatUsd(c.mtm_per_share)}/sh)`)
          .join("\n");
        const tranches = s.debt_items
          .map(
            (d) =>
              `• **${d.label}**: Par ${formatCompactUsd(d.adjusted_par_value_usd, 2)} · Status: \`${d.conversion_status ?? "DEBT"}\`${d.conversion_price ? ` (@ $${d.conversion_price})` : ""}`
          )
          .join("\n");
        answer = `**${ticker} SOTP Breakdown (${s.default_capital_structure} basis)**\nSpot: **${formatUsd(m?.quote.price ?? s.spot_price)}** · SOTP Floor: **${formatUsd(s.sotp_floor_mtm)}** (${formatPct(s.margin_of_safety_pct, 1, true)} MoS)\nDivisor: **${formatCompactNumber(s.shares_count, 2)} sh** (${s.shares_basis})\n\n${comps}\n\n**Debt & Senior Claims:**\n${tranches || "• None"}\n\n*Provenance: ${bundle.sotp?._meta.source} · Fetched ${bundle.sotp?._meta.fetched_at}*`;
        if (bundle.sotp?._meta.source_url) {
          citations.push({ label: "SEC XBRL SOTP", url: bundle.sotp._meta.source_url });
        }
      } else {
        answer = "SOTP snapshot is currently unavailable for this ticker.";
      }
    } else if (kind === "gex") {
      qLabel = `What are ${ticker} Net Dealer GEX, Gamma Flip, Call Wall & Put Wall?`;
      if (o) {
        const reg = o.summary.net_gex_total_usd >= 0 ? "Long Gamma (volatility-dampening)" : "Short Gamma (volatility-amplifying)";
        answer = `**${ticker} Options & Dealer Positioning**\n• **Net GEX**: ${formatCompactUsd(o.summary.net_gex_total_usd, 2)} (${reg})\n• **Zero-Gamma Flip**: ${o.summary.zero_gamma_flip ? formatUsd(o.summary.zero_gamma_flip) : "All +GEX across range"}\n• **Call Wall / Put Wall**: ${formatUsd(o.summary.call_wall)} / ${formatUsd(o.summary.put_wall)}\n• **Front ATM IV**: ${o.summary.front_atm_iv ? `${o.summary.front_atm_iv.toFixed(1)}%` : "—"} (Exp ${o.summary.front_expiry ?? "—"}, 1σ Move ±${o.summary.expected_move_pct ? `${o.summary.expected_move_pct.toFixed(2)}%` : "—"})\n• **P/C OI Ratio**: ${o.summary.put_call_oi_ratio?.toFixed(2) ?? "—"}\n\n*Provenance: ${bundle.options?._meta.source} · Fetched ${bundle.options?._meta.fetched_at}*`;
        if (bundle.options?._meta.source_url) {
          citations.push({ label: "Options Chain Snapshot", url: bundle.options._meta.source_url });
        }
      } else {
        answer = "Options quant snapshot unavailable.";
      }
    } else if (kind === "filings") {
      qLabel = `Show ${ticker} latest SEC filings & Form 4 insider activity.`;
      if (f) {
        const topFilings = f.filings
          .slice(0, 5)
          .map((x) => `• **Form ${x.form}** (${x.filing_date}) — \`${x.accession}\``)
          .join("\n");
        const topInsiders = f.insider_transactions
          .slice(0, 3)
          .map(
            (tx) =>
              `• **${tx.owner_name}** (${tx.transaction_date}): \`${tx.transaction_code}\` ${formatCompactNumber(tx.shares, 1)} sh @ ${tx.price_per_share ? formatUsd(tx.price_per_share) : "—"}`
          )
          .join("\n");
        answer = `**Latest SEC EDGAR Filings (CIK ${f.cik})**\n${topFilings || "• None recorded"}\n\n**Recent Form 4 Insiders**\n${topInsiders || "• None in recent Form 4 XMLs"}\n\n*Provenance: ${bundle.fundamentals?._meta.source} · Fetched ${bundle.fundamentals?._meta.fetched_at}*`;
        for (const fl of f.filings.slice(0, 2)) {
          citations.push({ label: `${fl.form} (${fl.filing_date})`, url: fl.edgar_url });
        }
        if (cikInt && f.filings[0]) {
          citations.push({ label: "EDGAR Browse", url: `https://www.sec.gov/edgar/browse/?CIK=${cikInt}` });
        }
      } else {
        answer = "SEC fundamentals snapshot unavailable.";
      }
    } else {
      qLabel = `What is the next earnings date and options-implied move for ${ticker}?`;
      const imp = computeOptionsImpliedMove(o, mf?.earnings?.next_earnings_date);
      const ec = mf?.earnings;
      answer = `**${ticker} Earnings Event Profile**\n• **Quarter / Date**: ${ec?.fiscal_quarter_label ?? "Next Report"} · **${ec?.next_earnings_date ?? "TBD"}**\n• **Consensus**: EPS ${ec?.consensus_eps !== null && ec?.consensus_eps !== undefined ? formatUsd(ec.consensus_eps) : "—"} · Rev ${formatCompactUsd(ec?.consensus_revenue_usd, 2)}\n• **Options-Implied 1σ Move**: ${imp ? `±${formatUsd(imp.expectedMoveUsd)} (±${imp.expectedMovePct.toFixed(2)}%) via ${imp.expiration} ATM $${imp.strike} straddle @ ${imp.atmIvPct.toFixed(1)}% IV` : "Options chain required"}\n\n*${ec?.source_note ?? "Derived from local manifest + yfinance options snapshot"}*`;
    }

    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", text: qLabel },
      { id: `a-${Date.now() + 1}`, role: "assistant", text: answer, citations },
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
      if (data.mode === "live") {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: data.answer,
            citations: (data.citations ?? []).slice(0, 4).map((c: { module: string; source_url: string }) => ({
              label: c.module,
              url: c.source_url,
            })),
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: data.message ?? "Gemini API unavailable — use the deterministic Quick-Answer Pills above.",
          },
        ]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: `Copilot request failed: ${err instanceof Error ? err.message : "Network error"}`,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Grounded AI Filing Copilot"
      data-testid="copilot-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-[#1F242D] bg-[#090A0C] shadow-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-[#1F242D] px-4 py-3 bg-[#111317]">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-4 w-4 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-gray-100 truncate">
                AI Filing Copilot · {ticker}
              </h2>
              <p className="text-[11px] font-mono text-gray-400 truncate">
                {modelName} · {lens === "quant" ? "Quant Mode" : "Thesis Mode"} · Grounded Snapshots
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Copilot"
            className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-1.5 text-gray-400 hover:text-gray-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Setup Required Banner when GEMINI_API_KEY is unset */}
        {configured === false && (
          <div
            data-testid="copilot-setup-banner"
            className="m-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-1.5"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span>Setup Required: Add free GEMINI_API_KEY in .env.local or Vercel</span>
            </div>
            <p className="text-[11px] text-amber-200/80 leading-relaxed">
              Get a free-tier Google AI Studio key for <code className="text-amber-100">{modelName}</code>. Until then, use the instant deterministic Quick-Answer Pills below grounded directly in live snapshots.
            </p>
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[11px] text-amber-300 hover:underline"
            >
              Google AI Studio Key <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        {/* Deterministic Local Quick-Answer Pills */}
        <div className="px-3 pt-2 pb-2 border-b border-[#1F242D] space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-gray-500">
            Deterministic Snapshot Quick-Answers (Zero Key Needed)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["sotp", "SOTP Breakdown"],
                ["gex", "GEX & Key Walls"],
                ["filings", "Latest SEC Filings"],
                ["earnings", "Earnings Implied Move"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => runQuickAnswer(k)}
                className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-mono text-amber-200 hover:bg-amber-500/20 cursor-pointer"
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* Message Transcript */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          {messages.length === 0 && (
            <div className="rounded-xl border border-[#1F242D] bg-[#111317] p-3 text-gray-400 leading-relaxed">
              Tap any quick-answer pill above or ask about <strong className="text-gray-200">{ticker}</strong> convertible notes, SOTP floor, Form 4 insiders, GEX dealer walls, or SEC 10-Q/8-K filings. Every answer cites verified local snapshots.
            </div>
          )}

          {messages.map((m) => (
            <div
              key={m.id}
              className={`rounded-xl p-3 space-y-2 ${
                m.role === "user"
                  ? "ml-6 bg-amber-500/15 border border-amber-500/30 text-amber-100"
                  : "mr-2 bg-[#111317] border border-[#1F242D] text-gray-200"
              }`}
            >
              <div className="whitespace-pre-wrap leading-relaxed">{m.text}</div>
              {m.citations && m.citations.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#1F242D]">
                  {m.citations.map((c, idx) =>
                    c.url ? (
                      <a
                        key={`${c.label}-${idx}`}
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded bg-[#090A0C] border border-[#1F242D] px-1.5 py-0.5 text-[10px] font-mono text-amber-300 hover:border-amber-500/50"
                      >
                        <span>{c.label}</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    ) : null
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Prompt Bar */}
        <form onSubmit={handleSubmit} className="border-t border-[#1F242D] p-3 bg-[#111317]">
          <div className="flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={`Ask about ${ticker} filings, SOTP, GEX...`}
              className="flex-1 rounded-lg border border-[#1F242D] bg-[#090A0C] px-3 py-2 text-xs text-gray-100 placeholder:text-gray-500 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !question.trim()}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/20 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/30 disabled:opacity-50 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
