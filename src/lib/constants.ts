import type { IndicatorSettings, ColumnKey, Timeframe } from './types';

// === API ===
export const API_URL = 'https://fapi.binance.com/fapi/v1';
export const WS_URL = 'wss://fstream.binance.com/ws';

// === Chart ===
export const CHART_PR = 78;

export const LINE_STYLES: number[][] = [[], [6, 3], [2, 2]];

export const PRESET_COLORS = [
  '#fcd535', '#00d4aa', '#ff78f8', '#3d7eff', '#f0b90b',
  '#0ecb81', '#f6465d', '#ff6b35', '#eaecef', '#848e9c',
  '#00bcd4', '#e040fb',
];

export const DEFAULT_PANEL_ORDER = ['vol', 'macd', 'rsi'] as const;

// === Default Indicator Settings ===
export const DEF_IND: IndicatorSettings = {
  ema: [
    { enabled: true, period: 9, color: '#fcd535', style: 0, width: 1.2 },
    { enabled: true, period: 21, color: '#00d4aa', style: 0, width: 1.2 },
    { enabled: true, period: 50, color: '#ff78f8', style: 0, width: 1.2 },
  ],
  donchian: { enabled: true, period: 20, color: '#3d7eff', style: 0, fill: true, showMid: true, width: 1.5 },
  donchian2: { enabled: false, period: 50, color: '#ff6b35', style: 0, fill: false, showMid: false, width: 1 },
  bollinger: { enabled: false, period: 20, mult: 2.0, color: '#ff6b35', style: 0, fill: true, width: 1 },
  macd: { enabled: true, fast: 12, slow: 26, signal: 9, macdColor: '#3d7eff', signalColor: '#f0b90b', histP: '#0ecb81', histN: '#f6465d', style: 0, width: 1.2 },
  rsi: { enabled: true, period: 14, ob: 70, os: 30, color: '#3d7eff', style: 0, width: 1.2 },
  volMA: { enabled: true, period: 20, color: '#f0b90b', style: 0, width: 1 },
  hvLine: { enabled: true, color: '#ffd700', style: 0, width: 1.2 },
  lvLine: { enabled: true, color: '#ff6b35', style: 0, width: 1.2 },
  whale: { enabled: true, volLength: 20, volMultiplier: 2.5, bodyMultiplier: 1.5, atrLength: 14, useATR: true, buyColor: '#0ecb81', sellColor: '#f6465d', bgColor: true },
  volSwingHighs: { enabled: false, leftBars: 2, rightBars: 2, top1Color: '#00ff00', top2Color: '#ff8c00', top3Color: '#f6465d', width: 3 },
  swingHL: { enabled: false, leftBars: 2, rightBars: 2, highColor: '#00ff00', lowColor: '#0000ff', lineWidth: 3 },
  hhll: { enabled: false, leftBars: 1, rightBars: 1, showSupRes: true, supColor: '#0ecb81', resColor: '#f6465d', lineStyle: 2, lineWidth: 10, showLabels: true, lineExtension: 5, hhColor: '#0ecb81', hlColor: '#3d7eff', lhColor: '#f6465d', llColor: '#e040fb' },
};

// === Default Customization ===
export const DEFAULT_COLUMN_ORDER: ColumnKey[] = ['rank', 'symbol', 'price', '5m', '15m', '1h', '1w', '1mo', '24h', 'tfVol', 'vol24h', 'avgVol', 'action'];

export const DEFAULT_COLUMN_VISIBILITY: Record<ColumnKey, boolean> = {
  rank: true, symbol: true, price: true, '5m': true, '15m': true,
  '1h': true, '1w': true, '1mo': true, '24h': true,
  tfVol: true, vol24h: true, avgVol: true, action: true,
};

export const DEFAULT_VIEW_BTN_ORDER = ['screener', 'watchlist'];
export const DEFAULT_TF_BTN_ORDER: Timeframe[] = ['5m', '15m', '1h', '1w', '1mo', '24h'];

// === Column Definitions ===
export const COL_DEFS: Record<ColumnKey, { class: string; label: string; align: 'left' | 'right'; width: string; tf?: string; color?: string; sticky?: boolean }> = {
  rank: { class: 'col-rank', label: '#', align: 'left', width: '25px' },
  symbol: { class: 'col-sym', label: 'Symbol', align: 'left', width: '120px', sticky: true },
  price: { class: 'col-price', label: 'Price', align: 'right', width: '65px' },
  '5m': { class: 'col-pct', label: '5M%', align: 'right', width: '50px', tf: '5m' },
  '15m': { class: 'col-pct', label: '15M%', align: 'right', width: '50px', tf: '15m' },
  '1h': { class: 'col-pct', label: '1H%', align: 'right', width: '50px', tf: '1h' },
  '1w': { class: 'col-pct', label: '1W%', align: 'right', width: '50px', tf: '1w' },
  '1mo': { class: 'col-pct', label: '1MO%', align: 'right', width: '50px', tf: '1mo' },
  '24h': { class: 'col-pct', label: '24H%', align: 'right', width: '50px', tf: '24h' },
  tfVol: { class: 'col-vol', label: 'TF Vol', align: 'right', width: '55px', color: 'var(--orange)' },
  vol24h: { class: 'col-vol', label: '24H Vol', align: 'right', width: '55px', color: 'var(--orange)' },
  avgVol: { class: 'col-avol', label: 'AvgD Vol', align: 'right', width: '55px', color: 'var(--blue)' },
  action: { class: 'col-action', label: '', align: 'right', width: '28px' },
};

// === Candle interval to ms ===
export function getCandleMs(iv: string): number {
  const m: Record<string, number> = {
    '1m': 60000, '5m': 300000, '15m': 900000, '1h': 3600000,
    '4h': 14400000, '1d': 86400000, '1w': 604800000, '1M': 2592000000,
  };
  return m[iv] || 3600000;
}

// === AI ===
export const AI_SYSTEM_PROMPT = "ALWAYS respond in exactly 6 bullet points maximum. Use concise, direct language. Each point should be a short sentence or phrase.";
