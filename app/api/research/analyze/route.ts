import { NextRequest, NextResponse } from 'next/server';
import { researchEngineOrchestrator } from '@/lib/research/ResearchEngineOrchestrator';
import { ChartLiveContext } from '@/lib/research/types';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { BASE_PRICES } from '@/lib/marketData';
import { CurrencyPair, TimeFrame } from '@/lib/types';
import { geminiBackendClient } from '@/lib/ai/GeminiBackendClient';
import { geminiStructureReasoningEngine } from '@/lib/ai/GeminiStructureReasoningEngine';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_TF: TimeFrame[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

async function hydrateCanonicalFeed(symbol: string, timeframe: string) {
  if (symbol in BASE_PRICES) {
    const pair = symbol as CurrencyPair;
    const tf: TimeFrame = VALID_TF.includes(timeframe as TimeFrame) ? (timeframe as TimeFrame) : '1h';
    try {
      const { candles } = await RealMarketDataService.fetchRealLiveCandles(pair, tf, 60);
      if (candles.length > 0) {
        LiveMarketFeedManager.setCanonicalFeed(pair, tf, candles);
      }
    } catch {}
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const symbol = searchParams.get('symbol') || 'NVDA';
    const timeframe = searchParams.get('timeframe') || '1h';

    await hydrateCanonicalFeed(symbol, timeframe);
    const report = await researchEngineOrchestrator.executeFullAnalysis(symbol, undefined, timeframe);

    const geminiResearch = await geminiBackendClient.synthesizeResearchReport({
      symbol: report.symbol,
      timeframe,
      livePrice: report.brief.pricing.currentPrice,
      signal: report.signal,
      grade: report.grade,
      compositeScore: report.compositeScore,
      entry: report.technical.tradePlan.entryZone.min,
      stopLoss: report.technical.tradePlan.stopLoss.price,
      takeProfit1: report.technical.tradePlan.target1.price,
      fallbackThesis: report.thesis.executiveThesis || '',
    });

    if (geminiResearch.geminiPowered) {
      report.thesis.executiveThesis = geminiResearch.data.executiveThesis;
    }

    const structureParity = geminiStructureReasoningEngine.peekSynchronizedEvaluation(
      report.symbol,
      (VALID_TF.includes(timeframe as TimeFrame) ? timeframe : '1h') as TimeFrame
    );

    return NextResponse.json({
      success: true,
      symbol: report.symbol,
      report,
      structureParity,
      geminiTelemetry: {
        geminiPowered: geminiResearch.geminiPowered,
        model: geminiResearch.model,
        interactionId: geminiResearch.interactionId,
        latencyMs: geminiResearch.latencyMs,
        usage: geminiResearch.usage,
        insights: geminiResearch.data,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Failed to execute full analysis' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const symbol: string = body?.symbol || 'NVDA';
    const timeframe: string = body?.timeframe || body?.chartContext?.timeframe || '1h';
    const chartContext: ChartLiveContext | undefined = body?.chartContext;

    await hydrateCanonicalFeed(symbol, timeframe);
    const report = await researchEngineOrchestrator.executeFullAnalysis(symbol, chartContext, timeframe);

    const geminiResearch = await geminiBackendClient.synthesizeResearchReport({
      symbol: report.symbol,
      timeframe,
      livePrice: report.brief.pricing.currentPrice,
      signal: report.signal,
      grade: report.grade,
      compositeScore: report.compositeScore,
      entry: report.technical.tradePlan.entryZone.min,
      stopLoss: report.technical.tradePlan.stopLoss.price,
      takeProfit1: report.technical.tradePlan.target1.price,
      fallbackThesis: report.thesis.executiveThesis || '',
    });

    if (geminiResearch.geminiPowered) {
      report.thesis.executiveThesis = geminiResearch.data.executiveThesis;
    }

    const structureParity = geminiStructureReasoningEngine.peekSynchronizedEvaluation(
      report.symbol,
      (VALID_TF.includes(timeframe as TimeFrame) ? timeframe : '1h') as TimeFrame
    );

    return NextResponse.json({
      success: true,
      symbol: report.symbol,
      report,
      structureParity,
      geminiTelemetry: {
        geminiPowered: geminiResearch.geminiPowered,
        model: geminiResearch.model,
        interactionId: geminiResearch.interactionId,
        latencyMs: geminiResearch.latencyMs,
        usage: geminiResearch.usage,
        insights: geminiResearch.data,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || 'Failed to execute full analysis' },
      { status: 500 }
    );
  }
}
