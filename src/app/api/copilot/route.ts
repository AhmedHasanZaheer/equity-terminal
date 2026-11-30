import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";

const TICKER_RE = /^[A-Za-z0-9.-]{1,10}$/;
const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-4-hydrogen";

interface GroundingCitation {
  module: string;
  source: string;
  source_url: string;
  fetched_at: string;
  filing_accession?: string | null;
}

async function readJsonSafe<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function buildGroundingContext(ticker: string) {
  const slug = ticker.toLowerCase();
  const root = process.cwd();
  const manifestCfg = await readJsonSafe<Record<string, unknown>>(
    path.join(root, "config", "tickers", `${slug}.json`)
  );
  if (!manifestCfg) return null;

  const dataDir = path.join(root, "public", "data", slug);
  const [manifestSnap, marketSnap, sotpSnap, optionsSnap, fundSnap, msSnap, histSnap] = await Promise.all([
    readJsonSafe<Record<string, any>>(path.join(dataDir, "manifest.json")),
    readJsonSafe<Record<string, any>>(path.join(dataDir, "market.json")),
    readJsonSafe<Record<string, any>>(path.join(dataDir, "sotp.json")),
    readJsonSafe<Record<string, any>>(path.join(dataDir, "options.json")),
    readJsonSafe<Record<string, any>>(path.join(dataDir, "fundamentals.json")),
    readJsonSafe<Record<string, any>>(path.join(dataDir, "market_structure.json")),
    readJsonSafe<Record<string, any>>(path.join(dataDir, "history.json")),
  ]);

  const citations: GroundingCitation[] = [];
  for (const [mod, snap] of [
    ["market", marketSnap],
    ["sotp", sotpSnap],
    ["options", optionsSnap],
    ["fundamentals", fundSnap],
    ["market_structure", msSnap],
    ["history", histSnap],
  ] as const) {
    if (snap?._meta) {
      citations.push({
        module: mod,
        source: String(snap._meta.source ?? mod),
        source_url: String(snap._meta.source_url ?? ""),
        fetched_at: String(snap._meta.fetched_at ?? ""),
        filing_accession: snap._meta.filing_accession ?? null,
      });
    }
  }

  const sData = sotpSnap?.data;
  const oData = optionsSnap?.data;
  const fData = fundSnap?.data;
  const mData = marketSnap?.data;
  const msData = msSnap?.data;

  const packet = {
    ticker: ticker.toUpperCase(),
    name: manifestSnap?.manifest?.name ?? manifestCfg.name,
    cik: manifestSnap?.manifest?.cik ?? manifestCfg.cik,
    quote: mData?.quote ?? null,
    live_assets: mData?.live_assets ?? null,
    earnings_manifest: manifestSnap?.manifest?.earnings ?? manifestCfg.earnings ?? null,
    analyst_coverage: manifestSnap?.manifest?.analyst_coverage ?? manifestCfg.analyst_coverage ?? null,
    supply_chain_shield: manifestSnap?.manifest?.supply_chain_shield ?? manifestCfg.supply_chain_shield ?? null,
    sotp: sData
      ? {
          default_capital_structure: sData.default_capital_structure,
          shares_count: sData.shares_count,
          sotp_floor_mtm: sData.sotp_floor_mtm,
          sotp_floor_pro_forma_par: sData.sotp_floor_pro_forma_par,
          sotp_floor_reported_par: sData.sotp_floor_reported_par,
          sotp_floor_if_converted: sData.sotp_floor_if_converted,
          total_debt_par_usd: sData.total_debt_par_usd,
          total_debt_adjusted_par_usd: sData.total_debt_adjusted_par_usd,
          components: (sData.components ?? []).map((c: any) => ({
            id: c.id,
            label: c.label,
            mtm_value_usd: c.mtm_value_usd,
            mtm_per_share: c.mtm_per_share,
            xbrl_tag: c.xbrl_tag,
            filing_accession: c.filing_accession,
          })),
          debt_items: (sData.debt_items ?? []).map((d: any) => ({
            id: d.id,
            label: d.label,
            adjusted_par_value_usd: d.adjusted_par_value_usd,
            conversion_price: d.conversion_price,
            conversion_status: d.conversion_status,
            put_date: d.put_date,
            maturity_date: d.maturity_date,
            filing_accession: d.filing_accession,
          })),
        }
      : null,
    options_summary: oData?.summary ?? null,
    latest_quarterly_statements: (fData?.quarterly_statements ?? []).slice(0, 4),
    recent_filings: (fData?.filings ?? []).slice(0, 10),
    recent_insiders: (fData?.insider_transactions ?? []).slice(0, 8),
    latest_short_vol: msData?.short_volume?.days?.slice(-5) ?? [],
    latest_ats: msData?.ats_dark_pools?.weekly_totals?.slice(-3) ?? [],
    recent_history_ledger: (histSnap?.data ?? []).slice(-7),
    provenance_citations: citations,
  };

  return { packet, citations };
}

export async function GET() {
  const configured = Boolean(process.env.GEMINI_API_KEY?.trim());
  return NextResponse.json(
    { configured, model: DEFAULT_GEMINI_MODEL },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: NextRequest) {
  let body: { ticker?: string; question?: string; lens?: "thesis" | "quant" } = {};
  try {
    body = (await req.json()) as { ticker?: string; question?: string; lens?: "thesis" | "quant" };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const rawTicker = (body.ticker || "").trim();
  const question = (body.question || "").trim();
  if (!TICKER_RE.test(rawTicker)) {
    return NextResponse.json({ error: "Invalid ticker parameter" }, { status: 400 });
  }
  if (!question) {
    return NextResponse.json({ error: "Question is required" }, { status: 400 });
  }

  const ticker = rawTicker.toUpperCase();
  const grounded = await buildGroundingContext(ticker);
  if (!grounded) {
    return NextResponse.json({ error: `Ticker manifest not found: ${ticker}` }, { status: 404 });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      {
        mode: "setup_required",
        model: DEFAULT_GEMINI_MODEL,
        message: "Setup Required: Add free GEMINI_API_KEY in .env.local or Vercel",
        citations: grounded.citations,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const lensMode = body.lens === "quant" ? "quant" : "thesis";
  const systemInstruction = [
    "You are an institutional equity & options research copilot embedded in a $0 verified-data terminal.",
    "STRICT GROUNDING RULE: Answer ONLY using facts, numbers, dates, filings, and URLs present inside the JSON snapshot packet below.",
    "Never invent figures, consensus calls, or dates outside the snapshot. If a requested data point is absent or null, state explicitly that it is not in the current snapshot.",
    "MANDATORY PROVENANCE CITATIONS: Every factual claim or number must include a bracketed citation like [Source | Accession/URL | Fetched timestamp].",
    lensMode === "quant"
      ? "STYLE (QUANT LENS): Write concisely using exact accounting terminology, XBRL tags, CUSIPs, Greeks/BSM formulas, and par vs carrying distinctions."
      : "STYLE (THESIS LENS): Write concise plain-English investor takeaways connecting balance-sheet protections, catalysts, and positioning to valuation.",
    "Keep responses crisp, structured with Markdown bullets, and concise.",
  ].join("\n");

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    DEFAULT_GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `GROUNDED SNAPSHOT PACKET (${ticker}):\n${JSON.stringify(grounded.packet)}\n\nUSER QUESTION:\n${question}`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.15,
          maxOutputTokens: 900,
        },
      }),
    });

    if (res.status === 429) {
      return NextResponse.json(
        {
          mode: "rate_limited",
          model: DEFAULT_GEMINI_MODEL,
          message: "Gemini free-tier quota limit reached (HTTP 429). Use the deterministic local quick-answers below or retry shortly.",
          citations: grounded.citations,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return NextResponse.json(
        {
          mode: "provider_error",
          model: DEFAULT_GEMINI_MODEL,
          message: `Gemini API HTTP ${res.status}${errText ? `: ${errText.slice(0, 180)}` : ""}`,
          citations: grounded.citations,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const payload = await res.json();
    const answerText =
      payload?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text ?? "")
        .join("")
        .trim() || "No response generated.";

    return NextResponse.json(
      {
        mode: "live",
        model: DEFAULT_GEMINI_MODEL,
        answer: answerText,
        citations: grounded.citations,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        mode: "provider_error",
        model: DEFAULT_GEMINI_MODEL,
        message: `Copilot request failed: ${err instanceof Error ? err.message : "Network error"}`,
        citations: grounded.citations,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
}
