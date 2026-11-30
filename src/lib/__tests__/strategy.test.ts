import { describe, expect, it } from "vitest";
import { evaluateStrategy, type StrategyLeg } from "../strategy";

describe("strategy.ts multi-leg option engine", () => {
  it("computes bull call spread max profit, max loss, and exact breakeven", () => {
    const legs: StrategyLeg[] = [
      {
        id: "long-25c",
        side: "buy",
        optionType: "call",
        strike: 25,
        expiration: "2026-12-18",
        dte: 30,
        qty: 1,
        premium: 2.5,
        iv: 0.55,
      },
      {
        id: "short-30c",
        side: "sell",
        optionType: "call",
        strike: 30,
        expiration: "2026-12-18",
        dte: 30,
        qty: 1,
        premium: 0.9,
        iv: 0.55,
      },
    ];

    const res = evaluateStrategy({
      legs,
      spot: 26.34,
      riskFreeRate: 0.0436,
      dividendYield: 0,
      daysForward: 0,
      ivShiftPct: 0,
    });

    // Net debit = (2.50 - 0.90) * 100 = -$160
    expect(res.netEntryCashflow).toBeCloseTo(-160, 2);
    // Max loss = -$160, Max profit = (5.00 - 1.60)*100 = +$340
    expect(res.maxLoss).toBeCloseTo(-160, 1);
    expect(res.maxProfit).toBeCloseTo(340, 1);
    // Breakeven = 25 + 1.60 = $26.60
    expect(res.breakevens.length).toBe(1);
    expect(res.breakevens[0]).toBeCloseTo(26.6, 1);
    expect(res.probOfProfitPct).toBeGreaterThan(0);
    expect(res.probOfProfitPct).toBeLessThan(100);
    expect(res.aggregateGreeks.delta).toBeGreaterThan(0);
  });

  it("identifies unlimited upside on naked long call", () => {
    const res = evaluateStrategy({
      legs: [
        {
          id: "c25",
          side: "buy",
          optionType: "call",
          strike: 25,
          expiration: "2026-12-18",
          dte: 30,
          qty: 2,
          premium: 2.0,
          iv: 0.6,
        },
      ],
      spot: 26,
      riskFreeRate: 0.04,
      dividendYield: 0,
      daysForward: 0,
      ivShiftPct: 0,
    });
    expect(res.maxProfit).toBe("Unlimited");
    expect(res.maxLoss).toBeCloseTo(-400, 1);
  });
});
