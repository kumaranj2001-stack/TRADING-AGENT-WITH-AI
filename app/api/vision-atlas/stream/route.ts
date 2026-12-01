import { NextRequest } from 'next/server';
import { visionAtlasEngine } from '@/lib/visionAtlasEngine';
import { MarketSessionManager } from '@/lib/marketSessionManager';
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

  const stream = new ReadableStream({
    start(controller) {
      // 1. Send immediate verified snapshot (0ms initial latency)
      try {
        const initialPayload = visionAtlasEngine.generateAnalysisPayload(symbol, timeframe);
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({
            type: 'SNAPSHOT',
            isFrozen: frozen,
            payload: initialPayload,
            timestamp: Date.now(),
          })}\n\n`)
        );
      } catch (err) {
        console.error('Vision Atlas SSE initial snapshot error:', err);
      }

      if (frozen) {
        req.signal.addEventListener('abort', () => {
          try { controller.close(); } catch {}
        });
        return;
      }

      // 2. Continuous high-frequency real-time streaming pipeline (450ms cadence)
      const interval = setInterval(() => {
        if (MarketSessionManager.isMarketFrozen(symbol)) return;
        try {
          const tick = visionAtlasEngine.generateLiveStreamTick(symbol, timeframe);
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(tick)}\n\n`)
          );
        } catch (err) {
          clearInterval(interval);
          try {
            controller.close();
          } catch {}
        }
      }, 450);

      const maxLifeTimer = setTimeout(() => {
        clearInterval(interval);
        try {
          controller.enqueue(encoder.encode('retry: 1200\n\n'));
          controller.close();
        } catch {}
      }, 50000);

      // Handle client disconnect
      req.signal.addEventListener('abort', () => {
        clearTimeout(maxLifeTimer);
        clearInterval(interval);
      });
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
