import { describe, expect, it } from "vitest";
import { buildCatalystCountdowns, computeFtdT35Deadline, nextMonthlyOpEx } from "../catalysts";
import { computeFloatLockupBreakdown, computePositioningTension } from "../tension";

describe("catalysts and tension helpers", () => {
  it("computes 3rd Friday Monthly OpEx accurately", () => {
    // Dec 2026: Dec 1 is Tuesday -> 1st Fri Dec 4 -> 3rd Fri Dec 18
    const ref = new Date(Date.UTC(2026, 11, 1));
    expect(nextMonthlyOpEx(ref)).toBe("2026-12-18");

    const countdowns = buildCatalystCountdowns(
      { next_earnings_date: "2026-12-08", fiscal_quarter_label: "Q3 FY26" },
      ref,
    );
    expect(countdowns).toHaveLength(4);
    expect(countdowns[0].daysRemaining).toBe(7);
    expect(countdowns[1].daysRemaining).toBe(17);
  });

  it("classifies FTD T+35 persistence deadlines cleanly", () => {
    const ref = new Date(Date.UTC(2026, 10, 30)); // 2026-11-30
    // Settlement 2026-10-28 + 35d = 2026-12-02 (2 days remaining -> IMMINENT)
    const imminent = computeFtdT35Deadline("2026-10-28", ref);
    expect(imminent.deadlineDate).toBe("2026-12-02");
    expect(imminent.status).toBe("IMMINENT");

    // Settlement 2026-10-01 + 35d = 2026-11-05 (EXPIRED)
    const expired = computeFtdT35Deadline("2026-10-01", ref);
    expect(expired.status).toBe("EXPIRED");
  });

  it("keeps Tension Gauge within 0..100 across extreme inputs", () => {
    const high = computePositioningTension({
      shortPctFloat: 45,
      daysToCover: 14,
      latestShortVolPct: 72,
      netGexTotalUsd: -30_000_000,
      recentFtdMaxUsd: 10_000_000,
    });
    expect(high.score).toBeGreaterThanOrEqual(80);
    expect(high.score).toBeLessThanOrEqual(100);
    expect(high.regime).toBe("Extreme Squeeze Setup");

    const low = computePositioningTension({
      shortPctFloat: 1,
      daysToCover: 1,
      latestShortVolPct: 30,
      netGexTotalUsd: 25_000_000,
    });
    expect(low.score).toBeGreaterThanOrEqual(0);
    expect(low.score).toBeLessThan(35);
  });

  it("uses totalShares denominator and clamps remaining free float >= 0", () => {
    const gme = computeFloatLockupBreakdown({
      totalShares: 502_500_000,
      institutionalShares: 165_000_000,
      insiderPct: 8.5,
      drsShares: 66_200_000,
    });
    expect(gme.freeFloatShares).toBeGreaterThan(0);
    expect(
      Math.abs(gme.institutionalPct + gme.insiderPct + gme.drsPct + gme.freeFloatPct - 100),
    ).toBeLessThan(0.5);

    // Over-allocated sum clamps free float to 0 rather than going negative
    const clamped = computeFloatLockupBreakdown({
      totalShares: 100_000_000,
      institutionalShares: 95_000_000,
      insiderPct: 12,
      drsShares: 10_000_000,
    });
    expect(clamped.freeFloatShares).toBe(0);
    expect(clamped.freeFloatPct).toBe(0);
    expect(clamped.effectiveLockupPct).toBeLessThanOrEqual(100);
  });
});
