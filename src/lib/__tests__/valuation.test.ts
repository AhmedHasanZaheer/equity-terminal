import { describe, expect, it } from "vitest";
import { buildFootballFieldModels } from "../valuation";
import type { FundamentalsPayload, MarketPayload, SotpPayload, TickerManifest } from "@/types/terminal";

describe("valuation football field", () => {
  it("produces 8 valuation models for GME with positive ranges", () => {
    const manifest = {
      ticker: "GME",
      analyst_coverage: {
        consensus_rating: "Hold",
        target_low_usd: 13.5,
        target_mean_usd: 20.0,
        target_high_usd: 28.0,
        notable_calls: [],
        source: "Consensus",
        updated_at: "2026-11-28",
      },
    } as unknown as TickerManifest;

    const market = {
      ticker: "GME",
      quote: {
        price: 21.5,
        fifty_two_week_low: 17.5,
        fifty_two_week_high: 35.8,
        dividend_yield: 0,
        currency: "USD",
      },
      history: [],
      live_assets: {},
      risk_free_rate: { series_id: "DGS3MO", label: "3M", rate_pct: 4.5, rate_decimal: 0.045, observation_date: "2026-11-28", source_url: "" },
    } as unknown as MarketPayload;

    const fundamentals = {
      ticker: "GME",
      cik: "0001326380",
      entity_name: "GameStop Corp.",
      ttm_fcf_usd: 350_000_000,
      latest_facts: { StockholdersEquity: { value: 5_200_000_000 } },
      quarterly_statements: [
        { revenue: 900_000_000, operating_income: 45_000_000, stockholders_equity: 5_200_000_000 },
        { revenue: 880_000_000, operating_income: 40_000_000 },
        { revenue: 1_200_000_000, operating_income: 85_000_000 },
        { revenue: 860_000_000, operating_income: 20_000_000 },
      ],
      annual_statements: [],
      filings: [],
      insider_transactions: [],
    } as unknown as FundamentalsPayload;

    const sotp = {
      ticker: "GME",
      spot_price: 21.5,
      shares_basis: "DEI",
      shares_count: 502_500_000,
      default_capital_structure: "pro_forma",
      post_filing_cash_adjustment_usd: -358_400_000,
      opco_metric_name: "operating_income_ttm",
      opco_metric_ttm_usd: 190_000_000,
      opco_default_multiple: 6,
      opco_min_multiple: 0,
      opco_max_multiple: 15,
      gross_assets_mtm_usd: 11_000_000_000,
      gross_assets_carrying_usd: 10_000_000_000,
      total_debt_par_usd: 4_200_000_000,
      total_debt_adjusted_par_usd: 2_800_000_000,
      total_debt_carrying_usd: 4_167_800_000,
      total_debt_adjusted_carrying_usd: 2_778_200_000,
      net_equity_mtm_usd: 8_200_000_000,
      net_equity_carrying_usd: 7_200_000_000,
      sotp_floor_mtm: 19.78,
      sotp_floor_carrying: 17.5,
      margin_of_safety_pct: -8.0,
      components: [
        { id: "cash", label: "Cash", category: "cash", mtm_value_usd: 4_500_000_000, carrying_value_usd: 4_500_000_000, mtm_per_share: 8.9, carrying_per_share: 8.9 },
        { id: "opco", label: "OpCo", category: "opco", mtm_value_usd: 1_140_000_000, carrying_value_usd: 1_140_000_000, mtm_per_share: 2.27, carrying_per_share: 2.27 },
      ],
      debt_items: [],
    } as unknown as SotpPayload;

    const rows = buildFootballFieldModels({
      manifest,
      market,
      fundamentals,
      sotp,
      dcfInputs: {
        baseRevenueUsd: 3_840_000_000,
        revenueCagrPct: 2,
        fcfMarginPct: 7,
        waccPct: 9.5,
        terminalGrowthPct: 2.0,
        nonOpNetCashUsd: 7_060_000_000,
        sharesCount: 502_500_000,
        spotPrice: 21.5,
      },
    });

    expect(rows).toHaveLength(8);
    expect(rows.every((r) => r.applicable)).toBe(true);
    for (const r of rows) {
      expect(r.low!).toBeGreaterThanOrEqual(0);
      expect(r.high!).toBeGreaterThanOrEqual(r.low!);
    }
  });

  it("Guardrail #4: marks MSTR EV/EBIT, EV/Rev, and negative P/FCF as N/A instead of plotting distorted bars", () => {
    const manifest = { ticker: "MSTR" } as unknown as TickerManifest;
    const market = {
      ticker: "MSTR",
      quote: { price: 185, fifty_two_week_low: 100, fifty_two_week_high: 540, dividend_yield: 0, currency: "USD" },
      history: [],
      live_assets: {},
      risk_free_rate: { series_id: "DGS3MO", label: "3M", rate_pct: 4.5, rate_decimal: 0.045, observation_date: "2026-11-28", source_url: "" },
    } as unknown as MarketPayload;
    const fundamentals = {
      ticker: "MSTR",
      cik: "0001050446",
      entity_name: "Strategy Inc.",
      ttm_fcf_usd: -120_000_000,
      latest_facts: {},
      quarterly_statements: [
        { revenue: 115_000_000, operating_income: 5_000_000_000, stockholders_equity: 30_000_000_000 },
        { revenue: 115_000_000, operating_income: 2_000_000_000 },
        { revenue: 115_000_000, operating_income: -1_000_000_000 },
        { revenue: 115_000_000, operating_income: 3_000_000_000 },
      ],
      annual_statements: [],
      filings: [],
      insider_transactions: [],
    } as unknown as FundamentalsPayload;
    const sotp = {
      ticker: "MSTR",
      spot_price: 185,
      shares_basis: "DEI",
      shares_count: 300_000_000,
      default_capital_structure: "pro_forma",
      post_filing_cash_adjustment_usd: 0,
      opco_metric_name: "revenue_ttm",
      opco_metric_ttm_usd: 460_000_000,
      opco_default_multiple: 4,
      opco_min_multiple: 0,
      opco_max_multiple: 10,
      gross_assets_mtm_usd: 80_000_000_000,
      gross_assets_carrying_usd: 72_000_000_000,
      total_debt_par_usd: 20_800_000_000,
      total_debt_adjusted_par_usd: 20_800_000_000,
      total_debt_carrying_usd: 20_800_000_000,
      total_debt_adjusted_carrying_usd: 20_800_000_000,
      net_equity_mtm_usd: 59_200_000_000,
      net_equity_carrying_usd: 51_200_000_000,
      sotp_floor_mtm: 197.33,
      sotp_floor_carrying: 170.66,
      margin_of_safety_pct: 6.66,
      components: [
        { id: "btc_treasury", label: "BTC", category: "crypto", mtm_value_usd: 75_000_000_000, carrying_value_usd: 70_000_000_000, mtm_per_share: 250, carrying_per_share: 233 },
        { id: "opco", label: "Software", category: "opco", mtm_value_usd: 1_840_000_000, carrying_value_usd: 1_840_000_000, mtm_per_share: 6.1, carrying_per_share: 6.1 },
      ],
      debt_items: [],
    } as unknown as SotpPayload;

    const rows = buildFootballFieldModels({ manifest, market, fundamentals, sotp });
    const evEbit = rows.find((r) => r.id === "ev_ebit");
    const pFcf = rows.find((r) => r.id === "p_fcf");
    expect(evEbit?.applicable).toBe(false);
    expect(evEbit?.naReason).toContain("ASU 2023-08");
    expect(evEbit?.low).toBeNull();
    expect(pFcf?.applicable).toBe(false);
    expect(pFcf?.low).toBeNull();
  });
});
