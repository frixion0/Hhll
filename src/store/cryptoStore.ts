import { create } from 'zustand';
import type {
  CryptoPair, Candle, IndicatorSettings, IndicatorData,
  ColumnKey, Timeframe, ChartInterval, CustomizationSettings,
  ChartGesture, AiMessage,
} from '@/lib/types';
import { DEF_IND, DEFAULT_COLUMN_ORDER, DEFAULT_COLUMN_VISIBILITY, DEFAULT_VIEW_BTN_ORDER, DEFAULT_TF_BTN_ORDER, DEFAULT_PANEL_ORDER } from '@/lib/constants';
import { createEmptyIndicatorData } from '@/lib/indicators';

// === Storage helpers ===
function deepMerge<T extends Record<string, unknown>>(target: T, source: T): T {
  const result = { ...target } as Record<string, unknown>;
  for (const key of Object.keys(source)) {
    const sv = source[key];
    const tv = target[key];
    if (sv && typeof sv === 'object' && !Array.isArray(sv) && tv && typeof tv === 'object' && !Array.isArray(tv)) {
      result[key] = deepMerge(tv as Record<string, unknown>, sv as Record<string, unknown>);
    } else if (!(key in target)) {
      result[key] = sv;
    }
  }
  return result as T;
}
function loadJSON<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const s = localStorage.getItem(key);
    if (s) {
      const parsed = JSON.parse(s);
      if (typeof parsed === 'object' && parsed !== null && typeof fallback === 'object' && fallback !== null) {
        return deepMerge(parsed, fallback as Record<string, unknown>);
      }
      return parsed;
    }
  } catch {}
  return fallback;
}
function saveJSON(key: string, data: unknown) {
  if (typeof window === 'undefined') return;
  try { localStorage.setItem(key, JSON.stringify(data)); } catch {}
}
function loadSet(key: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const arr = JSON.parse(localStorage.getItem(key) || '[]');
    return new Set<string>(arr);
  } catch { return new Set(); }
}

// === Crypto Store Interface ===
interface CryptoStore {
  // Data
  pairs: Record<string, CryptoPair>;
  watchlist: Set<string>;
  rankBy: Timeframe;
  searchQuery: string;

  // Customization
  custom: CustomizationSettings;

  // Chart state
  chartOpen: boolean;
  chartSym: string | null;
  chartInterval: ChartInterval;
  chartCandles: Candle[];
  chartZoom: number;
  chartOffset: number;
  chartIndicators: IndicatorSettings;
  chartIndData: IndicatorData;
  panelOrder: string[];

  // UI state
  indPanelOpen: boolean;
  aiPanelOpen: boolean;
  customPanelOpen: boolean;
  activeView: 'screener' | 'watchlist';
  tableFontSize: number;

  // AI
  aiChatHistory: AiMessage[];

  // Network
  wsAlive: boolean;
  restWeightUsed: number;
  restPaused: boolean;
  restPauseUntil: number;
  isSyncing: boolean;
  scanStatus: string;

  // === Actions ===
  setPairs: (pairs: Record<string, CryptoPair>) => void;
  updatePair: (key: string, data: Partial<CryptoPair>) => void;
  getOrCreatePair: (symbol: string) => CryptoPair;
  setSearchQuery: (q: string) => void;
  setRankBy: (tf: Timeframe) => void;
  toggleWatch: (sym: string) => void;

  // Customization
  loadCustomSettings: () => void;
  saveCustomSettings: () => void;
  resetCustomDefaults: () => void;
  toggleColumnVisibility: (key: ColumnKey) => void;
  moveColumn: (fromIndex: number, toIndex: number) => void;

  // Chart
  openChart: (sym: string) => void;
  closeChart: () => void;
  setChartInterval: (iv: ChartInterval) => void;
  setCandles: (candles: Candle[]) => void;
  setChartZoom: (zoom: number) => void;
  setChartOffset: (offset: number) => void;
  setChartIndicators: (settings: IndicatorSettings) => void;
  resetIndDefaults: () => void;

  // UI
  setIndPanelOpen: (open: boolean) => void;
  setAiPanelOpen: (open: boolean) => void;
  setCustomPanelOpen: (open: boolean) => void;
  setActiveView: (view: 'screener' | 'watchlist') => void;
  setTableFontSize: (size: number) => void;

  // AI
  setAiChatHistory: (history: AiMessage[]) => void;

  // Network
  setWsAlive: (alive: boolean) => void;
  setRestWeightUsed: (w: number) => void;
  setRestPaused: (paused: boolean) => void;
  setRestPauseUntil: (until: number) => void;
  setIsSyncing: (syncing: boolean) => void;
  setScanStatus: (status: string) => void;
}

function createDefaultPair(symbol: string, price: number, vol24h: number, pct24h: number): CryptoPair {
  return {
    symbol, price, vol24h, '24h': pct24h,
    o5m: null, o15m: null, o1h: null, o1w: null, o1mo: null,
    v5m: 0, v15m: 0, v1h: 0,
    '5m': 0, '15m': 0, '1h': 0, '1w': 0, '1mo': 0,
    avgDVol: 0,
    sqz: { '5m': false, '15m': false, '1h': false, '1d': false, d50: false },
    _scanned: false,
  };
}

export const useCryptoStore = create<CryptoStore>((set, get) => ({
  pairs: {},
  watchlist: loadSet('sq_watchlist'),
  rankBy: '15m',
  searchQuery: '',

  custom: {
    columnOrder: DEFAULT_COLUMN_ORDER,
    columnVisibility: { ...DEFAULT_COLUMN_VISIBILITY },
    viewBtnOrder: [...DEFAULT_VIEW_BTN_ORDER],
    tfBtnOrder: [...DEFAULT_TF_BTN_ORDER],
  },

  chartOpen: false,
  chartSym: null,
  chartInterval: '1d',
  chartCandles: [],
  chartZoom: 150,
  chartOffset: 0,
  chartIndicators: (() => {
    const cached = loadJSON('sq_ind4', DEF_IND);
    // Migration: force HHLL defaults when cached settings are from old version (missing lineExtension or color fields)
    if (!cached.hhll || cached.hhll.lineExtension === undefined || cached.hhll.hhColor === undefined) {
      const migrated = { ...cached, hhll: { ...DEF_IND.hhll, enabled: cached.hhll?.enabled ?? false } };
      saveJSON('sq_ind4', migrated);
      return migrated;
    }
    return cached;
  })(),
  chartIndData: createEmptyIndicatorData(),
  panelOrder: loadJSON('sq_panelOrder', [...DEFAULT_PANEL_ORDER]) || [...DEFAULT_PANEL_ORDER],

  indPanelOpen: false,
  aiPanelOpen: false,
  customPanelOpen: false,
  activeView: 'screener',
  tableFontSize: 13,

  aiChatHistory: [],

  wsAlive: false,
  restWeightUsed: 0,
  restPaused: false,
  restPauseUntil: 0,
  isSyncing: false,
  scanStatus: 'Initializing...',

  // === Data Actions ===
  setPairs: (pairs) => set({ pairs }),

  updatePair: (key, data) => set((state) => ({
    pairs: { ...state.pairs, [key]: { ...state.pairs[key], ...data } as CryptoPair },
  })),

  getOrCreatePair: (symbol) => {
    const state = get();
    const key = symbol + 'USDT';
    if (state.pairs[key]) return state.pairs[key];
    const pair = createDefaultPair(symbol, 0, 0, 0);
    set((s) => ({ pairs: { ...s.pairs, [key]: pair } }));
    return pair;
  },

  setSearchQuery: (q) => set({ searchQuery: q }),
  setRankBy: (tf) => set({ rankBy: tf }),

  toggleWatch: (sym) => {
    const wl = new Set(get().watchlist);
    if (wl.has(sym)) wl.delete(sym); else wl.add(sym);
    saveJSON('sq_watchlist', Array.from(wl));
    set({ watchlist: wl });
  },

  // === Customization ===
  loadCustomSettings: () => {
    try {
      const s = localStorage.getItem('sq_custom');
      if (s) {
        const d = JSON.parse(s);
        set((state) => ({
          custom: {
            columnOrder: (d.columnOrder || DEFAULT_COLUMN_ORDER).filter((c: string) => DEFAULT_COLUMN_ORDER.includes(c as ColumnKey)),
            columnVisibility: { ...DEFAULT_COLUMN_VISIBILITY, ...d.columnVisibility },
            viewBtnOrder: (d.viewBtnOrder || DEFAULT_VIEW_BTN_ORDER).filter((b: string) => DEFAULT_VIEW_BTN_ORDER.includes(b)),
            tfBtnOrder: (d.tfBtnOrder || DEFAULT_TF_BTN_ORDER).filter((t: string) => DEFAULT_TF_BTN_ORDER.includes(t as Timeframe)),
          },
        }));
      }
    } catch {}
  },

  saveCustomSettings: () => {
    saveJSON('sq_custom', get().custom);
  },

  resetCustomDefaults: () => {
    const defaults = {
      columnOrder: [...DEFAULT_COLUMN_ORDER],
      columnVisibility: { ...DEFAULT_COLUMN_VISIBILITY },
      viewBtnOrder: [...DEFAULT_VIEW_BTN_ORDER],
      tfBtnOrder: [...DEFAULT_TF_BTN_ORDER],
    };
    saveJSON('sq_custom', defaults);
    set({ custom: defaults });
  },

  toggleColumnVisibility: (key) => {
    const custom = { ...get().custom };
    custom.columnVisibility = { ...custom.columnVisibility, [key]: !custom.columnVisibility[key] };
    saveJSON('sq_custom', custom);
    set({ custom });
  },

  moveColumn: (fromIndex, toIndex) => {
    const custom = { ...get().custom };
    const order = [...custom.columnOrder];
    const [moved] = order.splice(fromIndex, 1);
    order.splice(toIndex, 0, moved);
    custom.columnOrder = order;
    saveJSON('sq_custom', custom);
    set({ custom });
  },

  // === Chart ===
  openChart: (sym) => set({
    chartOpen: true, chartSym: sym, chartInterval: '1d',
    chartCandles: [], chartZoom: 150, chartOffset: 0,
    chartIndData: createEmptyIndicatorData(),
    aiPanelOpen: false, aiChatHistory: [],
  }),

  closeChart: () => set({
    chartOpen: false, chartSym: null, chartCandles: [],
    chartIndData: createEmptyIndicatorData(),
    indPanelOpen: false, aiPanelOpen: false, aiChatHistory: [],
  }),

  setChartInterval: (iv) => set({
    chartInterval: iv, chartCandles: [], chartZoom: 150, chartOffset: 0,
    chartIndData: createEmptyIndicatorData(),
  }),

  setCandles: (candles) => set({ chartCandles: candles }),
  setChartZoom: (zoom) => set({ chartZoom: zoom }),
  setChartOffset: (offset) => set({ chartOffset: offset }),
  setChartIndicators: (settings) => {
    saveJSON('sq_ind4', settings);
    set({ chartIndicators: settings });
  },

  resetIndDefaults: () => {
    saveJSON('sq_ind4', DEF_IND);
    saveJSON('sq_panelOrder', DEFAULT_PANEL_ORDER);
    set({
      chartIndicators: DEF_IND,
      panelOrder: [...DEFAULT_PANEL_ORDER],
      chartIndData: createEmptyIndicatorData(),
    });
  },

  // === UI ===
  setIndPanelOpen: (open) => set({ indPanelOpen: open }),
  setAiPanelOpen: (open) => set({ aiPanelOpen: open }),
  setCustomPanelOpen: (open) => set({ customPanelOpen: open }),
  setActiveView: (view) => set({ activeView: view }),
  setTableFontSize: (size) => set({ tableFontSize: size }),

  // === AI ===
  setAiChatHistory: (history) => set({ aiChatHistory: history }),

  // === Network ===
  setWsAlive: (alive) => set({ wsAlive: alive }),
  setRestWeightUsed: (w) => set({ restWeightUsed: w }),
  setRestPaused: (paused) => set({ restPaused: paused }),
  setRestPauseUntil: (until) => set({ restPauseUntil: until }),
  setIsSyncing: (syncing) => set({ isSyncing: syncing }),
  setScanStatus: (status) => set({ scanStatus: status }),
}));
