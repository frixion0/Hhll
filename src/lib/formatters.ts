// === Volume Formatting ===
export function formatVol(v: number | undefined | null): string {
  if (!v) return '0';
  if (v >= 1e9) return (v / 1e9).toFixed(1) + 'B';
  if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M';
  return Math.round(v).toLocaleString();
}

// === Price Formatting ===
export function formatPrice(p: number): string {
  if (p < 1) return '$' + p.toFixed(5);
  if (p < 100) return '$' + p.toFixed(3);
  return '$' + p.toLocaleString();
}

// === Chart Price Axis Formatting ===
export function fpa(p: number): string {
  if (p < 1) return p.toFixed(5);
  if (p < 100) return p.toFixed(3);
  if (p < 10000) return p.toFixed(1);
  return p.toLocaleString();
}

// === Candle Countdown ===
export function getCandleCountdown(iv: string): string {
  if (!iv) return '';
  const m: Record<string, number> = {
    '1m': 60000, '5m': 300000, '15m': 900000, '1h': 3600000,
    '4h': 14400000, '1d': 86400000, '1w': 604800000, '1M': 2592000000,
  };
  const cm = m[iv] || 3600000;
  const now = Date.now();
  const remaining = cm - (now % cm);
  const r = remaining <= 0 ? cm : remaining;
  const min = Math.floor(r / 60000);
  const sec = Math.floor((r % 60000) / 1000);
  return (min < 10 ? '0' : '') + min + ':' + (sec < 10 ? '0' : '') + sec;
}

// === Hex to RGBA ===
export function hexToRgba(hex: string, a: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${a})`;
}

// === Volume formatting for chart info ===
export function formatChartVol(v: number): string {
  if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K';
  return Math.round(v).toString();
}

// === Timestamp label for chart ===
export function getTimeLabel(t: number, iv: string): string {
  const d = new Date(t);
  if (iv === '1d') return (d.getMonth() + 1) + '/' + d.getDate();
  if (iv === '1h' || iv === '4h') return d.getHours() + ':00';
  if (iv === '1w') {
    const dn = new Date();
    const dow = dn.getDay();
    return '+' + (7 - dow) + 'd';
  }
  if (iv === '1M') {
    const dt2 = new Date();
    const day = dt2.getDate();
    const daysIn = new Date(dt2.getFullYear(), dt2.getMonth() + 1, 0).getDate();
    return '+' + (daysIn - day + 1) + 'd';
  }
  return d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
}

// === Full datetime for tooltip ===
export function getFullTimeLabel(t: number): string {
  const d = new Date(t);
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
}

// === Markdown formatting for AI ===
export function formatMarkdown(text: string): string {
  let s = text.replace(/\*\*(.*?)\*\*/g, '<span class="ai-bold">$1</span>');
  s = s.replace(/\*(.*?)\*/g, '<i>$1</i>');
  s = s.replace(/\n/g, '<br>');
  return s;
}
