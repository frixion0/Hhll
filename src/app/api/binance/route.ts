import { NextRequest, NextResponse } from 'next/server';

const BINANCE_FAPI = 'https://fapi.binance.com/fapi/v1';

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const endpoint = searchParams.get('endpoint') || '';

  if (!endpoint) {
    return NextResponse.json({ error: 'Missing endpoint parameter' }, { status: 400 });
  }

  try {
    const params = new URLSearchParams();
    for (const [key, value] of searchParams.entries()) {
      if (key !== 'endpoint') params.set(key, value);
    }

    const url = `${BINANCE_FAPI}/${endpoint}${params.toString() ? '?' + params.toString() : ''}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'Accept': 'application/json' },
    });

    clearTimeout(timeout);

    if (!res.ok) {
      return NextResponse.json(
        { error: `Binance API error: ${res.status}` },
        { status: res.status }
      );
    }

    const data = await res.json();

    const headers = new Headers();
    const usedWeight = res.headers.get('x-mbx-used-weight-1m');
    if (usedWeight) headers.set('x-mbx-used-weight', usedWeight);

    return NextResponse.json(data, { headers });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return NextResponse.json({ error: 'Request timeout' }, { status: 504 });
    }
    console.error('Binance proxy error:', error);
    return NextResponse.json({ error: 'Failed to fetch from Binance' }, { status: 500 });
  }
}
