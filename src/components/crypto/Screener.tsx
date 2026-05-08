'use client';

import { useEffect, useRef, useCallback, useState, useMemo } from 'react';
import { useCryptoStore } from '@/store/cryptoStore';
import { CHART_PR, LINE_STYLES, COL_DEFS, PRESET_COLORS } from '@/lib/constants';
import { formatVol, formatPrice, fpa, getCandleCountdown, hexToRgba, formatChartVol, getTimeLabel, getFullTimeLabel, formatMarkdown } from '@/lib/formatters';
import type { Candle, IndicatorData, ColumnKey, ChartGesture, Timeframe, ChartInterval, CryptoPair } from '@/lib/types';
import { createEmptyIndicatorData } from '@/lib/indicators';
import {
  calcEMA, calcSMA, calcRSI, calcDonchian, calcBollinger, calcMACD,
  calcWhale, calcVolSwingHighs, calcSwingHL, calcHHLL,
} from '@/lib/indicators';

// === Colored number helper ===
function PctCell({ val, active }: { val: number | undefined; active: boolean }) {
  const v = val || 0;
  const color = v >= 0 ? 'color:var(--green)' : 'color:var(--red)';
  const sign = v >= 0 ? '+' : '';
  return <span style={{ color: active ? 'var(--accent)' : undefined }}>{sign}{v.toFixed(2)}%</span>;
}

// === Color brightness check for contrast ===
function isLightColor(hex: string): boolean {
  const c = hex.replace('#', '');
  const r = parseInt(c.substring(0, 2), 16);
  const g = parseInt(c.substring(2, 4), 16);
  const b = parseInt(c.substring(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 160;
}

// === Stats Card ===
function StatCard({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div style={{
      background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10,
      padding: '12px 16px', minWidth: 140, flex: 1,
    }}>
      <div style={{ fontSize: 10, color: 'var(--dim)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 900, color: color || 'var(--text)', fontFamily: "'JetBrains Mono',monospace" }}>{value}</div>
      {sub && <div style={{ fontSize: 10, color: 'var(--dim)', marginTop: 2 }}>{sub}</div>}
    </div>
  );
}

// === Loading Skeleton ===
function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, i) => (
        <tr key={i} style={{ height: 36 }}>
          <td style={{ padding: '6px 4px' }}><div className="skeleton-line" style={{ width: 24, height: 12 }} /></td>
          <td style={{ padding: '6px 4px' }}><div className="skeleton-line" style={{ width: 70, height: 12 }} /></td>
          <td style={{ padding: '6px 4px' }}><div className="skeleton-line" style={{ width: 55, height: 12 }} /></td>
          <td style={{ padding: '6px 4px' }}><div className="skeleton-line" style={{ width: 45, height: 12 }} /></td>
          <td style={{ padding: '6px 4px' }}><div className="skeleton-line" style={{ width: 45, height: 12 }} /></td>
          <td style={{ padding: '6px 4px' }}><div className="skeleton-line" style={{ width: 45, height: 12 }} /></td>
          <td style={{ padding: '6px 4px' }}><div className="skeleton-line" style={{ width: 50, height: 12 }} /></td>
          <td style={{ padding: '6px 4px' }}><div className="skeleton-line" style={{ width: 28, height: 12 }} /></td>
        </tr>
      ))}
    </>
  );
}

// === Color Picker Component ===
function ColorPicker({
  colors,
  target,
  pos,
  onPick,
  onClose,
}: {
  colors: string[];
  target: string;
  pos: { x: number; y: number };
  onPick: (target: string, color: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);

  return (
    <div ref={ref} className="cp-popup show" style={{ left: Math.min(pos.x, window.innerWidth - 130), top: Math.min(pos.y, window.innerHeight - 200) }}>
      {colors.map(c => (
        <div key={c} className="cpick" style={{ background: c }} onClick={() => onPick(target, c)} />
      ))}
    </div>
  );
}

// === Indicator calc ===
function recalcInd(candles: Candle[], ind: IndicatorSettings): IndicatorData {
  if (candles.length < 2) return createEmptyIndicatorData();
  const cl = candles.map(c => c.c), hi = candles.map(c => c.h), lo = candles.map(c => c.l);
  const vl = candles.map(c => c.v), op = candles.map(c => c.o);
  const d: IndicatorData = createEmptyIndicatorData();
  for (let i = 0; i < 3; i++) d.ema[i] = ind.ema[i].enabled ? calcEMA(cl, ind.ema[i].period) : [];
  d.volMA = ind.volMA.enabled ? calcSMA(vl, ind.volMA.period) : [];
  d.rsi = ind.rsi.enabled ? calcRSI(cl, ind.rsi.period) : [];
  if (ind.donchian.enabled) { const dc = calcDonchian(hi, lo, ind.donchian.period); d.donchU = dc.u; d.donchL = dc.l; d.donchM = dc.m; }
  if (ind.donchian2.enabled) { const dc = calcDonchian(hi, lo, ind.donchian2.period); d.donchU2 = dc.u; d.donchL2 = dc.l; d.donchM2 = dc.m; }
  if (ind.bollinger.enabled) { const bb = calcBollinger(cl, ind.bollinger.period, ind.bollinger.mult); d.bbU = bb.u; d.bbL = bb.l; d.bbM = bb.m; }
  if (ind.macd.enabled) { const mc = calcMACD(cl, ind.macd.fast, ind.macd.slow, ind.macd.signal); d.macdLine = mc.line; d.macdSignal = mc.signal; d.macdHist = mc.hist; }
  if (ind.whale.enabled) { const wh = calcWhale(cl, op, hi, lo, vl, ind.whale); d.whaleBuy = wh.buy; d.whaleSell = wh.sell; }
  if (ind.volSwingHighs.enabled) d.volSwingHighs = calcVolSwingHighs(candles, ind.volSwingHighs.leftBars, ind.volSwingHighs.rightBars);
  if (ind.swingHL.enabled) d.swingHL = calcSwingHL(candles, ind.swingHL.leftBars, ind.swingHL.rightBars);
  if (ind.hhll.enabled) { d.hhll = calcHHLL(candles, ind.hhll); }
  return d;
}

function clampOffset(off: number, zoom: number, total: number) {
  return Math.round(Math.max(1 - zoom, Math.min(Math.max(0, total - zoom), off)));
}

// ========================================
// MAIN COMPONENT
// ========================================
export default function Screener() {
  const store = useCryptoStore();
  const {
    pairs, watchlist, rankBy, searchQuery, custom, chartOpen, chartSym,
    chartInterval, chartCandles, chartZoom, chartOffset, chartIndicators,
    chartIndData, panelOrder, indPanelOpen, aiPanelOpen, customPanelOpen,
    activeView, tableFontSize, aiChatHistory, scanStatus,
  } = store;

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [totalVolume, setTotalVolume] = useState(0);
  const [gainersCount, setGainersCount] = useState(0);
  const [topGainer, setTopGainer] = useState<string>('-');

  const mainWsRef = useRef<WebSocket | null>(null);
  const chartWsRef = useRef<WebSocket | null>(null);
  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartBodyRef = useRef<HTMLDivElement | null>(null);
  const chartDirtyRef = useRef(true);
  const chartRAFRef = useRef(0);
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
  const [tick, setTick] = useState(0);
  const aiFetchingRef = useRef(false);
  const [dragColIdx, setDragColIdx] = useState<number | null>(null);
  const [gitStatus, setGitStatus] = useState<{ branch: string; changes: number } | null>(null);
  const [gitPushing, setGitPushing] = useState(false);
  const [gitMsg, setGitMsg] = useState<string | null>(null);

  // Color picker state
  const [cpTarget, setCpTarget] = useState<string | null>(null);
  const [cpPos, setCpPos] = useState({ x: 0, y: 0 });

  const openColorPicker = useCallback((target: string, e: React.MouseEvent) => {
    setCpTarget(target);
    setCpPos({ x: e.clientX + 10, y: e.clientY - 10 });
  }, []);

  const pickColor = useCallback((target: string, color: string) => {
    const key = target as keyof typeof chartIndicators.hhll;
    store.setChartIndicators({
      ...chartIndicators,
      hhll: { ...chartIndicators.hhll, [key]: color },
    });
    setCpTarget(null);
  }, [chartIndicators, store]);

  const scheduleRender = useCallback(() => setTick(n => n + 1), []);

  // === Initial data load via our proxy ===
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/binance?endpoint=ticker/24hr');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!Array.isArray(data)) throw new Error('Invalid data format');

        const newPairs: Record<string, CryptoPair> = {};
        let tv = 0, gc = 0, tg = '', tgPct = -999;

        for (const t of data) {
          if (!t.symbol.endsWith('USDT')) continue;
          const s = t.symbol;
          const price = parseFloat(t.lastPrice);
          const vol = parseFloat(t.quoteVolume);
          const pct = parseFloat(t.priceChangePercent);
          tv += vol;
          if (pct > 0) gc++;
          if (pct > tgPct) { tgPct = pct; tg = s.replace('USDT', ''); }

          newPairs[s] = {
            symbol: s.replace('USDT', ''), price, vol24h: vol, '24h': pct,
            o5m: null, o15m: null, o1h: null, o1w: null, o1mo: null,
            v5m: 0, v15m: 0, v1h: 0, '5m': 0, '15m': 0, '1h': 0, '1w': 0, '1mo': 0,
            avgDVol: 0,
            sqz: { '5m': false, '15m': false, '1h': false, '1d': false, d50: false },
            _scanned: false,
          };
        }

        if (!cancelled) {
          store.setPairs(newPairs);
          setTotalVolume(tv);
          setGainersCount(gc);
          setTopGainer(tg);
          store.setScanStatus('LIVE');
          setIsLoading(false);
        }
      } catch (e) {
        if (!cancelled) {
          setError((e as Error).message);
          setIsLoading(false);
          // Retry after 5s
          setTimeout(load, 5000);
        }
      }
    };
    load();
    return () => { cancelled = true; };
  }, []);

  // === Timeframe Scanning ===
  const scanningRef = useRef(false);

  const runScan = useCallback(async () => {
    if (scanningRef.current) return;
    scanningRef.current = true;

    const currentPairs = useCryptoStore.getState().pairs;
    if (Object.keys(currentPairs).length === 0) { scanningRef.current = false; return; }

    const timeframes = ['5m', '15m', '1h', '1w', '1mo'];
    const topPairs = Object.values(currentPairs)
      .sort((a, b) => b.vol24h - a.vol24h)
      .slice(0, 80)
      .map(p => p.symbol);

    if (topPairs.length === 0) { scanningRef.current = false; return; }
    store.setScanStatus(`Scanning ${topPairs.length} pairs...`);

    try {
      const res = await fetch('/api/binance/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbols: topPairs, timeframes }),
      });

      if (!res.ok) { store.setScanStatus('Scan error'); scanningRef.current = false; return; }
      const { results } = await res.json();
      if (!results) { scanningRef.current = false; return; }

      const updatedPairs = { ...useCryptoStore.getState().pairs };
      for (const r of results) {
        const key = r.symbol + 'USDT';
        if (!updatedPairs[key]) continue;
        const pair = { ...updatedPairs[key] };
        if (r.timeframe === '5m') { pair['5m'] = r.pct; pair.v5m = r.volume; pair.o5m = r.openPrice; }
        else if (r.timeframe === '15m') { pair['15m'] = r.pct; pair.v15m = r.volume; pair.o15m = r.openPrice; }
        else if (r.timeframe === '1h') { pair['1h'] = r.pct; pair.v1h = r.volume; pair.o1h = r.openPrice; }
        else if (r.timeframe === '1w') { pair['1w'] = r.pct; }
        else if (r.timeframe === '1mo') { pair['1mo'] = r.pct; }
        if (r.avgDVol) pair.avgDVol = r.avgDVol;
        pair._scanned = true;
        updatedPairs[key] = pair;
      }

      useCryptoStore.setState({ pairs: updatedPairs });
      store.setScanStatus('LIVE');
      scheduleRender();

      const rb = useCryptoStore.getState().rankBy;
      const best = Object.values(updatedPairs).reduce((top, p) => {
        const v = (p as Record<string, unknown>)[rb] as number || -999;
        return v > top.v ? { sym: p.symbol, v } : top;
      }, { sym: '', v: -999 });
      if (best.sym) setTopGainer(best.sym);
    } catch (e) {
      console.error('Scan error:', e);
      store.setScanStatus('Scan error - retrying...');
    }
    scanningRef.current = false;
  }, [scheduleRender]);

  // Set up periodic scanning - runs once on mount
  useEffect(() => {
    const initialDelay = setTimeout(runScan, 2000);
    const interval = setInterval(runScan, 60000);
    return () => { clearTimeout(initialDelay); clearInterval(interval); };
  }, [runScan]);

  // === WebSocket for live updates ===
  useEffect(() => {
    let ws: WebSocket;
    let wsConnected = false;
    const connect = () => {
      try {
        ws = new WebSocket('wss://fstream.binance.com/ws/!miniTicker@arr');
      } catch { return; }

      ws.onopen = () => { wsConnected = true; store.setWsAlive(true); };
      ws.onmessage = (ev) => {
        try {
          const tickers = Array.isArray(JSON.parse(ev.data)) ? JSON.parse(ev.data) : [JSON.parse(ev.data)];
          const currentPairs = { ...useCryptoStore.getState().pairs };
          let changed = false;
          for (const t of tickers) {
            if (!t.s || !t.s.endsWith('USDT') || !currentPairs[t.s]) continue;
            const price = parseFloat(t.c);
            const qVol = parseFloat(t.q) || 0;
            const open24 = parseFloat(t.o) || 0;
            currentPairs[t.s] = { ...currentPairs[t.s], price, vol24h: qVol, '24h': open24 > 0 ? ((price - open24) / open24 * 100) : currentPairs[t.s]['24h'] };
            changed = true;
          }
          if (changed) { store.setPairs(currentPairs); scheduleRender(); }
        } catch {}
      };
      ws.onclose = () => {
        wsConnected = false;
        store.setWsAlive(false);
        setTimeout(connect, 3000);
      };
      ws.onerror = () => { try { ws.close(); } catch {} };
    };
    connect();

    // REST polling fallback every 5s if WebSocket hasn't connected in 4s
    const wsCheckInterval = setInterval(() => {
      if (!wsConnected) {
        // Fallback: refresh 24hr data via REST
        fetch('/api/binance?endpoint=ticker/24hr')
          .then(res => res.ok ? res.json() : [])
          .then((data: unknown[]) => {
            if (!Array.isArray(data)) return;
            const currentPairs = { ...useCryptoStore.getState().pairs };
            let tv = 0, gc = 0, tg = '', tgPct = -999;
            let changed = false;
            for (const t of data) {
              const tk = t as Record<string, string>;
              if (!tk.symbol?.endsWith('USDT') || !currentPairs[tk.symbol]) continue;
              const price = parseFloat(tk.lastPrice);
              const vol = parseFloat(tk.quoteVolume);
              const pct = parseFloat(tk.priceChangePercent);
              tv += vol;
              if (pct > 0) gc++;
              if (pct > tgPct) { tgPct = pct; tg = tk.symbol.replace('USDT', ''); }
              currentPairs[tk.symbol] = { ...currentPairs[tk.symbol], price, vol24h: vol, '24h': pct };
              changed = true;
            }
            if (changed) {
              useCryptoStore.setState({ pairs: currentPairs });
              setTotalVolume(tv);
              setGainersCount(gc);
              setTopGainer(tg);
              scheduleRender();
            }
          })
          .catch(() => {});
      }
    }, 5000);

    return () => {
      try { ws?.close(); } catch {}
      clearInterval(wsCheckInterval);
    };
  }, []);

  // === Chart klines load ===
  useEffect(() => {
    if (!chartOpen || !chartSym) return;
    let cancelled = false;
    const loadKlines = async () => {
      try {
        const res = await fetch(`/api/binance?endpoint=klines&symbol=${chartSym}USDT&interval=${chartInterval}&limit=300`);
        if (!res.ok) return;
        const d = await res.json();
        if (!Array.isArray(d) || cancelled) return;
        const candles: Candle[] = d.map((k: (string | number)[]) => ({
          t: parseInt(k[0] as string), o: parseFloat(k[1] as string), h: parseFloat(k[2] as string),
          l: parseFloat(k[3] as string), c: parseFloat(k[4] as string), v: parseFloat(k[5] as string),
        }));
        store.setCandles(candles);
        const ind = useCryptoStore.getState().chartIndicators;
        useCryptoStore.setState({ chartIndData: recalcInd(candles, ind) });
        chartDirtyRef.current = true;
      } catch {}
    };
    loadKlines();
    return () => { cancelled = true; };
  }, [chartOpen, chartSym, chartInterval]);

  // === Chart WebSocket ===
  useEffect(() => {
    if (!chartOpen || !chartSym) return;
    const connect = () => {
      if (chartWsRef.current) try { chartWsRef.current.close(); } catch {}
      try { chartWsRef.current = new WebSocket(`wss://fstream.binance.com/ws/${chartSym.toLowerCase()}usdt@kline_${chartInterval}`); } catch { return; }
      chartWsRef.current.onmessage = (ev) => {
        try {
          const k = JSON.parse(ev.data).k; if (!k) return;
          const cd: Candle = { t: parseInt(k.t), o: parseFloat(k.o), h: parseFloat(k.h), l: parseFloat(k.l), c: parseFloat(k.c), v: parseFloat(k.v) };
          const candles = [...useCryptoStore.getState().chartCandles];
          const last = candles.length ? candles[candles.length - 1] : null;
          if (last && last.t === cd.t) { last.h = cd.h; last.l = cd.l; last.c = cd.c; last.v = cd.v; }
          else { candles.push(cd); if (candles.length > 500) candles.shift(); }
          store.setCandles(candles);
          const ind = useCryptoStore.getState().chartIndicators;
          useCryptoStore.setState({ chartIndData: recalcInd(candles, ind) });
          chartDirtyRef.current = true;
        } catch {}
      };
    };
    connect();
    return () => { try { chartWsRef.current?.close(); } catch {} };
  }, [chartOpen, chartSym, chartInterval]);

  // === Update indicator data ===
  useEffect(() => {
    if (chartCandles.length >= 2) {
      useCryptoStore.setState({ chartIndData: recalcInd(chartCandles, chartIndicators) });
      chartDirtyRef.current = true;
    }
  }, [chartCandles, chartIndicators]);

  // === Chart render loop ===
  useEffect(() => {
    if (!chartOpen) return;
    const draw = () => {
      if (!useCryptoStore.getState().chartOpen) return;
      if (chartDirtyRef.current) { chartDirtyRef.current = false; drawChart(); }
      chartRAFRef.current = requestAnimationFrame(draw);
    };
    chartRAFRef.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(chartRAFRef.current);
  }, [chartOpen, chartCandles, chartIndicators, chartIndData, chartZoom, chartOffset, chartInterval, panelOrder]);

  // === Keyboard ===
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (indPanelOpen) store.setIndPanelOpen(false);
        else if (aiPanelOpen) store.setAiPanelOpen(false);
        else if (chartOpen) store.closeChart();
      }
    };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [indPanelOpen, aiPanelOpen, chartOpen]);

  // === Chart drawing ===
  const drawChart = useCallback(() => {
    const canvas = chartCanvasRef.current; const container = chartBodyRef.current;
    if (!canvas || !container) return;
    const candles = useCryptoStore.getState().chartCandles;
    const ind = useCryptoStore.getState().chartIndicators;
    const indData = useCryptoStore.getState().chartIndData;
    const zoom = useCryptoStore.getState().chartZoom;
    const offset = useCryptoStore.getState().chartOffset;
    const iv = useCryptoStore.getState().chartInterval;
    const gesture = gestureRef.current;
    const mx = chartMXRef.current; const my = chartMYRef.current;
    const pOrder = useCryptoStore.getState().panelOrder;

    const dpr = window.devicePixelRatio || 1;
    const w = container.clientWidth; const h = container.clientHeight;
    if (w < 10 || h < 10) return;
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    ctx.scale(dpr, dpr);

    const BG = '#0b0e11', TEXT = '#848e9c', GREEN = '#0ecb81', RED = '#f6465d';
    ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
    if (!candles.length) { ctx.fillStyle = TEXT; ctx.font = '14px Inter'; ctx.textAlign = 'center'; ctx.fillText('Loading chart...', w / 2, h / 2); return; }

    const PR = CHART_PR, PB = 22, PT = 6, GAP = 3;
    const chartW = w - PR; const totalH = h - PT - PB;
    const activePanels: string[] = [];
    for (const pk of pOrder) { const sk = pk === 'vol' ? 'volMA' : pk; const s = (ind as Record<string, unknown>)[sk] as { enabled: boolean } | undefined; if (s?.enabled) activePanels.push(pk); }
    let subH = activePanels.length > 0 ? totalH * 0.18 : 0;
    let priceH = totalH - (activePanels.length * subH) - (activePanels.length * GAP);
    if (priceH < 80) { priceH = 80; if (activePanels.length > 0) { subH = (totalH - priceH - activePanels.length * GAP) / activePanels.length; } }

    const pp: Record<string, { top: number; h: number }> = {};
    let ct = PT + priceH + GAP;
    for (const pk of activePanels) { pp[pk] = { top: ct, h: subH }; ct += subH + GAP; }
    const bot = ct - GAP / 2;

    const endIdx = candles.length - 1 - offset;
    const startIdx = Math.max(0, endIdx - zoom + 1);
    const realEnd = Math.min(endIdx, candles.length - 1);
    const sl = candles.slice(startIdx, realEnd + 1);
    const cW = chartW / zoom;
    const bW = Math.max(1, cW * 0.65); const wkW = Math.max(1, cW < 5 ? 1 : 1.5);

    let mnP = Infinity, mxP = -Infinity, mxV = 0;
    for (const c of sl) { if (c.l < mnP) mnP = c.l; if (c.h > mxP) mxP = c.h; if (c.v > mxV) mxV = c.v; }
    const incl = (arr: (number | null)[]) => { for (let c = 0; c < sl.length; c++) { const v = arr[startIdx + c]; if (v != null) { if (v < mnP) mnP = v; if (v > mxP) mxP = v; } } };
    for (let i = 0; i < 3; i++) if (ind.ema[i].enabled) incl(indData.ema[i]);
    if (ind.donchian.enabled) { incl(indData.donchU); incl(indData.donchL); }
    if (ind.donchian2.enabled) { incl(indData.donchU2); incl(indData.donchL2); }
    if (ind.bollinger.enabled) { incl(indData.bbU); incl(indData.bbL); }
    let pR = mxP - mnP; if (pR === 0) pR = mxP * 0.01 || 1; mnP -= pR * 0.05; mxP += pR * 0.05; pR = mxP - mnP;
    if (!gesture.priceAuto) { const ac = (mnP + mxP) / 2 + gesture.priceOffset; const r = pR * gesture.priceZoom; mnP = ac - r / 2; mxP = ac + r / 2; pR = mxP - mnP; }
    const pY = (p: number) => PT + priceH - ((p - mnP) / pR) * priceH;

    // Grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.03)'; ctx.lineWidth = 1; ctx.setLineDash([]);
    for (let g = 0; g <= 6; g++) { const gy = pY(mnP + (pR / 6) * g); ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(chartW, gy); ctx.stroke(); }

    // Price scale
    ctx.fillStyle = TEXT; ctx.font = '10px JetBrains Mono'; ctx.textAlign = 'left';
    for (let g = 0; g <= 6; g++) { ctx.fillText(fpa(mnP + (pR / 6) * g), chartW + 4, pY(mnP + (pR / 6) * g) + 3); }

    // Time labels
    const le = Math.max(1, Math.floor(zoom / 8)); ctx.textAlign = 'center';
    for (let t = 0; t < zoom; t += le) { const di = startIdx + t; if (di >= 0 && di < candles.length) ctx.fillText(getTimeLabel(candles[di].t, iv), t * cW + cW / 2, h - 6); }

    // Drawing helpers
    const drawFill = (up: (number | null)[], lo: (number | null)[], col: string) => {
      ctx.fillStyle = hexToRgba(col, 0.06); ctx.beginPath(); let st = false;
      for (let c = 0; c < sl.length; c++) { const v = up[startIdx + c]; if (v == null) continue; if (!st) { ctx.moveTo(c * cW + cW / 2, pY(v)); st = true; } else ctx.lineTo(c * cW + cW / 2, pY(v)); }
      for (let c = sl.length - 1; c >= 0; c--) { const v = lo[startIdx + c]; if (v == null) continue; ctx.lineTo(c * cW + cW / 2, pY(v)); }
      ctx.closePath(); ctx.fill();
    };
    const drawChLine = (arr: (number | null)[], col: string, si: number, lw: number) => {
      ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.setLineDash(LINE_STYLES[si] || []);
      ctx.beginPath(); let st = false;
      for (let c = 0; c < sl.length; c++) { const v = arr[startIdx + c]; if (v == null) continue; const x = c * cW + cW / 2; if (!st) { ctx.moveTo(x, pY(v)); st = true; } else ctx.lineTo(x, pY(v)); }
      ctx.stroke(); ctx.setLineDash([]);
    };
    const drawMidLine = (arr: (number | null)[], col: string, si: number, lw: number) => {
      ctx.strokeStyle = col; ctx.lineWidth = lw * 0.5; ctx.setLineDash(LINE_STYLES[si] || [2, 2]);
      ctx.beginPath(); let st = false;
      for (let c = 0; c < sl.length; c++) { const v = arr[startIdx + c]; if (v == null) continue; if (!st) { ctx.moveTo(c * cW + cW / 2, pY(v)); st = true; } else ctx.lineTo(c * cW + cW / 2, pY(v)); }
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

    // Donchian
    if (ind.donchian.enabled) {
      if (ind.donchian.fill) drawFill(indData.donchU, indData.donchL, ind.donchian.color);
      drawChLine(indData.donchU, ind.donchian.color, ind.donchian.style, ind.donchian.width || 1.5);
      drawChLine(indData.donchL, ind.donchian.color, ind.donchian.style, ind.donchian.width || 1.5);
      if (ind.donchian.showMid) drawMidLine(indData.donchM, ind.donchian.color, ind.donchian.style, ind.donchian.width || 1.5);
    }
    if (ind.donchian2.enabled) {
      if (ind.donchian2.fill) drawFill(indData.donchU2, indData.donchL2, ind.donchian2.color);
      drawChLine(indData.donchU2, ind.donchian2.color, ind.donchian2.style, ind.donchian2.width || 1);
      drawChLine(indData.donchL2, ind.donchian2.color, ind.donchian2.style, ind.donchian2.width || 1);
      if (ind.donchian2.showMid) drawMidLine(indData.donchM2, ind.donchian2.color, ind.donchian2.style, ind.donchian2.width || 1);
    }
    if (ind.bollinger.enabled) {
      if (ind.bollinger.fill) drawFill(indData.bbU, indData.bbL, ind.bollinger.color);
      drawChLine(indData.bbU, ind.bollinger.color, ind.bollinger.style, ind.bollinger.width || 1);
      drawChLine(indData.bbL, ind.bollinger.color, ind.bollinger.style, ind.bollinger.width || 1);
      drawMidLine(indData.bbM, ind.bollinger.color, ind.bollinger.style, ind.bollinger.width || 1);
    }

    // Volume panel
    if (pp['vol']) {
      const vT = pp['vol'].top; const vH = pp['vol'].h;
      const volBW = Math.max(bW * 1.3, cW * 0.88);
      for (let c = 0; c < sl.length; c++) {
        const cd = sl[c]; const vBH = mxV > 0 ? (cd.v / mxV) * vH : 0;
        ctx.fillStyle = cd.c >= cd.o ? 'rgba(14,203,129,0.4)' : 'rgba(246,70,93,0.4)';
        ctx.fillRect(c * cW + cW / 2 - volBW / 2, vT + vH - vBH, volBW, vBH);
      }
      if (ind.volMA.enabled && indData.volMA.length) {
        ctx.strokeStyle = ind.volMA.color; ctx.lineWidth = ind.volMA.width || 1; ctx.setLineDash(LINE_STYLES[ind.volMA.style] || []);
        ctx.beginPath(); let vs = false;
        for (let c = 0; c < sl.length; c++) { const vm = indData.volMA[startIdx + c]; if (vm == null) continue; const vx = c * cW + cW / 2; const vy = Math.max(vT, Math.min(vT + vH, vT + vH - (vm / (mxV || 1)) * vH)); if (!vs) { ctx.moveTo(vx, vy); vs = true; } else ctx.lineTo(vx, vy); }
        ctx.stroke(); ctx.setLineDash([]);
      }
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
      const cd = sl[c]; const cx = c * cW + cW / 2; const col = cd.c >= cd.o ? GREEN : RED;
      ctx.strokeStyle = col; ctx.lineWidth = wkW; ctx.beginPath(); ctx.moveTo(cx, pY(cd.h)); ctx.lineTo(cx, pY(cd.l)); ctx.stroke();
      ctx.fillStyle = col; ctx.fillRect(cx - bW / 2, pY(Math.max(cd.o, cd.c)), bW, Math.max(1, pY(Math.min(cd.o, cd.c)) - pY(Math.max(cd.o, cd.c))));
    }

    // Whale markers
    if (ind.whale.enabled) {
      for (let c = 0; c < sl.length; c++) {
        const gi = startIdx + c; const cd = sl[c];
        if (indData.whaleBuy[gi]) {
          const bx = c * cW + cW / 2, by = pY(cd.l) + 15;
          ctx.fillStyle = ind.whale.buyColor || GREEN; ctx.beginPath(); ctx.moveTo(bx, by - 8); ctx.lineTo(bx - 5, by); ctx.lineTo(bx + 5, by); ctx.closePath(); ctx.fill();
        }
        if (indData.whaleSell[gi]) {
          const bx = c * cW + cW / 2, by = pY(cd.h) - 15;
          ctx.fillStyle = ind.whale.sellColor || RED; ctx.beginPath(); ctx.moveTo(bx, by + 8); ctx.lineTo(bx - 5, by); ctx.lineTo(bx + 5, by); ctx.closePath(); ctx.fill();
        }
      }
    }

    // Swing HL
    if (ind.swingHL.enabled && indData.swingHL) {
      const sh = indData.swingHL; const s = ind.swingHL;
      if (sh.high) { const xS = (sh.high.index - startIdx) * cW + cW / 2; const yL = pY(sh.high.price); if (yL > PT && yL < PT + priceH) { ctx.strokeStyle = s.highColor; ctx.lineWidth = s.lineWidth || 3; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(xS, yL); ctx.lineTo(chartW, yL); ctx.stroke(); } }
      if (sh.low) { const xS = (sh.low.index - startIdx) * cW + cW / 2; const yL = pY(sh.low.price); if (yL > PT && yL < PT + priceH) { ctx.strokeStyle = s.lowColor; ctx.lineWidth = s.lineWidth || 3; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(xS, yL); ctx.lineTo(chartW, yL); ctx.stroke(); } }
    }

    // HHLL Market Structure
    if (ind.hhll.enabled && indData.hhll) {
      const hhllData = indData.hhll;
      const hhllSettings = ind.hhll;
      const lineDash = hhllSettings.lineStyle === 1 ? [6, 3] : hhllSettings.lineStyle === 2 ? [2, 2] : [];

      // Collect ALL pivot levels from the visible range
      if (hhllSettings.showSupRes) {
        const highLevels: { price: number; startC: number; color: string }[] = [];
        const lowLevels: { price: number; startC: number; color: string }[] = [];

        for (let c = 0; c < sl.length; c++) {
          const gi = startIdx + c;
          if (hhllData.hh[gi] >= 0) highLevels.push({ price: sl[c].h, startC: c, color: hhllSettings.hhColor || '#0ecb81' });
          if (hhllData.lh[gi] >= 0) highLevels.push({ price: sl[c].h, startC: c, color: hhllSettings.lhColor || '#f6465d' });
          if (hhllData.hl[gi] >= 0) lowLevels.push({ price: sl[c].l, startC: c, color: hhllSettings.hlColor || '#3d7eff' });
          if (hhllData.ll[gi] >= 0) lowLevels.push({ price: sl[c].l, startC: c, color: hhllSettings.llColor || '#e040fb' });
        }

        const ext = hhllSettings.lineExtension;

        // Draw high lines
        ctx.lineWidth = hhllSettings.lineWidth;
        ctx.setLineDash(lineDash);
        for (let i = 0; i < highLevels.length; i++) {
          const lv = highLevels[i];
          const ly = pY(lv.price);
          if (ly <= PT || ly >= PT + priceH) continue;
          const isLast = i === highLevels.length - 1;
          const endX = isLast ? chartW : Math.min(lv.startC * cW + cW / 2 + ext * cW, chartW);
          ctx.strokeStyle = lv.color;
          ctx.beginPath();
          ctx.moveTo(lv.startC * cW + cW / 2, ly);
          ctx.lineTo(endX, ly);
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // Draw low lines
        ctx.lineWidth = hhllSettings.lineWidth;
        ctx.setLineDash(lineDash);
        for (let i = 0; i < lowLevels.length; i++) {
          const lv = lowLevels[i];
          const ly = pY(lv.price);
          if (ly <= PT || ly >= PT + priceH) continue;
          const isLast = i === lowLevels.length - 1;
          const endX = isLast ? chartW : Math.min(lv.startC * cW + cW / 2 + ext * cW, chartW);
          ctx.strokeStyle = lv.color;
          ctx.beginPath();
          ctx.moveTo(lv.startC * cW + cW / 2, ly);
          ctx.lineTo(endX, ly);
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // Price labels on the right scale for last high and last low levels
        const lastHigh = highLevels.length ? highLevels[highLevels.length - 1] : null;
        const lastLow = lowLevels.length ? lowLevels[lowLevels.length - 1] : null;
        if (lastHigh) {
          const ly = pY(lastHigh.price);
          if (ly > PT && ly < PT + priceH) {
            ctx.fillStyle = lastHigh.color;
            ctx.fillRect(chartW, ly - 9, PR, 18);
            ctx.fillStyle = '#fff';
            ctx.font = 'bold 9px JetBrains Mono';
            ctx.textAlign = 'center';
            ctx.fillText(fpa(lastHigh.price), chartW + PR / 2, ly + 3);
          }
        }
        if (lastLow) {
          const ly = pY(lastLow.price);
          if (ly > PT && ly < PT + priceH) {
            ctx.fillStyle = lastLow.color;
            ctx.fillRect(chartW, ly - 9, PR, 18);
            ctx.fillStyle = '#fff';
            ctx.font = 'bold 9px JetBrains Mono';
            ctx.textAlign = 'center';
            ctx.fillText(fpa(lastLow.price), chartW + PR / 2, ly + 3);
          }
        }
      }

      // Draw HH/HL/LH/LL labels - TradingView shape.labelup/labeldown style
      if (hhllSettings.showLabels) {
        const labelFont = 'bold 9px JetBrains Mono';
        const padX = 5, padY = 3;
        const arrowH = 5; // arrow pointer height

        for (let c = 0; c < sl.length; c++) {
          const gi = startIdx + c;
          const cx = c * cW + cW / 2;

          // Draw a label with an arrow pointing down (above bar) or up (below bar)
          const drawArrowLabel = (text: string, baseY: number, pointDown: boolean, bgColor: string, textColor: string) => {
            ctx.font = labelFont;
            const tw = ctx.measureText(text).width;
            const boxW = tw + padX * 2;
            const boxH = 14;
            const totalH = boxH + arrowH;

            if (pointDown) {
              // Label above, arrow pointing down
              const top = baseY - totalH;
              // Box
              ctx.fillStyle = bgColor;
              ctx.beginPath();
              ctx.roundRect(cx - boxW / 2, top, boxW, boxH, 2);
              ctx.fill();
              // Arrow pointing down
              ctx.beginPath();
              ctx.moveTo(cx - 4, top + boxH);
              ctx.lineTo(cx + 4, top + boxH);
              ctx.lineTo(cx, top + boxH + arrowH);
              ctx.closePath();
              ctx.fill();
              // Text
              ctx.fillStyle = textColor;
              ctx.textAlign = 'center';
              ctx.fillText(text, cx, top + boxH - 3);
            } else {
              // Label below, arrow pointing up
              const top = baseY;
              // Arrow pointing up
              ctx.fillStyle = bgColor;
              ctx.beginPath();
              ctx.moveTo(cx - 4, top + arrowH);
              ctx.lineTo(cx + 4, top + arrowH);
              ctx.lineTo(cx, top);
              ctx.closePath();
              ctx.fill();
              // Box
              ctx.beginPath();
              ctx.roundRect(cx - boxW / 2, top + arrowH, boxW, boxH, 2);
              ctx.fill();
              // Text
              ctx.fillStyle = textColor;
              ctx.textAlign = 'center';
              ctx.fillText(text, cx, top + arrowH + boxH - 3);
            }
          };

          if (hhllData.hh[gi] >= 0) {
            const col = hhllSettings.hhColor || '#0ecb81';
            drawArrowLabel('HH', pY(sl[c].h) - 2, true, col, isLightColor(col) ? '#000' : '#fff');
          }
          if (hhllData.hl[gi] >= 0) {
            const col = hhllSettings.hlColor || '#3d7eff';
            drawArrowLabel('HL', pY(sl[c].l) + 2, false, col, isLightColor(col) ? '#000' : '#fff');
          }
          if (hhllData.ll[gi] >= 0) {
            const col = hhllSettings.llColor || '#e040fb';
            drawArrowLabel('LL', pY(sl[c].l) + 2, false, col, isLightColor(col) ? '#000' : '#fff');
          }
          if (hhllData.lh[gi] >= 0) {
            const col = hhllSettings.lhColor || '#f6465d';
            drawArrowLabel('LH', pY(sl[c].h) - 2, true, col, isLightColor(col) ? '#000' : '#fff');
          }
        }
      }
    }

    // Last price line
    const lastGI = candles.length - 1;
    if (lastGI >= startIdx && lastGI <= startIdx + sl.length - 1) {
      const lc = sl[lastGI - startIdx]; const lY = pY(lc.c); const lCol = lc.c >= lc.o ? GREEN : RED;
      ctx.strokeStyle = lCol; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(0, lY); ctx.lineTo(chartW, lY); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = lCol; ctx.fillRect(chartW, lY - 9, PR, 18);
      ctx.fillStyle = lc.c >= lc.o ? '#000' : '#fff'; ctx.font = 'bold 10px JetBrains Mono'; ctx.textAlign = 'center'; ctx.fillText(fpa(lc.c), chartW + PR / 2, lY + 3);
      const cd = getCandleCountdown(iv);
      if (cd) { ctx.fillStyle = lCol; ctx.fillRect(chartW, lY + 10, PR, 16); ctx.fillStyle = '#fff'; ctx.font = 'bold 10px JetBrains Mono'; ctx.fillText(cd, chartW + PR / 2, lY + 22); }
    }

    // MACD panel
    if (pp['macd'] && ind.macd.enabled && indData.macdLine.length) {
      const mT = pp['macd'].top; const mH = pp['macd'].h;
      let mcMn = Infinity, mcMx = -Infinity;
      for (let c = 0; c < sl.length; c++) { const gi = startIdx + c; for (const arr of [indData.macdLine, indData.macdSignal, indData.macdHist]) { const v = arr[gi]; if (v != null) { if (v < mcMn) mcMn = v; if (v > mcMx) mcMx = v; } } }
      let mcR = mcMx - mcMn; if (mcR === 0) mcR = 1; mcMn -= mcR * 0.05; mcMx += mcR * 0.05; mcR = mcMx - mcMn;
      const mY = (v: number) => mT + mH - ((v - mcMn) / mcR) * mH;
      const zY = mY(0); ctx.strokeStyle = 'rgba(132,142,156,0.25)'; ctx.lineWidth = 0.5; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(0, zY); ctx.lineTo(chartW, zY); ctx.stroke();
      const hBW = Math.max(bW, cW * 0.7);
      for (let c = 0; c < sl.length; c++) { const hv = indData.macdHist[startIdx + c]; if (hv == null) continue; const cx = c * cW + cW / 2; ctx.fillStyle = hv >= 0 ? ind.macd.histP : ind.macd.histN; ctx.fillRect(cx - hBW / 2, hv >= 0 ? mY(hv) : zY, hBW, Math.abs(hv / mcR) * mH); }
      const drawSub = (arr: (number | null)[], col: string, lw: number) => { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.setLineDash([]); ctx.beginPath(); let s = false; for (let c = 0; c < sl.length; c++) { const v = arr[startIdx + c]; if (v == null) continue; if (!s) { ctx.moveTo(c * cW + cW / 2, mY(v)); s = true; } else ctx.lineTo(c * cW + cW / 2, mY(v)); } ctx.stroke(); };
      drawSub(indData.macdSignal, ind.macd.signalColor, ind.macd.width || 1.2);
      drawSub(indData.macdLine, ind.macd.macdColor, ind.macd.width || 1.2);
      ctx.font = 'bold 9px JetBrains Mono'; ctx.textAlign = 'left'; ctx.fillStyle = TEXT; ctx.fillText('MACD', chartW + 4, mT + 12);
    }

    // RSI panel
    if (pp['rsi'] && ind.rsi.enabled && indData.rsi.length) {
      const rT = pp['rsi'].top; const rH = pp['rsi'].h;
      const rY = (v: number) => rT + rH - (v / 100) * rH;
      ctx.strokeStyle = 'rgba(246,70,93,0.35)'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(0, rY(ind.rsi.ob)); ctx.lineTo(chartW, rY(ind.rsi.ob)); ctx.stroke();
      ctx.strokeStyle = 'rgba(14,203,129,0.35)'; ctx.beginPath(); ctx.moveTo(0, rY(ind.rsi.os)); ctx.lineTo(chartW, rY(ind.rsi.os)); ctx.stroke();
      ctx.strokeStyle = 'rgba(132,142,156,0.25)'; ctx.beginPath(); ctx.moveTo(0, rY(50)); ctx.lineTo(chartW, rY(50)); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(246,70,93,0.04)'; ctx.fillRect(0, rY(100), chartW, rY(ind.rsi.ob) - rY(100));
      ctx.fillStyle = 'rgba(14,203,129,0.04)'; ctx.fillRect(0, rY(ind.rsi.os), chartW, rY(0) - rY(ind.rsi.os));
      ctx.strokeStyle = ind.rsi.color; ctx.lineWidth = ind.rsi.width || 1.2; ctx.setLineDash(LINE_STYLES[ind.rsi.style] || []);
      ctx.beginPath(); let st = false;
      for (let c = 0; c < sl.length; c++) { const v = indData.rsi[startIdx + c]; if (v == null) continue; if (!st) { ctx.moveTo(c * cW + cW / 2, rY(v)); st = true; } else ctx.lineTo(c * cW + cW / 2, rY(v)); }
      ctx.stroke(); ctx.setLineDash([]);
      ctx.font = 'bold 9px JetBrains Mono'; ctx.textAlign = 'left'; ctx.fillStyle = TEXT; ctx.fillText('RSI', chartW + 4, rT + 12);
      if (indData.rsi[lastGI] != null) { const rv = indData.rsi[lastGI]; ctx.fillStyle = ind.rsi.color; ctx.fillRect(chartW, rY(rv) - 9, PR, 18); ctx.fillStyle = '#fff'; ctx.font = 'bold 10px JetBrains Mono'; ctx.textAlign = 'center'; ctx.fillText(rv.toFixed(1), chartW + PR / 2, rY(rv) + 3); }
    }

    // Crosshair
    if (mx >= 0 && mx < chartW && my >= PT && my < bot) {
      ctx.strokeStyle = 'rgba(252,213,53,0.55)'; ctx.lineWidth = 1.2; ctx.setLineDash([5, 3]);
      ctx.beginPath(); ctx.moveTo(mx, PT); ctx.lineTo(mx, bot); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, my); ctx.lineTo(chartW, my); ctx.stroke(); ctx.setLineDash([]);
      if (my >= PT && my <= PT + priceH) { const hp = mnP + (1 - (my - PT) / priceH) * pR; ctx.fillStyle = '#2b3139'; ctx.fillRect(chartW, my - 9, PR, 18); ctx.fillStyle = '#eaecef'; ctx.font = '9px JetBrains Mono'; ctx.textAlign = 'left'; ctx.fillText(fpa(hp), chartW + 4, my + 3); }
      const ci = Math.floor(mx / cW); const cdi = startIdx + ci;
      if (cdi >= 0 && cdi < candles.length) {
        const hcd = candles[cdi]; const hcol = hcd.c >= hcd.o ? GREEN : RED;
        const vol = pp['vol'] ? ' V:' + formatChartVol(hcd.v) : '';
        const chg = ((hcd.c - hcd.o) / (hcd.o || 1) * 100);
        const chgStr = ` (${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%)`;
        const htm = getFullTimeLabel(hcd.t) + ' O:' + fpa(hcd.o) + ' H:' + fpa(hcd.h) + ' L:' + fpa(hcd.l) + ' C:' + fpa(hcd.c) + vol + chgStr;
        ctx.font = '9px JetBrains Mono'; const tw = ctx.measureText(htm).width + 10;
        ctx.fillStyle = 'rgba(30,32,38,0.92)'; ctx.fillRect(Math.min(mx + 10, chartW - tw - 4), PT + 1, tw, 16);
        ctx.fillStyle = hcol; ctx.textAlign = 'left'; ctx.fillText(htm, Math.min(mx + 10, chartW - tw - 4) + 5, PT + 12);
        // Volume scale in volume panel
        if (pp['vol'] && my >= pp['vol'].top && my <= pp['vol'].top + pp['vol'].h) {
          const volPct = 1 - (my - pp['vol'].top) / pp['vol'].h;
          const volVal = volPct * (mxV || 1);
          ctx.fillStyle = '#2b3139'; ctx.fillRect(chartW, my - 9, PR, 18);
          ctx.fillStyle = '#eaecef'; ctx.font = '9px JetBrains Mono'; ctx.textAlign = 'left';
          ctx.fillText(formatChartVol(volVal), chartW + 4, my + 3);
        }
      }
    }

    // Reset button
    if (offset !== 0) {
      const rbx = chartW - 20, rby = h - PB - 15, rbr = 12;
      ctx.beginPath(); ctx.arc(rbx, rby, rbr, 0, Math.PI * 2); ctx.fillStyle = 'rgba(252,213,53,0.9)'; ctx.fill();
      ctx.beginPath(); ctx.moveTo(rbx - 4, rby - 5); ctx.lineTo(rbx + 5, rby); ctx.lineTo(rbx - 4, rby + 5); ctx.closePath(); ctx.fillStyle = '#000'; ctx.fill();
      gesture.resetBtn = { x: rbx, y: rby, r: rbr };
    } else { gesture.resetBtn = null; }
  }, []);

  // === Mouse events ===
  const onMouseMove = useCallback((e: React.MouseEvent) => { if (gestureRef.current.isTouch) return; const r = chartCanvasRef.current?.getBoundingClientRect(); if (r) { chartMXRef.current = e.clientX - r.left; chartMYRef.current = e.clientY - r.top; chartDirtyRef.current = true; } }, []);
  const onMouseLeave = useCallback(() => { if (gestureRef.current.isTouch) return; chartMXRef.current = -1; chartMYRef.current = -1; chartDirtyRef.current = true; }, []);
  const onWheel = useCallback((e: React.WheelEvent) => { if (gestureRef.current.isTouch) return; e.preventDefault(); const d = e.deltaY > 0 ? 8 : -8; const candles = useCryptoStore.getState().chartCandles; const newZ = Math.max(15, Math.min(candles.length || 120, useCryptoStore.getState().chartZoom + d)); store.setChartZoom(newZ); store.setChartOffset(clampOffset(useCryptoStore.getState().chartOffset, newZ, candles.length)); chartDirtyRef.current = true; }, []);
  const onMouseDown = useCallback((e: React.MouseEvent) => { if (gestureRef.current.isTouch) return; chartDragRef.current = { active: true, startX: e.clientX, startOffset: useCryptoStore.getState().chartOffset }; if (chartCanvasRef.current) chartCanvasRef.current.style.cursor = 'grabbing'; }, []);

  useEffect(() => {
    const onMove = (e: MouseEvent) => { if (!chartDragRef.current.active || gestureRef.current.isTouch) return; const dx = e.clientX - chartDragRef.current.startX; const cw = chartBodyRef.current?.clientWidth || 0; store.setChartOffset(clampOffset(chartDragRef.current.startOffset + dx * useCryptoStore.getState().chartZoom / (cw - CHART_PR), useCryptoStore.getState().chartZoom, useCryptoStore.getState().chartCandles.length)); chartDirtyRef.current = true; };
    const onUp = () => { if (chartDragRef.current.active) { chartDragRef.current.active = false; if (chartCanvasRef.current) chartCanvasRef.current.style.cursor = 'crosshair'; } };
    window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
  }, []);

  // Touch events
  const touchDist = (t1: React.Touch, t2: React.Touch) => Math.sqrt((t1.clientX - t2.clientX) ** 2 + (t1.clientY - t2.clientY) ** 2);
  const isInPS = (x: number) => x > (chartBodyRef.current?.clientWidth || 0) - CHART_PR;

  const onTouchStart = useCallback((e: React.TouchEvent) => { if (!useCryptoStore.getState().chartOpen) return; e.preventDefault(); const g = gestureRef.current; g.isTouch = true; const rect = chartCanvasRef.current?.getBoundingClientRect(); if (!rect) return; if (g.momentumRAF) { cancelAnimationFrame(g.momentumRAF); g.momentumRAF = null; } clearTimeout(g.longPressTimer as unknown as number); if (g.resetBtn && e.touches.length === 1) { const t = e.touches[0]; if ((t.clientX - rect.left - g.resetBtn.x) ** 2 + (t.clientY - rect.top - g.resetBtn.y) ** 2 <= g.resetBtn.r ** 2) { store.setChartOffset(0); chartDirtyRef.current = true; return; } } if (e.touches.length === 1) { const t = e.touches[0]; const x = t.clientX - rect.left, y = t.clientY - rect.top; g.startTime = Date.now(); g.startX = x; g.startY = y; g.lastX = x; g.lastY = y; g.moved = false; g.velocityX = 0; if (isInPS(x)) { g.mode = 'price-scale'; g.priceAuto = false; } else { g.mode = null; g.longPressTimer = setTimeout(() => { g.mode = 'crosshair'; g.crosshairActive = true; chartMXRef.current = g.startX; chartMYRef.current = g.startY; chartDirtyRef.current = true; }, 550); } } else if (e.touches.length === 2) { g.crosshairActive = false; chartMXRef.current = -1; chartMYRef.current = -1; g.mode = 'pinch'; g.pinchStartDist = touchDist(e.touches[0], e.touches[1]); g.pinchStartZoom = useCryptoStore.getState().chartZoom; g.pinchStartOffset = useCryptoStore.getState().chartOffset; g.pinchFrac = ((e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left) / rect.width; } }, []);
  const onTouchMove = useCallback((e: React.TouchEvent) => { if (!useCryptoStore.getState().chartOpen) return; e.preventDefault(); const g = gestureRef.current; const rect = chartCanvasRef.current?.getBoundingClientRect(); if (!rect) return; if (e.touches.length === 1 && g.mode !== 'pinch') { const t = e.touches[0]; const x = t.clientX - rect.left, y = t.clientY - rect.top; const dx = x - g.lastX, dy = y - g.lastY; if (g.mode === null && (Math.abs(x - g.startX) > 8 || Math.abs(y - g.startY) > 8)) { g.moved = true; clearTimeout(g.longPressTimer as unknown as number); g.mode = 'chart-drag'; chartDirtyRef.current = true; } if (g.mode === 'chart-drag') { g.priceAuto = false; store.setChartOffset(clampOffset(useCryptoStore.getState().chartOffset + dx * useCryptoStore.getState().chartZoom / (rect.width - CHART_PR), useCryptoStore.getState().chartZoom, useCryptoStore.getState().chartCandles.length)); chartDirtyRef.current = true; } else if (g.mode === 'crosshair') { chartMXRef.current = x; chartMYRef.current = y; chartDirtyRef.current = true; } else if (g.mode === 'price-scale') { g.priceZoom = Math.max(0.15, Math.min(10, g.priceZoom * Math.pow(1.004, dy))); g.priceAuto = false; chartDirtyRef.current = true; } g.lastX = x; g.lastY = y; } else if (e.touches.length === 2 && g.mode === 'pinch') { const dist = touchDist(e.touches[0], e.touches[1]); const newZ = Math.max(15, Math.min(useCryptoStore.getState().chartCandles.length || 120, Math.round(g.pinchStartZoom * g.pinchStartDist / dist))); store.setChartZoom(newZ); store.setChartOffset(clampOffset(g.pinchStartOffset + (g.pinchStartZoom - newZ) * (1 - g.pinchFrac), newZ, useCryptoStore.getState().chartCandles.length)); chartDirtyRef.current = true; } }, []);
  const onTouchEnd = useCallback((e: React.TouchEvent) => { if (!useCryptoStore.getState().chartOpen) return; e.preventDefault(); const g = gestureRef.current; clearTimeout(g.longPressTimer as unknown as number); if (g.mode === 'chart-drag' && Math.abs(g.velocityX) > 0.03) { const vel = g.velocityX; const cpp = useCryptoStore.getState().chartZoom / ((chartBodyRef.current?.clientWidth || 0) - CHART_PR); const momentum = () => { const v = vel * 0.94; if (Math.abs(v) < 0.005) return; store.setChartOffset(clampOffset(useCryptoStore.getState().chartOffset + v * cpp * 16, useCryptoStore.getState().chartZoom, useCryptoStore.getState().chartCandles.length)); chartDirtyRef.current = true; g.momentumRAF = requestAnimationFrame(momentum); }; g.momentumRAF = requestAnimationFrame(momentum); } g.mode = null; setTimeout(() => { g.isTouch = false; }, 80); }, []);

  // === Actions ===
  const openChart = useCallback((sym: string) => { store.openChart(sym); gestureRef.current = { ...gestureRef.current, crosshairActive: false, mode: null, isTouch: false, priceAuto: true, priceZoom: 1, priceOffset: 0 }; chartMXRef.current = -1; chartMYRef.current = -1; }, []);
  const changeChartTf = useCallback((iv: ChartInterval) => { store.setChartInterval(iv); gestureRef.current.priceAuto = true; gestureRef.current.priceZoom = 1; gestureRef.current.priceOffset = 0; }, []);

  // === AI ===
  const addAiMsg = useCallback((role: 'system' | 'user' | 'ai', text: string) => { store.setAiChatHistory([...useCryptoStore.getState().aiChatHistory, { role, content: text }]); }, []);
  const autoSendAi = useCallback(async () => {
    if (aiFetchingRef.current || !chartSym) return; aiFetchingRef.current = true;
    addAiMsg('system', '🔍 Analyzing ' + chartSym + ' ...');
    try { const r = await fetch('https://text.pollinations.ai/' + encodeURIComponent("Analyze " + chartSym + " USDT Futures in exactly 6 bullet points:\n1. Momentum\n2. Rating (Strong Buy/Buy/Neutral/Sell/Strong Sell)\n3. Fundamentals\n4. Recent News\n5. Whale Activity\n6. Outlook")); addAiMsg('ai', await r.text()); } catch (e) { addAiMsg('ai', 'Error: ' + (e as Error).message); }
    aiFetchingRef.current = false;
  }, [chartSym, addAiMsg]);
  const sendAiChat = useCallback(async () => {
    if (aiFetchingRef.current) return;
    const input = document.getElementById('aiInput') as HTMLTextAreaElement | null;
    const q = input?.value?.trim(); if (!q) return; if (input) input.value = '';
    addAiMsg('user', q); aiFetchingRef.current = true; addAiMsg('ai', 'Thinking...');
    try { const r = await fetch('https://text.pollinations.ai/' + encodeURIComponent(q + '\n\nRespond in exactly 6 bullet points.')); const h = [...useCryptoStore.getState().aiChatHistory]; h[h.length - 1] = { role: 'ai', content: await r.text() }; store.setAiChatHistory(h); } catch (e) { const h = [...useCryptoStore.getState().aiChatHistory]; h[h.length - 1] = { role: 'ai', content: 'Error' }; store.setAiChatHistory(h); }
    aiFetchingRef.current = false;
  }, [addAiMsg]);
  useEffect(() => { if (aiPanelOpen && chartSym && aiChatHistory.length === 0) autoSendAi(); }, [aiPanelOpen, chartSym]);

  // === Data for rendering ===
  const allPairs = useMemo(() => Object.values(pairs), [tick, pairs]);
  const query = searchQuery.toUpperCase();
  const filtered = useMemo(() => query ? allPairs.filter(p => p.symbol.indexOf(query) !== -1) : allPairs, [allPairs, query]);
  const sorted = useMemo(() => [...filtered].sort((a, b) => (b[rankBy] || -999) - (a[rankBy] || -999)), [filtered, rankBy]);
  const top60 = useMemo(() => sorted.slice(0, 60), [sorted]);

  const tfs: Timeframe[] = ['5m', '15m', '1h', '1w', '1mo', '24h'];
  const leaders = useMemo(() => {
    const ld: Record<string, string> = {};
    for (const tf of tfs) { let top = { pct: -999, sym: '' }; for (const p of allPairs) { if ((p[tf] || -999) > top.pct) top = { pct: p[tf] || -999, sym: p.symbol }; } if (top.sym) ld[tf] = top.sym; }
    return ld;
  }, [allPairs]);

  const buildBadges = useCallback((p: typeof allPairs[0]) => {
    let badges = '', golden = false;
    for (const tf of tfs) { if (leaders[tf] === p.symbol) { badges += `<span class="badge top-badge">${tf}</span>`; golden = true; } }
    if (p.sqz['5m']) badges += '<span class="badge bo-badge">5M</span> ';
    if (p.sqz['1d']) badges += '<span class="badge d1-badge">1D</span> ';
    if (p.sqz['d50']) badges += '<span class="badge sq-badge">D50</span> ';
    return { badges, golden };
  }, [leaders]);

  const watchlistData = useMemo(() => {
    const arr = Array.from(watchlist).map(s => pairs[s + 'USDT']).filter(Boolean) as typeof allPairs;
    return [...arr].sort((a, b) => (b['24h'] || -999) - (a['24h'] || -999));
  }, [watchlist, tick, pairs]);

  // Chart info
  let chartInfo = '';
  if (chartCandles.length > 0) {
    const last = chartCandles[chartCandles.length - 1]; const prev = chartCandles.length > 1 ? chartCandles[chartCandles.length - 2] : last;
    const ch = last.c - prev.c; const cp = prev.c ? (ch / prev.c * 100) : 0;
    const col = ch >= 0 ? 'var(--green)' : 'var(--red)';
    chartInfo = `<span>O <span class="ci-val">${fpa(last.o)}</span></span><span>H <span class="ci-val">${fpa(last.h)}</span></span><span>L <span class="ci-val">${fpa(last.l)}</span></span><span>C <span class="ci-val" style="color:${col}">${fpa(last.c)}</span></span><span>V <span class="ci-val">${formatChartVol(last.v)}</span></span><span style="color:${col}">${ch >= 0 ? '▲' : '▼'} ${Math.abs(cp).toFixed(2)}%</span>`;
  }

  return (
    <div className={chartOpen ? 'modal-open' : ''} style={{ padding: 10, minHeight: '100vh' }}>
      {/* Header */}
      <div className="header-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <span style={{ fontSize: 18, fontWeight: 900, color: 'var(--accent)', fontFamily: "'JetBrains Mono',monospace" }}>⚡ SQZ</span>
          <span style={{ fontSize: 11, color: 'var(--dim)', fontWeight: 600, letterSpacing: 1 }}>PRO ELITE</span>
        </div>
        <div className="search-box" style={{ maxWidth: 280 }}>
          <input type="text" placeholder="🔍  Search coins..." value={searchQuery}
            onChange={e => store.setSearchQuery(e.target.value)} />
          {searchQuery && <button className="search-clear-btn visible" onClick={() => store.setSearchQuery('')}>&#10005;</button>}
        </div>
        <div className="size-control">
          <span style={{ fontSize: 12 }}>A</span>
          <input type="range" min={8} max={16} value={tableFontSize}
            onChange={e => { store.setTableFontSize(parseInt(e.target.value)); document.documentElement.style.setProperty('--table-font', e.target.value + 'px'); }} />
          <span style={{ fontSize: 16, fontWeight: 700 }}>A</span>
        </div>
        <div className="status-bar" style={{ flex: 'unset', minWidth: 180 }}>
          <div id="scan-status" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className={`ns-dot ${!error && !isLoading ? 'on' : 'off'}`}></span>
            <span>{isLoading ? 'Connecting...' : error ? 'Error' : 'LIVE'}</span>
          </div>
        </div>
        <button className={`chart-settings-btn${customPanelOpen ? ' active-btn' : ''}`}
          onClick={() => store.setCustomPanelOpen(!customPanelOpen)} title="Settings">&#9881;</button>
      </div>

      {/* Stats Row */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
        <StatCard label="Total Volume" value={formatVol(totalVolume)} sub="24h USDT Futures" />
        <StatCard label="Gainers" value={`${gainersCount}/${allPairs.length}`} color="var(--green)" />
        <StatCard label="Top Gainer" value={topGainer} color="var(--accent)" />
        <StatCard label="BTC.D" value="~52.1%" sub="Dominance" />
      </div>

      {/* Tabs */}
      <div className="tabs-wrapper">
        <div className="view-switcher">
          <button className={`view-btn${activeView === 'screener' ? ' active' : ''}`} onClick={() => store.setActiveView('screener')}>📊 SCREENER</button>
          <button className={`view-btn${activeView === 'watchlist' ? ' active' : ''}`} onClick={() => store.setActiveView('watchlist')}>★ WATCHLIST</button>
        </div>
        <div className="tabs">
          {custom.tfBtnOrder.map(tf => (
            <div key={tf} className={`tab${rankBy === tf ? ' active' : ''}`} onClick={() => store.setRankBy(tf)}>{tf.toUpperCase()}</div>
          ))}
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div style={{ background: 'rgba(246,70,93,0.1)', border: '1px solid var(--red)', borderRadius: 8, padding: 16, textAlign: 'center', marginBottom: 10 }}>
          <div style={{ color: 'var(--red)', fontWeight: 700, marginBottom: 4 }}>⚠ Connection Error</div>
          <div style={{ color: 'var(--dim)', fontSize: 12 }}>{error} — Retrying...</div>
        </div>
      )}

      {/* Main Grid */}
      <div className="main-grid">
        {/* Screener Table */}
        <div className={`table-container${activeView === 'screener' ? ' view-full' : ' view-hidden'}`}>
          <div className="table-title" style={{ color: 'var(--green)' }}>
            <span>📊 LIVE SCREENER</span>
            <span style={{ fontSize: 9, color: 'var(--dim)', fontWeight: 500 }}>{allPairs.length} pairs · Click symbol for chart</span>
          </div>
          <div className="scroll-area">
            <table style={{ fontSize: tableFontSize + 'px' }}>
              <thead>
                <tr>
                  {custom.columnOrder.filter(k => custom.columnVisibility[k]).map(key => (
                    <th key={key} className={COL_DEFS[key].class + (COL_DEFS[key].tf && rankBy === COL_DEFS[key].tf ? ' active-header' : '')}>{COL_DEFS[key].label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {isLoading ? <TableSkeleton /> : top60.map((p, i) => {
                  const bd = buildBadges(p);
                  const isWl = watchlist.has(p.symbol);
                  const visibleCols = custom.columnOrder.filter(k => custom.columnVisibility[k]);
                  return (
                    <tr key={p.symbol} className={bd.golden ? 'golden-zone' : ''} style={{ cursor: 'pointer' }}>
                      {visibleCols.map(key => {
                        if (key === 'rank') return <td key={key} className="col-rank" style={{ color: 'var(--dim)', fontSize: 11 }}>{i + 1}</td>;
                        if (key === 'symbol') return <td key={key} className="col-sym" onClick={() => openChart(p.symbol)}><span dangerouslySetInnerHTML={{ __html: bd.badges }} /> {p.symbol}</td>;
                        if (key === 'price') return <td key={key} className="col-price">{formatPrice(p.price)}</td>;
                        if (key === 'action') return <td key={key} className="col-action"><button className="btn-add" onClick={(e) => { e.stopPropagation(); store.toggleWatch(p.symbol); }} style={isWl ? { color: 'var(--accent)', borderColor: 'var(--accent)' } : {}}>{isWl ? '★' : '+'}</button></td>;
                        if (key === 'tfVol') return <td key={key} className="col-vol" style={{ fontSize: tableFontSize > 12 ? 11 : tableFontSize - 1 }}>{formatVol(p.v5m || p.v15m || p.v1h || 0)}</td>;
                        if (key === 'vol24h') return <td key={key} className="col-vol" style={{ fontSize: tableFontSize > 12 ? 11 : tableFontSize - 1 }}>{formatVol(p.vol24h)}</td>;
                        if (key === 'avgVol') return <td key={key} className="col-avol">{formatVol(p.avgDVol)}</td>;
                        return <td key={key} className="col-pct"><PctCell val={(p as Record<string, unknown>)[key] as number} active={rankBy === COL_DEFS[key].tf} /></td>;
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Watchlist Table */}
        <div className={`table-container watchlist-panel${activeView === 'watchlist' ? ' view-full' : ' view-hidden'}`} style={activeView === 'watchlist' ? { flex: 1 } : undefined}>
          <div className="table-title" style={{ color: 'var(--accent)' }}>
            <span>★ WATCHLIST</span>
            <span className="wl-count">{watchlistData.length} assets</span>
          </div>
          <div className="scroll-area">
            <table style={{ fontSize: tableFontSize + 'px' }}>
              <thead><tr>
                <th className="col-rank">#</th><th className="wl-sym">Symbol</th><th className="wl-price">Price</th>
                <th className="wl-pct">24H%</th><th className="wl-vol">24H Vol</th><th className="wl-action"></th>
              </tr></thead>
              <tbody>
                {watchlistData.length === 0 ? (
                  <tr><td colSpan={6}><div className="wl-empty"><span>+</span>Click + on any symbol to start tracking</div></td></tr>
                ) : watchlistData.map((p, i) => {
                  const bd = buildBadges(p);
                  return (
                    <tr key={p.symbol} className={bd.golden ? 'golden-zone' : ''} style={{ cursor: 'pointer' }}>
                      <td className="col-rank" style={{ color: 'var(--dim)', fontSize: 11 }}>{i + 1}</td>
                      <td className="wl-sym" onClick={() => openChart(p.symbol)}>
                        <span dangerouslySetInnerHTML={{ __html: bd.badges }} /> {p.symbol}
                      </td>
                      <td className="wl-price">{formatPrice(p.price)}</td>
                      <td className="wl-pct"><PctCell val={p['24h']} active={false} /></td>
                      <td className="wl-vol">{formatVol(p.vol24h)}</td>
                      <td className="wl-action"><button className="btn-remove" onClick={(e) => { e.stopPropagation(); store.toggleWatch(p.symbol); }}>&#10005;</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Customization Panel */}
      <div className={`custom-panel${customPanelOpen ? ' open' : ''}`}>
        <div className="custom-panel-head"><span>⚙ LAYOUT CUSTOMIZER</span><button className="custom-panel-close" onClick={() => store.setCustomPanelOpen(false)}>&#10005;</button></div>
        <div className="custom-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
          {/* Table Settings */}
          <div className="custom-section">
            <div className="custom-section-title">Table Settings</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', background: '#1e2026', borderRadius: 6 }}>
                <span style={{ fontSize: 12, color: 'var(--text)' }}>Font Size</span>
                <input type="range" min={8} max={18} value={tableFontSize} style={{ width: 120 }}
                  onChange={e => { store.setTableFontSize(parseInt(e.target.value)); document.documentElement.style.setProperty('--table-font', e.target.value + 'px'); }} />
              </div>
            </div>
          </div>

          {/* Column Visibility & Order */}
          <div className="custom-section">
            <div className="custom-section-title">Columns <span style={{ fontSize: 10, color: 'var(--dim)', fontWeight: 400 }}>(drag to reorder)</span></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {custom.columnOrder.map((key, idx) => (
                <div key={key}
                  draggable
                  onDragStart={() => setDragColIdx(idx)}
                  onDragOver={e => e.preventDefault()}
                  onDrop={() => { if (dragColIdx !== null && dragColIdx !== idx) store.moveColumn(dragColIdx, idx); setDragColIdx(null); }}
                  onDragEnd={() => setDragColIdx(null)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px',
                    background: dragColIdx === idx ? 'rgba(252,213,53,0.1)' : '#1e2026',
                    borderRadius: 6, cursor: 'grab', opacity: dragColIdx === idx ? 0.5 : 1,
                    border: dragColIdx !== null && dragColIdx !== idx ? '1px dashed rgba(252,213,53,0.3)' : '1px solid transparent',
                    transition: 'all 0.15s ease',
                  }}>
                  <span style={{ color: 'var(--dim)', fontSize: 10, cursor: 'grab' }}>&#9776;</span>
                  <span style={{ flex: 1, fontSize: 12, color: custom.columnVisibility[key] ? 'var(--text)' : 'var(--dim)' }}>
                    {COL_DEFS[key].label || key}
                  </span>
                  <label className="ind-toggle" style={{ margin: 0 }}>
                    <input type="checkbox" checked={custom.columnVisibility[key]}
                      onChange={() => store.toggleColumnVisibility(key)} />
                    <span className="sw" style={{ width: 32, height: 16 }}></span>
                  </label>
                </div>
              ))}
            </div>
          </div>

          {/* Timeframe Buttons Order */}
          <div className="custom-section">
            <div className="custom-section-title">Timeframe Tabs</div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', padding: '6px 10px', background: '#1e2026', borderRadius: 6 }}>
              {(['5m', '15m', '1h', '1w', '1mo', '24h'] as Timeframe[]).map(tf => (
                <span key={tf} style={{
                  padding: '4px 10px', borderRadius: 4, fontSize: 11, fontWeight: 600,
                  background: custom.tfBtnOrder.includes(tf) ? 'var(--accent)' : '#2b3139',
                  color: custom.tfBtnOrder.includes(tf) ? '#000' : 'var(--dim)',
                  cursor: 'pointer', transition: 'all 0.15s',
                }} onClick={() => {
                  const newOrder = custom.tfBtnOrder.includes(tf)
                    ? custom.tfBtnOrder.filter(t => t !== tf)
                    : [...custom.tfBtnOrder, tf];
                  const c = { ...custom, tfBtnOrder: newOrder };
                  store.saveCustomSettings();
                  useCryptoStore.setState({ custom: c });
                }}>
                  {tf.toUpperCase()}
                </span>
              ))}
            </div>
          </div>

          {/* GitHub Push - Only visible locally (NEXT_PUBLIC_ENABLE_GIT_PUSH) */}
          {process.env.NEXT_PUBLIC_ENABLE_GIT_PUSH && (
          <div className="custom-section">
            <div className="custom-section-title">GitHub Sync <span style={{ fontSize: 9, color: 'var(--dim)', fontWeight: 400 }}>(local only)</span></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button className="custom-btn secondary" style={{ width: '100%' }} onClick={async () => {
                try {
                  const res = await fetch('/api/github/push');
                  const data = await res.json();
                  setGitStatus(data);
                } catch {}
              }}>
                {gitStatus ? `${gitStatus.branch} (${gitStatus.changes} changes)` : 'Check Git Status'}
              </button>
              <button className="custom-btn github-btn" disabled={gitPushing} style={{ width: '100%', opacity: gitPushing ? 0.6 : 1, border: 'none' }} onClick={async () => {
                setGitPushing(true); setGitMsg(null);
                try {
                  const res = await fetch('/api/github/push', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ message: `Update ${new Date().toLocaleDateString()} - Squeeze Pro Elite` }),
                  });
                  const data = await res.json();
                  setGitMsg(data.success ? '✓ ' + data.message : '✗ ' + data.message);
                } catch { setGitMsg('✗ Network error'); }
                setGitPushing(false);
              }}>
                {gitPushing ? 'Pushing...' : '⬆ Push to GitHub'}
              </button>
              {gitMsg && <div style={{ fontSize: 11, color: gitMsg.startsWith('✓') ? 'var(--green)' : 'var(--red)', padding: '4px 8px', background: '#1e2026', borderRadius: 4 }}>{gitMsg}</div>}
            </div>
          </div>
          )}

          <button className="custom-btn secondary" style={{ width: '100%', marginTop: 8 }} onClick={() => store.resetCustomDefaults()}>Reset All to Default</button>
        </div>
      </div>

      {/* Chart Overlay */}
      <div className={`chart-overlay${chartOpen ? ' open' : ''}`}>
        <div className="chart-topbar">
          <div className="chart-tb-left">
            <button className="chart-close" onClick={() => store.closeChart()}>&#10005;</button>
            <button className={`chart-settings-btn${indPanelOpen ? ' active-btn' : ''}`} onClick={() => store.setIndPanelOpen(!indPanelOpen)}>&#9881;</button>
            <button className={`chart-settings-btn${aiPanelOpen ? ' active-btn' : ''}`} onClick={() => store.setAiPanelOpen(!aiPanelOpen)}>🤖</button>
          </div>
          <div className="chart-tb-center">
            <span className="chart-sym-name">{chartSym || ''}</span>
            <button className={`chart-watch-btn${chartSym && watchlist.has(chartSym) ? ' active' : ''}`} onClick={() => { if (chartSym) store.toggleWatch(chartSym); }}>
              {chartSym && watchlist.has(chartSym) ? '★' : '☆'}
            </button>
            <div className="chart-tf-btns">
              {(['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M'] as ChartInterval[]).map(iv => (
                <span key={iv} className={`ctf${chartInterval === iv ? ' active' : ''}`} onClick={() => changeChartTf(iv)}>{iv}</span>
              ))}
            </div>
          </div>
          <div className="chart-tb-right"><div className="chart-info" dangerouslySetInnerHTML={{ __html: chartInfo }} /></div>
        </div>

        <div className="chart-body" ref={chartBodyRef}>
          <canvas ref={chartCanvasRef} onMouseMove={onMouseMove} onMouseLeave={onMouseLeave} onWheel={onWheel} onMouseDown={onMouseDown} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} />

          {/* AI Panel */}
          <div className={`ai-panel${aiPanelOpen ? ' open' : ''}`} onClick={e => e.stopPropagation()}>
            <div className="ai-panel-head"><span>🤖 AI CHAT</span><button className="ai-panel-close" onClick={() => store.setAiPanelOpen(false)}>&#10005;</button></div>
            <div className="ai-chat-body">
              {aiChatHistory.map((msg, i) => (
                <div key={i} className={`ai-msg ${msg.role}${i === aiChatHistory.length - 1 && aiFetchingRef.current && msg.role === 'ai' ? ' loading' : ''}`}>
                  {msg.role === 'system' ? '🔍 ' : ''}<span dangerouslySetInnerHTML={{ __html: formatMarkdown(msg.content) }} />
                </div>
              ))}
            </div>
            <div className="ai-input-area">
              <textarea className="ai-input" id="aiInput" placeholder="Ask follow-up..." rows={1} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAiChat(); } }} />
              <button className="ai-send" disabled={aiFetchingRef.current} onClick={sendAiChat}>→</button>
            </div>
          </div>

          {/* Indicator Panel */}
          <div className={`ind-panel${indPanelOpen ? ' open' : ''}`} onClick={e => e.stopPropagation()}>
            <div className="ind-panel-head"><span>INDICATORS</span><button className="ind-panel-close" onClick={() => store.setIndPanelOpen(false)}>&#10005;</button></div>
            <div className="ind-panel-body">
              {/* EMAs */}
              <div className="ind-section"><div className="ind-section-title">Moving Averages</div>
                {[0, 1, 2].map(idx => {
                  const e = chartIndicators.ema[idx];
                  return (
                    <div key={idx} className="ind-row">
                      <label className="ind-toggle"><input type="checkbox" checked={e.enabled} onChange={() => { const ne = [...chartIndicators.ema] as typeof chartIndicators.ema; ne[idx] = { ...e, enabled: !e.enabled }; store.setChartIndicators({ ...chartIndicators, ema: ne }); }} /><span className="sw"></span>EMA {idx + 1}</label>
                      <input type="number" className="ind-period" value={e.period} min={2} max={500} onChange={ev => { const ne = [...chartIndicators.ema] as typeof chartIndicators.ema; ne[idx] = { ...e, period: Math.max(2, parseInt(ev.target.value) || 9) }; store.setChartIndicators({ ...chartIndicators, ema: ne }); }} />
                      <div className="ind-color" style={{ background: e.color }} />
                    </div>
                  );
                })}
              </div>
              {/* Channels */}
              <div className="ind-section"><div className="ind-section-title">Channels</div>
                {[
                  { key: 'donchian' as const, label: 'Donchian' },
                  { key: 'donchian2' as const, label: 'Donchian 2' },
                  { key: 'bollinger' as const, label: 'Bollinger' },
                ].map(({ key, label }) => {
                  const ch = chartIndicators[key];
                  return (
                    <div key={key} className="ind-row">
                      <label className="ind-toggle"><input type="checkbox" checked={ch.enabled} onChange={() => store.setChartIndicators({ ...chartIndicators, [key]: { ...ch, enabled: !ch.enabled } })} /><span className="sw"></span>{label}</label>
                      <input type="number" className="ind-period" value={ch.period} min={2} max={500} onChange={ev => store.setChartIndicators({ ...chartIndicators, [key]: { ...ch, period: Math.max(2, parseInt(ev.target.value) || 20) } })} />
                      <div className="ind-color" style={{ background: ch.color }} />
                    </div>
                  );
                })}
              </div>
              {/* Oscillators */}
              <div className="ind-section"><div className="ind-section-title">Oscillators</div>
                <div className="ind-row">
                  <label className="ind-toggle"><input type="checkbox" checked={chartIndicators.macd.enabled} onChange={() => store.setChartIndicators({ ...chartIndicators, macd: { ...chartIndicators.macd, enabled: !chartIndicators.macd.enabled } })} /><span className="sw"></span>MACD</label>
                  <span className="ind-label-sm">F</span><input type="number" className="ind-period" value={chartIndicators.macd.fast} min={2} max={200} onChange={ev => store.setChartIndicators({ ...chartIndicators, macd: { ...chartIndicators.macd, fast: Math.max(2, parseInt(ev.target.value) || 12) } })} />
                  <span className="ind-label-sm">S</span><input type="number" className="ind-period" value={chartIndicators.macd.slow} min={2} max={200} onChange={ev => store.setChartIndicators({ ...chartIndicators, macd: { ...chartIndicators.macd, slow: Math.max(2, parseInt(ev.target.value) || 26) } })} />
                </div>
                <div className="ind-row">
                  <label className="ind-toggle"><input type="checkbox" checked={chartIndicators.rsi.enabled} onChange={() => store.setChartIndicators({ ...chartIndicators, rsi: { ...chartIndicators.rsi, enabled: !chartIndicators.rsi.enabled } })} /><span className="sw"></span>RSI</label>
                  <input type="number" className="ind-period" value={chartIndicators.rsi.period} min={2} max={200} onChange={ev => store.setChartIndicators({ ...chartIndicators, rsi: { ...chartIndicators.rsi, period: Math.max(2, parseInt(ev.target.value) || 14) } })} />
                  <span className="ind-label-sm">OB</span><input type="number" className="ind-period" value={chartIndicators.rsi.ob} onChange={ev => store.setChartIndicators({ ...chartIndicators, rsi: { ...chartIndicators.rsi, ob: Math.max(50, Math.min(100, parseInt(ev.target.value) || 70)) } })} />
                </div>
              </div>
              {/* Volume & Detection */}
              <div className="ind-section"><div className="ind-section-title">Detection</div>
                <div className="ind-row">
                  <label className="ind-toggle"><input type="checkbox" checked={chartIndicators.whale.enabled} onChange={() => store.setChartIndicators({ ...chartIndicators, whale: { ...chartIndicators.whale, enabled: !chartIndicators.whale.enabled } })} /><span className="sw"></span>Whale Det.</label>
                  <span className="ind-label-sm">Mult</span><input type="number" className="ind-period" value={chartIndicators.whale.volMultiplier} min={1} max={10} step={0.5} onChange={ev => store.setChartIndicators({ ...chartIndicators, whale: { ...chartIndicators.whale, volMultiplier: Math.max(1, parseFloat(ev.target.value) || 2.5) } })} />
                </div>
                <div className="ind-row">
                  <label className="ind-toggle"><input type="checkbox" checked={chartIndicators.swingHL.enabled} onChange={() => store.setChartIndicators({ ...chartIndicators, swingHL: { ...chartIndicators.swingHL, enabled: !chartIndicators.swingHL.enabled } })} /><span className="sw"></span>Swing HL</label>
                </div>
                <div className="ind-row">
                  <label className="ind-toggle"><input type="checkbox" checked={chartIndicators.hhll.enabled} onChange={() => store.setChartIndicators({ ...chartIndicators, hhll: { ...chartIndicators.hhll, enabled: !chartIndicators.hhll.enabled } })} /><span className="sw"></span>HHLL Structure</label>
                  <span className="ind-label-sm">LB</span><input type="number" className="ind-period" value={chartIndicators.hhll.leftBars} min={1} max={20} onChange={ev => store.setChartIndicators({ ...chartIndicators, hhll: { ...chartIndicators.hhll, leftBars: Math.max(1, parseInt(ev.target.value) || 1) } })} />
                  <span className="ind-label-sm">RB</span><input type="number" className="ind-period" value={chartIndicators.hhll.rightBars} min={1} max={20} onChange={ev => store.setChartIndicators({ ...chartIndicators, hhll: { ...chartIndicators.hhll, rightBars: Math.max(1, parseInt(ev.target.value) || 1) } })} />
                  <span className="ind-label-sm">EXT</span><input type="number" className="ind-period" value={chartIndicators.hhll.lineExtension} min={1} max={100} onChange={ev => store.setChartIndicators({ ...chartIndicators, hhll: { ...chartIndicators.hhll, lineExtension: Math.max(1, parseInt(ev.target.value) || 5) } })} />
                </div>
                {/* HHLL Color Swatches */}
                <div className="ind-sub" style={{ marginTop: 2 }}>
                  <span className="ind-label-sm">HH</span>
                  <div className="ind-color" style={{ background: chartIndicators.hhll.hhColor || '#0ecb81' }} onClick={(e) => openColorPicker('hhColor', e)} />
                  <span className="ind-label-sm">HL</span>
                  <div className="ind-color" style={{ background: chartIndicators.hhll.hlColor || '#3d7eff' }} onClick={(e) => openColorPicker('hlColor', e)} />
                  <span className="ind-label-sm">LH</span>
                  <div className="ind-color" style={{ background: chartIndicators.hhll.lhColor || '#f6465d' }} onClick={(e) => openColorPicker('lhColor', e)} />
                  <span className="ind-label-sm">LL</span>
                  <div className="ind-color" style={{ background: chartIndicators.hhll.llColor || '#e040fb' }} onClick={(e) => openColorPicker('llColor', e)} />
                </div>
                {cpTarget && ['hhColor', 'hlColor', 'lhColor', 'llColor'].includes(cpTarget) && (
                  <ColorPicker colors={PRESET_COLORS} target={cpTarget} pos={cpPos} onPick={pickColor} onClose={() => setCpTarget(null)} />
                )}
                <div className="ind-row">
                  <label className="ind-toggle"><input type="checkbox" checked={chartIndicators.volSwingHighs.enabled} onChange={() => store.setChartIndicators({ ...chartIndicators, volSwingHighs: { ...chartIndicators.volSwingHighs, enabled: !chartIndicators.volSwingHighs.enabled } })} /><span className="sw"></span>Vol Swings</label>
                </div>
              </div>
              {/* Panel Order */}
              <div className="panel-reorder-section"><div className="ind-section-title">Sub Panels</div>
                {panelOrder.map(pk => { const labels: Record<string, string> = { vol: 'Volume', macd: 'MACD', rsi: 'RSI' }; const sk = pk === 'vol' ? 'volMA' : pk; const en = (chartIndicators as Record<string, unknown>)[sk] as { enabled: boolean }; return (
                  <div key={pk} className="panel-reorder-item">
                    <span className="drag-handle">&#9776;</span><span className="panel-name">{labels[pk]}</span>
                    <label className="panel-toggle"><input type="checkbox" checked={en?.enabled} onChange={() => { const ni = { ...chartIndicators }; (ni as Record<string, unknown>)[sk] = { ...(ni as Record<string, unknown>)[sk] as object, enabled: !en?.enabled }; store.setChartIndicators(ni as typeof chartIndicators); }} /><span className="sw2"></span></label>
                  </div>
                ); })}
              </div>
            </div>
            <button className="ind-reset" onClick={() => store.resetIndDefaults()}>RESET DEFAULTS</button>
          </div>
        </div>
      </div>
    </div>
  );
}
