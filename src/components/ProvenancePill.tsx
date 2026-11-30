"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, FileText, Info, X, XCircle } from "lucide-react";
import type { ProvenanceMeta } from "@/types/terminal";
import { buildSecAccessionUrl, formatRelativeAge } from "@/lib/format";

export interface ProvenanceInspectTarget {
  label: string;
  meta: ProvenanceMeta;
  cik?: string;
}

interface ProvenancePillProps {
  label: string;
  meta: ProvenanceMeta | null | undefined;
  cik?: string;
  onInspect: (target: ProvenanceInspectTarget) => void;
  compact?: boolean;
}

export function ProvenancePill({ label, meta, cik, onInspect, compact = false }: ProvenancePillProps) {
  if (!meta) {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-slate-700/70 bg-slate-900/80 px-2 py-0.5 text-[11px] font-mono text-slate-400">
        <Clock className="h-3 w-3" />
        PENDING
      </span>
    );
  }

  const badgeStyle =
    meta.status === "LIVE"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:border-emerald-400/60"
      : meta.status === "STALE" || meta.status === "STALE_FALLBACK"
      ? "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:border-amber-400/70"
      : "border-rose-500/40 bg-rose-500/15 text-rose-300 hover:border-rose-400/70";

  const Icon =
    meta.status === "LIVE"
      ? CheckCircle2
      : meta.status === "STALE" || meta.status === "STALE_FALLBACK"
      ? AlertTriangle
      : XCircle;

  return (
    <button
      type="button"
      onClick={() => onInspect({ label, meta, cik })}
      title={`Inspect data provenance for ${label}`}
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-mono transition-colors cursor-pointer ${badgeStyle}`}
    >
      <Icon className="h-3 w-3 shrink-0" />
      <span className="font-semibold tracking-wide">{meta.status}</span>
      {!compact && (
        <span className="text-slate-400 hidden sm:inline">
          · {formatRelativeAge(meta.fetched_at)}
        </span>
      )}
    </button>
  );
}

interface ProvenanceDrawerProps {
  target: ProvenanceInspectTarget | null;
  onClose: () => void;
}

export function ProvenanceDrawer({ target, onClose }: ProvenanceDrawerProps) {
  if (!target) return null;
  const { label, meta, cik } = target;

  const statusTone =
    meta.status === "LIVE"
      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
      : meta.status === "STALE" || meta.status === "STALE_FALLBACK"
      ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
      : "bg-rose-500/15 text-rose-300 border-rose-500/40";

  const secAccessionUrl =
    cik && meta.filing_accession ? buildSecAccessionUrl(cik, meta.filing_accession) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Data Provenance Inspector"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-[#262C36] bg-[#111317] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#1F242D] px-5 py-3.5 bg-[#090A0C]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Info className="h-4 w-4 text-amber-400 shrink-0" />
            <h3 className="text-sm font-semibold text-gray-100 truncate">
              Provenance Inspector · {label}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close provenance inspector"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono font-semibold ${statusTone}`}>
              {meta.status}
            </span>
            <span className="font-mono text-slate-400">
              Snapshot age: <strong className="text-slate-200">{formatRelativeAge(meta.fetched_at)}</strong>
            </span>
          </div>

          {(meta.status === "STALE" || meta.status === "STALE_FALLBACK" || meta.status === "UNAVAILABLE") && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Upstream Fetch Degradation Notice
              </div>
              <p className="font-mono text-[11px] break-all">
                {meta.stale_reason || "Last upstream refresh attempt failed; prior snapshot preserved."}
              </p>
              {meta.last_attempted_at && (
                <p className="text-[11px] text-amber-300/80 font-mono">
                  Last attempt: {meta.last_attempted_at}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#1F242D] bg-[#090A0C] p-3.5">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">Upstream Source</div>
              <div className="text-slate-200 font-medium">{meta.source}</div>
            </div>

            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">Verification URL</div>
              <a
                href={meta.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 font-mono break-all"
              >
                <span>{meta.source_url}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">Fetched At (UTC)</div>
                <div className="font-mono text-slate-200">{meta.fetched_at}</div>
              </div>
              {meta.filing_accession && (
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">SEC Filing Accession</div>
                  {secAccessionUrl ? (
                    <a
                      href={secAccessionUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-amber-400 hover:text-amber-300"
                    >
                      <FileText className="h-3 w-3 shrink-0" />
                      <span>{meta.filing_accession}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  ) : (
                    <div className="font-mono text-slate-200">{meta.filing_accession}</div>
                  )}
                </div>
              )}
            </div>

            {meta.formula_notes && (
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-0.5">
                  Methodology & Formula Notes
                </div>
                <p className="text-slate-300 leading-relaxed">{meta.formula_notes}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
