import { NextRequest, NextResponse } from 'next/server';
import { unifiedMtfValidationEngine } from '@/lib/unifiedMtfValidationEngine';
import type { CurrencyPair, TimeFrame } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const symbol = (searchParams.get('symbol') || 'EUR/USD') as CurrencyPair;
    const timeframe = (searchParams.get('timeframe') || '1h') as TimeFrame;
    const result = unifiedMtfValidationEngine.evaluateAndGate(symbol, timeframe);
    return NextResponse.json({ success: true, data: result });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to compute unified MTF validation' },
      { status: 500 }
    );
  }
}
