"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink, Newspaper, TrendingDown, TrendingUp } from "lucide-react";
import type { EChartsCoreOption } from "echarts";
import type { CatalystTimelineItem, ReadingLens, TickerBundle } from "@/types/terminal";
import { formatCompactNumber, formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { buildMobileSotpBridgeRows, computeOverviewTreasurySummary } from "@/lib/sotp";
import { computeTechnicalScorecard } from "@/lib/technicals";
import { ProvenancePill, type ProvenanceInspectTarget } from "../ProvenancePill";
import { PriceActionChart } from "../charts/PriceActionChart";
import { EChartBox } from "../charts/EChartBox";

interface OverviewTabProps {
  bundle: TickerBundle;
  lens?: ReadingLens;
  onInspectProvenance: (target: ProvenanceInspectTarget) => void;
  onJumpTab: (tab: "sotp" | "options" | "surface" | "structure" | "strategy" | "fundamentals") => void;
}

export function OverviewTab({ bundle, lens = "thesis", onInspectProvenance, onJumpTab }: OverviewTabProps) {
  const { manifest, market, fundamentals, sotp, options, marketStructure, news } = bundle;
  const mData = market?.data;
  const sData = sotp?.data;
  const oData = options?.data;
  const fData = fundamentals?.data;
  const msData = marketStructure?.data;
  const cik = manifest?.manifest.cik;

  const [isMobileViewport, setIsMobileViewport] = useState<boolean | null>(null);
  const [newsFilter, setNewsFilter] = useState<"All" | CatalystTimelineItem["tag"]>("All");

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const treasury = useMemo(() => (sData ? computeOverviewTreasurySummary(sData) : null), [sData]);
  const mobileBridgeRows = useMemo(() => (sData ? buildMobileSotpBridgeRows(sData) : []), [sData]);
  const scorecard = useMemo(() => computeTechnicalScorecard(mData?.history ?? []), [mData?.history]);
  const filteredNews = useMemo(() => {
    const items = news?.data ?? [];
    if (newsFilter === "All") return items.slice(0, 12);
    return items.filter((item) => item.tag === newsFilter).slice(0, 12);
  }, [news?.data, newsFilter]);

  const latestShort = msData?.short_volume.days.at(-1);
  const latestAts = msData?.ats_dark_pools.weekly_totals.at(-1);

  const sankeyOption = useMemo<EChartsCoreOption>(() => {
    if (!sData || sData.sankey_links.length === 0) {
      return { title: { text: "No SOTP Flow Available", textStyle: { color: "#6B7280", fontSize: 12 } } };
    }
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "item",
        backgroundColor: "#111317",
        borderColor: "#262C36",
        textStyle: { color: "#F3F4F6", fontSize: 12 },
        formatter: (p: { name?: string; value?: number }) =>
          `${p.name ?? ""}: <b>$${(p.value ?? 0).toLocaleString()}M</b>`,
      },
      series: [
        {
          type: "sankey",
          animation: false,
          layout: "none",
          emphasis: { focus: "adjacency" },
          left: 6,
          right: 162,
          top: 24,
          bottom: 12,
          nodeWidth: 14,
          nodeGap: 12,
          label: { color: "#D1D5DB", fontSize: 10, fontFamily: "var(--font-jetbrains-mono)" },
          levels: [
            { depth: 0, label: { position: "right" } },
            { depth: 1, label: { position: "top", distance: 6 } },
            { depth: 2, label: { position: "right" } },
          ],
          lineStyle: { color: "gradient", curveness: 0.45, opacity: 0.4 },
          itemStyle: { borderWidth: 1, borderColor: "#1F242D" },
          data: sData.sankey_nodes.map((n) => ({
            name: n.name,
            itemStyle: {
              color: n.name.includes("Debt")
                ? "#F43F5E"
                : n.name.includes("Floor")
                ? "#10B981"
                : n.name.includes("Gross")
                ? "#FBBF24"
                : "#F59E0B",
            },
          })),
          links: sData.sankey_links,
        },
      ],
    };
  }, [sData]);

  return (
    <div className="space-y-4">
      {/* Executive KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2.5">
        <KpiCard
          label="Spot / 52W Range"
          value={formatUsd(mData?.quote.price)}
          sub={
            mData?.quote.fifty_two_week_low && mData?.quote.fifty_two_week_high
              ? `${formatUsd(mData.quote.fifty_two_week_low, 0)}–${formatUsd(mData.quote.fifty_two_week_high, 0)}`
              : "2Y Range"
          }
          tone={(mData?.quote.change ?? 0) >= 0 ? "emerald" : "rose"}
        />
        <KpiCard
          label="SOTP Floor (MTM)"
          value={formatUsd(sData?.sotp_floor_mtm)}
          sub={sData ? `MoS ${formatPct(sData.margin_of_safety_pct, 1, true)}` : "—"}
          tone={sData && sData.margin_of_safety_pct >= 0 ? "emerald" : "cyan"}
          onClick={() => onJumpTab("sotp")}
        />
        <KpiCard
          label="Net Dealer GEX"
          value={formatCompactUsd(oData?.summary.net_gex_total_usd, 1)}
          sub={
            oData?.summary.net_gex_total_usd !== undefined
              ? oData.summary.net_gex_total_usd >= 0
                ? "Long Gamma (Dampened)"
                : "Short Gamma (Vol Amp)"
              : "—"
          }
          tone={
            oData?.summary.net_gex_total_usd !== undefined && oData.summary.net_gex_total_usd >= 0
              ? "emerald"
              : "rose"
          }
          onClick={() => onJumpTab("options")}
        />
        <KpiCard
          label="Gamma Flip / Walls"
          value={
            oData?.summary.zero_gamma_flip ? formatUsd(oData.summary.zero_gamma_flip) : "All +GEX"
          }
          sub={
            oData
              ? `P ${formatUsd(oData.summary.put_wall, 0)} · C ${formatUsd(oData.summary.call_wall, 0)}`
              : "—"
          }
          tone="amber"
          onClick={() => onJumpTab("options")}
        />
        <KpiCard
          label={`Exp Move (${oData?.summary.front_dte ?? "—"}d)`}
          value={oData?.summary.expected_move_usd ? `±${formatUsd(oData.summary.expected_move_usd)}` : "—"}
          sub={
            oData?.summary.expected_move_pct ? `±${oData.summary.expected_move_pct.toFixed(2)}% (1σ)` : "—"
          }
          tone="slate"
        />
        <KpiCard
          label="Front ATM IV"
          value={oData?.summary.front_atm_iv ? `${oData.summary.front_atm_iv.toFixed(1)}%` : "—"}
          sub={
            oData?.summary.put_call_oi_ratio !== null && oData?.summary.put_call_oi_ratio !== undefined
              ? `P/C OI ${oData.summary.put_call_oi_ratio.toFixed(2)}`
              : "—"
          }
          tone="cyan"
          onClick={() => onJumpTab("surface")}
        />
        <KpiCard
          label="FINRA Short Vol %"
          value={latestShort ? `${latestShort.short_pct.toFixed(1)}%` : "—"}
          sub={latestAts ? `ATS ${formatCompactNumber(latestAts.total_shares, 1)}/wk` : "—"}
          tone="amber"
          onClick={() => onJumpTab("structure")}
        />
        <KpiCard
          label="Gross Cash & Inv"
          value={treasury ? formatCompactUsd(treasury.grossCashAndInvUsd, 2) : "—"}
          sub={treasury ? `${treasury.debtLabel} ${formatCompactUsd(treasury.activeDebtParUsd, 2)}` : "—"}
          tone="slate"
          onClick={() => onJumpTab("sotp")}
        />
      </div>

      {/* Main Bento Grid: Price Chart + SOTP Sankey & Filings */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <section className="xl:col-span-8 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-gray-100">
                Price Action & Structural Gamma / SOTP Overlays
              </h2>
              <p className="text-xs text-gray-400">
                {lens === "quant"
                  ? "2Y OHLCV · Wilder RSI(14), MACD(12,26,9), OBV, SPY rebased=100, Zero-Gamma Flip & SEC markers"
                  : "2Y daily price history with Asset Floor, Dealer Option Walls, momentum gauges & SEC events"}
              </p>
            </div>
            <ProvenancePill
              label="Market OHLCV & Quote"
              meta={market?._meta}
              cik={cik}
              onInspect={onInspectProvenance}
            />
          </div>

          {mData && mData.history.length > 0 ? (
            <PriceActionChart
              ticker={manifest?.manifest.ticker ?? bundle.ticker}
              bars={mData.history}
              benchmark={mData.benchmark_history ?? []}
              sotpFloor={sData?.sotp_floor_mtm}
              zeroGammaFlip={oData?.summary.zero_gamma_flip}
              callWall={oData?.summary.call_wall}
              putWall={oData?.summary.put_wall}
              filings={fData?.filings ?? []}
              height={420}
            />
          ) : (
            <div className="h-[420px] flex items-center justify-center rounded-lg border border-[#1F242D] bg-[#090A0C] text-xs font-mono text-gray-500">
              Market history unavailable. Run ingestion script to populate snapshots.
            </div>
          )}
        </section>

        <section className="xl:col-span-4 rounded-xl border border-[#1F242D] bg-[#111317] p-4 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Live SOTP Value Bridge ($M)</h2>
              <ProvenancePill
                label="SOTP Valuation"
                meta={sotp?._meta}
                cik={cik}
                onInspect={onInspectProvenance}
                compact
              />
            </div>

            {isMobileViewport === null ? (
              <div className="h-[240px] rounded-lg border border-[#1F242D]/70 bg-[#090A0C]/60" />
            ) : isMobileViewport ? (
              <div data-testid="mobile-sotp-bridge" className="space-y-2 py-1">
                {(() => {
                  const maxAbs = Math.max(...mobileBridgeRows.map((r) => Math.abs(r.valueUsd)), 1);
                  return mobileBridgeRows.map((row) => {
                    const widthPct = Math.min(100, Math.max(4, (Math.abs(row.valueUsd) / maxAbs) * 100));
                    const isDebt = row.kind === "debt";
                    const isFloor = row.kind === "floor";
                    return (
                      <div
                        key={row.id}
                        className={isFloor ? "pt-2 mt-1 border-t border-[#1F242D] space-y-1" : "space-y-1"}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span
                            className={`truncate ${
                              isFloor
                                ? "font-semibold text-emerald-300"
                                : isDebt
                                ? "font-medium text-rose-300"
                                : "text-slate-300"
                            }`}
                          >
                            {row.label}
                          </span>
                          <span className="font-mono-num shrink-0">
                            <span
                              className={
                                isFloor
                                  ? "font-bold text-emerald-300"
                                  : isDebt
                                  ? "font-semibold text-rose-300"
                                  : "font-semibold text-slate-100"
                              }
                            >
                              {row.valueUsd < 0
                                ? `-${formatCompactUsd(Math.abs(row.valueUsd), 2)}`
                                : formatCompactUsd(row.valueUsd, 2)}
                            </span>
                            <span className="text-slate-400 ml-1.5 text-[11px]">
                              ({row.perShare < 0 ? `-${formatUsd(Math.abs(row.perShare))}` : formatUsd(row.perShare)}
                              {isFloor ? "/sh" : ""})
                            </span>
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-[#090A0C] overflow-hidden border border-[#1F242D]/70">
                          <div
                            className={`h-full rounded-full ${
                              isFloor
                                ? "bg-emerald-400/90"
                                : isDebt
                                ? "bg-rose-500/85"
                                : "bg-amber-400/85"
                            }`}
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            ) : (
              <EChartBox option={sankeyOption} height={240} />
            )}

            {sData && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">Carrying Floor</div>
                  <div className="font-mono-num text-sm font-semibold text-slate-200 mt-0.5">
                    {formatUsd(sData.sotp_floor_carrying)}/sh
                  </div>
                </div>
                <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-amber-300/80">Live MTM Floor</div>
                  <div className="font-mono-num text-sm font-semibold text-amber-300 mt-0.5">
                    {formatUsd(sData.sotp_floor_mtm)}/sh
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Issuer profile & live asset ticker chips */}
          {mData && Object.keys(mData.live_assets).length > 0 && (
            <div className="space-y-1.5 border-t border-[#1F242D] pt-3">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Tracked Live SOTP Underlyings
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-1.5">
                {Object.values(mData.live_assets).map((asset) => (
                  <div
                    key={asset.id}
                    className="flex items-center justify-between rounded-lg border border-[#1F242D] bg-[#090A0C] px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-mono font-semibold text-slate-200">{asset.quote_symbol}</span>
                      <span className="text-slate-500 ml-1.5 text-[11px]">{asset.source}</span>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono-num shrink-0">
                      <span className="text-slate-100 font-semibold">{formatUsd(asset.price)}</span>
                      {asset.change_pct !== null && asset.change_pct !== undefined && (
                        <span
                          className={`inline-flex items-center text-[11px] ${
                            asset.change_pct >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {asset.change_pct >= 0 ? (
                            <TrendingUp className="h-3 w-3 mr-0.5" />
                          ) : (
                            <TrendingDown className="h-3 w-3 mr-0.5" />
                          )}
                          {formatPct(asset.change_pct, 2, true)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Technical Signals Scorecard + News & Corporate Catalyst Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section
          data-testid="technical-scorecard"
          className="lg:col-span-5 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-gray-100">Technical Signals Scorecard</h2>
              <p className="text-xs text-gray-400">
                {lens === "quant"
                  ? "Wilder RSI(14), EMA MACD(12,26,9), 20/50/200 SMA trend & 20D annualized HV"
                  : "Trend & momentum check across moving averages, RSI & volume flow"}
              </p>
            </div>
            <span
              className={`rounded-md border px-2 py-0.5 text-[11px] font-mono font-semibold ${
                scorecard.biasLabel === "Bullish"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : scorecard.biasLabel === "Bearish"
                    ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-300"
              }`}
            >
              {scorecard.biasLabel} ({scorecard.bullishSignals}/{scorecard.totalSignals})
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
            <StatRow
              label="RSI (14)"
              value={scorecard.rsi14 !== null ? scorecard.rsi14.toFixed(1) : "—"}
              tone={
                scorecard.rsi14 !== null && scorecard.rsi14 >= 65
                  ? "amber"
                  : scorecard.rsi14 !== null && scorecard.rsi14 <= 35
                    ? "rose"
                    : "slate"
              }
            />
            <StatRow
              label="MACD Hist"
              value={scorecard.macdHist !== null ? scorecard.macdHist.toFixed(3) : "—"}
              tone={
                scorecard.macdHist !== null
                  ? scorecard.macdHist >= 0
                    ? "emerald"
                    : "rose"
                  : "slate"
              }
            />
            <StatRow
              label="OBV 20D Flow"
              value={scorecard.obvTrend}
              tone={
                scorecard.obvTrend === "Rising"
                  ? "emerald"
                  : scorecard.obvTrend === "Falling"
                    ? "rose"
                    : "slate"
              }
            />
            <StatRow label="SMA 20" value={formatUsd(scorecard.sma20)} />
            <StatRow label="SMA 50" value={formatUsd(scorecard.sma50)} />
            <StatRow
              label="HV(20) Ann."
              value={scorecard.hv20Pct !== null ? `${scorecard.hv20Pct.toFixed(1)}%` : "—"}
              tone="amber"
            />
          </div>
        </section>

        <section
          data-testid="news-catalyst-timeline"
          className="lg:col-span-7 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Newspaper className="h-4 w-4 text-amber-400 shrink-0" />
              <div>
                <h2 className="text-sm font-semibold text-gray-100">News & Corporate Catalyst Timeline</h2>
                <p className="text-xs text-gray-400">
                  Yahoo / Google News RSS merged chronologically with SEC EDGAR filings & Form 4s
                </p>
              </div>
            </div>
            <ProvenancePill
              label="News & Catalyst Feed"
              meta={news?._meta}
              cik={cik}
              onInspect={onInspectProvenance}
              compact
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="News Tag Filters">
            {(["All", "Filing", "Insider", "Earnings", "News"] as const).map((tag) => {
              const active = newsFilter === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setNewsFilter(tag)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono border transition-colors cursor-pointer ${
                    active
                      ? "border-amber-500/45 bg-amber-500/15 text-amber-300"
                      : "border-[#1F242D] bg-[#090A0C] text-gray-400 hover:text-gray-200"
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>

          {filteredNews.length === 0 ? (
            <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-4 text-xs font-mono text-gray-500">
              No {newsFilter === "All" ? "" : `${newsFilter} `}catalyst items in current snapshot.
            </div>
          ) : (
            <div className="max-h-[260px] overflow-y-auto divide-y divide-[#1F242D] rounded-lg border border-[#1F242D] bg-[#090A0C]">
              {filteredNews.map((item) => {
                const tagTone =
                  item.tag === "Filing"
                    ? "border-amber-500/35 bg-amber-500/10 text-amber-300"
                    : item.tag === "Insider"
                      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                      : item.tag === "Earnings"
                        ? "border-rose-500/35 bg-rose-500/10 text-rose-300"
                        : "border-[#262C36] bg-[#171B22] text-gray-300";
                return (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-start justify-between gap-3 px-3 py-2.5 hover:bg-[#111317] transition-colors group"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] font-mono ${tagTone}`}>
                          {item.tag}
                        </span>
                        <span className="text-[10px] font-mono text-gray-500">
                          {item.published_at.slice(0, 10)} · {item.source}
                        </span>
                      </div>
                      <div className="text-xs text-gray-200 group-hover:text-amber-300 line-clamp-2">
                        {item.title}
                      </div>
                    </div>
                    <ExternalLink className="h-3.5 w-3.5 text-gray-500 group-hover:text-amber-400 shrink-0 mt-1" />
                  </a>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Bottom Row: Recent SEC Filings + Quick Dealer Positioning */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Latest SEC EDGAR Filings</h2>
              <p className="text-xs text-slate-400">Direct verifiable links to SEC Archives</p>
            </div>
            <ProvenancePill
              label="SEC EDGAR Filings"
              meta={fundamentals?._meta}
              cik={cik}
              onInspect={onInspectProvenance}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-[#1F242D] text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Filed</th>
                  <th className="py-2 pr-3">Form</th>
                  <th className="py-2 pr-3">Accession</th>
                  <th className="py-2 text-right">Document</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F242D]">
                {(fData?.filings ?? []).slice(0, 8).map((f) => (
                  <tr key={f.accession} className="hover:bg-slate-800/30">
                    <td className="py-2 pr-3 font-mono-num text-slate-300 whitespace-nowrap">{f.filing_date}</td>
                    <td className="py-2 pr-3">
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                          f.form.startsWith("10-")
                            ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                            : f.form.includes("13D")
                            ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                            : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {f.form}
                      </span>
                    </td>
                    <td className="py-2 pr-3 font-mono text-slate-400 whitespace-nowrap">{f.accession}</td>
                    <td className="py-2 text-right">
                      <a
                        href={f.edgar_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-amber-400 hover:text-amber-300"
                      >
                        <span>View</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-5 rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Options & Positioning Snapshot</h2>
              <p className="text-xs text-slate-400">Local BSM/GEX/Vanna/Charm quant metrics</p>
            </div>
            <ProvenancePill
              label="Options Quant Engine"
              meta={options?._meta}
              cik={cik}
              onInspect={onInspectProvenance}
              compact
            />
          </div>

          {oData ? (
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <StatRow label="Call Open Interest" value={formatCompactNumber(oData.summary.total_call_oi, 2)} tone="emerald" />
              <StatRow label="Put Open Interest" value={formatCompactNumber(oData.summary.total_put_oi, 2)} tone="rose" />
              <StatRow label="Net Vanna Exposure" value={formatCompactUsd(oData.summary.net_vanna_total_usd, 2)} />
              <StatRow label="Daily Charm Flow" value={formatCompactUsd(oData.summary.net_charm_total_usd, 2)} />
              <StatRow label="Max Pain Strike" value={formatUsd(oData.summary.max_pain)} />
              <StatRow
                label="P/C Volume Ratio"
                value={
                  oData.summary.put_call_vol_ratio !== null && oData.summary.put_call_vol_ratio !== undefined
                    ? oData.summary.put_call_vol_ratio.toFixed(3)
                    : "—"
                }
              />
            </div>
          ) : (
            <div className="text-xs text-slate-500 font-mono">Options data unavailable.</div>
          )}

          {manifest && (
            <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-3 text-xs space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Manifest Classification · {manifest.manifest.ticker}
              </div>
              <div className="text-slate-300 leading-relaxed">{manifest.manifest.description}</div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  tone = "slate",
  onClick,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "emerald" | "rose" | "cyan" | "amber" | "slate";
  onClick?: () => void;
}) {
  const toneClass =
    tone === "emerald"
      ? "text-emerald-300"
      : tone === "rose"
      ? "text-rose-300"
      : tone === "cyan"
      ? "text-amber-300"
      : tone === "amber"
      ? "text-amber-300"
      : "text-gray-100";

  const Wrapper = onClick ? "button" : "div";
  return (
    <Wrapper
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`text-left rounded-xl border border-[#1F242D] bg-[#111317] p-3 transition-colors ${
        onClick ? "hover:border-amber-500/45 cursor-pointer" : ""
      }`}
    >
      <div className="text-[10px] uppercase tracking-wider text-gray-400 truncate">{label}</div>
      <div className={`text-base font-bold font-mono-num mt-1 truncate ${toneClass}`}>{value}</div>
      <div className="text-[11px] font-mono-num text-gray-400 mt-0.5 truncate">{sub}</div>
    </Wrapper>
  );
}

function StatRow({
  label,
  value,
  tone = "slate",
}: {
  label: string;
  value: string;
  tone?: "emerald" | "rose" | "amber" | "slate";
}) {
  const cls =
    tone === "emerald"
      ? "text-emerald-300"
      : tone === "rose"
        ? "text-rose-300"
        : tone === "amber"
          ? "text-amber-300"
          : "text-gray-100";
  return (
    <div className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-2.5">
      <div className="text-[10px] uppercase tracking-wider text-gray-500">{label}</div>
      <div className={`font-mono-num text-sm font-semibold mt-0.5 ${cls}`}>{value}</div>
    </div>
  );
}
