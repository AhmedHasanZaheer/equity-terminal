"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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

export type DrawerTabId =
  | "valuation"
  | "options"
  | "market"
  | "filings"
  | "watchlist"
  | "copilot";

async function fetchJsonSafe<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function useTerminalData() {
  const [registry, setRegistry] = useState<RegistrySnapshot | null>(null);
  const [activeTicker, setActiveTicker] = useState<string>("GME");
  const [bundle, setBundle] = useState<TickerBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isRefreshingLive, setIsRefreshingLive] = useState<boolean>(false);

  const [lens, setLensState] = useState<ReadingLens>("thesis");
  const [pinnedXray, setPinnedXray] = useState<boolean>(false);
  const [heldXray, setHeldXray] = useState<boolean>(false);
  const xrayMode = pinnedXray || heldXray;

  const [drawerTab, setDrawerTab] = useState<DrawerTabId | null>(null);
  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);

  const [controls, setControls] = useState<SotpScenarioControls | null>(null);
  const [simulatedSpot, setSimulatedSpot] = useState<number>(25);

  useEffect(() => {
    try {
      const savedLens = window.localStorage.getItem("equity-terminal:lens");
      if (savedLens === "thesis" || savedLens === "quant") setLensState(savedLens);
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
      setControls(sotp?.data ? defaultSotpControls(sotp.data) : null);
      setSimulatedSpot(market?.data?.quote.price ?? sotp?.data?.spot_price ?? 25);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTicker]);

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

  const selectTicker = useCallback((ticker: string) => {
    const upper = ticker.toUpperCase();
    setActiveTicker(upper);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("ticker", upper);
      window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore URL errors
    }
  }, []);

  const setLens = useCallback((next: ReadingLens) => {
    setLensState(next);
    try {
      window.localStorage.setItem("equity-terminal:lens", next);
    } catch {
      // ignore
    }
  }, []);

  const refreshLive = useCallback(async () => {
    if (!bundle || isRefreshingLive) return;
    setIsRefreshingLive(true);
    try {
      const res = await fetch(`/api/live-sotp?ticker=${encodeURIComponent(activeTicker)}`, {
        cache: "no-store",
      });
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
                market_cap:
                  sharesEst && sharesEst > 0
                    ? Math.round(live.quote.price * sharesEst)
                    : prev.market.data.quote.market_cap,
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
              return {
                ...c,
                live_price: la.price,
                mtm_value_usd: mv,
                mtm_per_share: Number((mv / old.shares_count).toFixed(4)),
              };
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
  }, [bundle, isRefreshingLive, activeTicker]);

  const resetSimulation = useCallback(() => {
    if (bundle?.sotp?.data) setControls(defaultSotpControls(bundle.sotp.data));
    setSimulatedSpot(bundle?.market?.data?.quote.price ?? bundle?.sotp?.data?.spot_price ?? 25);
  }, [bundle]);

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

  return {
    registry,
    activeTicker,
    selectTicker,
    bundle,
    loading,
    isRefreshingLive,
    refreshLive,
    lens,
    setLens,
    xrayMode,
    pinnedXray,
    toggleXray: () => setPinnedXray((v) => !v),
    drawerTab,
    setDrawerTab,
    paletteOpen,
    setPaletteOpen,
    controls,
    setControls,
    simulatedSpot,
    setSimulatedSpot,
    resetSimulation,
    overallMeta,
    liveSpot,
  };
}
