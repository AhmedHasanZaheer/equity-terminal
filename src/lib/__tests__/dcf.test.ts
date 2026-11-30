import { describe, expect, it } from "vitest";
import { evaluateDcf } from "../dcf";

describe("dcf.ts 5Y unlevered DCF engine", () => {
  it("computes consistent DCF valuation, equity bridge, and 5x5 sensitivity grid", () => {
    const res = evaluateDcf({
      baseRevenueUsd: 3_550_000_000,
      revenueCagrPct: 4.0,
      fcfMarginPct: 12.0,
      waccPct: 10.0,
      terminalGrowthPct: 2.5,
      nonOpNetCashUsd: 7_000_000_000,
      sharesCount: 500_000_000,
      spotPrice: 26.34,
      includeNonOpAssets: true,
    });

    expect(res.projections).toHaveLength(5);
    expect(res.sumPvFcfUsd).toBeGreaterThan(0);
    expect(res.pvTerminalValueUsd).toBeGreaterThan(res.sumPvFcfUsd);
    expect(res.impliedEquityValueUsd).toBeCloseTo(
      res.opCoEnterpriseValueUsd + 7_000_000_000,
      0
    );
    expect(res.sensitivityMatrix).toHaveLength(5);
    expect(res.sensitivityMatrix[0]).toHaveLength(5);
    // Lower WACC (row 0) should yield higher share price than higher WACC (row 4)
    expect(res.sensitivityMatrix[0][2]).toBeGreaterThan(res.sensitivityMatrix[4][2]);
    // Higher terminal growth (col 4) should yield higher share price than lower growth (col 0)
    expect(res.sensitivityMatrix[2][4]).toBeGreaterThan(res.sensitivityMatrix[2][0]);
  });
});
