'use client';

import { useEffect, useRef, useCallback, useState } from 'react';
import { useCryptoStore } from '@/store/cryptoStore';
import { API_URL, WS_URL, CHART_PR, LINE_STYLES, PRESET_COLORS, DEFAULT_PANEL_ORDER, COL_DEFS } from '@/lib/constants';
import { formatVol, formatPrice, fpa, getCandleCountdown, hexToRgba, formatChartVol, getTimeLabel, getFullTimeLabel, formatMarkdown } from '@/lib/formatters';
import type { Candle, IndicatorData, ColumnKey, ChartGesture, Timeframe, ChartInterval } from '@/lib/types';
import { createEmptyIndicatorData } from '@/lib/indicators';
import {
  calcEMA, calcSMA, calcRSI, calcDonchian, calcBollinger, calcMACD,
  calcWhale, calcVolSwingHighs, calcSwingHL,
} from '@/lib/indicators';

// ============================================================
// REST API with rate limiting
// ============================================================
let restWeightUsed = 0;
let restWindowStart = Date.now();
let restPaused = false;
let restPauseUntil = 0;

async function safeFetch(path: string, weight: number): Promise<Response | null> {
  while (restPaused) {
    const w = restPauseUntil - Date.now();
    if (w <= 0) { restPaused = false; restWeightUsed = 0; restWindowStart = Date.now(); break; }
    await new Promise(r => setTimeout(r, Math.min(w, 5000)));
  }
  let att = 0;
  while (att < 60) {
    att++;
    const now = Date.now();
    if (now - restWindowStart >= 60000) { restWeightUsed = 0; restWindowStart = now; }
    if (restWeightUsed + weight <= 2100) break;
    const sl = 60000 - (now - restWindowStart) + 500;
    await new Promise(r => setTimeout(r, Math.min(sl, 5000)));
  }
  restWeightUsed += weight;
  try {
    const res = await fetch(API_URL + path);
    try {
      const hw = res.headers.get('x-mbx-used-weight-1m');
      if (hw) { restWeightUsed = parseInt(hw) || restWeightUsed; restWindowStart = Date.now(); }
    } catch {}
    if (res.status === 429) {
      restPaused = true; restPauseUntil = Date.now() + 60000; restWeightUsed = 99999;
      return null;
    }
    return res;
  } catch (e) {
    restWeightUsed = Math.max(0, restWeightUsed - weight);
    throw e;
  }
}

function clampOffset(off: number, zoom: number, total: number) {
  return Math.round(Math.max(1 - zoom, Math.min(Math.max(0, total - zoom), off)));
}

// ============================================================
// Main Screener Component
// ============================================================
export default function Screener() {
  const store = useCryptoStore();
  const {
    pairs, watchlist, rankBy, searchQuery, custom, chartOpen, chartSym,
    chartInterval, chartCandles, chartZoom, chartOffset, chartIndicators,
    chartIndData, panelOrder, indPanelOpen, aiPanelOpen, customPanelOpen,
    activeView, tableFontSize, aiChatHistory, wsAlive, scanStatus,
  } = store;

  // === Refs ===
  const mainWsRef = useRef<WebSocket | null>(null);
  const restFallbackRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chartWsRef = useRef<WebSocket | null>(null);
  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartBodyRef = useRef<HTMLDivElement | null>(null);
  const chartDirtyRef = useRef(true);
  const chartRAFRef = useRef<number>(0);
  const chartRunningRef = useRef(false);
  const chartMXRef = useRef(-1);
  const chartMYRef = useRef(-1);
  const gestureRef = useRef<ChartGesture>({
    mode: null, startTime: 0, startX: 0, startY: 0, lastX: 0, lastY: 0,
    velocityX: 0, longPressTimer: null, crosshairActive: false, pinchStartDist: 0,
    pinchStartZoom: 0, pinchStartOffset: 0, pinchFrac: 0.5, lastTapTime: 0,
    lastTapX: 0, momentumRAF: null, lastMoveTime: 0, moved: false,
    priceAuto: true, priceZoom: 1, resetBtn: null, isTouch: false, priceOffset: 0,
  });
  const chartDragRef = useRef({ active: false, startX: 0, startOffset: 0 });
  const renderPendingRef = useRef(false);
  const isSyncingRef = useRef(false);
  const [, forceUpdate] = useState(0);
  const aiFetchingRef = useRef(false);
  const aiLoadingRef = useRef<HTMLDivElement | null>(null);

  // === Helpers ===
  const recalcInd = useCallback((candles: Candle[], ind: typeof chartIndicators) => {
    if (candles.length < 2) return createEmptyIndicatorData();
    const cl = candles.map(c => c.c);
    const hi = candles.map(c => c.h);
    const lo = candles.map(c => c.l);
    const vl = candles.map(c => c.v);
    const op = candles.map(c => c.o);
    const data: IndicatorData = createEmptyIndicatorData();

    for (let i = 0; i < 3; i++) {
      data.ema[i] = ind.ema[i].enabled ? calcEMA(cl, ind.ema[i].period) : [];
    }
    data.volMA = ind.volMA.enabled ? calcSMA(vl, ind.volMA.period) : [];
    data.rsi = ind.rsi.enabled ? calcRSI(cl, ind.rsi.period) : [];

    if (ind.donchian.enabled) { const dc = calcDonchian(hi, lo, ind.donchian.period); data.donchU = dc.u; data.donchL = dc.l; data.donchM = dc.m; }
    if (ind.donchian2.enabled) { const dc2 = calcDonchian(hi, lo, ind.donchian2.period); data.donchU2 = dc2.u; data.donchL2 = dc2.l; data.donchM2 = dc2.m; }
    if (ind.bollinger.enabled) { const bb = calcBollinger(cl, ind.bollinger.period, ind.bollinger.mult); data.bbU = bb.u; data.bbL = bb.l; data.bbM = bb.m; }
    if (ind.macd.enabled) { const mc = calcMACD(cl, ind.macd.fast, ind.macd.slow, ind.macd.signal); data.macdLine = mc.line; data.macdSignal = mc.signal; data.macdHist = mc.hist; }
    if (ind.whale.enabled) { const wh = calcWhale(cl, op, hi, lo, vl, ind.whale); data.whaleBuy = wh.buy; data.whaleSell = wh.sell; }
    if (ind.volSwingHighs.enabled) { data.volSwingHighs = calcVolSwingHighs(candles, ind.volSwingHighs.leftBars, ind.volSwingHighs.rightBars); }
    if (ind.swingHL.enabled) { data.swingHL = calcSwingHL(candles, ind.swingHL.leftBars, ind.swingHL.rightBars); }
    return data;
  }, []);

  const updateIndData = useCallback(() => {
    const data = recalcInd(chartCandles, chartIndicators);
    // Direct mutation via store setter for performance
    useCryptoStore.setState({ chartIndData: data });
    chartDirtyRef.current = true;
  }, [chartCandles, chartIndicators, recalcInd]);

  const scheduleRender = useCallback(() => {
    if (renderPendingRef.current) return;
    renderPendingRef.current = true;
    requestAnimationFrame(() => { renderPendingRef.current = false; forceUpdate(n => n + 1); });
  }, []);

  const calculatePcts = useCallback((sym: string) => {
    const p = pairs[sym];
    if (!p) return;
    if (p.o5m != null) p['5m'] = ((p.price - p.o5m) / p.o5m * 100);
    if (p.o15m != null) p['15m'] = ((p.price - p.o15m) / p.o15m * 100);
    if (p.o1h != null) p['1h'] = ((p.price - p.o1h) / p.o1h * 100);
    if (p.o1w != null) p['1w'] = ((p.price - p.o1w) / p.o1w * 100);
    if (p.o1mo != null) p['1mo'] = ((p.price - p.o1mo) / p.o1mo * 100);
  }, [pairs]);

  // === Badge helpers ===
  const buildBadges = useCallback((p: typeof pairs[string], leaders: Record<string, string>) => {
    let badges = '';
    let isGolden = false;
    const tfs: Timeframe[] = ['5m', '15m', '1h', '1w', '1mo', '24h'];
    for (const tf of tfs) {
      if (leaders[tf] === p.symbol) { badges += `<span class="badge top-badge">${tf}</span>`; isGolden = true; }
    }
    if (p.sqz['5m']) badges += '<span class="badge bo-badge">5M</span> ';
    if (p.sqz['15m']) badges += '<span class="badge bo-badge">15M</span> ';
    if (p.sqz['1h']) badges += '<span class="badge bo-badge">1H</span> ';
    if (p.sqz['1d']) badges += '<span class="badge d1-badge">1D</span> ';
    if (p.sqz['d50']) badges += '<span class="badge sq-badge">SQZ 50</span> ';
    return { badges, isGolden };
  }, []);

  // === WebSocket ===
  useEffect(() => {
    const connect = () => {
      try { mainWsRef.current = new WebSocket(WS_URL + '/!miniTicker@arr'); } catch { store.setWsAlive(false); startFallback(); return; }
      const ws = mainWsRef.current;
      ws.onopen = () => { store.setWsAlive(true); };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          const tickers = Array.isArray(msg) ? msg : [msg];
          for (const t of tickers) {
            if (!t.s || !t.s.endsWith('USDT')) continue;
            const sym = t.s;
            const price = parseFloat(t.c);
            const qVol = parseFloat(t.q) || 0;
            const open24 = parseFloat(t.o) || 0;
            store.getOrCreatePair(sym.replace('USDT', ''));
            const pair = useCryptoStore.getState().pairs[sym];
            if (pair) {
              const updates: Partial<typeof pair> = { price, vol24h: qVol };
              if (open24 > 0) updates['24h'] = ((price - open24) / open24 * 100);
              store.updatePair(sym, updates);
            }
            calculatePcts(sym);
          }
          scheduleRender();
        } catch {}
      };
      ws.onclose = () => { store.setWsAlive(false); setTimeout(() => { if (!useCryptoStore.getState().wsAlive) connect(); }, 3000); };
      ws.onerror = () => { store.setWsAlive(false); try { ws.close(); } catch {} };
    };

    const startFallback = () => {
      if (restFallbackRef.current) return;
      restFallbackRef.current = setInterval(async () => {
        try {
          const r = await safeFetch('/ticker/24hr', 40);
          if (!r) return;
          const d = await r.json();
          if (!Array.isArray(d)) return;
          for (const t of d) {
            if (!t.symbol.endsWith('USDT')) continue;
            const s = t.symbol;
            store.getOrCreatePair(s.replace('USDT', ''));
            store.updatePair(s, {
              price: parseFloat(t.lastPrice), vol24h: parseFloat(t.quoteVolume),
              '24h': parseFloat(t.priceChangePercent),
            });
            calculatePcts(s);
          }
          scheduleRender();
        } catch {}
      }, 10000);
    };

    connect();
    return () => {
      try { mainWsRef.current?.close(); } catch {}
      if (restFallbackRef.current) clearInterval(restFallbackRef.current);
    };
  }, []);

  // === Initial Load ===
  useEffect(() => {
    const initialLoad = async () => {
      try {
        const res = await safeFetch('/ticker/24hr', 40);
        if (!res) { setTimeout(initialLoad, 5000); return; }
        const data = await res.json();
        if (!Array.isArray(data)) return;
        const newPairs = { ...useCryptoStore.getState().pairs };
        for (const t of data) {
          if (!t.symbol.endsWith('USDT')) continue;
          const s = t.symbol;
          if (!newPairs[s]) {
            newPairs[s] = {
              symbol: s.replace('USDT', ''), price: parseFloat(t.lastPrice),
              vol24h: parseFloat(t.quoteVolume), '24h': parseFloat(t.priceChangePercent),
              o5m: null, o15m: null, o1h: null, o1w: null, o1mo: null,
              v5m: 0, v15m: 0, v1h: 0, '5m': 0, '15m': 0, '1h': 0, '1w': 0, '1mo': 0,
              avgDVol: 0,
              sqz: { '5m': false, '15m': false, '1h': false, '1d': false, 'd50': false },
              _scanned: false,
            };
          } else {
            newPairs[s] = { ...newPairs[s], price: parseFloat(t.lastPrice), vol24h: parseFloat(t.quoteVolume), '24h': parseFloat(t.priceChangePercent) };
          }
        }
        store.setPairs(newPairs);
        store.setScanStatus('LIVE: SQUEEZE ENGINE READY');
        scheduleRender();
      } catch { setTimeout(initialLoad, 5000); }
    };
    initialLoad();
  }, []);

  // === Chart WebSocket ===
  useEffect(() => {
    if (!chartOpen || !chartSym) return;
    const connect = () => {
      if (chartWsRef.current) try { chartWsRef.current.close(); } catch {}
      try {
        chartWsRef.current = new WebSocket(WS_URL + '/' + chartSym.toLowerCase() + 'usdt@kline_' + chartInterval);
      } catch { return; }
      const ws = chartWsRef.current;
      ws.onmessage = (ev) => {
        try {
          const k = JSON.parse(ev.data).k;
          if (!k) return;
          const cd: Candle = { t: parseInt(k.t), o: parseFloat(k.o), h: parseFloat(k.h), l: parseFloat(k.l), c: parseFloat(k.c), v: parseFloat(k.v) };
          const candles = [...useCryptoStore.getState().chartCandles];
          const last = candles.length ? candles[candles.length - 1] : null;
          if (last && last.t === cd.t) { last.h = cd.h; last.l = cd.l; last.c = cd.c; last.v = cd.v; }
          else { candles.push(cd); if (candles.length > 500) candles.shift(); }
          store.setCandles(candles);
          updateIndData();
          chartDirtyRef.current = true;
        } catch {}
      };
    };
    // Load rest data
    const loadRest = async () => {
      try {
        const res = await safeFetch('/klines?symbol=' + chartSym + 'USDT&interval=' + chartInterval + '&limit=300', 5);
        if (!res) return;
        const d = await res.json();
        if (Array.isArray(d)) {
          const candles: Candle[] = d.map((k: unknown[]) => ({ t: parseInt(k[0] as string), o: parseFloat(k[1] as string), h: parseFloat(k[2] as string), l: parseFloat(k[3] as string), c: parseFloat(k[4] as string), v: parseFloat(k[5] as string) }));
          store.setCandles(candles);
          updateIndData();
          chartDirtyRef.current = true;
        }
      } catch {}
    };
    loadRest();
    connect();
    return () => { try { chartWsRef.current?.close(); } catch {} };
  }, [chartOpen, chartSym, chartInterval, updateIndData]);

  // === Chart Canvas Drawing ===
  useEffect(() => {
    if (!chartOpen) return;
    const draw = () => {
      if (!useCryptoStore.getState().chartOpen) { chartRunningRef.current = false; return; }
      if (chartDirtyRef.current) { chartDirtyRef.current = false; drawChart(); }
      chartRAFRef.current = requestAnimationFrame(draw);
    };
    chartRunningRef.current = true;
    chartRAFRef.current = requestAnimationFrame(draw);
    return () => { chartRunningRef.current = false; cancelAnimationFrame(chartRAFRef.current); };
  }, [chartOpen]);

  // === Keyboard ===
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (indPanelOpen) store.setIndPanelOpen(false);
        else if (aiPanelOpen) store.setAiPanelOpen(false);
        else if (chartOpen) store.closeChart();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [indPanelOpen, aiPanelOpen, chartOpen]);

  // === Update indicator data when candles or settings change ===
  useEffect(() => {
    if (chartCandles.length >= 2) updateIndData();
  }, [chartCandles, chartIndicators, updateIndData]);

  // === Chart Drawing Function ===
  const drawChart = useCallback(() => {
    const canvas = chartCanvasRef.current;
    const container = chartBodyRef.current;
    if (!canvas || !container) return;
    const candles = useCryptoStore.getState().chartCandles;
    const ind = useCryptoStore.getState().chartIndicators;
    const indData = useCryptoStore.getState().chartIndData;
    const zoom = useCryptoStore.getState().chartZoom;
    const offset = useCryptoStore.getState().chartOffset;
    const iv = useCryptoStore.getState().chartInterval;
    const gesture = gestureRef.current;
    const mx = chartMXRef.current;
    const my = chartMYRef.current;
    const pOrder = useCryptoStore.getState().panelOrder;

    const dpr = window.devicePixelRatio || 1;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w < 10 || h < 10) return;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const BG = '#0b0e11', TEXT = '#848e9c', GREEN = '#0ecb81', RED = '#f6465d';
    ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
    if (!candles.length) { ctx.fillStyle = TEXT; ctx.font = '13px Inter'; ctx.textAlign = 'center'; ctx.fillText('No data', w / 2, h / 2); return; }

    const PR = CHART_PR, PB = 22, PT = 6, GAP = 3;
    const chartW = w - PR;
    const totalH = h - PT - PB;

    // Calculate active panels
    const activePanels: string[] = [];
    for (const pk of pOrder) {
      const sKey = pk === 'vol' ? 'volMA' : pk;
      if ((ind as Record<string, unknown>)[sKey] && ((ind as Record<string, unknown>)[sKey] as { enabled: boolean }).enabled) activePanels.push(pk);
    }

    let subPanelH = activePanels.length > 0 ? totalH * 0.18 : 0;
    let priceH = totalH - (activePanels.length * subPanelH) - (activePanels.length * GAP);
    if (priceH < 80) { priceH = 80; if (activePanels.length > 0) { subPanelH = (totalH - priceH - (activePanels.length * GAP)) / activePanels.length; if (subPanelH < 60) subPanelH = 60; priceH = totalH - (activePanels.length * subPanelH) - (activePanels.length * GAP); } }

    const panelPositions: Record<string, { top: number; h: number }> = {};
    let curTop = PT + priceH + GAP;
    for (const pk of activePanels) { panelPositions[pk] = { top: curTop, h: subPanelH }; curTop += subPanelH + GAP; }
    const botBound = curTop - GAP / 2;

    const endIdx = candles.length - 1 - offset;
    const startIdx = Math.max(0, endIdx - zoom + 1);
    const realEnd = Math.min(endIdx, candles.length - 1);
    const sl = candles.slice(startIdx, realEnd + 1);
    const cW = chartW / zoom;
    const bW = Math.max(1, cW * 0.65);
    const wkW = Math.max(1, cW < 5 ? 1 : 1.5);

    let mnP = Infinity, mxP = -Infinity, mxV = 0;
    for (const c of sl) { if (c.l < mnP) mnP = c.l; if (c.h > mxP) mxP = c.h; if (c.v > mxV) mxV = c.v; }

    const incl = (arr: (number | null)[]) => { for (let c = 0; c < sl.length; c++) { const v = arr[startIdx + c]; if (v != null) { if (v < mnP) mnP = v; if (v > mxP) mxP = v; } } };
    for (let i = 0; i < 3; i++) if (ind.ema[i].enabled) incl(indData.ema[i]);
    if (ind.donchian.enabled) { incl(indData.donchU); incl(indData.donchL); }
    if (ind.donchian2.enabled) { incl(indData.donchU2); incl(indData.donchL2); }
    if (ind.bollinger.enabled) { incl(indData.bbU); incl(indData.bbL); }

    let pR = mxP - mnP; if (pR === 0) pR = mxP * 0.01 || 1;
    mnP -= pR * 0.05; mxP += pR * 0.05; pR = mxP - mnP;

    if (!gesture.priceAuto) {
      const ac = (mnP + mxP) / 2;
      const r = pR * gesture.priceZoom;
      const newAc = ac + gesture.priceOffset;
      mnP = newAc - r / 2; mxP = newAc + r / 2; pR = mxP - mnP;
    }

    const pY = (p: number) => PT + priceH - ((p - mnP) / pR) * priceH;

    // Price scale
    ctx.fillStyle = TEXT; ctx.font = '10px JetBrains Mono'; ctx.textAlign = 'left';
    for (let g = 0; g <= 6; g++) { const gp = mnP + (pR / 6) * g; ctx.fillText(fpa(gp), chartW + 4, pY(gp) + 3); }

    // Time labels
    const le = Math.max(1, Math.floor(zoom / 8));
    ctx.textAlign = 'center';
    for (let t = 0; t < zoom; t += le) {
      const tx = t * cW + cW / 2;
      const di = startIdx + t;
      if (di >= 0 && di < candles.length) { ctx.fillText(getTimeLabel(candles[di].t, iv), tx, h - 6); }
    }

    // Helper drawing functions
    const drawFill = (up: (number | null)[], lo: (number | null)[], col: string) => {
      if (!up.length || !lo.length) return;
      ctx.fillStyle = hexToRgba(col, 0.06); ctx.beginPath();
      let st = false;
      for (let c = 0; c < sl.length; c++) { const v = up[startIdx + c]; if (v == null) continue; if (!st) { ctx.moveTo(c * cW + cW / 2, pY(v)); st = true; } else ctx.lineTo(c * cW + cW / 2, pY(v)); }
      for (let c = sl.length - 1; c >= 0; c--) { const v = lo[startIdx + c]; if (v == null) continue; ctx.lineTo(c * cW + cW / 2, pY(v)); }
      ctx.closePath(); ctx.fill();
    };

    const drawChLine = (arr: (number | null)[], col: string, si: number, lw: number) => {
      if (!arr.length) return;
      ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.setLineDash(LINE_STYLES[si] || []);
      ctx.beginPath(); let st = false;
      for (let c = 0; c < sl.length; c++) { const v = arr[startIdx + c]; if (v == null) continue; const x = c * cW + cW / 2; if (!st) { ctx.moveTo(x, pY(v)); st = true; } else ctx.lineTo(x, pY(v)); }
      ctx.stroke(); ctx.setLineDash([]);
    };

    const drawMidLine = (arr: (number | null)[], col: string, si: number, lw: number) => {
      ctx.strokeStyle = col; ctx.lineWidth = lw * 0.5; ctx.setLineDash(LINE_STYLES[si] || [2, 2]);
      ctx.beginPath(); let st = false;
      for (let c = 0; c < sl.length; c++) { const v = arr[startIdx + c]; if (v == null) continue; const x = c * cW + cW / 2; if (!st) { ctx.moveTo(x, pY(v)); st = true; } else ctx.lineTo(x, pY(v)); }
      ctx.stroke(); ctx.setLineDash([]);
    };

    // Whale BG
    if (ind.whale.enabled && ind.whale.bgColor) {
      for (let c = 0; c < sl.length; c++) {
        const gi = startIdx + c;
        if (indData.whaleBuy[gi]) { ctx.fillStyle = 'rgba(14,203,129,0.08)'; ctx.fillRect(c * cW, PT, cW, priceH); }
        if (indData.whaleSell[gi]) { ctx.fillStyle = 'rgba(246,70,93,0.08)'; ctx.fillRect(c * cW, PT, cW, priceH); }
      }
    }

    // Whale markers
    if (ind.whale.enabled) {
      for (let c = 0; c < sl.length; c++) {
        const gi = startIdx + c; const cd = sl[c];
        if (indData.whaleBuy[gi]) {
          const bx = c * cW + cW / 2, by = pY(cd.l) + 15;
          ctx.fillStyle = ind.whale.buyColor || GREEN; ctx.beginPath(); ctx.moveTo(bx, by - 8); ctx.lineTo(bx - 5, by); ctx.lineTo(bx + 5, by); ctx.closePath(); ctx.fill();
          ctx.font = 'bold 6px JetBrains Mono'; ctx.textAlign = 'center'; ctx.fillText('WB', bx, by + 7);
        }
        if (indData.whaleSell[gi]) {
          const bx = c * cW + cW / 2, by = pY(cd.h) - 15;
          ctx.fillStyle = ind.whale.sellColor || RED; ctx.beginPath(); ctx.moveTo(bx, by + 8); ctx.lineTo(bx - 5, by); ctx.lineTo(bx + 5, by); ctx.closePath(); ctx.fill();
          ctx.font = 'bold 6px JetBrains Mono'; ctx.textAlign = 'center'; ctx.fillText('WS', bx, by - 3);
        }
      }
    }

    // Volume Swing Highs lines
    if (ind.volSwingHighs.enabled && indData.volSwingHighs.h1 !== null) {
      const vsh = indData.volSwingHighs; const s = ind.volSwingHighs;
      const colors = [s.top1Color, s.top2Color, s.top3Color];
      const highs = [vsh.h1, vsh.h2, vsh.h3]; const bars = [vsh.b1, vsh.b2, vsh.b3];
      for (let idx = 0; idx < 3; idx++) {
        if (highs[idx] !== null && bars[idx] !== null) {
          const xS = (bars[idx]! - startIdx) * cW + cW / 2; const yL = pY(highs[idx]!);
          if (xS >= -cW && xS <= chartW + cW && yL > PT && yL < PT + priceH) {
            ctx.strokeStyle = colors[idx]; ctx.lineWidth = s.width || 3; ctx.setLineDash([]);
            ctx.beginPath(); ctx.moveTo(xS, yL); ctx.lineTo(chartW, yL); ctx.stroke();
            ctx.fillStyle = colors[idx]; ctx.beginPath(); ctx.arc(xS, yL, 4, 0, Math.PI * 2); ctx.fill();
          }
        }
      }
    }

    // Swing HL
    if (ind.swingHL.enabled && indData.swingHL) {
      const sh = indData.swingHL; const s = ind.swingHL;
      if (sh.high) {
        const xS = (sh.high.index - startIdx) * cW + cW / 2; const yL = pY(sh.high.price);
        if (yL > PT && yL < PT + priceH) {
          ctx.strokeStyle = s.highColor; ctx.lineWidth = s.lineWidth || 3; ctx.setLineDash([]);
          ctx.beginPath(); ctx.moveTo(xS, yL); ctx.lineTo(chartW, yL); ctx.stroke();
          ctx.fillStyle = s.highColor; ctx.beginPath(); ctx.arc(xS, yL, 4, 0, Math.PI * 2); ctx.fill();
        }
      }
      if (sh.low) {
        const xS = (sh.low.index - startIdx) * cW + cW / 2; const yL = pY(sh.low.price);
        if (yL > PT && yL < PT + priceH) {
          ctx.strokeStyle = s.lowColor; ctx.lineWidth = s.lineWidth || 3; ctx.setLineDash([]);
          ctx.beginPath(); ctx.moveTo(xS, yL); ctx.lineTo(chartW, yL); ctx.stroke();
          ctx.fillStyle = s.lowColor; ctx.beginPath(); ctx.arc(xS, yL, 4, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    // Donchian
    if (ind.donchian.enabled) {
      const dw = ind.donchian.width || 1.5;
      if (ind.donchian.fill) drawFill(indData.donchU, indData.donchL, ind.donchian.color);
      drawChLine(indData.donchU, ind.donchian.color, ind.donchian.style, dw);
      drawChLine(indData.donchL, ind.donchian.color, ind.donchian.style, dw);
      if (ind.donchian.showMid) drawMidLine(indData.donchM, ind.donchian.color, ind.donchian.style, dw);
    }

    // Donchian2
    if (ind.donchian2.enabled) {
      const dw2 = ind.donchian2.width || 1;
      if (ind.donchian2.fill) drawFill(indData.donchU2, indData.donchL2, ind.donchian2.color);
      drawChLine(indData.donchU2, ind.donchian2.color, ind.donchian2.style, dw2);
      drawChLine(indData.donchL2, ind.donchian2.color, ind.donchian2.style, dw2);
      if (ind.donchian2.showMid) drawMidLine(indData.donchM2, ind.donchian2.color, ind.donchian2.style, dw2);
    }

    // Bollinger
    if (ind.bollinger.enabled) {
      const bw = ind.bollinger.width || 1;
      if (ind.bollinger.fill) drawFill(indData.bbU, indData.bbL, ind.bollinger.color);
      drawChLine(indData.bbU, ind.bollinger.color, ind.bollinger.style, bw);
      drawChLine(indData.bbL, ind.bollinger.color, ind.bollinger.style, bw);
      drawMidLine(indData.bbM, ind.bollinger.color, ind.bollinger.style, bw);
    }

    // Volume panel
    if (panelPositions['vol']) {
      const vT = panelPositions['vol'].top; const vH = panelPositions['vol'].h;
      const volBW = Math.max(bW * 1.3, cW * 0.88);
      for (let c = 0; c < sl.length; c++) {
        const cd = sl[c]; const cx = c * cW + cW / 2;
        const vBH = mxV > 0 ? (cd.v / mxV) * vH : 0;
        ctx.fillStyle = cd.c >= cd.o ? 'rgba(14,203,129,0.4)' : 'rgba(246,70,93,0.4)';
        ctx.fillRect(cx - volBW / 2, vT + vH - vBH, volBW, vBH);
      }
      if (ind.volMA.enabled && indData.volMA.length) {
        ctx.strokeStyle = ind.volMA.color; ctx.lineWidth = ind.volMA.width || 1; ctx.setLineDash(LINE_STYLES[ind.volMA.style] || []);
        ctx.beginPath(); let vs = false;
        for (let c = 0; c < sl.length; c++) {
          const vm = indData.volMA[startIdx + c]; if (vm == null) continue;
          const vx = c * cW + cW / 2; const vy = Math.max(vT, Math.min(vT + vH, vT + vH - (vm / (mxV || 1)) * vH));
          if (!vs) { ctx.moveTo(vx, vy); vs = true; } else ctx.lineTo(vx, vy);
        }
        ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.font = 'bold 9px JetBrains Mono'; ctx.textAlign = 'left'; ctx.fillStyle = TEXT;
      for (let g = 0; g <= 4; g++) { ctx.fillText((mxV * g / 4 / 1e6).toFixed(1) + 'M', chartW + 4, vT + vH - (vH * g / 4) + 3); }
    }

    // EMAs
    for (let i = 0; i < 3; i++) {
      if (!ind.ema[i].enabled || !indData.ema[i].length) continue;
      const e = ind.ema[i];
      ctx.strokeStyle = e.color; ctx.lineWidth = e.width || 1.2; ctx.setLineDash(LINE_STYLES[e.style] || []);
      ctx.beginPath(); let st = false;
      for (let c = 0; c < sl.length; c++) { const v = indData.ema[i][startIdx + c]; if (v == null) continue; const x = c * cW + cW / 2; if (!st) { ctx.moveTo(x, pY(v)); st = true; } else ctx.lineTo(x, pY(v)); }
      ctx.stroke(); ctx.setLineDash([]);
    }

    // Candlesticks
    for (let c = 0; c < sl.length; c++) {
      const cd = sl[c]; const cx = c * cW + cW / 2;
      const col = cd.c >= cd.o ? GREEN : RED;
      ctx.strokeStyle = col; ctx.lineWidth = wkW; ctx.beginPath(); ctx.moveTo(cx, pY(cd.h)); ctx.lineTo(cx, pY(cd.l)); ctx.stroke();
      const yt = pY(Math.max(cd.o, cd.c)); const yb = pY(Math.min(cd.o, cd.c));
      ctx.fillStyle = col; ctx.fillRect(cx - bW / 2, yt, bW, Math.max(1, yb - yt));
    }

    // Last price line
    const lastGIdx = candles.length - 1;
    if (lastGIdx >= startIdx && lastGIdx <= startIdx + sl.length - 1) {
      const lc = sl[lastGIdx - startIdx]; const lY = pY(lc.c); const lCol = lc.c >= lc.o ? GREEN : RED;
      ctx.strokeStyle = lCol; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(0, lY); ctx.lineTo(chartW, lY); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = lCol; ctx.fillRect(chartW, lY - 9, PR, 18);
      ctx.fillStyle = lc.c >= lc.o ? '#000' : '#fff'; ctx.font = 'bold 10px JetBrains Mono'; ctx.textAlign = 'center';
      ctx.fillText(fpa(lc.c), chartW + PR / 2, lY + 3);
    }

    // HV Line
    if (ind.hvLine.enabled) {
      let maxVC = sl[0], maxVol = sl[0]?.v || 0;
      for (const c of sl) { if (c.v > maxVol) { maxVol = c.v; maxVC = c; } }
      if (maxVC) {
        const hvY = pY(maxVC.h);
        if (hvY > PT && hvY < PT + priceH) {
          ctx.strokeStyle = ind.hvLine.color || 'rgba(255,215,0,0.6)'; ctx.lineWidth = ind.hvLine.width || 1.2; ctx.setLineDash([6, 6]);
          ctx.beginPath(); ctx.moveTo(0, hvY); ctx.lineTo(chartW, hvY); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = ind.hvLine.color || 'rgba(255,215,0,0.9)'; ctx.fillRect(chartW, hvY - 10, PR, 20);
          ctx.fillStyle = '#000'; ctx.font = 'bold 10px JetBrains Mono'; ctx.textAlign = 'center';
          ctx.fillText('HV: ' + fpa(maxVC.h), chartW + PR / 2, hvY + 3);
        }
      }
    }

    // LV Line
    if (ind.lvLine.enabled) {
      let minVC = sl[0], minVol = Infinity;
      for (const c of sl) { if (c.v > 0 && c.v < minVol) { minVol = c.v; minVC = c; } }
      if (minVC) {
        const lvY = pY(minVC.l);
        if (lvY > PT && lvY < PT + priceH) {
          ctx.strokeStyle = ind.lvLine.color || 'rgba(255,107,53,0.6)'; ctx.lineWidth = ind.lvLine.width || 1.2; ctx.setLineDash([6, 6]);
          ctx.beginPath(); ctx.moveTo(0, lvY); ctx.lineTo(chartW, lvY); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = ind.lvLine.color || 'rgba(255,107,53,0.9)'; ctx.fillRect(chartW, lvY - 10, PR, 20);
          ctx.fillStyle = '#000'; ctx.font = 'bold 10px JetBrains Mono'; ctx.textAlign = 'center';
          ctx.fillText('LV: ' + fpa(minVC.l), chartW + PR / 2, lvY + 3);
        }
      }
    }

    // MACD Panel
    if (panelPositions['macd'] && ind.macd.enabled && indData.macdLine.length) {
      const mTop = panelPositions['macd'].top; const mH = panelPositions['macd'].h;
      let mcMn = Infinity, mcMx = -Infinity;
      for (let c = 0; c < sl.length; c++) {
        const gi = startIdx + c;
        for (const arr of [indData.macdLine, indData.macdSignal, indData.macdHist]) {
          const v = arr[gi]; if (v != null) { if (v < mcMn) mcMn = v; if (v > mcMx) mcMx = v; }
        }
      }
      let mcR = mcMx - mcMn; if (mcR === 0) mcR = 1; mcMn -= mcR * 0.05; mcMx += mcR * 0.05; mcR = mcMx - mcMn;
      const macdY = (v: number) => mTop + mH - ((v - mcMn) / mcR) * mH;
      const zeroY = macdY(0);
      ctx.strokeStyle = 'rgba(132,142,156,0.25)'; ctx.lineWidth = 0.5; ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(0, zeroY); ctx.lineTo(chartW, zeroY); ctx.stroke();

      const hBW = Math.max(bW, cW * 0.7);
      for (let c = 0; c < sl.length; c++) { const hv = indData.macdHist[startIdx + c]; if (hv == null) continue; const cx = c * cW + cW / 2; const bh = Math.abs(hv / mcR) * mH; ctx.fillStyle = hv >= 0 ? ind.macd.histP : ind.macd.histN; ctx.fillRect(cx - hBW / 2, hv >= 0 ? macdY(hv) : zeroY, hBW, bh); }

      // MACD lines
      const drawSubLine = (arr: (number | null)[], col: string, si: number, lw: number) => {
        ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.setLineDash(LINE_STYLES[si] || []);
        ctx.beginPath(); let st = false;
        for (let c = 0; c < sl.length; c++) { const v = arr[startIdx + c]; if (v == null) continue; const x = c * cW + cW / 2; const y = macdY(v); if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y); }
        ctx.stroke(); ctx.setLineDash([]);
      };
      drawSubLine(indData.macdSignal, ind.macd.signalColor, ind.macd.style, ind.macd.width || 1.2);
      drawSubLine(indData.macdLine, ind.macd.macdColor, ind.macd.style, ind.macd.width || 1.2);

      ctx.font = 'bold 9px JetBrains Mono'; ctx.textAlign = 'left'; ctx.fillStyle = TEXT;
      ctx.fillText('MACD', chartW + 4, mTop + 12);
    }

    // RSI Panel
    if (panelPositions['rsi'] && ind.rsi.enabled && indData.rsi.length) {
      const rTop = panelPositions['rsi'].top; const rH = panelPositions['rsi'].h;
      const ob = ind.rsi.ob; const os = ind.rsi.os;
      const rsiY = (v: number) => rTop + rH - (v / 100) * rH;

      ctx.strokeStyle = 'rgba(246,70,93,0.35)'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(0, rsiY(ob)); ctx.lineTo(chartW, rsiY(ob)); ctx.stroke();
      ctx.strokeStyle = 'rgba(14,203,129,0.35)'; ctx.beginPath(); ctx.moveTo(0, rsiY(os)); ctx.lineTo(chartW, rsiY(os)); ctx.stroke();
      ctx.strokeStyle = 'rgba(132,142,156,0.25)'; ctx.beginPath(); ctx.moveTo(0, rsiY(50)); ctx.lineTo(chartW, rsiY(50)); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(246,70,93,0.04)'; ctx.fillRect(0, rsiY(100), chartW, rsiY(ob) - rsiY(100));
      ctx.fillStyle = 'rgba(14,203,129,0.04)'; ctx.fillRect(0, rsiY(os), chartW, rsiY(0) - rsiY(os));

      ctx.strokeStyle = ind.rsi.color; ctx.lineWidth = ind.rsi.width || 1.2; ctx.setLineDash(LINE_STYLES[ind.rsi.style] || []);
      ctx.beginPath(); let st = false;
      for (let c = 0; c < sl.length; c++) { const v = indData.rsi[startIdx + c]; if (v == null) continue; const x = c * cW + cW / 2; const y = rsiY(v); if (!st) { ctx.moveTo(x, y); st = true; } else ctx.lineTo(x, y); }
      ctx.stroke(); ctx.setLineDash([]);

      ctx.font = 'bold 9px JetBrains Mono'; ctx.textAlign = 'left'; ctx.fillStyle = TEXT;
      ctx.fillText('RSI', chartW + 4, rTop + 12);
      if (indData.rsi[lastGIdx] != null) {
        const rv = indData.rsi[lastGIdx]; const ry = rsiY(rv);
        ctx.fillStyle = ind.rsi.color; ctx.fillRect(chartW, ry - 9, PR, 18);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 10px JetBrains Mono'; ctx.textAlign = 'center';
        ctx.fillText(rv.toFixed(1), chartW + PR / 2, ry + 3);
      }
    }

    // Current price label
    if (candles.length > 0) {
      const lc = candles[lastGIdx]; const priceCol = lc.c >= lc.o ? GREEN : RED;
      const priceY = pY(lc.c);
      if (priceY > PT && priceY < PT + priceH) {
        ctx.fillStyle = priceCol; ctx.fillRect(chartW, priceY - 10, PR, 20);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 11px JetBrains Mono'; ctx.textAlign = 'center';
        ctx.fillText(fpa(lc.c), chartW + PR / 2, priceY + 4);
        const cd = getCandleCountdown(iv);
        if (cd) { ctx.fillRect(chartW, priceY + 10, PR, 16); ctx.fillStyle = '#fff'; ctx.font = 'bold 10px JetBrains Mono'; ctx.fillText(cd, chartW + PR / 2, priceY + 22); }
      }
    }

    // Crosshair
    const showCH = mx >= 0 && mx < chartW && my >= PT && my < botBound;
    if (showCH) {
      ctx.strokeStyle = 'rgba(252,213,53,0.55)'; ctx.lineWidth = 1.2; ctx.setLineDash([5, 3]);
      ctx.beginPath(); ctx.moveTo(mx, PT); ctx.lineTo(mx, botBound); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, my); ctx.lineTo(chartW, my); ctx.stroke(); ctx.setLineDash([]);
      // Price label
      if (my >= PT && my <= PT + priceH) {
        const hp = mnP + (1 - (my - PT) / priceH) * pR;
        ctx.fillStyle = '#2b3139'; ctx.fillRect(chartW, my - 9, PR, 18);
        ctx.fillStyle = '#eaecef'; ctx.font = '9px JetBrains Mono'; ctx.textAlign = 'left';
        ctx.fillText(fpa(hp), chartW + 4, my + 3);
      }
      // Tooltip
      const ci = Math.floor(mx / cW); const cdi = startIdx + ci;
      if (cdi >= 0 && cdi < candles.length) {
        const hcd = candles[cdi]; const hcol = hcd.c >= hcd.o ? GREEN : RED;
        const htm = getFullTimeLabel(hcd.t) + ' O:' + fpa(hcd.o) + ' H:' + fpa(hcd.h) + ' L:' + fpa(hcd.l) + ' C:' + fpa(hcd.c);
        ctx.font = '9px JetBrains Mono';
        const tw = ctx.measureText(htm).width + 10; const tipX = Math.min(mx + 10, chartW - tw - 4);
        ctx.fillStyle = 'rgba(30,32,38,0.92)'; ctx.fillRect(tipX, PT + 1, tw, 16);
        ctx.fillStyle = hcol; ctx.textAlign = 'left'; ctx.fillText(htm, tipX + 5, PT + 12);
      }
    }

    // Reset button
    if (offset !== 0) {
      const rbx = chartW - 20, rby = h - PB - 15, rbr = 12;
      ctx.beginPath(); ctx.arc(rbx, rby, rbr, 0, Math.PI * 2); ctx.fillStyle = 'rgba(252,213,53,0.9)'; ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(rbx - 4, rby - 5); ctx.lineTo(rbx + 5, rby); ctx.lineTo(rbx - 4, rby + 5); ctx.closePath(); ctx.fillStyle = '#000'; ctx.fill();
      gesture.resetBtn = { x: rbx, y: rby, r: rbr };
    } else { gesture.resetBtn = null; }

    if (!gesture.priceAuto) {
      ctx.font = 'bold 8px JetBrains Mono'; ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(252,213,53,0.7)'; ctx.fillText('AUTO', chartW + PR / 2, h - PB - 2);
    }
  }, [chartCandles, chartIndicators, chartIndData, chartZoom, chartOffset, chartInterval, panelOrder]);

  // === Touch/Mouse gesture handlers ===
  const touchDist = (t1: React.Touch, t2: React.Touch) => Math.sqrt((t1.clientX - t2.clientX) ** 2 + (t1.clientY - t2.clientY) ** 2);
  const isInPS = (x: number) => x > (chartBodyRef.current?.clientWidth || 0) - CHART_PR;

  // === Chart mouse events ===
  const onMouseMove = useCallback((e: React.MouseEvent) => {
    if (gestureRef.current.isTouch) return;
    const rect = chartCanvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    chartMXRef.current = e.clientX - rect.left;
    chartMYRef.current = e.clientY - rect.top;
    chartDirtyRef.current = true;
  }, []);

  const onMouseLeave = useCallback(() => {
    if (gestureRef.current.isTouch) return;
    chartMXRef.current = -1; chartMYRef.current = -1; chartDirtyRef.current = true;
  }, []);

  const onWheel = useCallback((e: React.WheelEvent) => {
    if (gestureRef.current.isTouch) return;
    e.preventDefault();
    const d = e.deltaY > 0 ? 8 : -8;
    const newZ = Math.max(15, Math.min((useCryptoStore.getState().chartCandles.length || 120), useCryptoStore.getState().chartZoom + d));
    store.setChartZoom(newZ);
    store.setChartOffset(clampOffset(useCryptoStore.getState().chartOffset, newZ, useCryptoStore.getState().chartCandles.length));
    chartDirtyRef.current = true;
  }, []);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    if (gestureRef.current.isTouch) return;
    chartDragRef.current = { active: true, startX: e.clientX, startOffset: useCryptoStore.getState().chartOffset };
    if (chartCanvasRef.current) chartCanvasRef.current.style.cursor = 'grabbing';
  }, []);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!chartDragRef.current.active || gestureRef.current.isTouch) return;
      const dx = e.clientX - chartDragRef.current.startX;
      const cw = chartBodyRef.current?.clientWidth || 0;
      const cpp = useCryptoStore.getState().chartZoom / (cw - CHART_PR);
      store.setChartOffset(clampOffset(chartDragRef.current.startOffset + dx * cpp, useCryptoStore.getState().chartZoom, useCryptoStore.getState().chartCandles.length));
      chartDirtyRef.current = true;
    };
    const onUp = () => {
      if (chartDragRef.current.active) {
        chartDragRef.current.active = false;
        if (chartCanvasRef.current) chartCanvasRef.current.style.cursor = 'crosshair';
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
  }, []);

  // Touch events
  const onTouchStart = useCallback((e: React.TouchEvent) => {
    if (!useCryptoStore.getState().chartOpen) return;
    e.preventDefault();
    const gesture = gestureRef.current;
    gesture.isTouch = true;
    const rect = chartCanvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cw = rect.width;
    if (gesture.momentumRAF) { cancelAnimationFrame(gesture.momentumRAF); gesture.momentumRAF = null; }
    clearTimeout(gesture.longPressTimer as unknown as number);

    if (gesture.resetBtn && e.touches.length === 1) {
      const t = e.touches[0]; const bx = t.clientX - rect.left; const by = t.clientY - rect.top; const rb = gesture.resetBtn;
      if ((bx - rb.x) ** 2 + (by - rb.y) ** 2 <= rb.r * rb.r) { store.setChartOffset(0); chartDirtyRef.current = true; return; }
    }

    if (e.touches.length === 1) {
      const t = e.touches[0]; const x = t.clientX - rect.left; const y = t.clientY - rect.top; const now = Date.now();
      gesture.startTime = now; gesture.startX = x; gesture.startY = y; gesture.lastX = x; gesture.lastY = y; gesture.moved = false; gesture.velocityX = 0; gesture.lastMoveTime = 0;
      if (gesture.crosshairActive) {
        gesture.mode = 'crosshair-pending';
        gesture.longPressTimer = setTimeout(() => { gesture.mode = 'crosshair'; chartMXRef.current = gesture.startX; chartMYRef.current = gesture.startY; chartDirtyRef.current = true; }, 250);
        return;
      }
      if (now - gesture.lastTapTime < 320 && isInPS(x) && isInPS(gesture.lastTapX)) {
        gesture.priceAuto = true; gesture.priceZoom = 1; gesture.lastTapTime = 0; chartDirtyRef.current = true; return;
      }
      gesture.lastTapTime = now; gesture.lastTapX = x;
      if (isInPS(x)) { gesture.mode = 'price-scale'; gesture.priceAuto = false; }
      else { gesture.mode = null; gesture.longPressTimer = setTimeout(() => { gesture.mode = 'crosshair'; gesture.crosshairActive = true; chartMXRef.current = gesture.startX; chartMYRef.current = gesture.startY; chartDirtyRef.current = true; }, 550); }
    } else if (e.touches.length === 2) {
      if (gesture.crosshairActive) { gesture.crosshairActive = false; chartMXRef.current = -1; chartMYRef.current = -1; chartDirtyRef.current = true; }
      gesture.mode = 'pinch'; gesture.pinchStartDist = touchDist(e.touches[0], e.touches[1]); gesture.pinchStartZoom = useCryptoStore.getState().chartZoom; gesture.pinchStartOffset = useCryptoStore.getState().chartOffset; gesture.pinchFrac = ((e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left) / cw;
    }
  }, []);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (!useCryptoStore.getState().chartOpen) return;
    e.preventDefault();
    const gesture = gestureRef.current;
    const rect = chartCanvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cw = rect.width;
    const now = Date.now();

    if (e.touches.length === 1 && gesture.mode !== 'pinch') {
      const t = e.touches[0]; const x = t.clientX - rect.left; const y = t.clientY - rect.top;
      const dx = x - gesture.lastX; const dy = y - gesture.lastY;
      const tDx = x - gesture.startX; const tDy = y - gesture.startY;

      if (gesture.mode === null && (Math.abs(tDx) > 8 || Math.abs(tDy) > 8)) { gesture.moved = true; clearTimeout(gesture.longPressTimer as unknown as number); gesture.mode = 'chart-drag'; chartDirtyRef.current = true; }
      if (gesture.mode === 'crosshair-pending' && (Math.abs(tDx) > 8 || Math.abs(tDy) > 8)) { gesture.crosshairActive = false; chartMXRef.current = -1; chartMYRef.current = -1; clearTimeout(gesture.longPressTimer as unknown as number); gesture.mode = 'chart-drag'; gesture.moved = true; chartDirtyRef.current = true; return; }

      if (gesture.mode === 'chart-drag') {
        gesture.priceAuto = false; gesture.priceOffset += dy * (useCryptoStore.getState().chartCandles.length ? (Math.max(...useCryptoStore.getState().chartCandles.slice(-20).map(c => c.h)) - Math.min(...useCryptoStore.getState().chartCandles.slice(-20).map(c => c.l))) / (rect.height * 0.6) : 1);
        store.setChartOffset(clampOffset(useCryptoStore.getState().chartOffset + dx * useCryptoStore.getState().chartZoom / (cw - CHART_PR), useCryptoStore.getState().chartZoom, useCryptoStore.getState().chartCandles.length));
        chartDirtyRef.current = true;
      } else if (gesture.mode === 'crosshair') { chartMXRef.current = x; chartMYRef.current = y; chartDirtyRef.current = true; }
      else if (gesture.mode === 'price-scale') { gesture.priceZoom = Math.max(0.15, Math.min(10, gesture.priceZoom * Math.pow(1.004, dy))); gesture.priceAuto = false; chartDirtyRef.current = true; }

      if (gesture.mode === 'chart-drag') { const dt = now - (gesture.lastMoveTime || now); if (dt > 0) gesture.velocityX = dx / dt; gesture.lastMoveTime = now; }
      gesture.lastX = x; gesture.lastY = y;
    } else if (e.touches.length === 2 && gesture.mode === 'pinch') {
      const dist = touchDist(e.touches[0], e.touches[1]);
      const scale = gesture.pinchStartDist / dist;
      const newZ = Math.round(gesture.pinchStartZoom * scale);
      const clampedZ = Math.max(15, Math.min(useCryptoStore.getState().chartCandles.length || 120, newZ));
      store.setChartZoom(clampedZ);
      store.setChartOffset(clampOffset(gesture.pinchStartOffset + (gesture.pinchStartZoom - clampedZ) * (1 - gesture.pinchFrac), clampedZ, useCryptoStore.getState().chartCandles.length));
      chartDirtyRef.current = true;
    }
  }, []);

  const onTouchEnd = useCallback((e: React.TouchEvent) => {
    if (!useCryptoStore.getState().chartOpen) return;
    e.preventDefault();
    const gesture = gestureRef.current;
    clearTimeout(gesture.longPressTimer as unknown as number);
    if (gesture.mode === 'crosshair-pending' && !gesture.moved && Date.now() - gesture.startTime < 350) {
      gesture.crosshairActive = false; chartMXRef.current = -1; chartMYRef.current = -1; chartDirtyRef.current = true; gesture.mode = null; setTimeout(() => { gesture.isTouch = false; }, 50); return;
    }
    if (gesture.mode === 'chart-drag' && Math.abs(gesture.velocityX) > 0.03) {
      const vel = gesture.velocityX; const cpp = useCryptoStore.getState().chartZoom / ((chartBodyRef.current?.clientWidth || 0) - CHART_PR);
      const momentum = () => { const v = vel * 0.94; if (Math.abs(v) < 0.005) { gesture.momentumRAF = null; return; } store.setChartOffset(clampOffset(useCryptoStore.getState().chartOffset + v * cpp * 16, useCryptoStore.getState().chartZoom, useCryptoStore.getState().chartCandles.length)); chartDirtyRef.current = true; gesture.momentumRAF = requestAnimationFrame(momentum); };
      gesture.momentumRAF = requestAnimationFrame(momentum);
    }
    gesture.mode = null; setTimeout(() => { gesture.isTouch = false; }, 80);
  }, []);

  // === Chart actions ===
  const openChart = useCallback((sym: string) => {
    store.openChart(sym);
    gestureRef.current = { ...gestureRef.current, crosshairActive: false, mode: null, isTouch: false, priceAuto: true, priceZoom: 1, priceOffset: 0 };
    chartMXRef.current = -1; chartMYRef.current = -1;
  }, []);

  const changeChartTf = useCallback((iv: ChartInterval) => {
    store.setChartInterval(iv);
    gestureRef.current.priceAuto = true; gestureRef.current.priceZoom = 1; gestureRef.current.priceOffset = 0;
  }, []);

  // === AI Chat ===
  const addAiMsg = useCallback((role: 'system' | 'user' | 'ai', text: string, extraClass?: string) => {
    const history = [...useCryptoStore.getState().aiChatHistory];
    history.push({ role, content: text });
    store.setAiChatHistory(history);
  }, []);

  const autoSendAi = useCallback(async () => {
    if (aiFetchingRef.current || !chartSym) return;
    aiFetchingRef.current = true;
    addAiMsg('system', '🔍 Analyzing ' + chartSym + ' ...');
    const prompt = "ALWAYS respond in exactly 6 bullet points maximum. Use concise, direct language. Each point should be a short sentence or phrase.\n\nAnalyze " + chartSym + " USDT Futures and provide exactly these 6 points:\n1. Momentum Driver\n2. Overall Rating (Strong Buy/Buy/Neutral/Sell/Strong Sell)\n3. Fundamentals\n4. Recent News\n5. Whale Activity\n6. Short & Long Term Outlook";
    try {
      const resp = await fetch('https://text.pollinations.ai/' + encodeURIComponent(prompt));
      if (!resp.ok) throw new Error('API error');
      const data = await resp.text();
      addAiMsg('ai', data);
    } catch (e) { addAiMsg('ai', 'Error: ' + (e as Error).message); }
    aiFetchingRef.current = false;
  }, [chartSym, addAiMsg]);

  const sendAiChat = useCallback(async () => {
    if (aiFetchingRef.current) return;
    const input = document.getElementById('aiInput') as HTMLTextAreaElement | null;
    const q = input?.value?.trim(); if (!q) return;
    if (input) input.value = '';
    addAiMsg('user', q);
    aiFetchingRef.current = true;
    addAiMsg('ai', 'Thinking...');
    try {
      const history = useCryptoStore.getState().aiChatHistory;
      let fullPrompt = q + '\n\nRemember: Always respond in exactly 6 bullet points maximum.';
      const resp = await fetch('https://text.pollinations.ai/' + encodeURIComponent(fullPrompt));
      if (!resp.ok) throw new Error('API error');
      const data = await resp.text();
      const h = [...useCryptoStore.getState().aiChatHistory]; h[h.length - 1] = { role: 'ai', content: data }; store.setAiChatHistory(h);
    } catch (e) { const h = [...useCryptoStore.getState().aiChatHistory]; h[h.length - 1] = { role: 'ai', content: 'Error: ' + (e as Error).message }; store.setAiChatHistory(h); }
    aiFetchingRef.current = false;
  }, [addAiMsg]);

  useEffect(() => {
    if (aiPanelOpen && chartSym && aiChatHistory.length === 0) { autoSendAi(); }
  }, [aiPanelOpen, chartSym]);

  // === Indicator panel build ===
  const styBtns = useCallback((prefix: string, active: number) => (
    <>
      <span className={`sty-btn${active === 0 ? ' active' : ''}`} id={`${prefix}-s0`}>&#9473;</span>
      <span className={`sty-btn${active === 1 ? ' active' : ''}`} id={`${prefix}-s1`}>&#9583;</span>
      <span className={`sty-btn${active === 2 ? ' active' : ''}`} id={`${prefix}-s2`}>&#8230;</span>
    </>
  ), []);

  const ind = chartIndicators;

  // === Render: Build sorted list ===
  const allPairs = Object.values(pairs);
  const query = searchQuery.toUpperCase();
  const filtered = query ? allPairs.filter(p => p.symbol.indexOf(query) !== -1) : allPairs;
  filtered.sort((a, b) => (b[rankBy] || -999) - (a[rankBy] || -999));
  const top60 = filtered.slice(0, 60);

  const tfs: Timeframe[] = ['5m', '15m', '1h', '1w', '1mo', '24h'];
  const leaders: Record<string, string> = {};
  for (const tf of tfs) {
    let top = { tf: -999, symbol: '' };
    for (const p of allPairs) { if ((p[tf] || -999) > top.tf) top = { tf: p[tf] || -999, symbol: p.symbol }; }
    if (top.symbol) leaders[tf] = top.symbol;
  }

  const watchlistArr = Array.from(watchlist);
  const watchlistData = watchlistArr.map(s => pairs[s + 'USDT']).filter(Boolean) as typeof allPairs;
  watchlistData.sort((a, b) => (b['24h'] || -999) - (a['24h'] || -999));

  // === Chart info ===
  let chartInfoHtml = '';
  if (chartCandles.length > 0) {
    const last = chartCandles[chartCandles.length - 1];
    const prev = chartCandles.length > 1 ? chartCandles[chartCandles.length - 2] : last;
    const ch = last.c - prev.c; const cp = prev.c ? (ch / prev.c * 100) : 0;
    const col = ch >= 0 ? 'var(--green)' : 'var(--red)';
    const ar = ch >= 0 ? '&#9650;' : '&#9660;';
    chartInfoHtml = `<span>O<span class="ci-val">${fpa(last.o)}</span></span><span>H<span class="ci-val">${fpa(last.h)}</span></span><span>L<span class="ci-val">${fpa(last.l)}</span></span><span>C<span class="ci-val" style="color:${col}">${fpa(last.c)}</span></span><span>V<span class="ci-val">${formatChartVol(last.v)}</span></span><span style="color:${col}">${ar} ${Math.abs(cp).toFixed(2)}%</span>`;
  }

  const colLabels: Record<ColumnKey, string> = { rank: '# Rank', symbol: 'Symbol', price: 'Price', '5m': '5M%', '15m': '15M%', '1h': '1H%', '1w': '1W%', '1mo': 'MO%', '24h': '24H%', tfVol: 'TF Vol', vol24h: '24H Vol', avgVol: 'AvgD Vol', action: 'Action' };

  return (
    <div className={chartOpen ? 'modal-open' : ''}>
      {/* Header */}
      <div className="header-row">
        <div className="search-box">
          <input type="text" placeholder="Search Assets..." value={searchQuery}
            onChange={e => store.setSearchQuery(e.target.value)} />
          {searchQuery && <button className="search-clear-btn visible" onClick={() => store.setSearchQuery('')}>&#10005;</button>}
        </div>
        <div className="size-control">
          <span>A-</span>
          <input type="range" min={8} max={18} value={tableFontSize}
            onChange={e => { store.setTableFontSize(parseInt(e.target.value)); document.documentElement.style.setProperty('--table-font', e.target.value + 'px'); }} />
          <span>A+</span>
        </div>
        <div className="status-bar">
          <div id="scan-status">{scanStatus}</div>
          <div id="net-status">
            <span><span className={`ns-dot ${wsAlive ? 'on' : 'off'}`}></span>{wsAlive ? 'WS LIVE' : 'WS OFF'}</span>
            <span>W:{restWeightUsed}</span>
          </div>
        </div>
        <button className={`chart-settings-btn${customPanelOpen ? ' active-btn' : ''}`}
          onClick={() => store.setCustomPanelOpen(!customPanelOpen)} title="Customize Layout">&#9881;</button>
      </div>

      {/* Tabs */}
      <div className="tabs-wrapper">
        <div className="view-switcher">
          <button className={`view-btn${activeView === 'screener' ? ' active' : ''}`} onClick={() => store.setActiveView('screener')}>SCREENER</button>
          <button className={`view-btn${activeView === 'watchlist' ? ' active' : ''}`} onClick={() => store.setActiveView('watchlist')}>WATCHLIST</button>
        </div>
        <div className="tabs">
          {custom.tfBtnOrder.map(tf => (
            <div key={tf} className={`tab${rankBy === tf ? ' active' : ''}`} onClick={() => store.setRankBy(tf)}>{tf.toUpperCase()}</div>
          ))}
        </div>
      </div>

      {/* Main Grid */}
      <div className="main-grid">
        {/* Screener */}
        <div className={`table-container${activeView === 'screener' ? ' view-full' : ' view-hidden'}`}>
          <div className="table-title" style={{ color: 'var(--green)' }}>
            LIVE SCREENER
            <span style={{ fontSize: '9px', color: 'var(--dim)', fontWeight: 500, marginLeft: '8px' }}>Click symbol for chart · + to watch</span>
          </div>
          <div className="scroll-area">
            <table style={{ fontSize: tableFontSize + 'px' }}>
              <thead>
                <tr>
                  {custom.columnOrder.filter(c => custom.columnVisibility[c]).map(col => (
                    <th key={col}
                      className={`${COL_DEFS[col].class}${(COL_DEFS[col].tf === rankBy) ? ' active-header' : ''}`}
                      style={{
                        width: COL_DEFS[col].width,
                        textAlign: COL_DEFS[col].align,
                        color: COL_DEFS[col].color,
                        ...(COL_DEFS[col].sticky ? { position: 'sticky' as const, left: 0, background: 'var(--card)', zIndex: 5, borderRight: '1px solid var(--border)' } : {}),
                      }}>
                      {COL_DEFS[col].label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {top60.map((p, i) => {
                  const bd = buildBadges(p, leaders);
                  const isWl = watchlist.has(p.symbol);
                  return (
                    <tr key={p.symbol} className={bd.isGolden ? 'golden-zone' : ''}>
                      {custom.columnVisibility.rank && <td className="col-rank">{i + 1}</td>}
                      {custom.columnVisibility.symbol && (
                        <td className="col-sym" onClick={() => openChart(p.symbol)}>
                          {p.symbol}<span dangerouslySetInnerHTML={{ __html: bd.badges }} />
                        </td>
                      )}
                      {custom.columnVisibility.price && <td className="col-price">{formatPrice(p.price)}</td>}
                      {custom.columnVisibility['5m'] && <td className={`col-pct${p['5m'] >= 0 ? ' green' : ' red'}${rankBy === '5m' ? ' active-col' : ''}`}>{(p['5m'] || 0).toFixed(2)}%</td>}
                      {custom.columnVisibility['15m'] && <td className={`col-pct${p['15m'] >= 0 ? ' green' : ' red'}${rankBy === '15m' ? ' active-col' : ''}`}>{(p['15m'] || 0).toFixed(2)}%</td>}
                      {custom.columnVisibility['1h'] && <td className={`col-pct${p['1h'] >= 0 ? ' green' : ' red'}${rankBy === '1h' ? ' active-col' : ''}`}>{(p['1h'] || 0).toFixed(2)}%</td>}
                      {custom.columnVisibility['1w'] && <td className={`col-pct${p['1w'] >= 0 ? ' green' : ' red'}${rankBy === '1w' ? ' active-col' : ''}`}>{(p['1w'] || 0).toFixed(2)}%</td>}
                      {custom.columnVisibility['1mo'] && <td className={`col-pct${p['1mo'] >= 0 ? ' green' : ' red'}${rankBy === '1mo' ? ' active-col' : ''}`}>{(p['1mo'] || 0).toFixed(2)}%</td>}
                      {custom.columnVisibility['24h'] && <td className={`col-pct${p['24h'] >= 0 ? ' green' : ' red'}${rankBy === '24h' ? ' active-col' : ''}`}>{(p['24h'] || 0).toFixed(2)}%</td>}
                      {custom.columnVisibility.tfVol && <td className="col-vol">{formatVol(rankBy === '5m' ? p.v5m : rankBy === '15m' ? p.v15m : rankBy === '1h' ? p.v1h : p.vol24h)}</td>}
                      {custom.columnVisibility.vol24h && <td className="col-vol">{formatVol(p.vol24h)}</td>}
                      {custom.columnVisibility.avgVol && <td className="col-avol">{formatVol(p.avgDVol)}</td>}
                      {custom.columnVisibility.action && (
                        <td className="col-action">
                          <button className="btn-add" onClick={(e) => { e.stopPropagation(); store.toggleWatch(p.symbol); }}
                            style={isWl ? { color: 'var(--accent)', borderColor: 'var(--accent)' } : {}}>
                            {isWl ? '★' : '+'}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Watchlist */}
        <div className={`table-container watchlist-panel${activeView === 'watchlist' ? ' view-full' : ' view-hidden'}`} style={{ flex: activeView === 'watchlist' ? '1' : undefined }}>
          <div className="table-title" style={{ color: 'var(--accent)' }}>
            <span>★ WATCHLIST</span>
            <span className="wl-count">{watchlistData.length} assets</span>
          </div>
          <div className="scroll-area">
            <table>
              <thead><tr>
                <th className="col-rank">#</th><th className="wl-sym">Symbol</th><th className="wl-price">Price</th>
                <th className="wl-pct" data-tf="24h">24H%</th><th className="wl-vol">24H Vol</th><th className="wl-avol">AvgD Vol</th><th className="wl-action"></th>
              </tr></thead>
              <tbody>
                {watchlistData.map((p, i) => {
                  const bd = buildBadges(p, leaders);
                  return (
                    <tr key={p.symbol} className={bd.isGolden ? 'golden-zone' : ''}>
                      <td className="col-rank">{i + 1}</td>
                      <td className="wl-sym" onClick={() => openChart(p.symbol)}>
                        {p.symbol}<span dangerouslySetInnerHTML={{ __html: bd.badges }} />
                      </td>
                      <td className="wl-price">{formatPrice(p.price)}</td>
                      <td className={`wl-pct${p['24h'] >= 0 ? ' green' : ' red'}`}>{(p['24h'] || 0).toFixed(2)}%</td>
                      <td className="wl-vol">{formatVol(p.vol24h)}</td>
                      <td className="wl-avol">{formatVol(p.avgDVol)}</td>
                      <td className="wl-action">
                        <button className="btn-remove" onClick={(e) => { e.stopPropagation(); store.toggleWatch(p.symbol); }}>&#10005;</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {watchlistData.length === 0 && <div className="wl-empty"><span>+</span>Click + on any symbol to start tracking</div>}
          </div>
        </div>
      </div>

      {/* Customization Panel */}
      <div className={`custom-panel${customPanelOpen ? ' open' : ''}`}>
        <div className="custom-panel-head">
          <span>⚙ LAYOUT CUSTOMIZER</span>
          <button className="custom-panel-close" onClick={() => store.setCustomPanelOpen(false)}>&#10005;</button>
        </div>
        <div className="custom-tabs">
          <div className="custom-tab active">Screener Columns</div>
          <div className="custom-tab">Top Bar Buttons</div>
        </div>
        <div className="custom-body">
          <div className="custom-section">
            <div className="custom-section-title">Drag to Reorder · Toggle to Show/Hide</div>
            {custom.columnOrder.map(col => (
              <div key={col} className="custom-item">
                <span className="drag-handle">&#9776;</span>
                <span className="item-name">{colLabels[col]}</span>
                <label className="item-toggle">
                  <input type="checkbox" checked={custom.columnVisibility[col]}
                    onChange={() => { const v = { ...custom.columnVisibility, [col]: !custom.columnVisibility[col] }; useCryptoStore.setState({ custom: { ...custom, columnVisibility: v } }); }} />
                  <span className="sw3"></span>
                </label>
              </div>
            ))}
          </div>
        </div>
        <div className="custom-footer">
          <button className="custom-btn secondary" onClick={() => { store.resetCustomDefaults(); }}>Reset to Default</button>
          <button className="custom-btn primary" onClick={() => { store.saveCustomSettings(); store.setCustomPanelOpen(false); }}>Apply Changes</button>
        </div>
      </div>

      {/* Chart Overlay */}
      <div className={`chart-overlay${chartOpen ? ' open' : ''}`}>
        <div className="chart-topbar">
          <div className="chart-tb-left">
            <button className="chart-close" onClick={() => store.closeChart()}>&#10005;</button>
            <button className={`chart-settings-btn${indPanelOpen ? ' active-btn' : ''}`} onClick={() => store.setIndPanelOpen(!indPanelOpen)}>&#9881;</button>
            <button className={`chart-settings-btn${aiPanelOpen ? ' active-btn' : ''}`} onClick={() => store.setAiPanelOpen(!aiPanelOpen)}>&#129302;</button>
          </div>
          <div className="chart-tb-center">
            <span className="chart-sym-name">{chartSym || ''}</span>
            <button className={`chart-watch-btn${chartSym && watchlist.has(chartSym) ? ' active' : ''}`}
              onClick={() => { if (chartSym) store.toggleWatch(chartSym); }}
              title={chartSym && watchlist.has(chartSym) ? 'Remove from Watchlist' : 'Add to Watchlist'}>
              {chartSym && watchlist.has(chartSym) ? '★' : '☆'}
            </button>
            <div className="chart-tf-btns">
              {(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M'] as ChartInterval[]).map(iv => (
                <span key={iv} className={`ctf${chartInterval === iv ? ' active' : ''}`} onClick={() => changeChartTf(iv)}>{iv}</span>
              ))}
            </div>
          </div>
          <div className="chart-tb-right">
            <div className="chart-info" dangerouslySetInnerHTML={{ __html: chartInfoHtml }} />
          </div>
        </div>

        <div className="chart-body" ref={chartBodyRef}>
          <canvas ref={chartCanvasRef}
            onMouseMove={onMouseMove} onMouseLeave={onMouseLeave} onWheel={onWheel} onMouseDown={onMouseDown}
            onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}
          />

          {/* AI Panel */}
          <div className={`ai-panel${aiPanelOpen ? ' open' : ''}`}
            onClick={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()}>
            <div className="ai-panel-head">
              <span>🤖 AI CHAT</span>
              <button className="ai-panel-close" onClick={() => store.setAiPanelOpen(false)}>&#10005;</button>
            </div>
            <div className="ai-chat-body">
              {aiChatHistory.map((msg, i) => (
                <div key={i} className={`ai-msg ${msg.role}${i === aiChatHistory.length - 1 && aiFetchingRef.current && msg.role === 'ai' ? ' loading' : ''}`}>
                  {msg.role === 'system' && '🔍 '}
                  <span dangerouslySetInnerHTML={{ __html: formatMarkdown(msg.content) }} />
                </div>
              ))}
            </div>
            <div className="ai-input-area">
              <textarea className="ai-input" id="aiInput" placeholder="Ask a follow-up question..." rows={1}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAiChat(); } }} />
              <button className="ai-send" disabled={aiFetchingRef.current} onClick={sendAiChat}>&#10148;</button>
            </div>
          </div>

          {/* Indicator Panel */}
          <div className={`ind-panel${indPanelOpen ? ' open' : ''}`}
            onClick={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()}>
            <div className="ind-panel-head">
              <span>INDICATORS</span>
              <button className="ind-panel-close" onClick={() => store.setIndPanelOpen(false)}>&#10005;</button>
            </div>
            <div className="ind-panel-body">
              {/* EMAs */}
              <div className="ind-section">
                <div className="ind-section-title">Moving Averages</div>
                {[0, 1, 2].map(idx => {
                  const e = ind.ema[idx]; const p = 'ema' + idx;
                  return (
                    <div key={idx} className="ind-row">
                      <label className="ind-toggle">
                        <input type="checkbox" checked={e.enabled}
                          onChange={() => { const ne = [...ind.ema] as typeof ind.ema; ne[idx] = { ...e, enabled: !e.enabled }; store.setChartIndicators({ ...ind, ema: ne }); }} />
                        <span className="sw"></span>EMA {idx + 1}
                      </label>
                      <input type="number" className="ind-period" value={e.period} min={2} max={500}
                        onChange={ev => { const ne = [...ind.ema] as typeof ind.ema; ne[idx] = { ...e, period: Math.max(2, parseInt(ev.target.value) || 9) }; store.setChartIndicators({ ...ind, ema: ne }); }} />
                      {styBtns(p, e.style)}
                      <span className="ind-label-sm">W</span>
                      <input type="number" className="ind-width" value={e.width} min={0.5} max={6} step={0.5}
                        onChange={ev => { const ne = [...ind.ema] as typeof ind.ema; ne[idx] = { ...e, width: Math.max(0.5, parseFloat(ev.target.value) || 1) }; store.setChartIndicators({ ...ind, ema: ne }); }} />
                      <div className="ind-color" style={{ background: e.color }} />
                    </div>
                  );
                })}
              </div>

              {/* Donchian */}
              <div className="ind-section">
                <div className="ind-section-title">Channels</div>
                <div className="ind-row">
                  <label className="ind-toggle">
                    <input type="checkbox" checked={ind.donchian.enabled}
                      onChange={() => store.setChartIndicators({ ...ind, donchian: { ...ind.donchian, enabled: !ind.donchian.enabled } })} />
                    <span className="sw"></span>Donchian
                  </label>
                  <input type="number" className="ind-period" value={ind.donchian.period} min={2} max={500}
                    onChange={ev => store.setChartIndicators({ ...ind, donchian: { ...ind.donchian, period: Math.max(2, parseInt(ev.target.value) || 20) } })} />
                  <input type="number" className="ind-width" value={ind.donchian.width} min={0.5} max={6} step={0.5}
                    onChange={ev => store.setChartIndicators({ ...ind, donchian: { ...ind.donchian, width: Math.max(0.5, parseFloat(ev.target.value) || 1.5) } })} />
                  <div className="ind-color" style={{ background: ind.donchian.color }} />
                </div>
                <div className="ind-sub">
                  <label className="ind-toggle" style={{ minWidth: 'auto' }}>
                    <input type="checkbox" checked={ind.donchian.fill}
                      onChange={() => store.setChartIndicators({ ...ind, donchian: { ...ind.donchian, fill: !ind.donchian.fill } })} />
                    <span className="sw"></span>Fill
                  </label>
                  <label className="ind-toggle" style={{ minWidth: 'auto' }}>
                    <input type="checkbox" checked={ind.donchian.showMid}
                      onChange={() => store.setChartIndicators({ ...ind, donchian: { ...ind.donchian, showMid: !ind.donchian.showMid } })} />
                    <span className="sw"></span>Mid Line
                  </label>
                </div>

                {/* Donchian2 */}
                <div className="ind-row" style={{ marginTop: 6 }}>
                  <label className="ind-toggle">
                    <input type="checkbox" checked={ind.donchian2.enabled}
                      onChange={() => store.setChartIndicators({ ...ind, donchian2: { ...ind.donchian2, enabled: !ind.donchian2.enabled } })} />
                    <span className="sw"></span>Donchian 2
                  </label>
                  <input type="number" className="ind-period" value={ind.donchian2.period} min={2} max={500}
                    onChange={ev => store.setChartIndicators({ ...ind, donchian2: { ...ind.donchian2, period: Math.max(2, parseInt(ev.target.value) || 50) } })} />
                  <input type="number" className="ind-width" value={ind.donchian2.width} min={0.5} max={6} step={0.5}
                    onChange={ev => store.setChartIndicators({ ...ind, donchian2: { ...ind.donchian2, width: Math.max(0.5, parseFloat(ev.target.value) || 1) } })} />
                  <div className="ind-color" style={{ background: ind.donchian2.color }} />
                </div>

                {/* Bollinger */}
                <div className="ind-row" style={{ marginTop: 6 }}>
                  <label className="ind-toggle">
                    <input type="checkbox" checked={ind.bollinger.enabled}
                      onChange={() => store.setChartIndicators({ ...ind, bollinger: { ...ind.bollinger, enabled: !ind.bollinger.enabled } })} />
                    <span className="sw"></span>Bollinger
                  </label>
                  <input type="number" className="ind-period" value={ind.bollinger.period} min={2} max={500}
                    onChange={ev => store.setChartIndicators({ ...ind, bollinger: { ...ind.bollinger, period: Math.max(2, parseInt(ev.target.value) || 20) } })} />
                  <span className="ind-label-sm">STD</span>
                  <input type="number" className="ind-period" value={ind.bollinger.mult} min={0.1} max={5} step={0.1} style={{ width: 46 }}
                    onChange={ev => store.setChartIndicators({ ...ind, bollinger: { ...ind.bollinger, mult: Math.max(0.1, parseFloat(ev.target.value) || 2) } })} />
                  <div className="ind-color" style={{ background: ind.bollinger.color }} />
                </div>
              </div>

              {/* Oscillators */}
              <div className="ind-section">
                <div className="ind-section-title">Oscillators</div>
                {/* MACD */}
                <div className="ind-row">
                  <label className="ind-toggle">
                    <input type="checkbox" checked={ind.macd.enabled}
                      onChange={() => store.setChartIndicators({ ...ind, macd: { ...ind.macd, enabled: !ind.macd.enabled } })} />
                    <span className="sw"></span>MACD
                  </label>
                  <span className="ind-label-sm">F</span>
                  <input type="number" className="ind-period" value={ind.macd.fast} min={2} max={200}
                    onChange={ev => store.setChartIndicators({ ...ind, macd: { ...ind.macd, fast: Math.max(2, parseInt(ev.target.value) || 12) } })} />
                  <span className="ind-label-sm">S</span>
                  <input type="number" className="ind-period" value={ind.macd.slow} min={2} max={200}
                    onChange={ev => store.setChartIndicators({ ...ind, macd: { ...ind.macd, slow: Math.max(2, parseInt(ev.target.value) || 26) } })} />
                  <span className="ind-label-sm">Sig</span>
                  <input type="number" className="ind-period" value={ind.macd.signal} min={2} max={200}
                    onChange={ev => store.setChartIndicators({ ...ind, macd: { ...ind.macd, signal: Math.max(2, parseInt(ev.target.value) || 9) } })} />
                </div>
                {/* RSI */}
                <div className="ind-row" style={{ marginTop: 6 }}>
                  <label className="ind-toggle">
                    <input type="checkbox" checked={ind.rsi.enabled}
                      onChange={() => store.setChartIndicators({ ...ind, rsi: { ...ind.rsi, enabled: !ind.rsi.enabled } })} />
                    <span className="sw"></span>RSI
                  </label>
                  <input type="number" className="ind-period" value={ind.rsi.period} min={2} max={200}
                    onChange={ev => store.setChartIndicators({ ...ind, rsi: { ...ind.rsi, period: Math.max(2, parseInt(ev.target.value) || 14) } })} />
                  <span className="ind-label-sm">OB</span>
                  <input type="number" className="ind-period" value={ind.rsi.ob} min={50} max={100}
                    onChange={ev => store.setChartIndicators({ ...ind, rsi: { ...ind.rsi, ob: Math.max(50, Math.min(100, parseInt(ev.target.value) || 70)) } })} />
                  <span className="ind-label-sm">OS</span>
                  <input type="number" className="ind-period" value={ind.rsi.os} min={0} max={50}
                    onChange={ev => store.setChartIndicators({ ...ind, rsi: { ...ind.rsi, os: Math.max(0, Math.min(50, parseInt(ev.target.value) || 30)) } })} />
                </div>
              </div>

              {/* Volume */}
              <div className="ind-section">
                <div className="ind-section-title">Volume</div>
                <div className="ind-row">
                  <label className="ind-toggle">
                    <input type="checkbox" checked={ind.volMA.enabled}
                      onChange={() => store.setChartIndicators({ ...ind, volMA: { ...ind.volMA, enabled: !ind.volMA.enabled } })} />
                    <span className="sw"></span>Vol MA
                  </label>
                  <input type="number" className="ind-period" value={ind.volMA.period} min={2} max={500}
                    onChange={ev => store.setChartIndicators({ ...ind, volMA: { ...ind.volMA, period: Math.max(2, parseInt(ev.target.value) || 20) } })} />
                </div>
              </div>

              {/* Whale */}
              <div className="ind-section">
                <div className="ind-section-title">Whale Activity Detector</div>
                <div className="ind-row">
                  <label className="ind-toggle">
                    <input type="checkbox" checked={ind.whale.enabled}
                      onChange={() => store.setChartIndicators({ ...ind, whale: { ...ind.whale, enabled: !ind.whale.enabled } })} />
                    <span className="sw"></span>Whale Det.
                  </label>
                  <span className="ind-label-sm">Vol Mult</span>
                  <input type="number" className="ind-period" value={ind.whale.volMultiplier} min={1} max={10} step={0.5}
                    onChange={ev => store.setChartIndicators({ ...ind, whale: { ...ind.whale, volMultiplier: Math.max(1, parseFloat(ev.target.value) || 2.5) } })} />
                  <span className="ind-label-sm">Body Mult</span>
                  <input type="number" className="ind-period" value={ind.whale.bodyMultiplier} min={1} max={10} step={0.5}
                    onChange={ev => store.setChartIndicators({ ...ind, whale: { ...ind.whale, bodyMultiplier: Math.max(1, parseFloat(ev.target.value) || 1.5) } })} />
                </div>
                <div className="ind-row">
                  <label className="ind-toggle" style={{ minWidth: 'auto', fontSize: 10 }}>
                    <input type="checkbox" className="ind-check" checked={ind.whale.useATR}
                      onChange={() => store.setChartIndicators({ ...ind, whale: { ...ind.whale, useATR: !ind.whale.useATR } })} />ATR Filter
                  </label>
                  <label className="ind-toggle" style={{ minWidth: 'auto', fontSize: 10 }}>
                    <input type="checkbox" className="ind-check" checked={ind.whale.bgColor}
                      onChange={() => store.setChartIndicators({ ...ind, whale: { ...ind.whale, bgColor: !ind.whale.bgColor } })} />BG Highlight
                  </label>
                </div>
              </div>

              {/* Swing HL */}
              <div className="ind-section">
                <div className="ind-section-title">Swing High & Low</div>
                <div className="ind-row">
                  <label className="ind-toggle">
                    <input type="checkbox" checked={ind.swingHL.enabled}
                      onChange={() => store.setChartIndicators({ ...ind, swingHL: { ...ind.swingHL, enabled: !ind.swingHL.enabled } })} />
                    <span className="sw"></span>Swing HL
                  </label>
                  <span className="ind-label-sm">L</span>
                  <input type="number" className="ind-period" value={ind.swingHL.leftBars} min={1} max={50}
                    onChange={ev => store.setChartIndicators({ ...ind, swingHL: { ...ind.swingHL, leftBars: Math.max(1, parseInt(ev.target.value) || 2) } })} />
                  <span className="ind-label-sm">R</span>
                  <input type="number" className="ind-period" value={ind.swingHL.rightBars} min={1} max={50}
                    onChange={ev => store.setChartIndicators({ ...ind, swingHL: { ...ind.swingHL, rightBars: Math.max(1, parseInt(ev.target.value) || 2) } })} />
                </div>
              </div>

              {/* Panel Reorder */}
              <div className="panel-reorder-section">
                <div className="ind-section-title">Panel Order</div>
                {panelOrder.map(pk => {
                  const labels: Record<string, string> = { vol: 'Volume', macd: 'MACD', rsi: 'RSI' };
                  const sKey = pk === 'vol' ? 'volMA' : pk;
                  const isEnabled = (ind as Record<string, unknown>)[sKey] && ((ind as Record<string, unknown>)[sKey] as { enabled: boolean }).enabled;
                  return (
                    <div key={pk} className="panel-reorder-item">
                      <span className="drag-handle">&#9776;</span>
                      <span className="panel-name">{labels[pk] || pk}</span>
                      <label className="panel-toggle">
                        <input type="checkbox" checked={isEnabled}
                          onChange={() => {
                            const newInd = { ...ind };
                            (newInd as Record<string, unknown>)[sKey] = { ...(newInd as Record<string, unknown>)[sKey] as object, enabled: !isEnabled };
                            store.setChartIndicators(newInd as typeof ind);
                          }} />
                        <span className="sw2"></span>
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
            <button className="ind-reset" onClick={() => { store.resetIndDefaults(); }}>RESET DEFAULTS</button>
          </div>
        </div>
      </div>
    </div>
  );
}
