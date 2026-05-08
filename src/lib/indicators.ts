import type { WhaleSetting, HHLHSetting, Candle } from './types';

// === EMA ===
export function calcEMA(data: number[], period: number): number[] {
  const e: number[] = [];
  const k = 2 / (period + 1);
  if (!data.length) return e;
  e[0] = data[0];
  for (let i = 1; i < data.length; i++) {
    e[i] = data[i] * k + e[i - 1] * (1 - k);
  }
  return e;
}

// === SMA ===
export function calcSMA(data: number[], period: number): (number | null)[] {
  const s: (number | null)[] = [];
  for (let i = 0; i < data.length; i++) {
    if (i < period - 1) { s.push(null); continue; }
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += data[j];
    s.push(sum / period);
  }
  return s;
}

// === RSI ===
export function calcRSI(closes: number[], period: number): number[] {
  const r: number[] = [];
  if (closes.length < period) return [];
  for (let i = 0; i < period; i++) r.push(50);
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  r[period - 1] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + (d > 0 ? d : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (d < 0 ? -d : 0)) / period;
    r[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return r;
}

// === Donchian Channel ===
export function calcDonchian(hi: number[], lo: number[], period: number) {
  const u: (number | null)[] = [];
  const l: (number | null)[] = [];
  const m: (number | null)[] = [];
  for (let i = 0; i < hi.length; i++) {
    if (i < period - 1) { u.push(null); l.push(null); m.push(null); continue; }
    let mx = -Infinity, mn = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      if (hi[j] > mx) mx = hi[j];
      if (lo[j] < mn) mn = lo[j];
    }
    u.push(mx); l.push(mn); m.push((mx + mn) / 2);
  }
  return { u, l, m };
}

// === Bollinger Bands ===
export function calcBollinger(closes: number[], period: number, mult: number) {
  const u: (number | null)[] = [];
  const l: (number | null)[] = [];
  const m: (number | null)[] = [];
  const sma = calcSMA(closes, period);
  for (let i = 0; i < closes.length; i++) {
    m.push(sma[i]);
    if (sma[i] === null) { u.push(null); l.push(null); continue; }
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) sq += (closes[j] - sma[i]!) * (closes[j] - sma[i]!);
    u.push(sma[i]! + mult * Math.sqrt(sq / period));
    l.push(sma[i]! - mult * Math.sqrt(sq / period));
  }
  return { u, l, m };
}

// === MACD ===
export function calcMACD(closes: number[], fast: number, slow: number, signal: number) {
  const ef = calcEMA(closes, fast);
  const es = calcEMA(closes, slow);
  const ml: (number | null)[] = [];
  for (let i = 0; i < closes.length; i++) {
    if (ef[i] != null && es[i] != null) ml.push(ef[i] - es[i]);
    else ml.push(null);
  }
  const ms = calcSMA(ml, signal);
  const hist: (number | null)[] = [];
  for (let i = 0; i < ml.length; i++) {
    if (ml[i] != null && ms[i] != null) hist.push(ml[i] - ms[i]);
    else hist.push(null);
  }
  return { line: ml, signal: ms, hist };
}

// === ATR ===
export function calcATR(hi: number[], lo: number[], cl: number[], len: number): number[] {
  const atr: number[] = [];
  if (cl.length < len) return atr;
  const trs: number[] = [];
  for (let i = 0; i < cl.length; i++) {
    if (i === 0) { trs.push(hi[i] - lo[i]); }
    else { trs.push(Math.max(hi[i] - lo[i], Math.abs(hi[i] - cl[i - 1]), Math.abs(lo[i] - cl[i - 1]))); }
  }
  let sma = 0;
  for (let i = 0; i < len; i++) sma += trs[i];
  sma /= len;
  atr.push(sma);
  for (let i = len; i < trs.length; i++) {
    sma = ((sma * (len - 1)) + trs[i]) / len;
    atr.push(sma);
  }
  return atr;
}

// === Whale Activity Detector ===
export function calcWhale(
  cl: number[], op: number[], hi: number[], lo: number[], vol: number[], settings: WhaleSetting
): { buy: boolean[]; sell: boolean[] } {
  const buy: boolean[] = [];
  const sell: boolean[] = [];
  const n = cl.length;
  if (n < settings.volLength + 1) {
    for (let i = 0; i < n; i++) { buy.push(false); sell.push(false); }
    return { buy, sell };
  }
  const avgVol = calcSMA(vol, settings.volLength);
  const bodySizes: number[] = [];
  for (let i = 0; i < n; i++) bodySizes.push(Math.abs(cl[i] - op[i]));
  const avgBody = calcSMA(bodySizes, settings.volLength);
  const atr = calcATR(hi, lo, cl, settings.atrLength);
  const volLen = settings.volLength;
  for (let i = 0; i < n; i++) {
    const vSpike = vol[i] > (avgVol[i] || 0) * settings.volMultiplier;
    const sBody = bodySizes[i] > (avgBody[i] || 0) * settings.bodyMultiplier;
    const buyVol = cl[i] > op[i] ? vol[i] : 0;
    const sellVol = cl[i] < op[i] ? vol[i] : 0;
    const avgV = Math.max(avgVol[i] || 1, 1);
    const buyPr = buyVol / avgV;
    const sellPr = sellVol / avgV;
    const isVol = atr[i] !== undefined ? bodySizes[i] > atr[i] : true;
    const filter = settings.useATR ? isVol : true;
    if (i >= volLen) {
      buy.push(vSpike && sBody && buyPr > 1.5 && filter);
      sell.push(vSpike && sBody && sellPr > 1.5 && filter);
    } else {
      buy.push(false);
      sell.push(false);
    }
  }
  return { buy, sell };
}

// === Volume Swing Highs ===
export function calcVolSwingHighs(
  candles: Candle[], leftBars: number, rightBars: number
) {
  const empty = { h1: null, h2: null, h3: null, b1: null, b2: null, b3: null, v1: -1, v2: -1, v3: -1 };
  if (!candles || candles.length < leftBars + rightBars + 1) return empty;

  const swings: { vol: number; high: number; barIndex: number }[] = [];
  for (let i = leftBars; i < candles.length - rightBars; i++) {
    let isPeak = true;
    for (let j = 1; j <= leftBars; j++) {
      if (candles[i].v >= candles[i - j].v) { isPeak = false; break; }
    }
    if (isPeak) {
      for (let j = 1; j <= rightBars; j++) {
        if (candles[i].v >= candles[i + j].v) { isPeak = false; break; }
      }
    }
    if (isPeak) swings.push({ vol: candles[i].v, high: candles[i].h, barIndex: i });
  }

  const last3: (typeof swings[0] | null)[] = [];
  for (let k = swings.length - 1; k >= Math.max(0, swings.length - 3) && last3.length < 3; k--) {
    last3.push(swings[k]);
  }
  while (last3.length < 3) last3.push(null);

  let v = [last3[0]?.vol ?? -1, last3[1]?.vol ?? -1, last3[2]?.vol ?? -1];
  let h = [last3[0]?.high ?? null, last3[1]?.high ?? null, last3[2]?.high ?? null];
  let b = [last3[0]?.barIndex ?? null, last3[1]?.barIndex ?? null, last3[2]?.barIndex ?? null];

  // Sort by volume descending
  if (v[1] > v[0]) { [v[0], v[1]] = [v[1], v[0]]; [h[0], h[1]] = [h[1], h[0]]; [b[0], b[1]] = [b[1], b[0]]; }
  if (v[2] > v[0]) { [v[0], v[2]] = [v[2], v[0]]; [h[0], h[2]] = [h[2], h[0]]; [b[0], b[2]] = [b[2], b[0]]; }
  if (v[2] > v[1]) { [v[1], v[2]] = [v[2], v[1]]; [h[1], h[2]] = [h[2], h[1]]; [b[1], b[2]] = [b[2], b[1]]; }

  return { h1: h[0], h2: h[1], h3: h[2], b1: b[0], b2: b[1], b3: b[2], v1: v[0], v2: v[1], v3: v[2] };
}

// === Swing High & Low ===
export function calcSwingHL(
  candles: Candle[], lb: number, rb: number
): { high: { index: number; price: number } | null; low: { index: number; price: number } | null } {
  const n = candles.length;
  if (n < lb + rb + 1) return { high: null, low: null };

  let lastHigh: { index: number; price: number } | null = null;
  let lastLow: { index: number; price: number } | null = null;

  for (let i = n - rb - 1; i >= lb; i--) {
    const highVal = candles[i].h;
    const lowVal = candles[i].l;
    let isHighPivot = true;
    let isLowPivot = true;

    for (let j = 1; j <= lb; j++) {
      if (highVal <= candles[i - j].h) isHighPivot = false;
      if (lowVal >= candles[i - j].l) isLowPivot = false;
    }

    if (isHighPivot) {
      for (let j = 1; j <= rb; j++) {
        if (highVal <= candles[i + j].h) { isHighPivot = false; break; }
      }
    }
    if (isLowPivot) {
      for (let j = 1; j <= rb; j++) {
        if (lowVal >= candles[i + j].l) { isLowPivot = false; break; }
      }
    }

    if (isHighPivot && !lastHigh) lastHigh = { index: i, price: highVal };
    if (isLowPivot && !lastLow) lastLow = { index: i, price: lowVal };
    if (lastHigh && lastLow) break;
  }
  return { high: lastHigh, low: lastLow };
}

// === Recalculate All Indicators ===
export function calcHHLL(candles: Candle[], settings: HHLHSetting): {
  hh: number[];
  hl: number[];
  lh: number[];
  ll: number[];
  support: (number | null)[];
  resistance: (number | null)[];
  trend: number[];
} {
  const n = candles.length;
  const lb = settings.leftBars;
  const rb = settings.rightBars;

  const hh: number[] = new Array(n).fill(-1);
  const hl: number[] = new Array(n).fill(-1);
  const lh: number[] = new Array(n).fill(-1);
  const ll: number[] = new Array(n).fill(-1);
  const support: (number | null)[] = new Array(n).fill(null);
  const resistance: (number | null)[] = new Array(n).fill(null);
  const trend: number[] = new Array(n).fill(0);

  if (n < lb + rb + 5) return { hh, hl, lh, ll, support, resistance, trend };

  // Step 1: Find all pivot highs and lows
  interface Pivot { index: number; price: number; type: 'high' | 'low' }
  const pivots: Pivot[] = [];

  for (let i = lb; i < n - rb; i++) {
    let isHigh = true;
    for (let j = 1; j <= lb; j++) {
      if (candles[i].h <= candles[i - j].h) { isHigh = false; break; }
    }
    if (isHigh) {
      for (let j = 1; j <= rb; j++) {
        if (candles[i].h <= candles[i + j].h) { isHigh = false; break; }
      }
    }

    let isLow = true;
    for (let j = 1; j <= lb; j++) {
      if (candles[i].l >= candles[i - j].l) { isLow = false; break; }
    }
    if (isLow) {
      for (let j = 1; j <= rb; j++) {
        if (candles[i].l >= candles[i + j].l) { isLow = false; break; }
      }
    }

    if (isHigh) pivots.push({ index: i, price: candles[i].h, type: 'high' });
    if (isLow) pivots.push({ index: i, price: candles[i].l, type: 'low' });
  }

  // Step 2: Filter to significant zigzag pivots (alternating, keep most extreme)
  const sigPivots: Pivot[] = [];
  for (const p of pivots) {
    if (sigPivots.length === 0) {
      sigPivots.push(p);
      continue;
    }
    const last = sigPivots[sigPivots.length - 1];
    if (p.type === last.type) {
      if (p.type === 'high' && p.price > last.price) {
        sigPivots[sigPivots.length - 1] = p;
      } else if (p.type === 'low' && p.price < last.price) {
        sigPivots[sigPivots.length - 1] = p;
      }
    } else {
      sigPivots.push(p);
    }
  }

  // Step 3: Remove inside pivots that don't extend the zigzag
  const filtered: Pivot[] = [];
  for (let i = 0; i < sigPivots.length; i++) {
    const p = sigPivots[i];

    let prevSameType: Pivot | null = null;
    let prevPrevSameType: Pivot | null = null;
    for (let j = i - 1; j >= 0; j--) {
      if (sigPivots[j].type === p.type) {
        if (!prevSameType) {
          prevSameType = sigPivots[j];
        } else {
          prevPrevSameType = sigPivots[j];
          break;
        }
      }
    }

    if (prevSameType && prevPrevSameType) {
      if (p.type === 'high') {
        if (p.price < prevSameType.price && prevSameType.price < prevPrevSameType.price) {
          continue;
        }
      } else {
        if (p.price > prevSameType.price && prevSameType.price > prevPrevSameType.price) {
          continue;
        }
      }
    }

    filtered.push(p);
  }

  // Step 4: Classify each pivot as HH, HL, LH, or LL
  for (let i = 0; i < filtered.length; i++) {
    const a = filtered[i];

    const prev: Pivot[] = [];
    for (let j = i - 1; j >= 0 && prev.length < 4; j--) {
      prev.push(filtered[j]);
    }

    if (prev.length < 2) continue;

    const b = prev[0];
    const c = prev.length > 1 ? prev[1] : null;
    const d = prev.length > 2 ? prev[2] : null;
    const e = prev.length > 3 ? prev[3] : null;

    if (!c) continue;

    // HH: ascending high sequence
    const isHH = a.type === 'high' && a.price > b.price && a.price > c.price && b.price > c.price && d && b.price > d.price;

    // LL: descending low sequence
    const isLL = a.type === 'low' && a.price < b.price && a.price < c.price && b.price < c.price && d && b.price < d.price;

    // HL: ascending low pattern
    const cond1_hl = e && a.price >= c.price && b.price > c.price && b.price > d!.price && d!.price > c.price && d!.price > e.price;
    const cond2_hl = d && a.price < b.price && a.price > c.price && b.price < d.price;
    const isHL = a.type === 'low' && (cond1_hl || cond2_hl);

    // LH: descending high pattern
    const cond1_lh = e && a.price <= c.price && b.price < c.price && b.price < d!.price && d!.price < c.price && d!.price < e.price;
    const cond2_lh = d && a.price > b.price && a.price < c.price && b.price > d.price;
    const isLH = a.type === 'high' && (cond1_lh || cond2_lh);

    if (isHH) hh[a.index] = a.index;
    if (isLL) ll[a.index] = a.index;
    if (isHL) hl[a.index] = a.index;
    if (isLH) lh[a.index] = a.index;
  }

  // Step 5: Track support and resistance
  let curSup: number | null = null;
  let curRes: number | null = null;
  let curTrend = 0;

  for (let i = 0; i < n; i++) {
    if (lh[i] >= 0) {
      curRes = candles[i].h;
    }
    if (hl[i] >= 0) {
      curSup = candles[i].l;
    }

    if (curRes !== null && candles[i].c > curRes) curTrend = 1;
    else if (curSup !== null && candles[i].c < curSup) curTrend = -1;

    support[i] = curSup;
    resistance[i] = curRes;
    trend[i] = curTrend;
  }

  return { hh, hl, lh, ll, support, resistance, trend };
}

export function createEmptyIndicatorData() {
  return {
    ema: [[], [], []] as number[][],
    volMA: [] as (number | null)[],
    rsi: [] as number[],
    donchU: [] as (number | null)[],
    donchL: [] as (number | null)[],
    donchM: [] as (number | null)[],
    donchU2: [] as (number | null)[],
    donchL2: [] as (number | null)[],
    donchM2: [] as (number | null)[],
    bbU: [] as (number | null)[],
    bbL: [] as (number | null)[],
    bbM: [] as (number | null)[],
    macdLine: [] as (number | null)[],
    macdSignal: [] as (number | null)[],
    macdHist: [] as (number | null)[],
    whaleBuy: [] as boolean[],
    whaleSell: [] as boolean[],
    volSwingHighs: { h1: null, h2: null, h3: null, b1: null, b2: null, b3: null, v1: -1, v2: -1, v3: -1 },
    swingHL: { high: null, low: null },
    hhll: { hh: [], hl: [], lh: [], ll: [], support: [], resistance: [], trend: [] },
  };
}
