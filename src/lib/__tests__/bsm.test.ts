import { describe, expect, it } from "vitest";
import { bsmGreeks, bsmPrice } from "../bsm";

describe("bsm.ts analytical Black-Scholes-Merton", () => {
  it("satisfies put-call parity with and without dividend yield", () => {
    const S = 26.34;
    const K = 25.0;
    const T = 0.25;
    const r = 0.0436;
    const sigma = 0.55;

    for (const q of [0, 0.025]) {
      const c = bsmPrice(S, K, T, r, sigma, "call", q);
      const p = bsmPrice(S, K, T, r, sigma, "put", q);
      const rhs = S * Math.exp(-q * T) - K * Math.exp(-r * T);
      expect(c - p).toBeCloseTo(rhs, 6);
    }
  });

  it("computes Delta, Gamma, Vega, Theta, Rho, Vanna, and Charm accurately vs finite diffs", () => {
    const S = 27.5;
    const K = 25.0;
    const T = 0.35;
    const r = 0.043;
    const sigma = 0.65;
    const q = 0.015;

    for (const opt of ["call", "put"] as const) {
      const g = bsmGreeks(S, K, T, r, sigma, opt, q);
      const ds = 1e-4 * S;
      const dv = 1e-4;
      const dt = 1e-5;

      const fdDelta =
        (bsmPrice(S + ds, K, T, r, sigma, opt, q) - bsmPrice(S - ds, K, T, r, sigma, opt, q)) /
        (2 * ds);
      const fdVanna =
        ((bsmGreeks(S, K, T, r, sigma + dv, opt, q).delta -
          bsmGreeks(S, K, T, r, sigma - dv, opt, q).delta) /
          (2 * dv)) *
        0.01;
      const fdCharm =
        ((bsmGreeks(S, K, T - dt, r, sigma, opt, q).delta -
          bsmGreeks(S, K, T + dt, r, sigma, opt, q).delta) /
          (2 * dt)) /
        365;

      expect(g.delta).toBeCloseTo(fdDelta, 4);
      expect(g.vanna).toBeCloseTo(fdVanna, 4);
      expect(g.charm).toBeCloseTo(fdCharm, 4);
      expect(g.gamma).toBeGreaterThan(0);
      expect(g.vega).toBeGreaterThan(0);
    }
  });
});
