import { describe, expect, it } from "vitest";
import {
  buildMobileSotpBridgeRows,
  computeInteractiveSotp,
  computeOverviewTreasurySummary,
  defaultSotpControls,
} from "../sotp";
import type { SotpPayload } from "@/types/terminal";

const sampleSotp: SotpPayload = {
  ticker: "GME",
  spot_price: 26.34,
  shares_basis: "DEI Filing Cover Shares",
  shares_count: 500_000_000,
  dei_shares: 500_000_000,
  basic_shares: 450_000_000,
  diluted_shares: 590_000_000,
  if_converted_shares: 500_000_000,
  default_capital_structure: "pro_forma",
  post_filing_cash_adjustment_usd: -358_400_000,
  opco_metric_name: "operating_income_ttm",
  opco_metric_ttm_usd: 400_000_000,
  opco_default_multiple: 6,
  opco_min_multiple: 0,
  opco_max_multiple: 15,
  gross_assets_mtm_usd: 11_724_200_000,
  gross_assets_carrying_usd: 11_900_000_000,
  total_debt_par_usd: 4_200_000_000,
  total_debt_adjusted_par_usd: 2_800_000_000,
  total_debt_carrying_usd: 4_167_800_000,
  total_debt_adjusted_usd: 2_778_200_000,
  net_equity_mtm_usd: 8_924_200_000,
  net_equity_carrying_usd: 9_121_800_000,
  sotp_floor_mtm: 17.85,
  sotp_floor_carrying: 18.24,
  sotp_floor_post_exchange: 17.85,
  sotp_floor_pro_forma_par: 17.85,
  sotp_floor_pro_forma_carrying: 17.89,
  sotp_floor_reported_par: 17.52,
  sotp_floor_if_converted: 17.85,
  margin_of_safety_pct: -32.23,
  components: [
    {
      id: "cash",
      label: "Cash",
      category: "cash",
      mtm_value_usd: 5_000_000_000,
      carrying_value_usd: 5_000_000_000,
      mtm_per_share: 10,
      carrying_per_share: 10,
    },
    {
      id: "ebay_stake",
      label: "EBAY Stake",
      category: "equity_stake",
      units: 40_000_000,
      live_price: 110,
      mtm_value_usd: 4_400_000_000,
      carrying_value_usd: 4_800_000_000,
      mtm_per_share: 8.8,
      carrying_per_share: 9.6,
    },
    {
      id: "btc_treasury",
      label: "BTC Reserve",
      category: "crypto",
      units: 4_710,
      live_price: 60_000,
      mtm_value_usd: 282_600_000,
      carrying_value_usd: 294_100_000,
      mtm_per_share: 0.5652,
      carrying_per_share: 0.5882,
    },
    {
      id: "opco",
      label: "Core OpCo",
      category: "opco",
      mtm_value_usd: 2_400_000_000,
      carrying_value_usd: 2_400_000_000,
      mtm_per_share: 4.8,
      carrying_per_share: 4.8,
    },
  ],
  debt_items: [
    {
      id: "conv_2030",
      label: "2030 Notes",
      par_value_usd: 1_500_000_000,
      adjusted_par_value_usd: 1_100_000_000,
      carrying_value_usd: 1_485_600_000,
      post_filing_adjustment_usd: -400_000_000,
      adjusted_value_usd: 1_089_400_000,
      conversion_rate: 33.497,
      conversion_price: 29.85,
      conversion_status: "OTM_DEBT",
      if_converted_shares: 36_846_700,
    },
    {
      id: "conv_2032",
      label: "2032 Notes",
      par_value_usd: 2_700_000_000,
      adjusted_par_value_usd: 1_700_000_000,
      carrying_value_usd: 2_682_200_000,
      post_filing_adjustment_usd: -1_000_000_000,
      adjusted_value_usd: 1_688_800_000,
      conversion_rate: 34.5872,
      conversion_price: 28.91,
      conversion_status: "OTM_DEBT",
      if_converted_shares: 58_798_240,
    },
  ],
  sankey_nodes: [],
  sankey_links: [],
  sensitivity_grid: {
    row_label: "EBAY",
    col_label: "BTC",
    row_values: [100],
    col_values: [60000],
    matrix: [[15]],
  },
  sector_kpis: [],
  revenue_segments: [],
  naics_benchmarks: [],
};

describe("sotp.ts interactive scenario calculator", () => {
  it("never lets If-Converted exceed Pro-Forma when below $28.91 (anti-dilutive guard)", () => {
    const base = defaultSotpControls(sampleSotp);
    // Pro-forma: Cash (5B - 0.3584B) + 4.4B + 0.2826B + 2.4B = 11.7242B; -2.8B par debt = 8.9242B / 500M = $17.85
    const pf = computeInteractiveSotp(sampleSotp, base);
    expect(pf.impliedFloorPerShare).toBeCloseTo(17.85, 2);

    // Reported mode: unadjusted 5B cash + 4.4B + 0.2826B + 2.4B = 12.0826B; -4.2B par debt = 7.8826B / 450M = $17.52
    const rep = computeInteractiveSotp(sampleSotp, {
      ...base,
      capitalStructureMode: "reported",
    });
    expect(rep.impliedFloorPerShare).toBeCloseTo(17.52, 2);

    // If-Converted Diluted below $28.91: BOTH tranches stay OTM_DEBT -> equal to Pro-Forma ($17.85), never inflated
    const dilOtm = computeInteractiveSotp(sampleSotp, {
      ...base,
      capitalStructureMode: "diluted",
    });
    expect(dilOtm.impliedFloorPerShare).toBeLessThanOrEqual(pf.impliedFloorPerShare);
    expect(dilOtm.impliedFloorPerShare).toBeCloseTo(pf.impliedFloorPerShare, 2);
    expect(dilOtm.trancheStatuses["conv_2032"]).toBe("OTM_DEBT");
    expect(dilOtm.trancheStatuses["conv_2030"]).toBe("OTM_DEBT");
    expect(dilOtm.convertedDebtIds).toHaveLength(0);
  });

  it("evaluates 2032 ($28.91) and 2030 ($29.85) tranches independently when stressed into the money", () => {
    const base = defaultSotpControls(sampleSotp);
    // Raise EBAY to $254 -> adds 40M*(254-110) = $5.76B => Pro-Forma = (8.9242+5.76)/500M = $29.37/sh
    // $29.37 >= $28.91 (2032 converts!) and < $29.85 (2030 stays OTM_DEBT!)
    const midControls = {
      ...base,
      assetPriceOverrides: { ...base.assetPriceOverrides, ebay_stake: 254 },
    };
    const pfMid = computeInteractiveSotp(sampleSotp, midControls);
    const dilMid = computeInteractiveSotp(sampleSotp, {
      ...midControls,
      capitalStructureMode: "diluted",
    });
    expect(pfMid.impliedFloorPerShare).toBeCloseTo(29.37, 2);
    expect(dilMid.trancheStatuses["conv_2032"]).toBe("CONVERTED");
    expect(dilMid.trancheStatuses["conv_2030"]).toBe("OTM_DEBT");
    expect(dilMid.impliedFloorPerShare).toBeLessThanOrEqual(pfMid.impliedFloorPerShare);

    // Raise EBAY to $310 -> Pro-Forma > $33/sh => BOTH tranches convert dilutively
    const highControls = {
      ...base,
      assetPriceOverrides: { ...base.assetPriceOverrides, ebay_stake: 310 },
    };
    const pfHigh = computeInteractiveSotp(sampleSotp, highControls);
    const dilHigh = computeInteractiveSotp(sampleSotp, {
      ...highControls,
      capitalStructureMode: "diluted",
    });
    expect(dilHigh.trancheStatuses["conv_2032"]).toBe("CONVERTED");
    expect(dilHigh.trancheStatuses["conv_2030"]).toBe("CONVERTED");
    expect(dilHigh.impliedFloorPerShare).toBeLessThan(pfHigh.impliedFloorPerShare);
  });

  it("computes pro-forma Overview treasury summary and shortened mobile bridge rows", () => {
    const gmeLike: SotpPayload = {
      ...sampleSotp,
      components: sampleSotp.components.map((c) =>
        c.id === "ebay_stake"
          ? { ...c, quote_symbol: "EBAY" }
          : c.id === "btc_treasury"
          ? { ...c, quote_symbol: "BTC-USD" }
          : c
      ),
    };

    const summary = computeOverviewTreasurySummary(gmeLike);
    expect(summary.isProForma).toBe(true);
    expect(summary.debtLabel).toBe("Pro-Forma Debt");
    expect(summary.grossCashAndInvUsd).toBe(9_324_200_000);
    expect(summary.activeDebtParUsd).toBe(2_800_000_000);
    expect(summary.netCashAndInvUsd).toBe(6_524_200_000);

    const rows = buildMobileSotpBridgeRows(gmeLike);
    expect(rows.map((r) => r.label)).toEqual([
      "Cash",
      "EBAY Stake",
      "BTC",
      "OpCo",
      "Pro-Forma Debt",
      "Equity Floor",
    ]);
    expect(rows[0].valueUsd).toBe(4_641_600_000);
    expect(rows.at(-2)?.valueUsd).toBe(-2_800_000_000);
    expect(rows.at(-1)?.perShare).toBe(17.85);

    const reportedSummary = computeOverviewTreasurySummary({
      ...gmeLike,
      default_capital_structure: "reported",
    });
    expect(reportedSummary.isProForma).toBe(false);
    expect(reportedSummary.debtLabel).toBe("Par Debt");
    expect(reportedSummary.activeDebtParUsd).toBe(4_200_000_000);
  });
});
