"use client";

import React, { useEffect, useMemo, useState } from "react";
import type {
  FundamentalsSnapshot,
  HistorySnapshot,
  LiveSotpApiResponse,
  ManifestSnapshot,
  MarketSnapshot,
  MarketStructureSnapshot,
  NewsSnapshot,
  OptionsSnapshot,
  ProvenanceMeta,
  ReadingLens,
  RegistrySnapshot,
  SotpSnapshot,
  TickerBundle,
} from "@/types/terminal";
import { computeInteractiveSotp, defaultSotpControls, type SotpScenarioControls } from "@/lib/sotp";
import { computeTechnicalScorecard } from "@/lib/technicals";
import { formatUsd } from "@/lib/format";
import { ProvenanceDrawer, type ProvenanceInspectTarget } from "../ProvenancePill";
import { ButterflyCausalityRail } from "./ButterflyCausalityRail";
import { LivingThesisStrip } from "./LivingThesisStrip";
import { MarketGravityCanvas } from "./MarketGravityCanvas";
import { MonographFilingsView, MonographMarketView, MonographOptionsView } from "./MonographDeepViews";
import { MonographDock } from "./MonographDock";
import { MonographHeader } from "./MonographHeader";
import {
  MonographCommandPalette,
  MonographCopilotDrawer,
  MonographWatchlistModal,
} from "./MonographModals";
import { MonographPriceCanvas } from "./MonographPriceCanvas";
import { MonographValuationView } from "./MonographValuationView";
import type { MonographTheme, MonographViewId } from "./theme";
import { XRayTag } from "./XRayTag";

interface MonographAppProps {
  onSwitchToV3: () => void;
}

async function fetchJsonSafe<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function MonographApp({ onSwitchToV3 }: MonographAppProps) {
  const [registry, setRegistry] = useState<RegistrySnapshot | null>(null);
  const [activeTicker, setActiveTicker] = useState("GME");
  const [bundle, setBundle] = useState<TickerBundle | null>(null);
  const [loading, setLoading] = useState(true);

  const [theme, setTheme] = useState<MonographTheme>("paper");
  const [lens, setLens] = useState<ReadingLens>("thesis");
  const [activeView, setActiveView] = useState<MonographViewId>("desk");
  const [deskCanvasMode, setDeskCanvasMode] = useState<"chart" | "gravity">("chart");

  const [pinnedXray, setPinnedXray] = useState(false);
  const [heldXray, setHeldXray] = useState(false);
  const xrayMode = pinnedXray || heldXray;

  const [controls, setControls] = useState<SotpScenarioControls | null>(null);
  const [simulatedSpot, setSimulatedSpot] = useState<number>(25);

  const [isRefreshingLive, setIsRefreshingLive] = useState(false);
  const [inspectTarget, setInspectTarget] = useState<ProvenanceInspectTarget | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [watchlistOpen, setWatchlistOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);

  // Sync URL ticker & persisted theme/lens on mount
  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem("equity-terminal:monograph-theme");
      if (savedTheme === "paper" || savedTheme === "ink") setTheme(savedTheme);
      const savedLens = window.localStorage.getItem("equity-terminal:lens");
      if (savedLens === "thesis" || savedLens === "quant") setLens(savedLens);
      const urlT = new URLSearchParams(window.location.search).get("ticker")?.toUpperCase();
      if (urlT) setActiveTicker(urlT);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    fetchJsonSafe<RegistrySnapshot>("/data/registry.json").then((reg) => {
      if (reg) {
        setRegistry(reg);
        const urlT = new URLSearchParams(window.location.search).get("ticker");
        if (!urlT && reg.default_ticker) setActiveTicker(reg.default_ticker.toUpperCase());
      }
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const slug = activeTicker.toLowerCase();
    Promise.all([
      fetchJsonSafe<ManifestSnapshot>(`/data/${slug}/manifest.json`),
      fetchJsonSafe<MarketSnapshot>(`/data/${slug}/market.json`),
      fetchJsonSafe<FundamentalsSnapshot>(`/data/${slug}/fundamentals.json`),
      fetchJsonSafe<SotpSnapshot>(`/data/${slug}/sotp.json`),
      fetchJsonSafe<OptionsSnapshot>(`/data/${slug}/options.json`),
      fetchJsonSafe<MarketStructureSnapshot>(`/data/${slug}/market_structure.json`),
      fetchJsonSafe<HistorySnapshot>(`/data/${slug}/history.json`),
      fetchJsonSafe<NewsSnapshot>(`/data/${slug}/news.json`),
    ]).then(([manifest, market, fundamentals, sotp, options, marketStructure, history, news]) => {
      if (cancelled) return;
      const next: TickerBundle = {
        ticker: activeTicker.toUpperCase(),
        manifest,
        market,
        fundamentals,
        sotp,
        options,
        marketStructure,
        history,
        news,
      };
      setBundle(next);
      if (sotp?.data) {
        setControls(defaultSotpControls(sotp.data));
      } else {
        setControls(null);
      }
      setSimulatedSpot(market?.data?.quote.price ?? sotp?.data?.spot_price ?? 25);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTicker]);

  // Global keyboard shortcuts: Cmd+K (Command Palette) & Hold 'X' key (X-Ray Provenance)
  useEffect(() => {
    const isTypingTarget = (t: EventTarget | null) => {
      if (!(t instanceof HTMLElement)) return false;
      const tag = t.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t.isContentEditable;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "x" && !e.repeat && !isTypingTarget(e.target)) {
        setHeldXray(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "x") setHeldXray(false);
    };
    const onBlur = () => setHeldXray(false);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const handleToggleTheme = () => {
    const next: MonographTheme = theme === "paper" ? "ink" : "paper";
    setTheme(next);
    try {
      window.localStorage.setItem("equity-terminal:monograph-theme", next);
    } catch {
      // ignore
    }
  };

  const handleChangeLens = (next: ReadingLens) => {
    setLens(next);
    try {
      window.localStorage.setItem("equity-terminal:lens", next);
    } catch {
      // ignore
    }
  };

  const handleSelectTicker = (ticker: string) => {
    const upper = ticker.toUpperCase();
    setActiveTicker(upper);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("ticker", upper);
      window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore
    }
  };

  const handleRefreshLive = async () => {
    if (!bundle || isRefreshingLive) return;
    setIsRefreshingLive(true);
    try {
      const res = await fetch(`/api/live-sotp?ticker=${encodeURIComponent(activeTicker)}`, { cache: "no-store" });
      if (!res.ok) return;
      const live: LiveSotpApiResponse = await res.json();
      setBundle((prev) => {
        if (!prev) return prev;
        let nextMarket = prev.market;
        if (prev.market?.data && live.quote) {
          const sharesEst = prev.sotp?.data?.shares_count ?? null;
          nextMarket = {
            ...prev.market,
            _meta: live._meta,
            data: {
              ...prev.market.data,
              quote: {
                ...prev.market.data.quote,
                price: live.quote.price,
                previous_close: live.quote.previous_close ?? prev.market.data.quote.previous_close,
                change: live.quote.change ?? prev.market.data.quote.change,
                change_pct: live.quote.change_pct ?? prev.market.data.quote.change_pct,
                market_cap: sharesEst && sharesEst > 0 ? Math.round(live.quote.price * sharesEst) : prev.market.data.quote.market_cap,
              },
              live_assets: { ...prev.market.data.live_assets, ...live.live_assets },
            },
          };
        }
        let nextSotp = prev.sotp;
        if (prev.sotp?.data) {
          const old = prev.sotp.data;
          const updatedSpot = live.quote?.price ?? old.spot_price;
          const updatedComponents = old.components.map((c) => {
            const la = live.live_assets[c.id];
            if (la && c.units) {
              const mv = Number((c.units * la.price).toFixed(2));
              return { ...c, live_price: la.price, mtm_value_usd: mv, mtm_per_share: Number((mv / old.shares_count).toFixed(4)) };
            }
            return c;
          });
          const patched = { ...old, spot_price: updatedSpot, components: updatedComponents };
          const rec = computeInteractiveSotp(patched, defaultSotpControls(patched), updatedSpot);
          nextSotp = {
            ...prev.sotp,
            data: {
              ...patched,
              gross_assets_mtm_usd: Number(rec.grossAssetsUsd.toFixed(2)),
              net_equity_mtm_usd: Number(rec.netEquityUsd.toFixed(2)),
              sotp_floor_mtm: rec.impliedFloorPerShare,
              margin_of_safety_pct: rec.marginOfSafetyPct,
            },
          };
          setSimulatedSpot(updatedSpot);
        }
        return { ...prev, market: nextMarket, sotp: nextSotp };
      });
    } finally {
      setIsRefreshingLive(false);
    }
  };

  const overallMeta = useMemo<ProvenanceMeta | null>(() => {
    if (!bundle) return null;
    const metas = [
      bundle.market?._meta,
      bundle.fundamentals?._meta,
      bundle.sotp?._meta,
      bundle.options?._meta,
      bundle.marketStructure?._meta,
    ].filter((m): m is ProvenanceMeta => Boolean(m));
    if (!metas.length) return null;
    const degraded = metas.filter((m) => m.status !== "LIVE");
    return {
      source: "SEC EDGAR + FINRA + OCC FLEX + yfinance + FRED + Coinbase",
      source_url: metas[0].source_url,
      fetched_at: metas.map((m) => m.fetched_at).sort().at(-1) ?? metas[0].fetched_at,
      filing_accession: bundle.fundamentals?._meta.filing_accession ?? null,
      status: degraded.length === 0 ? "LIVE" : degraded.length === metas.length ? "UNAVAILABLE" : "STALE",
    };
  }, [bundle]);

  const liveSpot = bundle?.market?.data?.quote.price ?? bundle?.sotp?.data?.spot_price ?? 0;
  const simulatedScenario = useMemo(() => {
    if (!bundle?.sotp?.data || !controls) return null;
    return computeInteractiveSotp(bundle.sotp.data, { ...controls, capitalStructureMode: "diluted" }, simulatedSpot);
  }, [bundle?.sotp?.data, controls, simulatedSpot]);

  const scorecard = useMemo(
    () => computeTechnicalScorecard(bundle?.market?.data?.history ?? []),
    [bundle?.market?.data?.history],
  );

  const handleSelectDockView = (v: MonographViewId) => {
    setActiveView(v);
    if (v === "gravity") setDeskCanvasMode("gravity");
    else if (v === "desk") setDeskCanvasMode("chart");
  };

  const resolvedDeskView = activeView === "desk" || activeView === "gravity";

  return (
    <div
      data-testid="monograph-root"
      data-theme={theme}
      className={`monograph-root ${xrayMode ? "monograph-xray" : ""}`}
    >
      <MonographHeader
        registryTickers={registry?.tickers ?? []}
        activeTicker={activeTicker}
        onSelectTicker={handleSelectTicker}
        manifest={bundle?.manifest?.manifest ?? null}
        market={bundle?.market ?? null}
        sotp={bundle?.sotp ?? null}
        overallMeta={overallMeta}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        xrayMode={xrayMode}
        onToggleXray={() => setPinnedXray((v) => !v)}
        lens={lens}
        onChangeLens={handleChangeLens}
        onRefreshLive={handleRefreshLive}
        isRefreshingLive={isRefreshingLive}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        onOpenWatchlist={() => setWatchlistOpen(true)}
        onOpenCopilot={() => setCopilotOpen(true)}
        onInspectProvenance={setInspectTarget}
        onSwitchToV3={onSwitchToV3}
      />

      {bundle && (
        <LivingThesisStrip
          bundle={bundle}
          lens={lens}
          xrayMode={xrayMode}
          onJumpView={(v) => setActiveView(v)}
        />
      )}

      <main className="mx-auto max-w-[1460px] px-3 sm:px-6 py-4 pb-28">
        {loading || !bundle ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 animate-pulse">
            <div className="lg:col-span-8 h-[460px] rounded border m-surface" />
            <div className="lg:col-span-4 h-[460px] rounded border m-surface" />
          </div>
        ) : resolvedDeskView ? (
          <div className="space-y-4">
            {/* Asymmetric Main Split: Left 67% Canvas (Chart | Gravity) + Right 33% Butterfly Effect Rail */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <section className="lg:col-span-8 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded border m-surface p-0.5 text-xs font-mono">
                    <button
                      type="button"
                      data-testid="canvas-switch-chart"
                      onClick={() => {
                        setDeskCanvasMode("chart");
                        setActiveView("desk");
                      }}
                      className={`px-3 py-1 rounded cursor-pointer transition-colors ${
                        deskCanvasMode === "chart"
                          ? "bg-[var(--m-accent)] text-white font-semibold"
                          : "text-[var(--m-muted)] hover:text-[var(--m-ink)]"
                      }`}
                    >
                      Chart & Oscillators
                    </button>
                    <button
                      type="button"
                      data-testid="canvas-switch-gravity"
                      onClick={() => {
                        setDeskCanvasMode("gravity");
                        setActiveView("gravity");
                      }}
                      className={`px-3 py-1 rounded cursor-pointer transition-colors ${
                        deskCanvasMode === "gravity"
                          ? "bg-[var(--m-accent)] text-white font-semibold"
                          : "text-[var(--m-muted)] hover:text-[var(--m-ink)]"
                      }`}
                    >
                      3D Market Gravity
                    </button>
                  </div>
                  <XRayTag active={xrayMode} formula="Hold X key to inspect provenance" />
                </div>

                {deskCanvasMode === "chart" ? (
                  <div className="rounded border m-surface p-3.5">
                    <MonographPriceCanvas
                      ticker={bundle.ticker}
                      bars={bundle.market?.data?.history ?? []}
                      benchmark={bundle.market?.data?.benchmark_history ?? []}
                      sotpFloor={simulatedScenario?.impliedFloorPerShare ?? bundle.sotp?.data?.sotp_floor_mtm}
                      zeroGammaFlip={bundle.options?.data?.summary.zero_gamma_flip}
                      callWall={bundle.options?.data?.summary.call_wall}
                      putWall={bundle.options?.data?.summary.put_wall}
                      filings={bundle.fundamentals?.data?.filings ?? []}
                      theme={theme}
                      xrayMode={xrayMode}
                      height={415}
                    />
                  </div>
                ) : (
                  <MarketGravityCanvas
                    bundle={bundle}
                    simulatedSpot={simulatedSpot}
                    simulatedFloor={simulatedScenario?.impliedFloorPerShare}
                    theme={theme}
                    xrayMode={xrayMode}
                    height={435}
                  />
                )}

                {/* Concise Technical Pulse + Headlines below Canvas */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-5 rounded border m-surface p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-editorial text-lg text-[var(--m-ink)]">Technical Pulse</span>
                      <span className="font-mono text-[11px] font-semibold text-[var(--m-accent)]">
                        {scorecard.biasLabel} ({scorecard.bullishSignals}/{scorecard.totalSignals})
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono-num">
                      <div className="rounded border m-surface-alt p-2">
                        <div className="text-[9px] text-[var(--m-muted)]">RSI(14)</div>
                        <div className="font-semibold">{scorecard.rsi14?.toFixed(1) ?? "—"}</div>
                      </div>
                      <div className="rounded border m-surface-alt p-2">
                        <div className="text-[9px] text-[var(--m-muted)]">SMA 50</div>
                        <div className="font-semibold">{formatUsd(scorecard.sma50)}</div>
                      </div>
                      <div className="rounded border m-surface-alt p-2">
                        <div className="text-[9px] text-[var(--m-muted)]">HV(20)</div>
                        <div className="font-semibold">{scorecard.hv20Pct ? `${scorecard.hv20Pct.toFixed(0)}%` : "—"}</div>
                      </div>
                    </div>
                  </div>

                  <div className="sm:col-span-7 rounded border m-surface p-3 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-editorial text-lg text-[var(--m-ink)]">Latest Catalyst Feed</span>
                      <button
                        type="button"
                        onClick={() => setActiveView("filings")}
                        className="font-mono text-[10px] text-[var(--m-accent)] hover:underline cursor-pointer"
                      >
                        All ({bundle.news?.data?.length ?? 0}) →
                      </button>
                    </div>
                    <div className="divide-y m-hairline">
                      {(bundle.news?.data ?? []).slice(0, 3).map((item) => (
                        <a
                          key={item.id}
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block py-1.5 text-xs hover:text-[var(--m-accent)] truncate"
                        >
                          <span className="font-mono text-[10px] text-[var(--m-muted)] mr-1.5">
                            [{item.tag}] {item.published_at.slice(5, 10)}
                          </span>
                          {item.title}
                        </a>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              <div className="lg:col-span-4">
                <ButterflyCausalityRail
                  sotp={bundle.sotp?.data}
                  liveSpot={liveSpot}
                  frontAtmIvPct={bundle.options?.data?.summary.front_atm_iv ?? 45}
                  frontDte={bundle.options?.data?.summary.front_dte ?? 30}
                  riskFreeRate={bundle.market?.data?.risk_free_rate.rate_decimal ?? 0.045}
                  dividendYield={bundle.market?.data?.quote.dividend_yield ?? 0}
                  controls={controls}
                  simulatedSpot={simulatedSpot}
                  onChangeControls={setControls}
                  onChangeSimulatedSpot={setSimulatedSpot}
                  onReset={() => {
                    if (bundle.sotp?.data) setControls(defaultSotpControls(bundle.sotp.data));
                    setSimulatedSpot(liveSpot);
                  }}
                  xrayMode={xrayMode}
                />
              </div>
            </div>
          </div>
        ) : activeView === "valuation" ? (
          <MonographValuationView bundle={bundle} theme={theme} lens={lens} xrayMode={xrayMode} />
        ) : activeView === "options" ? (
          <MonographOptionsView bundle={bundle} theme={theme} lens={lens} xrayMode={xrayMode} />
        ) : activeView === "market" ? (
          <MonographMarketView bundle={bundle} theme={theme} lens={lens} xrayMode={xrayMode} />
        ) : (
          <MonographFilingsView bundle={bundle} theme={theme} lens={lens} xrayMode={xrayMode} />
        )}
      </main>

      <MonographDock activeView={activeView} onSelectView={handleSelectDockView} />

      <ProvenanceDrawer target={inspectTarget} onClose={() => setInspectTarget(null)} />
      <MonographCommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        tickers={registry?.tickers ?? []}
        activeTicker={activeTicker}
        filings={bundle?.fundamentals?.data?.filings ?? []}
        theme={theme}
        xrayMode={xrayMode}
        onSelectTicker={handleSelectTicker}
        onSelectView={handleSelectDockView}
        onToggleTheme={handleToggleTheme}
        onToggleXray={() => setPinnedXray((v) => !v)}
        onOpenCompare={() => setWatchlistOpen(true)}
        onOpenCopilot={() => setCopilotOpen(true)}
        onSwitchToV3={onSwitchToV3}
      />
      <MonographWatchlistModal
        open={watchlistOpen}
        onClose={() => setWatchlistOpen(false)}
        entries={registry?.tickers ?? []}
        activeTicker={activeTicker}
        theme={theme}
        onSelectTicker={handleSelectTicker}
      />
      <MonographCopilotDrawer
        open={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        bundle={bundle}
        lens={lens}
      />
    </div>
  );
}
