import { bsmPrice } from "./bsm";
import type {
  OhlcvBar,
  OptionContractRecord,
  OptionsPayload,
  SecFilingRecord,
  SotpPayload,
} from "@/types/terminal";

export interface OptionsImpliedMoveResult {
  expiration: string;
  dte: number;
  strike: number;
  callMid: number;
  putMid: number;
  straddleUsd: number;
  expectedMoveUsd: number;
  expectedMovePct: number;
  rawStraddlePct: number;
  atmIvPct: number;
  isPostEarnings: boolean;
}

export interface HistoricalEarningsMoveRow {
  filingDate: string;
  form: string;
  accession: string;
  edgarUrl: string;
  priorClose: number;
  nextClose: number;
  move1dPct: number;
  move5dPct: number;
}

export interface HistoricalEarningsSummary {
  events: HistoricalEarningsMoveRow[];
  avgAbs1dPct: number | null;
  avgAbs5dPct: number | null;
}

export type EarningsStrategyKind = "covered_call" | "cash_secured_put" | "long_straddle";

export interface EarningsIvCrushResult {
  strategy: EarningsStrategyKind;
  expiration: string;
  dte: number;
  strikesLabel: string;
  avgEntryIvPct: number;
  postCrushIvPct: number;
  entryNetCashflowUsd: number; // + credit / - debit (per 100-share contract)
  postSpot: number;
  spotOnlyPnlUsd: number;
  vegaCrushPnlUsd: number;
  netPnlUsd: number;
  curve: Array<{
    movePct: number;
    postSpot: number;
    crushedPnlUsd: number;
    noCrushPnlUsd: number;
  }>;
}

export interface TreasuryMtmEpsRow {
  id: string;
  label: string;
  quoteSymbol: string | null;
  currentMtmUsd: number;
  swingPct: number;
  deltaValueUsd: number;
  preTaxEpsDelta: number;
  afterTaxEpsDelta: number;
}

export interface TreasuryMtmEpsSummary {
  sharesUsed: number;
  taxRatePct: number;
  rows: TreasuryMtmEpsRow[];
  totalDeltaValueUsd: number;
  totalPreTaxEpsDelta: number;
  totalAfterTaxEpsDelta: number;
}

function contractMark(c: OptionContractRecord): number {
  if (c.bid > 0 && c.ask > 0) return (c.bid + c.ask) / 2;
  return c.mid > 0 ? c.mid : c.mark || c.last_price || 0;
}

export function computeOptionsImpliedMove(
  options: OptionsPayload | null | undefined,
  nextEarningsDate?: string | null
): OptionsImpliedMoveResult | null {
  if (!options || !options.contracts.length) return null;
  const spot = options.summary.spot;
  if (!spot || spot <= 0) return null;

  const sortedExps = [...options.expirations].sort();
  const postExp = nextEarningsDate ? sortedExps.find((e) => e >= nextEarningsDate) : undefined;
  const chosenExp = postExp ?? options.summary.front_expiry ?? sortedExps[0];
  if (!chosenExp) return null;

  const expContracts = options.contracts.filter((c) => c.expiration === chosenExp);
  if (!expContracts.length) return null;

  const calls = expContracts.filter((c) => c.option_type === "call");
  const puts = expContracts.filter((c) => c.option_type === "put");
  if (!calls.length || !puts.length) return null;

  const putByStrike = new Map<number, OptionContractRecord>();
  for (const p of puts) putByStrike.set(p.strike, p);

  const pairedCalls = calls.filter((c) => putByStrike.has(c.strike));
  const bestCall = (pairedCalls.length ? pairedCalls : calls).reduce((best, cur) =>
    Math.abs(cur.strike - spot) < Math.abs(best.strike - spot) ? cur : best
  );
  const bestPut =
    putByStrike.get(bestCall.strike) ??
    puts.reduce((best, cur) =>
      Math.abs(cur.strike - bestCall.strike) < Math.abs(best.strike - bestCall.strike) ? cur : best
    );

  const callMid = contractMark(bestCall);
  const putMid = contractMark(bestPut);
  const straddleUsd = callMid + putMid;
  const expectedMoveUsd = straddleUsd * 0.85;
  const expectedMovePct = (expectedMoveUsd / spot) * 100;
  const rawStraddlePct = (straddleUsd / spot) * 100;
  const ivVals = [bestCall.iv, bestPut.iv].filter((v) => Number.isFinite(v) && v > 0);
  const atmIvPct =
    ivVals.length > 0
      ? (ivVals.reduce((s, v) => s + v, 0) / ivVals.length) * 100
      : options.summary.front_atm_iv ?? 0;

  return {
    expiration: chosenExp,
    dte: bestCall.dte,
    strike: bestCall.strike,
    callMid: Number(callMid.toFixed(2)),
    putMid: Number(putMid.toFixed(2)),
    straddleUsd: Number(straddleUsd.toFixed(2)),
    expectedMoveUsd: Number(expectedMoveUsd.toFixed(2)),
    expectedMovePct: Number(expectedMovePct.toFixed(2)),
    rawStraddlePct: Number(rawStraddlePct.toFixed(2)),
    atmIvPct: Number(atmIvPct.toFixed(1)),
    isPostEarnings: Boolean(nextEarningsDate && chosenExp >= nextEarningsDate),
  };
}

export function computeHistoricalEarningsMoves(
  bars: OhlcvBar[],
  filings: SecFilingRecord[]
): HistoricalEarningsSummary {
  if (!bars.length || !filings.length) {
    return { events: [], avgAbs1dPct: null, avgAbs5dPct: null };
  }
  const orderedBars = [...bars].sort((a, b) => a.time.localeCompare(b.time));
  const reportFilings = filings.filter((f) => f.form === "10-Q" || f.form === "10-K");
  const seenDates = new Set<string>();
  const events: HistoricalEarningsMoveRow[] = [];

  for (const f of reportFilings) {
    const fd = f.filing_date.slice(0, 10);
    if (seenDates.has(fd)) continue;
    seenDates.add(fd);

    let preIdx = -1;
    let nextIdx = -1;
    for (let i = 0; i < orderedBars.length; i += 1) {
      if (orderedBars[i].time < fd) {
        preIdx = i;
      } else if (nextIdx === -1) {
        nextIdx = i;
        break;
      }
    }
    if (preIdx < 0 || nextIdx < 0 || nextIdx >= orderedBars.length) continue;

    const priorClose = orderedBars[preIdx].close;
    const nextClose = orderedBars[nextIdx].close;
    const day5Close = orderedBars[Math.min(orderedBars.length - 1, nextIdx + 4)].close;
    if (priorClose <= 0) continue;

    events.push({
      filingDate: fd,
      form: f.form,
      accession: f.accession,
      edgarUrl: f.edgar_url,
      priorClose: Number(priorClose.toFixed(2)),
      nextClose: Number(nextClose.toFixed(2)),
      move1dPct: Number((((nextClose - priorClose) / priorClose) * 100).toFixed(2)),
      move5dPct: Number((((day5Close - priorClose) / priorClose) * 100).toFixed(2)),
    });
  }

  events.sort((a, b) => b.filingDate.localeCompare(a.filingDate));
  const avgAbs1dPct =
    events.length > 0
      ? Number((events.reduce((s, r) => s + Math.abs(r.move1dPct), 0) / events.length).toFixed(2))
      : null;
  const avgAbs5dPct =
    events.length > 0
      ? Number((events.reduce((s, r) => s + Math.abs(r.move5dPct), 0) / events.length).toFixed(2))
      : null;

  return { events, avgAbs1dPct, avgAbs5dPct };
}

export function simulateEarningsIvCrush(params: {
  strategy: EarningsStrategyKind;
  contracts: OptionContractRecord[];
  expiration: string;
  spot: number;
  riskFreeRate: number;
  dividendYield: number;
  postMovePct: number;
  ivCrushPct: number;
}): EarningsIvCrushResult | null {
  const { strategy, contracts, expiration, spot, riskFreeRate, dividendYield, postMovePct, ivCrushPct } = params;
  if (!spot || spot <= 0 || !contracts.length) return null;

  const expContracts = contracts.filter((c) => c.expiration === expiration);
  const calls = expContracts.filter((c) => c.option_type === "call").sort((a, b) => a.strike - b.strike);
  const puts = expContracts.filter((c) => c.option_type === "put").sort((a, b) => a.strike - b.strike);
  if (!calls.length || !puts.length) return null;

  const nearestCall = (target: number) =>
    calls.reduce((best, c) => (Math.abs(c.strike - target) < Math.abs(best.strike - target) ? c : best));
  const nearestPut = (target: number) =>
    puts.reduce((best, p) => (Math.abs(p.strike - target) < Math.abs(best.strike - target) ? p : best));

  type SimLeg = { side: 1 | -1; contract: OptionContractRecord; mark: number; iv: number };
  const simLegs: SimLeg[] = [];
  let sharesQty = 0;
  let strikesLabel = "";

  if (strategy === "covered_call") {
    const shortCall = calls.find((c) => c.strike >= spot * 1.02) ?? nearestCall(spot);
    const mark = contractMark(shortCall);
    simLegs.push({ side: -1, contract: shortCall, mark, iv: shortCall.iv > 0 ? shortCall.iv : 0.45 });
    sharesQty = 100;
    strikesLabel = `Long 100 sh @ ${spot.toFixed(2)} + Short $${shortCall.strike}C`;
  } else if (strategy === "cash_secured_put") {
    const otmPuts = puts.filter((p) => p.strike <= spot * 0.98);
    const shortPut = otmPuts.length ? otmPuts[otmPuts.length - 1] : nearestPut(spot);
    const mark = contractMark(shortPut);
    simLegs.push({ side: -1, contract: shortPut, mark, iv: shortPut.iv > 0 ? shortPut.iv : 0.45 });
    strikesLabel = `Short $${shortPut.strike}P`;
  } else {
    const atmCall = nearestCall(spot);
    const atmPut = nearestPut(atmCall.strike);
    simLegs.push(
      { side: 1, contract: atmCall, mark: contractMark(atmCall), iv: atmCall.iv > 0 ? atmCall.iv : 0.45 },
      { side: 1, contract: atmPut, mark: contractMark(atmPut), iv: atmPut.iv > 0 ? atmPut.iv : 0.45 }
    );
    strikesLabel = `Long $${atmCall.strike}C + $${atmPut.strike}P Straddle`;
  }

  const dte = Math.max(1, simLegs[0].contract.dte);
  const tPost = Math.max(1 / 365, (dte - 1) / 365);
  const avgEntryIv = simLegs.reduce((s, l) => s + l.iv, 0) / simLegs.length;
  const ivMult = Math.max(0.1, 1 - ivCrushPct / 100);

  const entryNetCashflowUsd =
    simLegs.reduce((s, l) => s + (l.side === -1 ? l.mark : -l.mark) * 100, 0) - sharesQty * spot;

  const evalMove = (mvPct: number) => {
    const pSpot = Math.max(0.01, spot * (1 + mvPct / 100));
    let noCrushPnl = sharesQty * (pSpot - spot);
    let crushedPnl = sharesQty * (pSpot - spot);

    for (const l of simLegs) {
      const noCrushVal = bsmPrice(
        pSpot,
        l.contract.strike,
        tPost,
        riskFreeRate,
        l.iv,
        l.contract.option_type,
        dividendYield
      );
      const crushedVal = bsmPrice(
        pSpot,
        l.contract.strike,
        tPost,
        riskFreeRate,
        Math.max(0.04, l.iv * ivMult),
        l.contract.option_type,
        dividendYield
      );
      noCrushPnl += l.side * (noCrushVal - l.mark) * 100;
      crushedPnl += l.side * (crushedVal - l.mark) * 100;
    }

    return {
      movePct: mvPct,
      postSpot: Number(pSpot.toFixed(2)),
      crushedPnlUsd: Number(crushedPnl.toFixed(2)),
      noCrushPnlUsd: Number(noCrushPnl.toFixed(2)),
    };
  };

  const selected = evalMove(postMovePct);
  const gridMoves = [-25, -20, -15, -10, -5, 0, 5, 10, 15, 20, 25];
  const curve = gridMoves.map((mv) => evalMove(mv));

  return {
    strategy,
    expiration,
    dte,
    strikesLabel,
    avgEntryIvPct: Number((avgEntryIv * 100).toFixed(1)),
    postCrushIvPct: Number((avgEntryIv * ivMult * 100).toFixed(1)),
    entryNetCashflowUsd: Number(entryNetCashflowUsd.toFixed(2)),
    postSpot: selected.postSpot,
    spotOnlyPnlUsd: selected.noCrushPnlUsd,
    vegaCrushPnlUsd: Number((selected.crushedPnlUsd - selected.noCrushPnlUsd).toFixed(2)),
    netPnlUsd: selected.crushedPnlUsd,
    curve,
  };
}

export function computeTreasuryMtmEpsSensitivity(
  sotp: SotpPayload | null | undefined,
  swingsPct: Record<string, number>,
  taxRatePct = 21
): TreasuryMtmEpsSummary | null {
  if (!sotp) return null;
  const holdings = sotp.components.filter((c) => c.category === "equity_stake" || c.category === "crypto");
  if (!holdings.length) return null;

  const sharesUsed = sotp.diluted_shares && sotp.diluted_shares > 0 ? sotp.diluted_shares : sotp.shares_count;
  if (!sharesUsed || sharesUsed <= 0) return null;

  const taxMult = Math.max(0, 1 - taxRatePct / 100);
  const rows: TreasuryMtmEpsRow[] = holdings.map((c) => {
    const swingPct = swingsPct[c.id] ?? 0;
    const deltaValueUsd = c.mtm_value_usd * (swingPct / 100);
    const preTaxEpsDelta = deltaValueUsd / sharesUsed;
    const afterTaxEpsDelta = preTaxEpsDelta * taxMult;
    return {
      id: c.id,
      label: c.label,
      quoteSymbol: c.quote_symbol ?? null,
      currentMtmUsd: c.mtm_value_usd,
      swingPct,
      deltaValueUsd: Number(deltaValueUsd.toFixed(2)),
      preTaxEpsDelta: Number(preTaxEpsDelta.toFixed(4)),
      afterTaxEpsDelta: Number(afterTaxEpsDelta.toFixed(4)),
    };
  });

  const totalDeltaValueUsd = rows.reduce((s, r) => s + r.deltaValueUsd, 0);
  const totalPreTaxEpsDelta = totalDeltaValueUsd / sharesUsed;
  const totalAfterTaxEpsDelta = totalPreTaxEpsDelta * taxMult;

  return {
    sharesUsed,
    taxRatePct,
    rows,
    totalDeltaValueUsd: Number(totalDeltaValueUsd.toFixed(2)),
    totalPreTaxEpsDelta: Number(totalPreTaxEpsDelta.toFixed(4)),
    totalAfterTaxEpsDelta: Number(totalAfterTaxEpsDelta.toFixed(4)),
  };
}
