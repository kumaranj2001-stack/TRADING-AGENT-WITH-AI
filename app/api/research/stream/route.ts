/**
 * app/api/research/stream/route.ts
 * High-Frequency SSE Streaming Endpoint for Chart.js (Research Engine & Universal Instruments).
 * Anchors every intra-bar stream tick strictly to live TradingView Scanner + Yahoo Finance telemetry.
 */

import { NextRequest } from 'next/server';
import { liveChartTelemetryService } from '@/lib/research/LiveChartTelemetryService';
import { MarketSessionManager } from '@/lib/marketSessionManager';
import type { CurrencyPair } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawSymbol = searchParams.get('symbol') || 'NVDA';
  const rawTf = searchParams.get('timeframe') || '1h';
  const clientFrozen = searchParams.get('frozen') === '1';

  const resolved = liveChartTelemetryService.resolveSymbol(rawSymbol);
  const symbol = resolved.symbol;
  const timeframe = rawTf.toLowerCase();

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let seq = 0;
      let isClosed = false;
      let latestTelemetry = await liveChartTelemetryService.fetchLiveChartTelemetry(symbol, timeframe);
      const isFrozen = clientFrozen || MarketSessionManager.isMarketFrozen(symbol as CurrencyPair);

      const sendFrame = (payload: any) => {
        if (isClosed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          isClosed = true;
        }
      };

      // 1. Immediate verified SNAPSHOT frame with full OHLCV bars, indicators & MT5 price scale metadata
      sendFrame({
        seq: seq++,
        type: 'SNAPSHOT',
        symbol: latestTelemetry.symbol,
        tvSymbol: latestTelemetry.tvSymbol,
        timeframe: latestTelemetry.timeframe,
        livePrice: latestTelemetry.livePrice,
        open: latestTelemetry.open,
        high: latestTelemetry.high,
        low: latestTelemetry.low,
        close: latestTelemetry.close,
        prevClose: latestTelemetry.prevClose,
        volume: latestTelemetry.volume,
        changePercent: latestTelemetry.changePercent,
        currency: latestTelemetry.currency,
        candles: latestTelemetry.recentCandles || [],
        indicatorReadings: latestTelemetry.indicatorReadings,
        priceScale: latestTelemetry.priceScale,
        source: latestTelemetry.source,
        isFrozen,
        timestamp: Date.now(),
      });

      if (isFrozen) {
        req.signal.addEventListener('abort', () => {
          isClosed = true;
          try {
            controller.close();
          } catch {}
        });
        return;
      }

      // 2. Poll authoritative live market quote & OHLCV candles from upstream (Zero Math.random jitter!)
      const quoteRefreshInterval = setInterval(async () => {
        if (isClosed) return;
        if (MarketSessionManager.isMarketFrozen(symbol as CurrencyPair)) return;
        try {
          const fresh = await liveChartTelemetryService.fetchLiveChartTelemetry(symbol, timeframe);
          latestTelemetry = fresh;
          sendFrame({
            seq: seq++,
            type: 'TICK',
            symbol: latestTelemetry.symbol,
            tvSymbol: latestTelemetry.tvSymbol,
            timeframe: latestTelemetry.timeframe,
            livePrice: latestTelemetry.livePrice,
            open: latestTelemetry.open,
            high: latestTelemetry.high,
            low: latestTelemetry.low,
            close: latestTelemetry.close,
            prevClose: latestTelemetry.prevClose,
            volume: latestTelemetry.volume,
            changePercent: latestTelemetry.changePercent,
            currency: latestTelemetry.currency,
            candles: latestTelemetry.recentCandles || [],
            indicatorReadings: latestTelemetry.indicatorReadings,
            priceScale: latestTelemetry.priceScale,
            source: latestTelemetry.source,
            isFrozen: false,
            timestamp: Date.now(),
          });
        } catch {}
      }, 3000);

      const maxLifeTimer = setTimeout(() => {
        isClosed = true;
        clearInterval(quoteRefreshInterval);
        try {
          controller.enqueue(encoder.encode('retry: 1200\n\n'));
          controller.close();
        } catch {}
      }, 50000);

      req.signal.addEventListener('abort', () => {
        isClosed = true;
        clearTimeout(maxLifeTimer);
        clearInterval(quoteRefreshInterval);
        try {
          controller.close();
        } catch {}
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
