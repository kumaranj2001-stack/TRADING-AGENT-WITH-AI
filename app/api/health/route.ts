import { NextResponse } from 'next/server';
import { unifiedEventBus } from '@/lib/unifiedEventBus';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const metrics = unifiedEventBus.getMetrics();
  return NextResponse.json({
    status: 'healthy',
    system: 'Qri Trader 24-Agent Synchronized Trading Swarm & Event-Driven Bus',
    version: '3.0.0',
    deployment: 'Vercel Serverless & Cloud Firestore Sync',
    roles: [
      'technical_analyst',
      'fundamental_analyst',
      'forex_analyst',
      'news_analyst',
      'order_flow_specialist',
      'candlestick_specialist',
      'risk_manager',
      'chief_reviewer'
    ],
    synchronizedAgentsCount: metrics.synchronizedAgentsCount,
    eventBusMetrics: metrics,
    monitoredFinancialSources: 38,
    coverage: [
      'Forex Majors & Crosses',
      'Precious Metals (Gold, Silver, Platinum)',
      'Energy & Commodities (WTI Crude, Brent, Copper)',
      'Indian Equities (NSE NIFTY 50, BANK NIFTY)'
    ],
    timestamp: new Date().toISOString(),
  });
}
