import { NextRequest, NextResponse } from 'next/server';
import { SwarmCoordinator } from '@/lib/agents/SwarmCoordinator';
import { executionPreTradeGuards } from '@/lib/governance/ExecutionPreTradeGuards';
import { RealMarketDataService } from '@/lib/realMarketDataService';
import { LiveMarketFeedManager } from '@/lib/liveMarketFeed';
import { MarketSegment } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawSegment = searchParams.get('segment');
    const segment: MarketSegment | undefined = (
      rawSegment === 'FOREX' || 
      rawSegment === 'METALS_COMMODITIES' || 
      rawSegment === 'INDIAN_MARKET' ||
      rawSegment === 'CRYPTO_EQUITIES'
    ) ? (rawSegment as MarketSegment) : undefined;

    // Refresh authoritative live TradingView Global + India quotes before scanning multi-asset matrix
    try {
      const liveQuotes = await RealMarketDataService.fetchTradingViewQuotes();
      if (liveQuotes.size > 0) {
        LiveMarketFeedManager.updateLiveQuotes(Array.from(liveQuotes.values()));
      }
    } catch {
      // Proceed cleanly with latest canonical quotes if upstream briefly fails
    }

    const coordinator = new SwarmCoordinator();
    const opportunities = coordinator.scanAllOpportunities(segment);
    const guardsSummary = executionPreTradeGuards.evaluateAllGuards(opportunities[0]?.pair || 'XAU/USD');

    return NextResponse.json({
      success: true,
      data: {
        timestamp: new Date().toISOString(),
        segmentFilter: segment || 'ALL',
        totalPairsScanned: opportunities.length,
        opportunities,
        guardsSummary,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Opportunity scan failed' },
      { status: 500 }
    );
  }
}
