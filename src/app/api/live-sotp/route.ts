import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { LiveAssetQuote, LiveSotpApiResponse, MarketSnapshot, TickerManifest } from "@/types/terminal";

export const revalidate = 60;

const TICKER_RE = /^[A-Za-z0-9.-]{1,10}$/;
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

interface EquityQuoteResult {
  price: number;
  previousClose: number | null;
  change: number | null;
  changePct: number | null;
  source: string;
  sourceUrl: string;
}

async function fetchFinnhubQuote(symbol: string, apiKey: string): Promise<EquityQuoteResult> {
  const encoded = encodeURIComponent(symbol);
  const url = `https://finnhub.io/api/v1/quote?symbol=${encoded}&token=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    next: { revalidate: 60 },
  });
  if (!res.ok) {
    throw new Error(`${symbol}: Finnhub HTTP ${res.status}`);
  }
  const data = await res.json();
  const price = Number(data?.c);
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error(`${symbol}: Finnhub missing valid current price`);
  }
  const prev = Number(data?.pc);
  const previousClose = Number.isFinite(prev) && prev > 0 ? Number(prev.toFixed(4)) : null;
  const rawChg = Number(data?.d);
  const rawChgPct = Number(data?.dp);
  const change = Number.isFinite(rawChg)
    ? Number(rawChg.toFixed(4))
    : previousClose !== null
    ? Number((price - previousClose).toFixed(4))
    : null;
  const changePct = Number.isFinite(rawChgPct)
    ? Number(rawChgPct.toFixed(2))
    : previousClose !== null && change !== null
    ? Number(((change / previousClose) * 100).toFixed(2))
    : null;

  return {
    price: Number(price.toFixed(4)),
    previousClose,
    change,
    changePct,
    source: "Finnhub Real-Time Quote API",
    sourceUrl: `https://finnhub.io/api/v1/quote?symbol=${encoded}`,
  };
}

async function fetchYahooChartSpot(symbol: string): Promise<EquityQuoteResult> {
  const encoded = encodeURIComponent(symbol);
  const urls = [
    `https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?interval=1d&range=5d`,
    `https://query2.finance.yahoo.com/v8/finance/chart/${encoded}?interval=1d&range=5d`,
  ];

  let lastErr = "Yahoo Finance unreachable";
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": BROWSER_UA, Accept: "application/json" },
        next: { revalidate: 60 },
      });
      if (!res.ok) {
        lastErr = `Yahoo HTTP ${res.status}`;
        continue;
      }
      const data = await res.json();
      const meta = data?.chart?.result?.[0]?.meta;
      const price = Number(meta?.regularMarketPrice);
      if (!Number.isFinite(price) || price <= 0) {
        lastErr = "Yahoo missing regularMarketPrice";
        continue;
      }
      const prev = Number(meta?.chartPreviousClose ?? meta?.previousClose);
      const previousClose = Number.isFinite(prev) && prev > 0 ? prev : null;
      const change = previousClose !== null ? Number((price - previousClose).toFixed(4)) : null;
      const changePct =
        previousClose !== null && change !== null
          ? Number(((change / previousClose) * 100).toFixed(2))
          : null;
      return {
        price: Number(price.toFixed(4)),
        previousClose: previousClose !== null ? Number(previousClose.toFixed(4)) : null,
        change,
        changePct,
        source: "Yahoo Finance v8 Live Chart",
        sourceUrl: `https://finance.yahoo.com/quote/${encoded}`,
      };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(`${symbol}: ${lastErr}`);
}

async function fetchEquitySpotWithWaterfall(symbol: string): Promise<EquityQuoteResult> {
  const finnhubKey = process.env.FINNHUB_API_KEY?.trim();
  const errors: string[] = [];

  if (finnhubKey) {
    try {
      return await fetchFinnhubQuote(symbol, finnhubKey);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  try {
    return await fetchYahooChartSpot(symbol);
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  throw new Error(errors.join("; "));
}

async function fetchCoinbaseSpot(symbol: string): Promise<number> {
  const url = `https://api.coinbase.com/v2/prices/${encodeURIComponent(symbol)}/spot`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    next: { revalidate: 60 },
  });
  if (!res.ok) {
    throw new Error(`${symbol}: Coinbase HTTP ${res.status}`);
  }
  const json = await res.json();
  const amount = Number(json?.data?.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error(`${symbol}: Invalid Coinbase spot amount`);
  }
  return Number(amount.toFixed(4));
}

async function loadStaticMarketSnapshot(slug: string): Promise<MarketSnapshot | null> {
  try {
    const marketPath = path.join(process.cwd(), "public", "data", slug, "market.json");
    const raw = await fs.readFile(marketPath, "utf-8");
    return JSON.parse(raw) as MarketSnapshot;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const rawTicker = (request.nextUrl.searchParams.get("ticker") ?? "GME").trim();
  if (!TICKER_RE.test(rawTicker)) {
    return NextResponse.json({ error: "Invalid ticker format" }, { status: 400 });
  }

  const slug = rawTicker.toLowerCase();
  const manifestPath = path.join(process.cwd(), "config", "tickers", `${slug}.json`);
  let manifest: TickerManifest;
  try {
    const raw = await fs.readFile(manifestPath, "utf-8");
    manifest = JSON.parse(raw) as TickerManifest;
  } catch {
    return NextResponse.json({ error: `Manifest not found for ${rawTicker}` }, { status: 404 });
  }

  const attemptedAt = new Date().toISOString();
  const errors: string[] = [];
  let usedStaticFallback = false;

  const [staticSnap, primaryRes, ...assetResults] = await Promise.all([
    loadStaticMarketSnapshot(slug),
    Promise.resolve()
      .then(() => fetchEquitySpotWithWaterfall(manifest.ticker))
      .then((val) => ({ ok: true as const, val }))
      .catch((err) => ({ ok: false as const, err: err instanceof Error ? err.message : String(err) })),
    ...manifest.sotp.live_assets.map(async (asset) => {
      try {
        if (asset.asset_type === "crypto") {
          const px = await fetchCoinbaseSpot(asset.quote_symbol);
          const item: LiveAssetQuote = {
            id: asset.id,
            label: asset.label,
            asset_type: "crypto",
            quote_symbol: asset.quote_symbol,
            price: px,
            previous_close: null,
            change_pct: null,
            source: "Coinbase Public Spot API",
            source_url: `https://api.coinbase.com/v2/prices/${asset.quote_symbol}/spot`,
            fetched_at: attemptedAt,
          };
          return { ok: true as const, id: asset.id, item };
        }
        const eq = await fetchEquitySpotWithWaterfall(asset.quote_symbol);
        const item: LiveAssetQuote = {
          id: asset.id,
          label: asset.label,
          asset_type: "equity",
          quote_symbol: asset.quote_symbol,
          price: eq.price,
          previous_close: eq.previousClose,
          change_pct: eq.changePct,
          source: eq.source,
          source_url: eq.sourceUrl,
          fetched_at: attemptedAt,
        };
        return { ok: true as const, id: asset.id, item };
      } catch (err) {
        return {
          ok: false as const,
          id: asset.id,
          err: err instanceof Error ? err.message : String(err),
        };
      }
    }),
  ]);

  let quote: LiveSotpApiResponse["quote"] = null;
  let primarySource = process.env.FINNHUB_API_KEY?.trim() ? "Finnhub + Yahoo Finance" : "Yahoo Finance v8";
  if (primaryRes.ok) {
    quote = {
      price: primaryRes.val.price,
      previous_close: primaryRes.val.previousClose,
      change: primaryRes.val.change,
      change_pct: primaryRes.val.changePct,
    };
    primarySource = primaryRes.val.source;
  } else {
    errors.push(primaryRes.err);
    const staticQuote = staticSnap?.data?.quote;
    if (staticQuote && staticQuote.price > 0) {
      usedStaticFallback = true;
      quote = {
        price: staticQuote.price,
        previous_close: staticQuote.previous_close ?? null,
        change: staticQuote.change ?? null,
        change_pct: staticQuote.change_pct ?? null,
      };
    }
  }

  const liveAssets: Record<string, LiveAssetQuote> = {};
  for (const res of assetResults) {
    if (res.ok) {
      liveAssets[res.id] = res.item;
    } else {
      errors.push(res.err);
      const staticAsset = staticSnap?.data?.live_assets?.[res.id];
      if (staticAsset && staticAsset.price > 0) {
        usedStaticFallback = true;
        liveAssets[res.id] = staticAsset;
      }
    }
  }

  const hasAnyData = quote !== null || Object.keys(liveAssets).length > 0;
  const status =
    errors.length === 0
      ? "LIVE"
      : usedStaticFallback
      ? "STALE_FALLBACK"
      : hasAnyData
      ? "STALE"
      : "UNAVAILABLE";

  const fetchedAt =
    status === "STALE_FALLBACK" && !primaryRes.ok && staticSnap?._meta?.fetched_at
      ? staticSnap._meta.fetched_at
      : attemptedAt;

  const payload: LiveSotpApiResponse = {
    ticker: manifest.ticker.toUpperCase(),
    quote,
    live_assets: liveAssets,
    _meta: {
      source: `Next.js /api/live-sotp (${primarySource} + Coinbase Spot)`,
      source_url: `https://finance.yahoo.com/quote/${manifest.ticker.toUpperCase()}`,
      fetched_at: fetchedAt,
      formula_notes:
        "60s edge-cached live quotes: Finnhub (if FINNHUB_API_KEY set) -> Yahoo Finance v8 -> static public/data/<ticker>/market.json fallback.",
      status,
      stale_reason: errors.length > 0 ? errors.join(" | ") : null,
      last_attempted_at: errors.length > 0 ? attemptedAt : null,
    },
  };

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
    },
  });
}
