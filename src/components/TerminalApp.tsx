"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type {
  FundamentalsSnapshot,
  HistorySnapshot,
  LiveSotpApiResponse,
  ManifestSnapshot,
  MarketSnapshot,
  MarketStructureSnapshot,
  NewsSnapshot,
  OptionContractRecord,
  OptionsSnapshot,
  ProvenanceMeta,
  ReadingLens,
  RegistrySnapshot,
  SotpSnapshot,
  TerminalTabId,
  TickerBundle,
} from "@/types/terminal";
import { computeInteractiveSotp, defaultSotpControls } from "@/lib/sotp";
import { buildStrategyFromTemplate, optionRecordToLeg, type StrategyLeg } from "@/lib/strategy";
import { TopCommandBar } from "./TopCommandBar";
import { CatalystCountdownStrip } from "./CatalystCountdownStrip";
import { CommandPalette } from "./CommandPalette";
import { ProvenanceDrawer, type ProvenanceInspectTarget } from "./ProvenancePill";
import { WatchlistModal } from "./WatchlistModal";
import { CopilotDrawer } from "./CopilotDrawer";
import { OverviewTab } from "./tabs/OverviewTab";
import { SotpFloorTab } from "./tabs/SotpFloorTab";
import { OptionsGexTab } from "./tabs/OptionsGexTab";
import { Surface3DTab } from "./tabs/Surface3DTab";
import { MarketStructureTab } from "./tabs/MarketStructureTab";
import { StrategyWorkbenchTab } from "./tabs/StrategyWorkbenchTab";
import { FundamentalsTab } from "./tabs/FundamentalsTab";

async function fetchJsonSafe<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function TerminalApp() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlTicker = searchParams.get("ticker")?.toUpperCase() ?? null;

  const [registry, setRegistry] = useState<RegistrySnapshot | null>(null);
  const [activeTicker, setActiveTicker] = useState<string>(urlTicker ?? "GME");
  const [activeTab, setActiveTab] = useState<TerminalTabId>("overview");
  const [bundle, setBundle] = useState<TickerBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [inspectTarget, setInspectTarget] = useState<ProvenanceInspectTarget | null>(null);

  const [isRefreshingLive, setIsRefreshingLive] = useState<boolean>(false);
  const [liveRefreshNote, setLiveRefreshNote] = useState<string | null>(null);
  const [watchlistOpen, setWatchlistOpen] = useState<boolean>(false);
  const [copilotOpen, setCopilotOpen] = useState<boolean>(false);
  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);
  const [lens, setLens] = useState<ReadingLens>("thesis");

  const [workbenchLegs, setWorkbenchLegs] = useState<StrategyLeg[]>([]);
  const [workbenchShares, setWorkbenchShares] = useState<number>(0);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("equity-terminal:lens");
      if (saved === "thesis" || saved === "quant") {
        setLens(saved);
      }
    } catch {
      // ignore storage access issues
    }
  }, []);

  const handleChangeLens = (next: ReadingLens) => {
    setLens(next);
    try {
      window.localStorage.setItem("equity-terminal:lens", next);
    } catch {
      // ignore storage access issues
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    fetchJsonSafe<RegistrySnapshot>("/data/registry.json").then((reg) => {
      if (reg) {
        setRegistry(reg);
        if (!urlTicker && reg.default_ticker) {
          setActiveTicker(reg.default_ticker.toUpperCase());
        }
      }
    });
  }, [urlTicker]);

  useEffect(() => {
    if (urlTicker && urlTicker !== activeTicker) {
      setActiveTicker(urlTicker);
    }
  }, [urlTicker, activeTicker]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLiveRefreshNote(null);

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
      const nextBundle: TickerBundle = {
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
      setBundle(nextBundle);

      const spot = market?.data?.quote.price ?? options?.data?.summary.spot ?? 25;
      const built = buildStrategyFromTemplate(
        "bull_call_spread",
        options?.data?.contracts ?? [],
        spot
      );
      setWorkbenchLegs(built.legs);
      setWorkbenchShares(built.sharesOverlay);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [activeTicker]);

  const handleSelectTicker = (ticker: string) => {
    const upper = ticker.toUpperCase();
    setActiveTicker(upper);
    router.replace(`/?ticker=${upper}`, { scroll: false });
  };

  const handleRefreshLive = async () => {
    if (!bundle || isRefreshingLive) return;
    setIsRefreshingLive(true);
    try {
      const res = await fetch(`/api/live-sotp?ticker=${encodeURIComponent(activeTicker)}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        setLiveRefreshNote(`Live refresh HTTP ${res.status}`);
        return;
      }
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
                market_cap:
                  sharesEst && sharesEst > 0
                    ? Math.round(live.quote.price * sharesEst)
                    : prev.market.data.quote.market_cap,
              },
              live_assets: {
                ...prev.market.data.live_assets,
                ...live.live_assets,
              },
            },
          };
        }

        let nextSotp = prev.sotp;
        if (prev.sotp?.data) {
          const oldSotp = prev.sotp.data;
          const updatedSpot = live.quote?.price ?? oldSotp.spot_price;
          const updatedComponents = oldSotp.components.map((comp) => {
            const liveAsset = live.live_assets[comp.id];
            if (liveAsset && comp.units) {
              const mtmVal = Number((comp.units * liveAsset.price).toFixed(2));
              return {
                ...comp,
                live_price: liveAsset.price,
                mtm_value_usd: mtmVal,
                mtm_per_share: Number((mtmVal / oldSotp.shares_count).toFixed(4)),
              };
            }
            return comp;
          });

          const patchedSotpPayload = {
            ...oldSotp,
            spot_price: updatedSpot,
            components: updatedComponents,
          };
          const recomputed = computeInteractiveSotp(
            patchedSotpPayload,
            defaultSotpControls(patchedSotpPayload),
            updatedSpot
          );

          nextSotp = {
            ...prev.sotp,
            _meta: {
              ...prev.sotp._meta,
              fetched_at: live._meta.fetched_at,
              status: live._meta.status,
              stale_reason: live._meta.stale_reason,
            },
            data: {
              ...patchedSotpPayload,
              gross_assets_mtm_usd: Number(recomputed.grossAssetsUsd.toFixed(2)),
              net_equity_mtm_usd: Number(recomputed.netEquityUsd.toFixed(2)),
              sotp_floor_mtm: recomputed.impliedFloorPerShare,
              margin_of_safety_pct: recomputed.marginOfSafetyPct,
            },
          };
        }

        return {
          ...prev,
          market: nextMarket,
          sotp: nextSotp,
        };
      });

      if (live._meta.status === "STALE_FALLBACK" || live._meta.status === "UNAVAILABLE") {
        setLiveRefreshNote(
          `Live quote provider unavailable — showing static snapshot (${live._meta.status})${
            live._meta.stale_reason ? `: ${live._meta.stale_reason}` : ""
          }`
        );
      } else {
        setLiveRefreshNote(
          `Live spot synced via ${live._meta.source} at ${new Date(live._meta.fetched_at).toLocaleTimeString()}`
        );
      }
    } catch (err) {
      setLiveRefreshNote(`Live refresh failed: ${err instanceof Error ? err.message : "Network error"}`);
    } finally {
      setIsRefreshingLive(false);
    }
  };

  const handleAddContractToWorkbench = (contract: OptionContractRecord, side: "buy" | "sell") => {
    const newLeg = optionRecordToLeg(contract, side);
    setWorkbenchLegs((prev) => [...prev, newLeg]);
    setActiveTab("strategy");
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
    if (metas.length === 0) return null;

    const degraded = metas.filter((m) => m.status !== "LIVE");
    const latestFetched = metas.map((m) => m.fetched_at).sort().at(-1) ?? metas[0].fetched_at;
    return {
      source: "All Institutional Data Modules (SEC + FINRA + OCC + yfinance + FRED + Coinbase)",
      source_url: metas[0].source_url,
      fetched_at: latestFetched,
      filing_accession: bundle.fundamentals?._meta.filing_accession ?? null,
      status: degraded.length === 0 ? "LIVE" : degraded.length === metas.length ? "UNAVAILABLE" : "STALE",
      stale_reason:
        degraded.length > 0
          ? degraded.map((d) => `${d.source}: ${d.stale_reason ?? d.status}`).join(" | ")
          : null,
    };
  }, [bundle]);

  return (
    <div className="min-h-screen flex flex-col bg-[#090A0C] text-[#F3F4F6]">
      <TopCommandBar
        registryTickers={registry?.tickers ?? []}
        activeTicker={activeTicker}
        onSelectTicker={handleSelectTicker}
        manifest={bundle?.manifest?.manifest ?? null}
        market={bundle?.market ?? null}
        sotp={bundle?.sotp ?? null}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        overallMeta={overallMeta}
        onInspectProvenance={setInspectTarget}
        onRefreshLive={handleRefreshLive}
        isRefreshingLive={isRefreshingLive}
        liveRefreshNote={liveRefreshNote}
        onOpenWatchlist={() => setWatchlistOpen(true)}
        onOpenCopilot={() => setCopilotOpen(true)}
        onOpenCommandPalette={() => setPaletteOpen(true)}
        lens={lens}
        onChangeLens={handleChangeLens}
      />

      <CatalystCountdownStrip
        earnings={bundle?.manifest?.manifest?.earnings ?? null}
        lens={lens}
      />

      <main className="mx-auto w-full max-w-[1520px] flex-1 px-3 sm:px-5 py-4">
        {liveRefreshNote && (
          <div
            className={`mb-3 flex items-center justify-between rounded-lg border px-3 py-1.5 text-[11px] font-mono ${
              liveRefreshNote.includes("STALE_FALLBACK") ||
              liveRefreshNote.includes("UNAVAILABLE") ||
              liveRefreshNote.includes("failed") ||
              liveRefreshNote.includes("HTTP")
                ? "border-amber-500/35 bg-amber-500/10 text-amber-200"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
            }`}
          >
            <span>{liveRefreshNote}</span>
            <button
              type="button"
              onClick={() => setLiveRefreshNote(null)}
              className="text-gray-400 hover:text-gray-200 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {loading || !bundle ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 animate-pulse">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-44 rounded-xl border border-[#1F242D] bg-[#111317]" />
            ))}
          </div>
        ) : (
          <>
            {activeTab === "overview" && (
              <OverviewTab
                bundle={bundle}
                lens={lens}
                onInspectProvenance={setInspectTarget}
                onJumpTab={(t) => setActiveTab(t)}
              />
            )}
            {activeTab === "sotp" && (
              <SotpFloorTab bundle={bundle} lens={lens} onInspectProvenance={setInspectTarget} />
            )}
            {activeTab === "options" && (
              <OptionsGexTab
                bundle={bundle}
                lens={lens}
                onInspectProvenance={setInspectTarget}
                onAddContractToWorkbench={handleAddContractToWorkbench}
              />
            )}
            {activeTab === "surface" && (
              <Surface3DTab bundle={bundle} onInspectProvenance={setInspectTarget} />
            )}
            {activeTab === "structure" && (
              <MarketStructureTab bundle={bundle} lens={lens} onInspectProvenance={setInspectTarget} />
            )}
            {activeTab === "strategy" && (
              <StrategyWorkbenchTab
                bundle={bundle}
                legs={workbenchLegs}
                sharesOverlay={workbenchShares}
                onUpdateLegs={(nextLegs, nextShares) => {
                  setWorkbenchLegs(nextLegs);
                  setWorkbenchShares(nextShares);
                }}
                onInspectProvenance={setInspectTarget}
              />
            )}
            {activeTab === "fundamentals" && (
              <FundamentalsTab bundle={bundle} lens={lens} onInspectProvenance={setInspectTarget} />
            )}
          </>
        )}
      </main>

      <footer className="border-t border-[#1F242D] bg-[#090A0C] px-4 py-3 text-[11px] font-mono text-gray-500">
        <div className="mx-auto max-w-[1520px] flex flex-wrap items-center justify-between gap-2">
          <span>
            $0 Institutional Research Terminal · Ticker-Agnostic Manifest Engine · Zero Fabricated Data
          </span>
          <span>
            Sources: SEC EDGAR, FINRA RegSHO & ATS, OCC FLEX, FRED Treasury, Coinbase Spot, yfinance
          </span>
        </div>
      </footer>

      <ProvenanceDrawer target={inspectTarget} onClose={() => setInspectTarget(null)} />
      <WatchlistModal
        open={watchlistOpen}
        onClose={() => setWatchlistOpen(false)}
        entries={registry?.tickers ?? []}
        activeTicker={activeTicker}
        onSelectTicker={handleSelectTicker}
      />
      <CopilotDrawer
        open={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        bundle={bundle}
        lens={lens}
      />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        tickers={registry?.tickers ?? []}
        activeTicker={activeTicker}
        filings={bundle?.fundamentals?.data?.filings ?? []}
        onSelectTicker={handleSelectTicker}
        onSelectTab={setActiveTab}
        onOpenWatchlistCompare={() => setWatchlistOpen(true)}
        onOpenCopilot={() => setCopilotOpen(true)}
      />
    </div>
  );
}
