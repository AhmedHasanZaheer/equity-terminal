import { describe, expect, it } from "vitest";
import {
  computeMacdSeries,
  computeObvSeries,
  computeRebasedBenchmarkOverlay,
  computeRsiSeries,
  computeTechnicalScorecard,
} from "../technicals";
import type { OhlcvBar } from "@/types/terminal";

function makeBars(closes: number[], volume = 1_000_000): OhlcvBar[] {
  return closes.map((c, idx) => ({
    time: `2026-01-${String(idx + 1).padStart(2, "0")}`,
    open: c * 0.99,
    high: c * 1.01,
    low: c * 0.98,
    close: c,
    volume,
  }));
}

describe("technicals", () => {
  it("computes bounded RSI(14) values between 0 and 100", () => {
    const uptrend = makeBars(Array.from({ length: 40 }, (_, i) => 20 + i * 0.6));
    const rsiUp = computeRsiSeries(uptrend, 14);
    expect(rsiUp.length).toBeGreaterThan(20);
    for (const pt of rsiUp) {
      expect(pt.value).toBeGreaterThanOrEqual(0);
      expect(pt.value).toBeLessThanOrEqual(100);
    }
    expect(rsiUp[rsiUp.length - 1].value).toBeGreaterThan(70);

    const downtrend = makeBars(Array.from({ length: 40 }, (_, i) => 50 - i * 0.6));
    const rsiDn = computeRsiSeries(downtrend, 14);
    expect(rsiDn[rsiDn.length - 1].value).toBeLessThan(30);
  });

  it("computes positive MACD histogram in sustained acceleration", () => {
    const accel = makeBars(Array.from({ length: 50 }, (_, i) => 10 + i * i * 0.04));
    const macd = computeMacdSeries(accel);
    expect(macd.length).toBeGreaterThan(10);
    expect(macd[macd.length - 1].histogram).toBeGreaterThan(0);
  });

  it("tracks OBV rising on up-days and falling on down-days", () => {
    const up = makeBars([10, 11, 12, 13], 500);
    const obvUp = computeObvSeries(up);
    expect(obvUp[obvUp.length - 1].value).toBe(1500);

    const dn = makeBars([13, 12, 11, 10], 500);
    const obvDn = computeObvSeries(dn);
    expect(obvDn[obvDn.length - 1].value).toBe(-1500);
  });

  it("aligns and rebases stock vs SPY overlay to 100", () => {
    const bars = makeBars([20, 22, 24, 26]);
    const spy = [
      { time: "2026-01-01", close: 500 },
      { time: "2026-01-02", close: 505 },
      { time: "2026-01-03", close: 510 },
      { time: "2026-01-04", close: 500 },
    ];
    const overlay = computeRebasedBenchmarkOverlay(bars, spy, 10);
    expect(overlay.stock[0].value).toBe(100);
    expect(overlay.spy[0].value).toBe(100);
    expect(overlay.stock[overlay.stock.length - 1].value).toBe(130);
    expect(overlay.spy[overlay.spy.length - 1].value).toBe(100);
    expect(overlay.excessReturnPct).toBe(30);

    const card = computeTechnicalScorecard(makeBars(Array.from({ length: 60 }, (_, i) => 20 + i * 0.2)));
    expect(card.biasLabel).toBe("Bullish");
    expect(card.rsi14).not.toBeNull();
  });
});
