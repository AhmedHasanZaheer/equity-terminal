"use client";

import React, { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { EChartsCoreOption } from "echarts";
import type { ReadingLens, TickerBundle } from "@/types/terminal";
import { formatCompactNumber, formatCompactUsd, formatPct, formatUsd } from "@/lib/format";
import { ProvenancePill, type ProvenanceInspectTarget } from "../ProvenancePill";
import { EChartBox } from "../charts/EChartBox";

interface FundamentalsTabProps {
  bundle: TickerBundle;
  lens?: ReadingLens;
  onInspectProvenance: (target: ProvenanceInspectTarget) => void;
}

export function FundamentalsTab({ bundle, lens = "thesis", onInspectProvenance }: FundamentalsTabProps) {
  const fund = bundle.fundamentals;
  const fData = fund?.data;
  const sData = bundle.sotp?.data;
  const manifest = bundle.manifest?.manifest;
  const cik = manifest?.cik;
  const liveSpot = bundle.market?.data?.quote.price ?? sData?.spot_price ?? null;

  const [periodMode, setPeriodMode] = useState<"quarterly" | "annual">("quarterly");
  const [formFilter, setFormFilter] = useState<string>("ALL");
  const [insiderFilter, setInsiderFilter] = useState<"ALL" | "P" | "S" | "OTHER">("ALL");

  const rows = useMemo(() => {
    if (!fData) return [];
    return periodMode === "quarterly" ? fData.quarterly_statements : fData.annual_statements;
  }, [fData, periodMode]);

  // Sankey Earnings Flow (Segments -> Revenue -> Cost of Sales / Gross Profit -> SG&A / Operating Income -> Non-Op / Net Income)
  const sankeyEarningsOption = useMemo<EChartsCoreOption>(() => {
    if (!fData) return {};
    const segments = sData?.revenue_segments ?? [];
    const latestQ = fData.quarterly_statements[0];
    const latestA = fData.annual_statements[0];

    // Match segment sum horizon (either latest quarter or latest annual)
    const segSum = segments.reduce((s, x) => s + x.revenue_usd, 0);
    const useAnnual = latestA?.revenue && segSum > 0 && Math.abs(segSum - latestA.revenue) < Math.abs(segSum - (latestQ?.revenue ?? 0));
    const stmt = useAnnual ? latestA : latestQ;
    if (!stmt || !stmt.revenue || stmt.revenue <= 0) return {};

    const revM = Number((stmt.revenue / 1e6).toFixed(1));
    const gpM = Number(((stmt.gross_profit ?? 0) / 1e6).toFixed(1));
    const cogsM = Math.max(0, Number((revM - gpM).toFixed(1)));
    const opIncM = Number(((stmt.operating_income ?? 0) / 1e6).toFixed(1));
    const sgaM = Number(((stmt.sga_expense ?? Math.max(0, gpM - Math.max(0, opIncM))) / 1e6).toFixed(1));
    const niM = Number(((stmt.net_income ?? 0) / 1e6).toFixed(1));

    const nodes: Array<{ name: string; itemStyle?: { color: string }; label?: { position: string; distance?: number } }> = [];
    const links: Array<{ source: string; target: string; value: number }> = [];
    const seen = new Set<string>();
    const addNode = (name: string, color: string, pos: "right" | "top" = "right") => {
      if (!seen.has(name)) {
        seen.add(name);
        nodes.push({ name, itemStyle: { color }, label: { position: pos, distance: 6 } });
      }
    };

    const revNode = `Total Revenue ($${revM.toLocaleString()}M)`;
    addNode(revNode, "#38BDF8", "top");

    if (segments.length > 0) {
      for (const seg of segments) {
        const valM = Number((seg.revenue_usd / 1e6).toFixed(1));
        if (valM > 0) {
          addNode(seg.name, "#F59E0B", "right");
          links.push({ source: seg.name, target: revNode, value: valM });
        }
      }
    }

    if (cogsM > 0) {
      addNode(`Cost of Sales ($${cogsM.toLocaleString()}M)`, "#EF4444", "right");
      links.push({ source: revNode, target: `Cost of Sales ($${cogsM.toLocaleString()}M)`, value: cogsM });
    }
    if (gpM > 0) {
      const gpNode = `Gross Profit ($${gpM.toLocaleString()}M)`;
      addNode(gpNode, "#10B981", "top");
      links.push({ source: revNode, target: gpNode, value: gpM });

      if (sgaM > 0) {
        const sgaLabel = `SG&A & OpEx ($${Math.min(sgaM, gpM).toLocaleString()}M)`;
        addNode(sgaLabel, "#F59E0B", "right");
        links.push({ source: gpNode, target: sgaLabel, value: Math.min(sgaM, gpM) });
      }
      if (opIncM > 0) {
        const opNode = `Operating Income ($${opIncM.toLocaleString()}M)`;
        addNode(opNode, "#22C55E", "top");
        links.push({ source: gpNode, target: opNode, value: opIncM });

        if (niM > 0) {
          if (niM >= opIncM) {
            const nonOpM = Number((niM - opIncM).toFixed(1));
            const niNode = `Net Income ($${niM.toLocaleString()}M)`;
            addNode(niNode, "#34D399", "right");
            links.push({ source: opNode, target: niNode, value: opIncM });
            if (nonOpM > 0) {
              addNode(`Non-Op / Inv. Gains ($${nonOpM.toLocaleString()}M)`, "#A855F7", "right");
              links.push({ source: `Non-Op / Inv. Gains ($${nonOpM.toLocaleString()}M)`, target: niNode, value: nonOpM });
            }
          } else {
            const taxM = Number((opIncM - niM).toFixed(1));
            const niNode = `Net Income ($${niM.toLocaleString()}M)`;
            addNode(niNode, "#34D399", "right");
            links.push({ source: opNode, target: niNode, value: niM });
            if (taxM > 0) {
              addNode(`Tax & Interest ($${taxM.toLocaleString()}M)`, "#94A3B8", "right");
              links.push({ source: opNode, target: `Tax & Interest ($${taxM.toLocaleString()}M)`, value: taxM });
            }
          }
        }
      }
    }

    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "item",
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
        formatter: (p: { name?: string; value?: number }) =>
          `${p.name ?? ""}: <b>$${(p.value ?? 0).toLocaleString()}M</b>`,
      },
      series: [
        {
          type: "sankey",
          animation: false,
          layout: "none",
          emphasis: { focus: "adjacency" },
          left: 10,
          right: 135,
          top: 30,
          bottom: 16,
          nodeWidth: 12,
          nodeGap: 14,
          label: {
            color: "#D1D5DB",
            fontSize: 9.5,
            overflow: "truncate",
            width: 120,
            fontFamily: "var(--font-jetbrains-mono)",
          },
          lineStyle: { color: "gradient", curveness: 0.45, opacity: 0.4 },
          data: nodes,
          links,
        },
      ],
    };
  }, [fData, sData]);

  const incomeOption = useMemo<EChartsCoreOption>(() => {
    if (rows.length === 0) return {};
    const ordered = [...rows].reverse();
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
      },
      legend: { top: 2, textStyle: { color: "#94A3B8", fontSize: 11 } },
      grid: { left: 56, right: 20, top: 36, bottom: 28 },
      xAxis: {
        type: "category",
        data: ordered.map((r) => r.fiscal_period),
        axisLabel: { color: "#94A3B8", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        name: "$ Millions",
        nameTextStyle: { color: "#94A3B8", fontSize: 10 },
        axisLabel: { color: "#94A3B8", fontSize: 10 },
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: [
        {
          name: "Revenue",
          type: "bar",
          itemStyle: { color: "#38BDF8" },
          data: ordered.map((r) => (r.revenue !== null && r.revenue !== undefined ? Number((r.revenue / 1e6).toFixed(1)) : null)),
        },
        {
          name: "Gross Profit",
          type: "bar",
          itemStyle: { color: "#F59E0B" },
          data: ordered.map((r) =>
            r.gross_profit !== null && r.gross_profit !== undefined ? Number((r.gross_profit / 1e6).toFixed(1)) : null
          ),
        },
        {
          name: "Operating Income",
          type: "line",
          smooth: true,
          lineStyle: { color: "#10B981", width: 2 },
          itemStyle: { color: "#10B981" },
          data: ordered.map((r) =>
            r.operating_income !== null && r.operating_income !== undefined
              ? Number((r.operating_income / 1e6).toFixed(1))
              : null
          ),
        },
        {
          name: "Net Income",
          type: "line",
          smooth: true,
          lineStyle: { color: "#F59E0B", width: 2 },
          itemStyle: { color: "#F59E0B" },
          data: ordered.map((r) =>
            r.net_income !== null && r.net_income !== undefined ? Number((r.net_income / 1e6).toFixed(1)) : null
          ),
        },
      ],
    };
  }, [rows]);

  const balanceOption = useMemo<EChartsCoreOption>(() => {
    if (rows.length === 0) return {};
    const ordered = [...rows].reverse();
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#334155",
        textStyle: { color: "#F1F5F9", fontSize: 12 },
      },
      legend: { top: 2, textStyle: { color: "#94A3B8", fontSize: 11 } },
      grid: { left: 56, right: 20, top: 36, bottom: 28 },
      xAxis: {
        type: "category",
        data: ordered.map((r) => r.fiscal_period),
        axisLabel: { color: "#94A3B8", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        name: "$ Millions",
        nameTextStyle: { color: "#94A3B8", fontSize: 10 },
        axisLabel: { color: "#94A3B8", fontSize: 10 },
        splitLine: { lineStyle: { color: "#1E293B" } },
      },
      series: [
        {
          name: "Cash & Marketable Sec",
          type: "bar",
          stack: "liq",
          itemStyle: { color: "#10B981" },
          data: ordered.map((r) => {
            const total = (r.cash_and_equivalents ?? 0) + (r.marketable_securities ?? 0);
            return total > 0 ? Number((total / 1e6).toFixed(1)) : null;
          }),
        },
        {
          name: "Equity Investments",
          type: "bar",
          stack: "liq",
          itemStyle: { color: "#F59E0B" },
          data: ordered.map((r) =>
            r.equity_investments !== null && r.equity_investments !== undefined
              ? Number((r.equity_investments / 1e6).toFixed(1))
              : 0
          ),
        },
        {
          name: "Total Debt",
          type: "bar",
          itemStyle: { color: "#EF4444" },
          data: ordered.map((r) =>
            r.total_debt !== null && r.total_debt !== undefined ? Number((r.total_debt / 1e6).toFixed(1)) : null
          ),
        },
      ],
    };
  }, [rows]);

  // 8-Quarter Revenue & Gross / Operating Margin % Combo Chart
  const margin8QOption = useMemo<EChartsCoreOption>(() => {
    const q8 = [...(fData?.quarterly_statements ?? []).slice(0, 8)].reverse();
    if (q8.length === 0) return {};
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#262C36",
        textStyle: { color: "#F3F4F6", fontSize: 11 },
      },
      legend: { top: 2, textStyle: { color: "#9CA3AF", fontSize: 10 } },
      grid: { left: 52, right: 44, top: 36, bottom: 26 },
      xAxis: {
        type: "category",
        data: q8.map((r) => `${r.fiscal_period} (${r.period_end.slice(2, 7)})`),
        axisLabel: { color: "#9CA3AF", fontSize: 9.5 },
      },
      yAxis: [
        {
          type: "value",
          name: "Rev ($M)",
          nameTextStyle: { color: "#9CA3AF", fontSize: 10 },
          axisLabel: { color: "#9CA3AF", fontSize: 10 },
          splitLine: { lineStyle: { color: "#1F242D" } },
        },
        {
          type: "value",
          name: "Margin %",
          nameTextStyle: { color: "#9CA3AF", fontSize: 10 },
          axisLabel: { color: "#9CA3AF", fontSize: 10, formatter: "{value}%" },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "Revenue ($M)",
          type: "bar",
          itemStyle: { color: "rgba(245, 158, 11, 0.72)", borderRadius: [3, 3, 0, 0] },
          data: q8.map((r) => (r.revenue ? Number((r.revenue / 1e6).toFixed(1)) : null)),
        },
        {
          name: "Gross Margin %",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          lineStyle: { color: "#10B981", width: 2 },
          itemStyle: { color: "#10B981" },
          data: q8.map((r) =>
            r.revenue && r.gross_profit !== null && r.gross_profit !== undefined
              ? Number(((r.gross_profit / r.revenue) * 100).toFixed(1))
              : null,
          ),
        },
        {
          name: "Op Margin %",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          lineStyle: { color: "#94A3B8", width: 2, type: "dashed" },
          itemStyle: { color: "#CBD5E1" },
          data: q8.map((r) =>
            r.revenue && r.operating_income !== null && r.operating_income !== undefined
              ? Number(((r.operating_income / r.revenue) * 100).toFixed(1))
              : null,
          ),
        },
      ],
    };
  }, [fData]);

  // EPS Beat / Miss Surprise Chart
  const earningsHistory = bundle.market?.data?.earnings_history ?? [];
  const epsSurpriseOption = useMemo<EChartsCoreOption>(() => {
    if (earningsHistory.length === 0) return {};
    return {
      backgroundColor: "transparent",
      tooltip: {
        trigger: "axis",
        backgroundColor: "#111317",
        borderColor: "#262C36",
        textStyle: { color: "#F3F4F6", fontSize: 11 },
      },
      legend: { top: 2, textStyle: { color: "#9CA3AF", fontSize: 10 } },
      grid: { left: 48, right: 18, top: 36, bottom: 26 },
      xAxis: {
        type: "category",
        data: earningsHistory.map((e) => e.quarter),
        axisLabel: { color: "#9CA3AF", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: "#9CA3AF", fontSize: 10, formatter: "${value}" },
        splitLine: { lineStyle: { color: "#1F242D" } },
      },
      series: [
        {
          name: "Consensus Est.",
          type: "bar",
          barMaxWidth: 26,
          itemStyle: { color: "#4B5563", borderRadius: [3, 3, 0, 0] },
          data: earningsHistory.map((e) => e.eps_estimate ?? null),
        },
        {
          name: "Actual EPS",
          type: "bar",
          barMaxWidth: 26,
          data: earningsHistory.map((e) => {
            const beat = (e.eps_diff ?? 0) >= 0;
            return {
              value: e.eps_actual ?? null,
              itemStyle: {
                color: beat ? "#10B981" : "#F43F5E",
                borderRadius: [3, 3, 0, 0],
              },
            };
          }),
        },
      ],
    };
  }, [earningsHistory]);

  const filteredFilings = useMemo(() => {
    if (!fData) return [];
    if (formFilter === "ALL") return fData.filings;
    if (formFilter === "13D/G") {
      return fData.filings.filter((f) => f.form.includes("13D") || f.form.includes("13G"));
    }
    return fData.filings.filter((f) => f.form.startsWith(formFilter));
  }, [fData, formFilter]);

  const insiderSummary = useMemo(() => {
    const txs = fData?.insider_transactions ?? [];
    const buys = txs.filter((t) => t.transaction_code === "P");
    const sells = txs.filter((t) => t.transaction_code === "S");
    const buyUsd = buys.reduce((s, t) => s + (t.notional_usd ?? 0), 0);
    const sellUsd = sells.reduce((s, t) => s + (t.notional_usd ?? 0), 0);
    return {
      total: txs.length,
      buyCount: buys.length,
      sellCount: sells.length,
      netFlowUsd: buyUsd - sellUsd,
      buyUsd,
      sellUsd,
    };
  }, [fData]);

  const filteredInsiders = useMemo(() => {
    const txs = fData?.insider_transactions ?? [];
    if (insiderFilter === "ALL") return txs;
    if (insiderFilter === "P") return txs.filter((t) => t.transaction_code === "P");
    if (insiderFilter === "S") return txs.filter((t) => t.transaction_code === "S");
    return txs.filter((t) => t.transaction_code !== "P" && t.transaction_code !== "S");
  }, [fData, insiderFilter]);

  if (!fData) {
    return (
      <div className="rounded-xl border border-[#1F242D] bg-[#111317] p-8 text-center text-xs font-mono text-slate-400">
        SEC EDGAR fundamentals snapshot unavailable.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1F242D] bg-[#111317] p-3.5">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            {fData.entity_name} · CIK {fData.cik}
          </h2>
          <p className="text-xs text-slate-400">
            SIC {fData.sic} · {fData.sic_description}
            {fData.ttm_fcf_usd !== null && fData.ttm_fcf_usd !== undefined
              ? ` · TTM FCF ${formatCompactUsd(fData.ttm_fcf_usd, 2)}`
              : ""}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-[#1F242D] bg-[#090A0C] p-0.5 font-mono text-xs">
            {(["quarterly", "annual"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPeriodMode(m)}
                className={`px-3 py-1 rounded uppercase cursor-pointer ${
                  periodMode === m ? "bg-amber-500/20 text-amber-300" : "text-slate-400"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <ProvenancePill
            label="SEC EDGAR XBRL & Form 4"
            meta={fund?._meta}
            cik={cik}
            onInspect={onInspectProvenance}
          />
        </div>
      </div>

      {/* Sankey Earnings Flow */}
      <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Sankey Earnings Flow ($M)</h3>
            <p className="text-xs text-slate-400">
              Segment mix through Revenue, Cost of Sales, Gross Profit, SG&A, Operating Income, and Net Income (
              {sData?.revenue_segments?.[0]?.period_label ?? "Latest Filing"})
            </p>
          </div>
          <ProvenancePill
            label="Sankey Segment Flow"
            meta={fund?._meta}
            cik={cik}
            onInspect={onInspectProvenance}
            compact
          />
        </div>
        <EChartBox option={sankeyEarningsOption} height={300} />
      </section>

      {/* Revenue / Income + Balance Sheet Trend Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-2">
          <h3 className="text-sm font-semibold text-gray-100">Revenue & Profitability Trend ($M)</h3>
          <EChartBox option={incomeOption} height={280} />
        </section>
        <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-2">
          <h3 className="text-sm font-semibold text-gray-100">Liquid Assets & Equity Stakes vs Debt ($M)</h3>
          <EChartBox option={balanceOption} height={280} />
        </section>
      </div>

      {/* 8-Quarter Revenue + Margin % & EPS Beat/Miss Surprise Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section
          data-testid="revenue-margin-8q-card"
          className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-gray-100">8-Quarter Revenue & Margin Profile</h3>
              <p className="text-xs text-gray-400">
                {lens === "quant"
                  ? "XBRL quarterly Revenue ($M) plotted against Gross Margin % & Operating Margin %"
                  : "Trailing 8 quarters showing top-line trajectory alongside profitability expansion"}
              </p>
            </div>
          </div>
          <EChartBox option={margin8QOption} height={260} />
        </section>

        <section
          data-testid="eps-surprise-card"
          className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-gray-100">EPS Beat / Miss Surprise History</h3>
              <p className="text-xs text-gray-400">
                Consensus EPS estimates vs reported actuals (yfinance quarterly earnings)
              </p>
            </div>
          </div>
          {earningsHistory.length > 0 ? (
            <>
              <EChartBox option={epsSurpriseOption} height={205} />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] font-mono-num">
                {earningsHistory.map((e) => {
                  const pct = e.surprise_pct;
                  const beat = (e.eps_diff ?? 0) >= 0;
                  return (
                    <div
                      key={e.quarter}
                      className="rounded border border-[#1F242D] bg-[#090A0C] px-2 py-1.5 flex items-center justify-between gap-1"
                    >
                      <span className="text-gray-400">{e.quarter.slice(0, 7)}</span>
                      <span className={beat ? "text-emerald-300 font-semibold" : "text-rose-300 font-semibold"}>
                        {pct !== null && pct !== undefined ? `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%` : "—"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="h-[240px] flex items-center justify-center rounded-lg border border-[#1F242D] bg-[#090A0C] text-xs font-mono text-gray-500">
              No quarterly EPS surprise history available for this issuer.
            </div>
          )}
        </section>
      </div>

      {/* Sector KPIs, Analyst Coverage & Supply-Chain / Tariff Shield */}
      {(manifest?.analyst_coverage || manifest?.supply_chain_shield || (sData?.sector_kpis.length ?? 0) > 0) && (
        <section
          data-testid="fundamentals-editorial-parity"
          className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Sector Benchmarks, Wall Street Coverage & Supply-Chain / Tariff Shield
              </h3>
              <p className="text-xs text-slate-400">
                Manifest-cited consensus metrics, structural supply-chain positioning, and NAICS sector KPIs
              </p>
            </div>
            <ProvenancePill
              label="Manifest Research & Citations"
              meta={bundle.manifest?._meta}
              cik={cik}
              onInspect={onInspectProvenance}
              compact
            />
          </div>

          {sData && sData.sector_kpis.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {sData.sector_kpis.map((kpi) => (
                <div key={kpi.id} className="rounded-lg border border-[#1F242D] bg-[#090A0C] p-3 space-y-1">
                  <div className="text-[11px] text-slate-400">{kpi.label}</div>
                  <div className="text-base font-bold font-mono-num text-slate-100">
                    {kpi.value !== null && kpi.value !== undefined
                      ? kpi.format === "percent"
                        ? formatPct(kpi.value, 2)
                        : kpi.value.toFixed(2)
                      : "—"}
                  </div>
                  <div className="text-[10px] font-mono text-amber-300/80">Peer: {kpi.benchmark_range}</div>
                  <div className="text-[10px] text-slate-500">{kpi.naics_reference}</div>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {manifest?.analyst_coverage && (
              <div className="rounded-xl border border-[#1F242D] bg-[#090A0C] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                      Analyst Consensus Coverage
                    </div>
                    <div className="text-sm font-semibold text-slate-100 mt-0.5">
                      {manifest.analyst_coverage.consensus_rating}
                      {manifest.analyst_coverage.analyst_count
                        ? ` (${manifest.analyst_coverage.analyst_count} analysts)`
                        : ""}
                    </div>
                  </div>
                  {manifest.analyst_coverage.target_mean_usd && (
                    <div className="text-right font-mono-num">
                      <div className="text-sm font-bold text-amber-300">
                        Mean Target {formatUsd(manifest.analyst_coverage.target_mean_usd)}
                      </div>
                      {liveSpot && (
                        <div className="text-[11px] text-slate-400">
                          vs Spot{" "}
                          {formatPct(
                            ((manifest.analyst_coverage.target_mean_usd - liveSpot) / liveSpot) * 100,
                            1,
                            true
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {(manifest.analyst_coverage.target_low_usd || manifest.analyst_coverage.target_high_usd) && (
                  <div className="flex items-center justify-between rounded-lg border border-[#1F242D] bg-[#111317] px-3 py-1.5 text-xs font-mono-num">
                    <span className="text-slate-400">Street Target Range</span>
                    <span className="text-slate-200">
                      {formatUsd(manifest.analyst_coverage.target_low_usd)} –{" "}
                      {formatUsd(manifest.analyst_coverage.target_high_usd)}
                    </span>
                  </div>
                )}

                <div className="space-y-2">
                  {manifest.analyst_coverage.notable_calls.map((call, idx) => (
                    <div
                      key={`${call.firm}-${idx}`}
                      className="rounded-lg border border-[#1F242D] bg-[#111317] p-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-200">{call.firm}</span>
                        <span className="font-mono-num text-amber-300">
                          {call.rating}
                          {call.target_usd ? ` · ${formatUsd(call.target_usd)}` : ""} · {call.date}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed">{call.note}</p>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 pt-1 border-t border-[#1F242D]">
                  <span>
                    Source: {manifest.analyst_coverage.source} · Updated {manifest.analyst_coverage.updated_at}
                  </span>
                  {manifest.analyst_coverage.source_url && (
                    <a
                      href={manifest.analyst_coverage.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-amber-400 hover:underline"
                    >
                      Ref <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  )}
                </div>
              </div>
            )}

            {manifest?.supply_chain_shield && (
              <div
                data-testid="supply-chain-bento"
                className="rounded-xl border border-[#1F242D] bg-[#090A0C] p-3.5 space-y-3"
              >
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-wider text-amber-400/90">
                    4-Pillar Supply Chain & Ecosystem Risk Bento
                  </div>
                  <div className="text-sm font-semibold text-gray-100 mt-0.5">
                    {manifest.supply_chain_shield.title}
                  </div>
                  <p className="text-[11px] text-gray-400 mt-1 leading-relaxed">
                    {manifest.supply_chain_shield.summary}
                  </p>
                </div>

                {/* Card 1: Revenue Segments Mix */}
                {sData?.revenue_segments && sData.revenue_segments.length > 0 && (
                  <div className="rounded-lg border border-[#1F242D] bg-[#111317] p-2.5 space-y-1.5">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-gray-400">
                      1. Revenue Segments Mix ({sData.revenue_segments[0]?.period_label})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[11px]">
                      {sData.revenue_segments.map((seg) => (
                        <div
                          key={seg.name}
                          className="rounded border border-[#1F242D] bg-[#090A0C] px-2 py-1.5 flex items-center justify-between gap-2"
                        >
                          <span className="text-gray-300 truncate">{seg.name}</span>
                          <span className="font-mono-num text-amber-300 font-semibold shrink-0">
                            {formatCompactUsd(seg.revenue_usd, 1)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Card 2: Key Vendor Concentration */}
                {manifest.supply_chain_shield.vendors && manifest.supply_chain_shield.vendors.length > 0 && (
                  <div className="rounded-lg border border-[#1F242D] bg-[#111317] p-2.5 space-y-1.5">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-gray-400">
                      2. Key Vendor Concentration & Partners
                    </div>
                    <div className="space-y-1.5">
                      {manifest.supply_chain_shield.vendors.map((v) => {
                        const riskCls =
                          v.concentration_risk === "HIGH"
                            ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                            : v.concentration_risk === "MODERATE"
                              ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                              : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300";
                        return (
                          <div
                            key={v.name}
                            className="rounded border border-[#1F242D] bg-[#090A0C] p-2 text-xs space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-gray-200">{v.name}</span>
                              <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${riskCls}`}>
                                {v.concentration_risk}
                              </span>
                            </div>
                            <div className="text-[11px] text-gray-400">
                              {v.role} · <span className="text-gray-500">{v.region}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Card 3: Tariff & Macro Shield Factors */}
                <div className="rounded-lg border border-[#1F242D] bg-[#111317] p-2.5 space-y-1.5">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-gray-400">
                    3. Tariff & Supply-Chain Resilience Factors
                  </div>
                  <div className="space-y-1.5">
                    {manifest.supply_chain_shield.factors.map((f) => {
                      const badgeCls =
                        f.exposure_level === "SHIELDED"
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                          : f.exposure_level === "LOW"
                            ? "border-amber-500/35 bg-amber-500/10 text-amber-200"
                            : f.exposure_level === "MODERATE"
                              ? "border-amber-500/45 bg-amber-500/15 text-amber-300"
                              : "border-rose-500/40 bg-rose-500/10 text-rose-300";
                      return (
                        <div key={f.category} className="rounded border border-[#1F242D] bg-[#090A0C] p-2 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-gray-200">{f.category}</span>
                            <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold shrink-0 ${badgeCls}`}>
                              {f.exposure_level}
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-400 leading-relaxed">{f.detail}</p>
                          <div className="text-[10px] font-mono text-gray-500">Cite: {f.source}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Card 4: Operational Footprint Metrics */}
                {manifest.supply_chain_shield.footprint_metrics &&
                  manifest.supply_chain_shield.footprint_metrics.length > 0 && (
                    <div className="rounded-lg border border-[#1F242D] bg-[#111317] p-2.5 space-y-1.5">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-gray-400">
                        4. Operational Footprint Metrics
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                        {manifest.supply_chain_shield.footprint_metrics.map((fm) => (
                          <div key={fm.label} className="rounded border border-[#1F242D] bg-[#090A0C] p-2 space-y-0.5">
                            <div className="text-[10px] text-gray-500">{fm.label}</div>
                            <div className="text-xs font-mono-num font-semibold text-amber-300">{fm.value}</div>
                            <div className="text-[10px] text-gray-400 leading-snug">{fm.note}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                <div className="flex items-center justify-between text-[10px] font-mono text-gray-500 pt-1 border-t border-[#1F242D]">
                  <span>Updated {manifest.supply_chain_shield.updated_at}</span>
                  {manifest.supply_chain_shield.source_url && (
                    <a
                      href={manifest.supply_chain_shield.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-amber-400 hover:underline"
                    >
                      SEC Archive <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* SEC Form 4 Insider Transactions */}
      <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              SEC Form 4 Insider Transactions ({fData.insider_transactions.length} Parsed)
            </h3>
            <p className="text-xs text-slate-400">
              Open-market buys (P):{" "}
              <span className="font-mono text-emerald-300">
                {insiderSummary.buyCount} ({formatCompactUsd(insiderSummary.buyUsd, 2)})
              </span>{" "}
              · Sales (S):{" "}
              <span className="font-mono text-rose-300">
                {insiderSummary.sellCount} ({formatCompactUsd(insiderSummary.sellUsd, 2)})
              </span>{" "}
              · Net Flow:{" "}
              <span
                className={`font-mono font-semibold ${
                  insiderSummary.netFlowUsd >= 0 ? "text-emerald-300" : "text-rose-300"
                }`}
              >
                {insiderSummary.netFlowUsd >= 0 ? "+" : ""}
                {formatCompactUsd(insiderSummary.netFlowUsd, 2)}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap gap-1 font-mono text-xs">
            {(
              [
                { id: "ALL", label: "All" },
                { id: "P", label: "Open Buys (P)" },
                { id: "S", label: "Sales (S)" },
                { id: "OTHER", label: "Awards/Tax (A/F/M)" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setInsiderFilter(opt.id)}
                className={`rounded px-2.5 py-1 cursor-pointer ${
                  insiderFilter === opt.id
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                    : "bg-[#090A0C] text-slate-400 border border-[#1F242D]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-xs text-left font-mono-num">
            <thead className="sticky top-0 bg-[#171B22] border-b border-[#1F242D] text-[10px] uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-2">Tx Date</th>
                <th className="py-2 pr-2 font-sans">Insider & Role</th>
                <th className="py-2 pr-2">Code</th>
                <th className="py-2 pr-2 text-right">Shares</th>
                <th className="py-2 pr-2 text-right">Price</th>
                <th className="py-2 pr-2 text-right">Notional</th>
                <th className="py-2 pr-2 text-right">Post-Tx Sh</th>
                <th className="py-2 text-right">Form 4</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F242D]">
              {filteredInsiders.map((tx, idx) => {
                const isBuy = tx.transaction_code === "P";
                const isSell = tx.transaction_code === "S";
                return (
                  <tr key={`${tx.accession}-${idx}`} className="hover:bg-slate-800/30">
                    <td className="py-1.5 pr-2 text-slate-300 whitespace-nowrap">{tx.transaction_date}</td>
                    <td className="py-1.5 pr-2 font-sans">
                      <div className="font-medium text-slate-200">{tx.owner_name}</div>
                      <div className="text-[10px] text-slate-500">{tx.owner_title}</div>
                    </td>
                    <td className="py-1.5 pr-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          isBuy
                            ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                            : isSell
                            ? "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                            : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {tx.transaction_code} ({tx.acquired_disposed})
                      </span>
                    </td>
                    <td className="py-1.5 pr-2 text-right text-slate-100">{tx.shares.toLocaleString()}</td>
                    <td className="py-1.5 pr-2 text-right text-slate-300">
                      {tx.price_per_share !== null && tx.price_per_share !== undefined
                        ? formatUsd(tx.price_per_share)
                        : "—"}
                    </td>
                    <td
                      className={`py-1.5 pr-2 text-right font-semibold ${
                        isBuy ? "text-emerald-300" : isSell ? "text-rose-300" : "text-slate-300"
                      }`}
                    >
                      {tx.notional_usd !== null && tx.notional_usd !== undefined
                        ? formatCompactUsd(tx.notional_usd, 2)
                        : "—"}
                    </td>
                    <td className="py-1.5 pr-2 text-right text-slate-400">
                      {tx.shares_owned_after !== null && tx.shares_owned_after !== undefined
                        ? formatCompactNumber(tx.shares_owned_after, 2)
                        : "—"}
                    </td>
                    <td className="py-1.5 text-right">
                      <a
                        href={tx.edgar_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-amber-400 hover:underline"
                      >
                        <span>XML</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                  </tr>
                );
              })}
              {filteredInsiders.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-4 text-center text-slate-500 font-sans">
                    No matching Form 4 transactions in recent filings.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* GAAP Statement Table */}
      <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
        <h3 className="text-sm font-semibold text-slate-100">
          GAAP Statements ({periodMode === "quarterly" ? "Quarterly" : "Annual"})
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left font-mono-num">
            <thead className="border-b border-[#1F242D] text-[10px] uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-2">Period End</th>
                <th className="py-2 pr-2">Form</th>
                <th className="py-2 pr-2 text-right">Revenue</th>
                <th className="py-2 pr-2 text-right">Gross Profit</th>
                <th className="py-2 pr-2 text-right">Op Income</th>
                <th className="py-2 pr-2 text-right">Net Income</th>
                <th className="py-2 pr-2 text-right">Cash & Mkt</th>
                <th className="py-2 pr-2 text-right">Total Debt</th>
                <th className="py-2 text-right">Diluted Shares</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F242D]">
              {rows.map((r) => (
                <tr key={`${r.period_end}-${r.form}`} className="hover:bg-slate-800/30">
                  <td className="py-2 pr-2 text-slate-200 whitespace-nowrap">{r.period_end}</td>
                  <td className="py-2 pr-2 text-slate-400 whitespace-nowrap">{r.form}</td>
                  <td className="py-2 pr-2 text-right text-slate-100">{formatCompactUsd(r.revenue, 1)}</td>
                  <td className="py-2 pr-2 text-right text-slate-200">{formatCompactUsd(r.gross_profit, 1)}</td>
                  <td
                    className={`py-2 pr-2 text-right ${
                      (r.operating_income ?? 0) >= 0 ? "text-emerald-300" : "text-rose-300"
                    }`}
                  >
                    {formatCompactUsd(r.operating_income, 1)}
                  </td>
                  <td
                    className={`py-2 pr-2 text-right ${
                      (r.net_income ?? 0) >= 0 ? "text-emerald-300" : "text-rose-300"
                    }`}
                  >
                    {formatCompactUsd(r.net_income, 1)}
                  </td>
                  <td className="py-2 pr-2 text-right text-amber-300">
                    {formatCompactUsd((r.cash_and_equivalents ?? 0) + (r.marketable_securities ?? 0), 1)}
                  </td>
                  <td className="py-2 pr-2 text-right text-rose-300">{formatCompactUsd(r.total_debt, 1)}</td>
                  <td className="py-2 text-right text-slate-300">{formatCompactNumber(r.diluted_shares, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* SEC Filings Feed */}
      <section className="rounded-xl border border-[#1F242D] bg-[#111317] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">SEC EDGAR Filings Feed</h3>
          <div className="flex flex-wrap gap-1 font-mono text-xs">
            {["ALL", "10-K", "10-Q", "8-K", "4", "13D/G"].map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFormFilter(f)}
                className={`rounded px-2.5 py-1 cursor-pointer ${
                  formFilter === f
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                    : "bg-[#090A0C] text-slate-400 border border-[#1F242D]"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-xs text-left">
            <thead className="sticky top-0 bg-[#171B22] border-b border-[#1F242D] text-[10px] uppercase text-slate-500">
              <tr>
                <th className="py-2 pr-3">Filing Date</th>
                <th className="py-2 pr-3">Form</th>
                <th className="py-2 pr-3">Report Date</th>
                <th className="py-2 pr-3">Accession Number</th>
                <th className="py-2 text-right">SEC Archive</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F242D] font-mono-num">
              {filteredFilings.map((f) => (
                <tr key={f.accession} className="hover:bg-slate-800/30">
                  <td className="py-1.5 pr-3 text-slate-300">{f.filing_date}</td>
                  <td className="py-1.5 pr-3">
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-amber-300">{f.form}</span>
                  </td>
                  <td className="py-1.5 pr-3 text-slate-400">{f.report_date ?? "—"}</td>
                  <td className="py-1.5 pr-3 text-slate-400">{f.accession}</td>
                  <td className="py-1.5 text-right">
                    <a
                      href={f.edgar_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-amber-400 hover:underline"
                    >
                      <span>Open</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
