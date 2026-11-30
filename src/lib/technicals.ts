import type { BenchmarkPoint, OhlcvBar } from "@/types/terminal";

export interface IndicatorPoint {
  time: string;
  value: number;
}

export interface MacdPoint {
  time: string;
  macd: number;
  signal: number;
  histogram: number;
}

export interface TechnicalScorecard {
  rsi14: number | null;
  macd: number | null;
  macdSignal: number | null;
  macdHist: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  obvTrend: "Rising" | "Falling" | "Flat";
  hv20Pct: number | null;
  biasLabel: "Bullish" | "Neutral" | "Bearish";
  bullishSignals: number;
  totalSignals: number;
}

function emaArray(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i += 1) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

/** Wilder's 14-period RSI (0..100). */
export function computeRsiSeries(bars: OhlcvBar[], period = 14): IndicatorPoint[] {
  if (bars.length <= period) return [];
  let avgGain = 0;
  let avgLoss = 0;

  for (let i = 1; i <= period; i += 1) {
    const diff = bars[i].close - bars[i - 1].close;
    if (diff >= 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;

  const out: IndicatorPoint[] = [];
  const pushPoint = (idx: number, gain: number, loss: number) => {
    const rsi = loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
    out.push({ time: bars[idx].time, value: Number(rsi.toFixed(2)) });
  };

  pushPoint(period, avgGain, avgLoss);
  for (let i = period + 1; i < bars.length; i += 1) {
    const diff = bars[i].close - bars[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    pushPoint(i, avgGain, avgLoss);
  }
  return out;
}

export function computeMacdSeries(
  bars: OhlcvBar[],
  fast = 12,
  slow = 26,
  signalPeriod = 9,
): MacdPoint[] {
  if (bars.length < slow) return [];
  const closes = bars.map((b) => b.close);
  const fastEma = emaArray(closes, fast);
  const slowEma = emaArray(closes, slow);
  const macdLine = closes.map((_, i) => fastEma[i] - slowEma[i]);
  const signalLine = emaArray(macdLine, signalPeriod);

  const out: MacdPoint[] = [];
  for (let i = slow - 1; i < bars.length; i += 1) {
    const m = macdLine[i];
    const s = signalLine[i];
    out.push({
      time: bars[i].time,
      macd: Number(m.toFixed(4)),
      signal: Number(s.toFixed(4)),
      histogram: Number((m - s).toFixed(4)),
    });
  }
  return out;
}

export function computeObvSeries(bars: OhlcvBar[]): IndicatorPoint[] {
  if (bars.length === 0) return [];
  let obv = 0;
  const out: IndicatorPoint[] = [{ time: bars[0].time, value: 0 }];
  for (let i = 1; i < bars.length; i += 1) {
    if (bars[i].close > bars[i - 1].close) obv += bars[i].volume;
    else if (bars[i].close < bars[i - 1].close) obv -= bars[i].volume;
    out.push({ time: bars[i].time, value: obv });
  }
  return out;
}

/** Rebase stock & SPY closes to 100 at the start of the matched lookback window. */
export function computeRebasedBenchmarkOverlay(
  bars: OhlcvBar[],
  benchmark: BenchmarkPoint[],
  windowBars = 126,
): {
  stock: IndicatorPoint[];
  spy: IndicatorPoint[];
  excessReturnPct: number | null;
} {
  if (bars.length === 0 || benchmark.length === 0) {
    return { stock: [], spy: [], excessReturnPct: null };
  }
  const benchMap = new Map<string, number>();
  for (const pt of benchmark) {
    if (pt.close > 0) benchMap.set(pt.time, pt.close);
  }
  const sliced = bars.slice(-Math.max(2, windowBars));
  const aligned: { time: string; stock: number; spy: number }[] = [];
  for (const bar of sliced) {
    const spyClose = benchMap.get(bar.time);
    if (spyClose && bar.close > 0) {
      aligned.push({ time: bar.time, stock: bar.close, spy: spyClose });
    }
  }
  if (aligned.length < 2) return { stock: [], spy: [], excessReturnPct: null };

  const baseStock = aligned[0].stock;
  const baseSpy = aligned[0].spy;
  const stock = aligned.map((pt) => ({
    time: pt.time,
    value: Number(((pt.stock / baseStock) * 100).toFixed(2)),
  }));
  const spy = aligned.map((pt) => ({
    time: pt.time,
    value: Number(((pt.spy / baseSpy) * 100).toFixed(2)),
  }));
  const lastStock = stock[stock.length - 1].value;
  const lastSpy = spy[spy.length - 1].value;

  return {
    stock,
    spy,
    excessReturnPct: Number((lastStock - lastSpy).toFixed(2)),
  };
}

function lastSma(bars: OhlcvBar[], window: number): number | null {
  if (bars.length < window) return null;
  let sum = 0;
  for (let i = bars.length - window; i < bars.length; i += 1) {
    sum += bars[i].close;
  }
  return Number((sum / window).toFixed(2));
}

export function computeTechnicalScorecard(bars: OhlcvBar[]): TechnicalScorecard {
  if (bars.length === 0) {
    return {
      rsi14: null,
      macd: null,
      macdSignal: null,
      macdHist: null,
      sma20: null,
      sma50: null,
      sma200: null,
      obvTrend: "Flat",
      hv20Pct: null,
      biasLabel: "Neutral",
      bullishSignals: 0,
      totalSignals: 0,
    };
  }

  const latestClose = bars[bars.length - 1].close;
  const rsiArr = computeRsiSeries(bars, 14);
  const rsi14 = rsiArr.length ? rsiArr[rsiArr.length - 1].value : null;
  const macdArr = computeMacdSeries(bars, 12, 26, 9);
  const latestMacd = macdArr.length ? macdArr[macdArr.length - 1] : null;
  const sma20 = lastSma(bars, 20);
  const sma50 = lastSma(bars, 50);
  const sma200 = lastSma(bars, 200);

  const obvArr = computeObvSeries(bars);
  let obvTrend: TechnicalScorecard["obvTrend"] = "Flat";
  if (obvArr.length >= 20) {
    const prev = obvArr[obvArr.length - 20].value;
    const curr = obvArr[obvArr.length - 1].value;
    if (curr > prev) obvTrend = "Rising";
    else if (curr < prev) obvTrend = "Falling";
  }

  let hv20Pct: number | null = null;
  if (bars.length >= 21) {
    const rets: number[] = [];
    for (let i = bars.length - 20; i < bars.length; i += 1) {
      if (bars[i - 1].close > 0 && bars[i].close > 0) {
        rets.push(Math.log(bars[i].close / bars[i - 1].close));
      }
    }
    if (rets.length >= 10) {
      const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
      const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1);
      hv20Pct = Number((Math.sqrt(variance * 252) * 100).toFixed(1));
    }
  }

  let bullishSignals = 0;
  let totalSignals = 0;
  for (const sma of [sma20, sma50, sma200]) {
    if (sma !== null) {
      totalSignals += 1;
      if (latestClose > sma) bullishSignals += 1;
    }
  }
  if (latestMacd !== null) {
    totalSignals += 1;
    if (latestMacd.histogram > 0) bullishSignals += 1;
  }
  if (rsi14 !== null) {
    totalSignals += 1;
    if (rsi14 >= 50 && rsi14 <= 75) bullishSignals += 1;
  }
  if (obvArr.length >= 20) {
    totalSignals += 1;
    if (obvTrend === "Rising") bullishSignals += 1;
  }

  const ratio = totalSignals > 0 ? bullishSignals / totalSignals : 0.5;
  const biasLabel: TechnicalScorecard["biasLabel"] =
    ratio >= 0.65 ? "Bullish" : ratio <= 0.35 ? "Bearish" : "Neutral";

  return {
    rsi14,
    macd: latestMacd ? latestMacd.macd : null,
    macdSignal: latestMacd ? latestMacd.signal : null,
    macdHist: latestMacd ? latestMacd.histogram : null,
    sma20,
    sma50,
    sma200,
    obvTrend,
    hv20Pct,
    biasLabel,
    bullishSignals,
    totalSignals,
  };
}
