// === Core Data Types ===

export interface CryptoPair {
  symbol: string;
  price: number;
  vol24h: number;
  '24h': number;
  o5m: number | null;
  o15m: number | null;
  o1h: number | null;
  o1w: number | null;
  o1mo: number | null;
  v5m: number;
  v15m: number;
  v1h: number;
  '5m': number;
  '15m': number;
  '1h': number;
  '1w': number;
  '1mo': number;
  avgDVol: number;
  sqz: {
    '5m': boolean;
    '15m': boolean;
    '1h': boolean;
    '1d': boolean;
    d50: boolean;
  };
  _scanned: boolean;
}

export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

// === Indicator Settings ===

export interface EmaSetting {
  enabled: boolean;
  period: number;
  color: string;
  style: number;
  width: number;
}

export interface DonchianSetting {
  enabled: boolean;
  period: number;
  color: string;
  style: number;
  fill: boolean;
  showMid: boolean;
  width: number;
}

export interface BollingerSetting {
  enabled: boolean;
  period: number;
  mult: number;
  color: string;
  style: number;
  fill: boolean;
  width: number;
}

export interface MacdSetting {
  enabled: boolean;
  fast: number;
  slow: number;
  signal: number;
  macdColor: string;
  signalColor: string;
  histP: string;
  histN: string;
  style: number;
  width: number;
}

export interface RsiSetting {
  enabled: boolean;
  period: number;
  ob: number;
  os: number;
  color: string;
  style: number;
  width: number;
}

export interface VolMASetting {
  enabled: boolean;
  period: number;
  color: string;
  style: number;
  width: number;
}

export interface HvLineSetting {
  enabled: boolean;
  color: string;
  style: number;
  width: number;
}

export interface WhaleSetting {
  enabled: boolean;
  volLength: number;
  volMultiplier: number;
  bodyMultiplier: number;
  atrLength: number;
  useATR: boolean;
  buyColor: string;
  sellColor: string;
  bgColor: boolean;
}

export interface VolSwingHighsSetting {
  enabled: boolean;
  leftBars: number;
  rightBars: number;
  top1Color: string;
  top2Color: string;
  top3Color: string;
  width: number;
}

export interface SwingHLSetting {
  enabled: boolean;
  leftBars: number;
  rightBars: number;
  highColor: string;
  lowColor: string;
  lineWidth: number;
}

export interface HHLHSetting {
  enabled: boolean;
  leftBars: number;
  rightBars: number;
  showSupRes: boolean;
  supColor: string;
  resColor: string;
  lineStyle: number;
  lineWidth: number;
  showLabels: boolean;
  lineExtension: number;
  hhColor: string;
  hlColor: string;
  lhColor: string;
  llColor: string;
}

export interface IndicatorSettings {
  ema: [EmaSetting, EmaSetting, EmaSetting];
  donchian: DonchianSetting;
  donchian2: DonchianSetting;
  bollinger: BollingerSetting;
  macd: MacdSetting;
  rsi: RsiSetting;
  volMA: VolMASetting;
  hvLine: HvLineSetting;
  lvLine: HvLineSetting;
  whale: WhaleSetting;
  volSwingHighs: VolSwingHighsSetting;
  swingHL: SwingHLSetting;
  hhll: HHLHSetting;
}

// === Indicator Calculated Data ===

export interface IndicatorData {
  ema: number[][];
  volMA: (number | null)[];
  rsi: number[];
  donchU: (number | null)[];
  donchL: (number | null)[];
  donchM: (number | null)[];
  donchU2: (number | null)[];
  donchL2: (number | null)[];
  donchM2: (number | null)[];
  bbU: (number | null)[];
  bbL: (number | null)[];
  bbM: (number | null)[];
  macdLine: (number | null)[];
  macdSignal: (number | null)[];
  macdHist: (number | null)[];
  whaleBuy: boolean[];
  whaleSell: boolean[];
  volSwingHighs: {
    h1: number | null;
    h2: number | null;
    h3: number | null;
    b1: number | null;
    b2: number | null;
    b3: number | null;
    v1: number;
    v2: number;
    v3: number;
  };
  swingHL: {
    high: { index: number; price: number } | null;
    low: { index: number; price: number } | null;
  };
  hhll: {
    hh: number[];
    hl: number[];
    lh: number[];
    ll: number[];
    support: (number | null)[];
    resistance: (number | null)[];
    trend: number[];
  };
}

// === Chart State ===

export interface ChartGesture {
  mode: string | null;
  startTime: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  velocityX: number;
  longPressTimer: ReturnType<typeof setTimeout> | null;
  crosshairActive: boolean;
  pinchStartDist: number;
  pinchStartZoom: number;
  pinchStartOffset: number;
  pinchFrac: number;
  lastTapTime: number;
  lastTapX: number;
  momentumRAF: number | null;
  lastMoveTime: number;
  moved: boolean;
  priceAuto: boolean;
  priceZoom: number;
  resetBtn: { x: number; y: number; r: number } | null;
  isTouch: boolean;
  priceOffset: number;
}

// === Customization ===

export type ColumnKey = 'rank' | 'symbol' | 'price' | '5m' | '15m' | '1h' | '1w' | '1mo' | '24h' | 'tfVol' | 'vol24h' | 'avgVol' | 'action';

export type Timeframe = '5m' | '15m' | '1h' | '1w' | '1mo' | '24h';

export type ChartInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d' | '1w' | '1M';

export interface CustomizationSettings {
  columnOrder: ColumnKey[];
  columnVisibility: Record<ColumnKey, boolean>;
  viewBtnOrder: string[];
  tfBtnOrder: Timeframe[];
}

// === AI Chat ===

export interface AiMessage {
  role: 'system' | 'user' | 'ai';
  content: string;
}

// === Badge Data ===

export interface BadgeData {
  badges: string;
  isGolden: boolean;
}

// === Column Definition ===

export interface ColumnDef {
  class: string;
  label: string;
  align: 'left' | 'right';
  width: string;
  tf?: string;
  color?: string;
  sticky?: boolean;
}
