/**
 * Client-side analytical Black-Scholes-Merton pricing & Greeks engine.
 * Mirrors backend/src/terminal/quant/bsm.py to <1e-6 numerical tolerance.
 */

export type OptionType = "call" | "put";

export interface GreeksResult {
  price: number;
  delta: number;
  gamma: number;
  vega: number; // per 1% (+0.01) IV move
  theta: number; // daily calendar-day decay
  rho: number; // per 1% (+0.01) rate move
  vanna: number; // dDelta / dSigma per 1% (+0.01) IV move
  charm: number; // dDelta / dt per 1 calendar day forward
}

const SQRT_2PI = Math.sqrt(2 * Math.PI);
const SQRT_2 = Math.SQRT2;

/** High-precision error function (Abramowitz & Stegun 7.1.26, max error 1.5e-7). */
export function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / SQRT_2PI;
}

export function normCdf(x: number): number {
  return 0.5 * (1 + erf(x / SQRT_2));
}

export function bsmPrice(
  S: number,
  K: number,
  T: number,
  r: number,
  sigma: number,
  optionType: OptionType,
  q = 0
): number {
  if (S <= 0 || K <= 0) return 0;
  if (T <= 1e-8) {
    return optionType === "call" ? Math.max(0, S - K) : Math.max(0, K - S);
  }
  const sig = Math.max(sigma, 1e-6);
  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r - q + 0.5 * sig * sig) * T) / (sig * sqrtT);
  const d2 = d1 - sig * sqrtT;
  const discQ = Math.exp(-q * T);
  const discR = Math.exp(-r * T);

  if (optionType === "call") {
    return S * discQ * normCdf(d1) - K * discR * normCdf(d2);
  }
  return K * discR * normCdf(-d2) - S * discQ * normCdf(-d1);
}

export function bsmGreeks(
  S: number,
  K: number,
  T: number,
  r: number,
  sigma: number,
  optionType: OptionType,
  q = 0
): GreeksResult {
  if (S <= 0 || K <= 0) {
    return { price: 0, delta: 0, gamma: 0, vega: 0, theta: 0, rho: 0, vanna: 0, charm: 0 };
  }
  if (T <= 1e-8) {
    if (optionType === "call") {
      return {
        price: Math.max(0, S - K),
        delta: S > K ? 1 : S === K ? 0.5 : 0,
        gamma: 0,
        vega: 0,
        theta: 0,
        rho: 0,
        vanna: 0,
        charm: 0,
      };
    }
    return {
      price: Math.max(0, K - S),
      delta: S < K ? -1 : S === K ? -0.5 : 0,
      gamma: 0,
      vega: 0,
      theta: 0,
      rho: 0,
      vanna: 0,
      charm: 0,
    };
  }

  const sig = Math.max(sigma, 1e-6);
  const sqrtT = Math.sqrt(T);
  const denom = sig * sqrtT;
  const d1 = (Math.log(S / K) + (r - q + 0.5 * sig * sig) * T) / denom;
  const d2 = d1 - denom;

  const discQ = Math.exp(-q * T);
  const discR = Math.exp(-r * T);
  const pdfD1 = normPdf(d1);
  const cdfD1 = normCdf(d1);
  const cdfD2 = normCdf(d2);

  let price: number;
  let delta: number;
  let thetaAnnual: number;
  let rhoRaw: number;
  let charmAnnual: number;

  const charmShared = discQ * pdfD1 * ((2 * (r - q) * T - d2 * denom) / (2 * T * denom));

  if (optionType === "call") {
    price = S * discQ * cdfD1 - K * discR * cdfD2;
    delta = discQ * cdfD1;
    thetaAnnual =
      -(S * discQ * pdfD1 * sig) / (2 * sqrtT) - r * K * discR * cdfD2 + q * S * discQ * cdfD1;
    rhoRaw = K * T * discR * cdfD2;
    charmAnnual = q * discQ * cdfD1 - charmShared;
  } else {
    const cdfNegD1 = normCdf(-d1);
    const cdfNegD2 = normCdf(-d2);
    price = K * discR * cdfNegD2 - S * discQ * cdfNegD1;
    delta = discQ * (cdfD1 - 1);
    thetaAnnual =
      -(S * discQ * pdfD1 * sig) / (2 * sqrtT) +
      r * K * discR * cdfNegD2 -
      q * S * discQ * cdfNegD1;
    rhoRaw = -K * T * discR * cdfNegD2;
    charmAnnual = -q * discQ * cdfNegD1 - charmShared;
  }

  const gamma = (discQ * pdfD1) / (S * denom);
  const vegaRaw = S * discQ * pdfD1 * sqrtT;
  const vannaRaw = -discQ * pdfD1 * (d2 / sig);

  return {
    price,
    delta,
    gamma,
    vega: vegaRaw * 0.01,
    theta: thetaAnnual / 365,
    rho: rhoRaw * 0.01,
    vanna: vannaRaw * 0.01,
    charm: charmAnnual / 365,
  };
}
