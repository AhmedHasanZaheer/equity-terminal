"use client";

import React from "react";
import type { ReadingLens, TickerBundle } from "@/types/terminal";
import { formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import type { MonographViewId } from "./theme";
import { XRayTag } from "./XRayTag";

interface LivingThesisStripProps {
  bundle: TickerBundle;
  lens: ReadingLens;
  xrayMode: boolean;
  onJumpView: (view: MonographViewId) => void;
}

export function LivingThesisStrip({
  bundle,
  lens,
  xrayMode,
  onJumpView,
}: LivingThesisStripProps) {
  const spot = bundle.market?.data?.quote.price ?? bundle.sotp?.data?.spot_price ?? 0;
  const sotp = bundle.sotp?.data;
  const opts = bundle.options?.data;
  const manifest = bundle.manifest?.manifest;
  const si = bundle.marketStructure?.data?.short_interest;
  const company = manifest?.name ?? bundle.ticker;

  const opcoComp = sotp?.components.find((c) => c.id === "opco");
  const nonOpNetCash = sotp
    ? sotp.gross_assets_mtm_usd - (opcoComp?.mtm_value_usd ?? 0) - sotp.total_debt_adjusted_par_usd
    : 0;
  const marketCapEst = sotp && spot > 0 ? spot * sotp.shares_count : 0;
  const impliedOpcoEv = marketCapEst - nonOpNetCash;
  const impliedMultiple =
    sotp && sotp.opco_metric_ttm_usd > 0 && bundle.ticker.toUpperCase() !== "MSTR"
      ? impliedOpcoEv / sotp.opco_metric_ttm_usd
      : null;

  const netGex = opts?.summary.net_gex_total_usd ?? null;
  const gexRegime =
    netGex === null
      ? "Balanced Positioning"
      : netGex >= 0
        ? "Long Gamma (Pinning)"
        : "Short Gamma (Vol Amplification)";

  const mosPct = sotp && spot > 0 ? ((sotp.sotp_floor_mtm - spot) / spot) * 100 : null;

  return (
    <section
      data-testid="living-thesis-strip"
      className="border-b m-hairline bg-[var(--m-surface)]/55"
    >
      <div className="mx-auto max-w-[1460px] px-3 sm:px-6 py-3.5 space-y-2">
        {lens === "thesis" ? (
          <p className="font-editorial text-xl sm:text-2xl leading-snug text-[var(--m-ink)]">
            At <span className="font-mono-num text-lg sm:text-xl font-semibold">{formatUsd(spot)}</span>, the market
            values {company}&apos;s{" "}
            {impliedMultiple !== null ? (
              <>
                core operating business at{" "}
                <button
                  type="button"
                  onClick={() => onJumpView("valuation")}
                  className="inline-flex items-center rounded border border-[var(--m-border)] bg-[var(--m-surface-2)] px-1.5 py-0.5 font-mono-num text-xs sm:text-sm font-semibold text-[var(--m-accent)] hover:border-[var(--m-accent)] cursor-pointer align-baseline"
                >
                  {impliedMultiple.toFixed(1)}x {sotp?.opco_metric_name === "revenue_ttm" ? "Sales" : "EBIT"}
                </button>
              </>
            ) : (
              <>
                treasury stack at{" "}
                <button
                  type="button"
                  onClick={() => onJumpView("valuation")}
                  className="inline-flex items-center rounded border border-[var(--m-border)] bg-[var(--m-surface-2)] px-1.5 py-0.5 font-mono-num text-xs sm:text-sm font-semibold text-[var(--m-accent)] hover:border-[var(--m-accent)] cursor-pointer align-baseline"
                >
                  {mosPct !== null ? formatPct(-mosPct, 1, true) : "—"} mNAV Spread
                </button>
              </>
            )}{" "}
            against a{" "}
            <button
              type="button"
              onClick={() => onJumpView("valuation")}
              className="inline-flex items-center rounded border border-[var(--m-border)] bg-[var(--m-surface-2)] px-1.5 py-0.5 font-mono-num text-xs sm:text-sm font-semibold text-[var(--m-ink)] hover:border-[var(--m-accent)] cursor-pointer align-baseline"
            >
              {formatUsd(sotp?.sotp_floor_mtm)} SOTP Floor
            </button>
            , while options dealers sit{" "}
            <button
              type="button"
              onClick={() => onJumpView("options")}
              className={`inline-flex items-center rounded border border-[var(--m-border)] bg-[var(--m-surface-2)] px-1.5 py-0.5 font-mono-num text-xs sm:text-sm font-semibold hover:border-[var(--m-accent)] cursor-pointer align-baseline ${
                (netGex ?? 0) >= 0 ? "text-[var(--m-pos)]" : "text-[var(--m-neg)]"
              }`}
            >
              {formatCompactUsd(netGex, 1)} {gexRegime}
            </button>
            {opts?.summary.call_wall ? (
              <>
                {" "}
                with call resistance at{" "}
                <span className="font-mono-num text-base sm:text-lg font-semibold text-[var(--m-pos)]">
                  {formatUsd(opts.summary.call_wall, 0)}
                </span>
                .
              </>
            ) : (
              "."
            )}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs font-mono-num text-[var(--m-muted)]">
            <span>
              SPOT <strong className="text-[var(--m-ink)]">{formatUsd(spot)}</strong>
            </span>
            <button
              type="button"
              onClick={() => onJumpView("valuation")}
              className="hover:text-[var(--m-accent)] cursor-pointer"
            >
              PF_FLOOR <strong className="text-[var(--m-accent)]">{formatUsd(sotp?.sotp_floor_mtm)}</strong> (MoS{" "}
              {mosPct !== null ? formatPct(mosPct, 1, true) : "—"})
            </button>
            <button
              type="button"
              onClick={() => onJumpView("options")}
              className="hover:text-[var(--m-accent)] cursor-pointer"
            >
              NET_GEX{" "}
              <strong className={(netGex ?? 0) >= 0 ? "text-[var(--m-pos)]" : "text-[var(--m-neg)]"}>
                {formatCompactUsd(netGex, 2)}
              </strong>{" "}
              · WALLS P{formatUsd(opts?.summary.put_wall, 0)}/C{formatUsd(opts?.summary.call_wall, 0)}
              {opts?.summary.zero_gamma_flip ? ` · FLIP ${formatUsd(opts.summary.zero_gamma_flip)}` : ""}
            </button>
            <button
              type="button"
              onClick={() => onJumpView("market")}
              className="hover:text-[var(--m-accent)] cursor-pointer"
            >
              SI_FLOAT <strong className="text-[var(--m-ink)]">{si?.short_pct_float ? `${si.short_pct_float.toFixed(2)}%` : "—"}</strong>
            </button>
          </div>
        )}

        {xrayMode && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <XRayTag
              active={xrayMode}
              tag="CashAndCashEquivalentsAtCarryingValue + EquitySecuritiesFVNI"
              accession={bundle.fundamentals?._meta.filing_accession}
              timestamp={bundle.sotp?._meta.fetched_at}
              formula="Floor=(Cash+MktSec+MTM_Stakes+OpCo-AdjParDebt)/DEI_Shares"
            />
            <XRayTag
              active={xrayMode}
              tag="BSM_GEX_CHAIN"
              timestamp={bundle.options?._meta.fetched_at}
              formula="GEX=Sum(Gamma*OI*100*Spot^2*0.01*Sign)"
            />
          </div>
        )}
      </div>
    </section>
  );
}
