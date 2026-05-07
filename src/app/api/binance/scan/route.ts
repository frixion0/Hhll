import { NextRequest, NextResponse } from 'next/server';

const BINANCE_FAPI = 'https://fapi.binance.com/fapi/v1';

interface ScanRequest {
  symbols: string[];
  timeframes: string[];
}

interface ScanResult {
  symbol: string;
  timeframe: string;
  pct: number;
  volume: number;
  openPrice: number;
  avgDVol?: number;
}

export async function POST(request: NextRequest) {
  try {
    const body: ScanRequest = await request.json();
    const { symbols = [], timeframes = [] } = body;

    if (!symbols.length || !timeframes.length) {
      return NextResponse.json({ error: 'Missing symbols or timeframes' }, { status: 400 });
    }

    // Limit batch size to prevent timeout
    const maxSymbols = Math.min(symbols.length, 150);
    const batchSymbols = symbols.slice(0, maxSymbols);
    const results: ScanResult[] = [];

    // Process timeframes sequentially, symbols in parallel batches
    const intervalMap: Record<string, string> = { '1mo': '1M', '1w': '1w', '1h': '1h', '15m': '15m', '5m': '5m' };
    for (const tf of timeframes) {
      const binanceInterval = intervalMap[tf] || tf;
      const batchSize = 10;
      for (let i = 0; i < batchSymbols.length; i += batchSize) {
        const batch = batchSymbols.slice(i, i + batchSize);
        const promises = batch.map(async (sym) => {
          try {
            const url = `${BINANCE_FAPI}/klines?symbol=${sym}USDT&interval=${binanceInterval}&limit=2`;
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 8000);
            const res = await fetch(url, { signal: controller.signal });
            clearTimeout(timeout);

            if (!res.ok) return null;

            const weightHeader = res.headers.get('x-mbx-used-weight-1m');
            if (weightHeader) {
              const w = parseInt(weightHeader);
              if (w > 2200) {
                await new Promise(r => setTimeout(r, 2000));
              }
            }

            const data = await res.json();
            if (!Array.isArray(data) || data.length === 0) return null;

            // Use the most recent completed kline (second to last if current is forming)
            const k = data.length >= 2 ? data[data.length - 2] : data[0];
            const openPrice = parseFloat(k[1] as string);
            const closePrice = parseFloat(k[4] as string);
            const volume = parseFloat(k[5] as string);
            const pct = openPrice > 0 ? ((closePrice - openPrice) / openPrice) * 100 : 0;

            return {
              symbol: sym,
              timeframe: tf,
              pct: Math.round(pct * 100) / 100,
              volume,
              openPrice,
            } as ScanResult;
          } catch {
            return null;
          }
        });

        const batchResults = await Promise.all(promises);
        results.push(...batchResults.filter((r): r is ScanResult => r !== null));

        if (i + batchSize < batchSymbols.length) {
          await new Promise(r => setTimeout(r, 200));
        }
      }
    }

    // Fetch 1d klines for avg daily volume calculation
    try {
      const batchSize = 10;
      for (let i = 0; i < batchSymbols.length; i += batchSize) {
        const batch = batchSymbols.slice(i, i + batchSize);
        const promises = batch.map(async (sym) => {
          try {
            const url = `${BINANCE_FAPI}/klines?symbol=${sym}USDT&interval=1d&limit=7`;
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 8000);
            const res = await fetch(url, { signal: controller.signal });
            clearTimeout(timeout);
            if (!res.ok) return null;
            const data = await res.json();
            if (!Array.isArray(data) || data.length === 0) return null;
            let totalVol = 0;
            for (const k of data) {
              totalVol += parseFloat(k[5] as string) || 0;
            }
            return { symbol: sym, avgDVol: Math.round(totalVol / data.length) };
          } catch {
            return null;
          }
        });
        const batchResults = await Promise.all(promises);
        for (const r of batchResults) {
          if (r) {
            const existing = results.find(x => x.symbol === r.symbol);
            if (existing) {
              existing.avgDVol = r.avgDVol;
            } else {
              results.push({
                symbol: r.symbol,
                timeframe: '1d',
                pct: 0,
                volume: 0,
                openPrice: 0,
                avgDVol: r.avgDVol,
              });
            }
          }
        }
        if (i + batchSize < batchSymbols.length) {
          await new Promise(r => setTimeout(r, 200));
        }
      }
    } catch {}

    return NextResponse.json({ results, scanned: batchSymbols.length });
  } catch (error) {
    console.error('Scan error:', error);
    return NextResponse.json({ error: 'Scan failed' }, { status: 500 });
  }
}
