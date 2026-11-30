import { describe, expect, it } from "vitest";
import {
  computeHistoricalEarningsMoves,
  computeOptionsImpliedMove,
  computeTreasuryMtmEpsSensitivity,
  simulateEarningsIvCrush,
} from "../earnings";
import type { OhlcvBar, OptionContractRecord, OptionsPayload, SecFilingRecord, SotpPayload } from "@/types/terminal";

const mkContract = (
  option_type: "call" | "put",
  strike: number,
  mid: number,
  iv = 0.65,
  expiration = "2026-12-11",
  dte = 13
): OptionContractRecord => ({
  contract_symbol: `GME_${expiration}_${option_type}_${strike}`,
  expiration,
  dte,
  dte_years: dte / 365,
  option_type,
  strike,
  bid: mid * 0.95,
  ask: mid * 1.05,
  mid,
  last_price: mid,
  mark: mid,
  volume: 100,
  open_interest: 500,
  iv,
  iv_source: "yfinance",
  delta: option_type === "call" ? 0.5 : -0.5,
  gamma: 0.08,
  theta: -0.05,
  vega: 0.02,
  rho: 0.01,
  vanna: 0.01,
  charm: 0.01,
  gex_usd: 10000,
  vanna_exposure_usd: 1000,
  charm_exposure_usd: 500,
});

const sampleOptions: OptionsPayload = {
  ticker: "GME",
  expirations: ["2026-12-04", "2026-12-11"],
  summary: {
    spot: 26.0,
    risk_free_rate: 0.0434,
    dividend_yield: 0,
    front_expiry: "2026-12-04",
    front_dte: 6,
    front_atm_iv: 55.0,
    net_gex_total_usd: 20_000_000,
    net_vanna_total_usd: 5_000_000,
    net_charm_total_usd: -2_000_000,
    total_call_oi: 5000,
    total_put_oi: 2000,
    total_call_vol: 1000,
    total_put_vol: 500,
  },
  buckets: {},
  iv_skew: [],
  term_structure: [],
  surface_3d: {
    spot: 26,
    moneyness_grid: [],
    strike_grid: [],
    dte_grid: [],
    expirations: [],
    iv_matrix: [],
    gex_matrix: [],
    vanna_matrix: [],
  },
  contracts: [
    mkContract("call", 26, 1.2, 0.52, "2026-12-04", 6),
    mkContract("put", 26, 1.1, 0.52, "2026-12-04", 6),
    mkContract("call", 26, 1.8, 0.72, "2026-12-11", 13),
    mkContract("put", 26, 1.7, 0.72, "2026-12-11", 13),
    mkContract("call", 28, 0.95, 0.68, "2026-12-11", 13),
    mkContract("put", 24, 0.9, 0.74, "2026-12-11", 13),
  ],
};

describe("earnings.ts event simulator & sensitivity", () => {
  it("selects first post-earnings expiration and computes 0.85x ATM straddle move", () => {
    const move = computeOptionsImpliedMove(sampleOptions, "2026-12-08");
    expect(move).not.toBeNull();
    expect(move?.expiration).toBe("2026-12-11");
    expect(move?.isPostEarnings).toBe(true);
    expect(move?.straddleUsd).toBeCloseTo(3.5, 2);
    expect(move?.expectedMoveUsd).toBeCloseTo(2.98, 2); // 0.85 * 3.5 = 2.975 -> 2.98
    expect(move?.expectedMovePct).toBeCloseTo(11.44, 1);
  });

  it("computes 1D and 5D historical moves from OHLCV aligned with 10-Q/10-K filing dates", () => {
    const bars: OhlcvBar[] = [
      { time: "2026-09-08", open: 20, high: 20.5, low: 19.5, close: 20.0, volume: 1e6 },
      { time: "2026-09-09", open: 22, high: 22.5, low: 21.5, close: 22.0, volume: 2e6 },
      { time: "2026-09-10", open: 22, high: 22.5, low: 21.5, close: 22.5, volume: 1.5e6 },
      { time: "2026-09-11", open: 22.5, high: 23, low: 22, close: 22.8, volume: 1e6 },
      { time: "2026-09-14", open: 23, high: 23.5, low: 22.5, close: 23.0, volume: 1e6 },
      { time: "2026-09-15", open: 23, high: 24.5, low: 23, close: 24.0, volume: 1e6 },
    ];
    const filings: SecFilingRecord[] = [
      {
        accession: "0001326380-26-000055",
        form: "10-Q",
        filing_date: "2026-09-09",
        primary_document: "gme.htm",
        description: "10-Q",
        edgar_url: "https://sec.gov/1",
      },
    ];
    const res = computeHistoricalEarningsMoves(bars, filings);
    expect(res.events).toHaveLength(1);
    expect(res.events[0].move1dPct).toBe(10.0); // (22 - 20) / 20
    expect(res.events[0].move5dPct).toBe(20.0); // (24 - 20) / 20
    expect(res.avgAbs1dPct).toBe(10.0);
  });

  it("models IV crush helping short options (Covered Call) and hurting Long Straddle", () => {
    const cc = simulateEarningsIvCrush({
      strategy: "covered_call",
      contracts: sampleOptions.contracts,
      expiration: "2026-12-11",
      spot: 26.0,
      riskFreeRate: 0.0434,
      dividendYield: 0,
      postMovePct: 0,
      ivCrushPct: 35,
    });
    const straddle = simulateEarningsIvCrush({
      strategy: "long_straddle",
      contracts: sampleOptions.contracts,
      expiration: "2026-12-11",
      spot: 26.0,
      riskFreeRate: 0.0434,
      dividendYield: 0,
      postMovePct: 0,
      ivCrushPct: 35,
    });
    expect(cc).not.toBeNull();
    expect(straddle).not.toBeNull();
    expect(cc!.vegaCrushPnlUsd).toBeGreaterThan(0);
    expect(straddle!.vegaCrushPnlUsd).toBeLessThan(0);
    expect(straddle!.netPnlUsd).toBeLessThan(0);
  });

  it("computes GAAP MTM EPS sensitivity from EBAY & BTC holdings", () => {
    const sotp = {
      shares_count: 500_000_000,
      diluted_shares: 590_000_000,
      components: [
        {
          id: "ebay_stake",
          label: "eBay Inc. Equity Stake (EBAY)",
          category: "equity_stake",
          mtm_value_usd: 5_000_000_000,
          carrying_value_usd: 5_000_000_000,
          mtm_per_share: 10,
          carrying_per_share: 10,
          quote_symbol: "EBAY",
        },
        {
          id: "btc_treasury",
          label: "Bitcoin Treasury Reserve",
          category: "crypto",
          mtm_value_usd: 300_000_000,
          carrying_value_usd: 300_000_000,
          mtm_per_share: 0.6,
          carrying_per_share: 0.6,
          quote_symbol: "BTC-USD",
        },
      ],
    } as unknown as SotpPayload;

    const sens = computeTreasuryMtmEpsSensitivity(sotp, { ebay_stake: 10, btc_treasury: -10 }, 21);
    expect(sens).not.toBeNull();
    // +$500M - $30M = +$470M / 590M shares = +$0.7966/sh pre-tax
    expect(sens!.totalDeltaValueUsd).toBe(470_000_000);
    expect(sens!.totalPreTaxEpsDelta).toBeCloseTo(0.7966, 3);
    expect(sens!.totalAfterTaxEpsDelta).toBeCloseTo(0.7966 * 0.79, 3);
  });
});
