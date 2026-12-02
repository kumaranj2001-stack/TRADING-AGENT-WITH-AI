import { NextRequest } from 'next/server';
import { visionAtlasEngine } from '@/lib/visionAtlasEngine';
import { MarketSessionManager } from '@/lib/marketSessionManager';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { CurrencyPair, TimeFrame } from '@/lib/types';
import { BASE_PRICES } from '@/lib/marketData';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawSymbol = searchParams.get('symbol') || searchParams.get('pair') || 'XAU/USD';
  const rawTf = searchParams.get('timeframe') || '1h';
  const clientFrozen = searchParams.get('frozen') === '1';

  const symbol: CurrencyPair = (rawSymbol in BASE_PRICES) ? (rawSymbol as CurrencyPair) : 'XAU/USD';
  const timeframe: TimeFrame = (['1m', '5m', '15m', '1h', '4h', '1d'].includes(rawTf)) ? (rawTf as TimeFrame) : '1h';
  const frozen = clientFrozen || MarketSessionManager.isMarketFrozen(symbol);

  const encoder = new TextEncoder();
  let closed = false;
  let loopTimer: ReturnType<typeof setTimeout> | null = null;
  let maxLifeTimer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    closed = true;
    if (loopTimer) {
      clearTimeout(loopTimer);
      loopTimer = null;
    }
    if (maxLifeTimer) {
      clearTimeout(maxLifeTimer);
      maxLifeTimer = null;
    }
  };

  const stream = new ReadableStream({
    async start(controller) {
      // 1. Send immediate live TradingView-synced snapshot
      try {
        const { candles } = await RealMarketDataService.fetchRealLiveCandles(symbol, timeframe, 60);
        if (!closed) {
          LiveMarketFeedManager.setCanonicalFeed(symbol, timeframe, candles);
          const initialPayload = visionAtlasEngine.generateAnalysisPayload(symbol, timeframe, candles);
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({
              type: 'SNAPSHOT',
              isFrozen: frozen,
              payload: initialPayload,
              timestamp: Date.now(),
            })}\n\n`)
          );
        }
      } catch (err) {
        console.error('Vision Atlas SSE initial snapshot error:', err);
      }

      if (frozen) {
        req.signal.addEventListener('abort', () => {
          cleanup();
          try { controller.close(); } catch {}
        });
        return;
      }

      // 2. Continuous 1-second live TradingView-backed streaming pipeline (sequential async guard)
      const scheduleTick = () => {
        if (closed || MarketSessionManager.isMarketFrozen(symbol)) return;
        loopTimer = setTimeout(async () => {
          if (closed || MarketSessionManager.isMarketFrozen(symbol)) return;
          try {
            const { candles } = await RealMarketDataService.fetchRealLiveCandles(symbol, timeframe, 60);
            if (closed) return;
            LiveMarketFeedManager.setCanonicalFeed(symbol, timeframe, candles);
            const tick = visionAtlasEngine.generateLiveStreamTick(symbol, timeframe, candles);
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(tick)}\n\n`)
            );
          } catch {
            cleanup();
            try { controller.close(); } catch {}
            return;
          }
          scheduleTick();
        }, 1000);
      };

      scheduleTick();

      maxLifeTimer = setTimeout(() => {
        cleanup();
        try {
          controller.enqueue(encoder.encode('retry: 1000\n\n'));
          controller.close();
        } catch {}
      }, 50000);

      // Handle client disconnect
      req.signal.addEventListener('abort', () => {
        cleanup();
        try { controller.close(); } catch {}
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
