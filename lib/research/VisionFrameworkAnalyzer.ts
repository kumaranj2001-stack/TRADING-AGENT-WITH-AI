import { Candle, CurrencyPair } from '../types';
import { getAssetDecimals, liveChartTelemetryService } from './LiveChartTelemetryService';

export type VisionFrameworkId = 'ICT' | 'SMC' | 'PRICE_ACTION' | 'ELLIOTT_WAVE' | 'FUSION';
export type VisionSetupGrade = 'A+' | 'A' | 'B' | 'C';
export type VisionQualityFilter = 'A+_ONLY' | 'A+_AND_A' | 'ALL_AB';

export const ALL_VISION_FRAMEWORKS: Array<{
  id: VisionFrameworkId;
  shortLabel: string;
  label: string;
  description: string;
}> = [
  {
    id: 'ICT',
    shortLabel: 'ICT',
    label: 'ICT (Inner Circle Trader)',
    description: 'FVG imbalances, Buy/Sell-side liquidity sweeps & 0.618–0.786 OTE trigger',
  },
  {
    id: 'SMC',
    shortLabel: 'SMC',
    label: 'SMC Concept',
    description: 'Order Blocks, Break of Structure (BOS) & Change of Character (CHoCH)',
  },
  {
    id: 'PRICE_ACTION',
    shortLabel: 'Price Action',
    label: 'Price Action',
    description: 'Pin-bar/engulfing momentum candles, structural S/R flip & wick rejection',
  },
  {
    id: 'ELLIOTT_WAVE',
    shortLabel: 'Elliott Wave',
    label: 'Elliott Wave',
    description: 'Automated 5-wave impulse (W1–W5) & ABC corrective pivot projections',
  },
  {
    id: 'FUSION',
    shortLabel: 'Fusion',
    label: 'Fusion Concept',
    description: 'Multi-factor EMA-20/50 alignment, RSI momentum, ATR expansion & liquidity DNA',
  },
];

export interface VisionElliottPivot {
  index: number;
  price: number;
  label: string;
  kind: 'HIGH' | 'LOW';
}

export interface VisionFvgBox {
  direction: 'BULLISH' | 'BEARISH';
  startIndex: number;
  low: number;
  high: number;
}

export interface VisionOrderBlockBox {
  direction: 'BULLISH' | 'BEARISH';
  startIndex: number;
  low: number;
  high: number;
}

export interface VisionFrameworkSetup {
  frameworkId: VisionFrameworkId | 'UNIFIED';
  frameworkLabel: string;
  bias: 'BUY' | 'SELL' | 'NEUTRAL';
  score: number;
  grade: VisionSetupGrade;
  entryPoint: number; // Exact single price point (zero corridor)
  stopLoss: number;
  target1: number;
  target2: number;
  targetZoneMin: number;
  targetZoneMax: number;
  riskReward: number;
  rationale: string;
  confluenceTags: string[];
}

export interface VisionFrameworkEvaluationResult {
  symbol: string;
  timeframe: string;
  priceDecimals: number;
  livePrice: number;
  atr14: number;
  rsi14: number;
  combineMode: boolean;
  activeFrameworks: VisionFrameworkId[];
  qualityFilter: VisionQualityFilter;
  allEvaluated: VisionFrameworkSetup[];
  filteredSetups: VisionFrameworkSetup[];
  primarySetup: VisionFrameworkSetup | null;
  unifiedSetup: VisionFrameworkSetup | null;
  elliottPivots: VisionElliottPivot[];
  fvgBoxes: VisionFvgBox[];
  orderBlocks: VisionOrderBlockBox[];
  evaluatedAt: number;
}

function calcEma(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const k = 2 / (period + 1);
  let ema = values[0];
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

function calcRsi(closes: number[], period: number = 14): number {
  if (closes.length < period + 1) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  if (losses === 0) return 85;
  const rs = gains / period / (losses / period);
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

function calcAtr(candles: Candle[], period: number = 14): number {
  if (candles.length < 2) return 0;
  const slice = candles.slice(-Math.min(period + 1, candles.length));
  let sum = 0;
  for (let i = 1; i < slice.length; i++) {
    const cur = slice[i];
    const prev = slice[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    sum += tr;
  }
  return sum / Math.max(1, slice.length - 1);
}

function scoreToGrade(score: number, rr: number): VisionSetupGrade {
  if (score >= 84 && rr >= 2.2) return 'A+';
  if (score >= 73 && rr >= 1.7) return 'A';
  if (score >= 62 && rr >= 1.3) return 'B';
  return 'C';
}

export function passesQualityFilter(grade: VisionSetupGrade, filter: VisionQualityFilter): boolean {
  if (filter === 'A+_ONLY') return grade === 'A+';
  if (filter === 'A+_AND_A') return grade === 'A+' || grade === 'A';
  return grade === 'A+' || grade === 'A' || grade === 'B';
}

/**
 * Automated top-to-bottom algorithmic evaluation for ICT, SMC, Price Action, Elliott Wave & Fusion.
 * Produces ONLY single-price Entry Points (zero corridors), strict SL, and designated Target Zones.
 */
export function evaluateVisionFrameworks(params: {
  symbol: CurrencyPair | string;
  timeframe?: string;
  candles: Candle[];
  livePrice?: number;
  activeFrameworks: VisionFrameworkId[];
  combineMode?: boolean;
  qualityFilter?: VisionQualityFilter;
}): VisionFrameworkEvaluationResult {
  const resolved = liveChartTelemetryService.resolveSymbol(String(params.symbol));
  const dec = getAssetDecimals(resolved.assetClass, resolved.symbol);
  const roundP = (v: number) => Number(v.toFixed(dec));

  const candles = Array.isArray(params.candles) ? params.candles : [];
  const lastCandle = candles[candles.length - 1];
  const livePrice =
    typeof params.livePrice === 'number' && Number.isFinite(params.livePrice) && params.livePrice > 0
      ? roundP(params.livePrice)
      : roundP(lastCandle?.close || 1);

  const activeFrameworks: VisionFrameworkId[] =
    params.activeFrameworks.length > 0 ? params.activeFrameworks : ['ICT', 'SMC', 'PRICE_ACTION'];
  const combineMode = Boolean(params.combineMode);
  const qualityFilter: VisionQualityFilter = params.qualityFilter || 'ALL_AB';

  const recent = candles.slice(-Math.min(80, candles.length));
  const closes = recent.map((c) => c.close);
  const rawAtr = calcAtr(recent, 14);
  const atr = rawAtr > 0 ? rawAtr : livePrice * 0.0025;
  const rsi14 = calcRsi(closes, 14);
  const ema20 = calcEma(closes, 20) || livePrice;
  const ema50 = calcEma(closes, Math.min(50, closes.length)) || livePrice;

  const swingWindow = recent.slice(-Math.min(40, recent.length));
  const swingHigh = swingWindow.length > 0 ? Math.max(...swingWindow.map((c) => c.high)) : livePrice + atr * 2;
  const swingLow = swingWindow.length > 0 ? Math.min(...swingWindow.map((c) => c.low)) : Math.max(livePrice * 0.5, livePrice - atr * 2);
  const span = Math.max(swingHigh - swingLow, atr * 1.5);

  // 1. Fractal Pivots for SMC Structure & Elliott Wave Legs
  const rawPivots: Array<{ index: number; price: number; kind: 'HIGH' | 'LOW' }> = [];
  for (let i = 2; i < recent.length - 2; i++) {
    const c = recent[i];
    const isHigh = c.high >= recent[i - 1].high && c.high >= recent[i - 2].high && c.high > recent[i + 1].high;
    const isLow = c.low <= recent[i - 1].low && c.low <= recent[i - 2].low && c.low < recent[i + 1].low;
    if (isHigh) rawPivots.push({ index: i, price: roundP(c.high), kind: 'HIGH' });
    else if (isLow) rawPivots.push({ index: i, price: roundP(c.low), kind: 'LOW' });
  }

  // Alternating ZigZag filter for Elliott Wave labeling
  const alternating: Array<{ index: number; price: number; kind: 'HIGH' | 'LOW' }> = [];
  for (const p of rawPivots) {
    const prev = alternating[alternating.length - 1];
    if (!prev) {
      alternating.push(p);
    } else if (prev.kind === p.kind) {
      if ((p.kind === 'HIGH' && p.price > prev.price) || (p.kind === 'LOW' && p.price < prev.price)) {
        alternating[alternating.length - 1] = p;
      }
    } else if (Math.abs(p.price - prev.price) >= atr * 0.45) {
      alternating.push(p);
    }
  }

  const waveLabels = ['W1', 'W2', 'W3', 'W4', 'W5', 'A', 'B', 'C'];
  const tailPivots = alternating.slice(-5);
  const elliottPivots: VisionElliottPivot[] = tailPivots.map((p, idx) => ({
    index: p.index,
    price: p.price,
    kind: p.kind,
    label: waveLabels[idx] || `P${idx + 1}`,
  }));

  // 2. Fair Value Gaps (ICT)
  const fvgBoxes: VisionFvgBox[] = [];
  for (let i = 2; i < recent.length; i++) {
    const cPrev = recent[i - 2];
    const cNext = recent[i];
    if (cNext.low > cPrev.high + atr * 0.08) {
      fvgBoxes.push({ direction: 'BULLISH', startIndex: i - 1, low: roundP(cPrev.high), high: roundP(cNext.low) });
    } else if (cNext.high < cPrev.low - atr * 0.08) {
      fvgBoxes.push({ direction: 'BEARISH', startIndex: i - 1, low: roundP(cNext.high), high: roundP(cPrev.low) });
    }
  }
  const latestFvg = fvgBoxes[fvgBoxes.length - 1];

  // 3. Order Blocks (SMC)
  const orderBlocks: VisionOrderBlockBox[] = [];
  for (let i = 1; i < recent.length - 1; i++) {
    const prev = recent[i - 1];
    const impulse = recent[i];
    const body = Math.abs(impulse.close - impulse.open);
    if (body < atr * 0.75) continue;
    if (impulse.close > impulse.open && prev.close < prev.open) {
      orderBlocks.push({ direction: 'BULLISH', startIndex: i - 1, low: roundP(prev.low), high: roundP(prev.high) });
    } else if (impulse.close < impulse.open && prev.close > prev.open) {
      orderBlocks.push({ direction: 'BEARISH', startIndex: i - 1, low: roundP(prev.low), high: roundP(prev.high) });
    }
  }
  const latestOb = orderBlocks[orderBlocks.length - 1];

  // Common directional telemetry
  const bullTrend = ema20 >= ema50 && livePrice >= ema20 * 0.998;
  const bearTrend = ema20 < ema50 && livePrice <= ema20 * 1.002;
  const recentHighSweep = lastCandle ? lastCandle.high > swingHigh * 0.999 && lastCandle.close < lastCandle.high : false;
  const recentLowSweep = lastCandle ? lastCandle.low < swingLow * 1.001 && lastCandle.close > lastCandle.low : false;

  const buildSinglePointPlan = (
    frameworkId: VisionFrameworkId | 'UNIFIED',
    frameworkLabel: string,
    bias: 'BUY' | 'SELL',
    score: number,
    exactEntry: number,
    rawStop: number,
    tp1Mult: number,
    tp2Mult: number,
    rationale: string,
    confluenceTags: string[]
  ): VisionFrameworkSetup => {
    const entryPoint = roundP(exactEntry);
    const minStopDist = atr * 0.85;
    const stopLoss =
      bias === 'BUY'
        ? roundP(Math.min(rawStop, entryPoint - minStopDist))
        : roundP(Math.max(rawStop, entryPoint + minStopDist));
    const risk = Math.max(Math.abs(entryPoint - stopLoss), atr * 0.8);
    const target1 = roundP(bias === 'BUY' ? entryPoint + risk * tp1Mult : Math.max(entryPoint * 0.4, entryPoint - risk * tp1Mult));
    const target2 = roundP(bias === 'BUY' ? entryPoint + risk * tp2Mult : Math.max(entryPoint * 0.35, entryPoint - risk * tp2Mult));
    const rr = Number((Math.abs(target1 - entryPoint) / risk).toFixed(2));
    return {
      frameworkId,
      frameworkLabel,
      bias,
      score: Math.max(45, Math.min(97, Math.round(score))),
      grade: scoreToGrade(score, rr),
      entryPoint,
      stopLoss,
      target1,
      target2,
      targetZoneMin: roundP(Math.min(target1, target2)),
      targetZoneMax: roundP(Math.max(target1, target2)),
      riskReward: rr,
      rationale,
      confluenceTags,
    };
  };

  // Evaluate each selected framework strictly with single-price Entry Point
  const evaluatedMap: Record<VisionFrameworkId, VisionFrameworkSetup> = {
    ICT: (() => {
      const fvgBull = latestFvg?.direction === 'BULLISH';
      const bias: 'BUY' | 'SELL' = fvgBull || recentLowSweep || (bullTrend && !recentHighSweep) ? 'BUY' : 'SELL';
      const ote618 = bias === 'BUY' ? swingHigh - span * 0.618 : swingLow + span * 0.618;
      const fvgMid = latestFvg ? (latestFvg.low + latestFvg.high) / 2 : ote618;
      const exactEntry = Math.abs(fvgMid - livePrice) <= atr * 1.4 ? fvgMid : livePrice;
      const rawStop = bias === 'BUY' ? Math.min(swingLow, exactEntry - atr * 1.15) : Math.max(swingHigh, exactEntry + atr * 1.15);
      const score =
        66 +
        (latestFvg ? 12 : 0) +
        (recentLowSweep || recentHighSweep ? 10 : 0) +
        (bias === 'BUY' ? (bullTrend ? 9 : 0) : bearTrend ? 9 : 0);
      return buildSinglePointPlan(
        'ICT',
        'ICT Institutional',
        bias,
        score,
        exactEntry,
        rawStop,
        2.3,
        3.4,
        latestFvg
          ? `ICT ${latestFvg.direction} FVG midpoint (${roundP(fvgMid)}) aligned with 0.618 OTE & liquidity sweep filter.`
          : `ICT OTE 61.8% retracement trigger anchored to live ${resolved.symbol} spot.`,
        [latestFvg ? 'FVG Equilibrium' : 'OTE 0.618', recentLowSweep || recentHighSweep ? 'Liquidity Sweep' : 'Killzone Flow']
      );
    })(),

    SMC: (() => {
      const highs = rawPivots.filter((p) => p.kind === 'HIGH');
      const lows = rawPivots.filter((p) => p.kind === 'LOW');
      const lastTwoH = highs.slice(-2);
      const lastTwoL = lows.slice(-2);
      const isBosBull = lastTwoH.length === 2 && lastTwoH[1].price > lastTwoH[0].price;
      const isBosBear = lastTwoL.length === 2 && lastTwoL[1].price < lastTwoL[0].price;
      const bias: 'BUY' | 'SELL' =
        latestOb?.direction === 'BULLISH' || (isBosBull && !isBosBear) || bullTrend ? 'BUY' : 'SELL';
      const obProximal = latestOb
        ? bias === 'BUY'
          ? latestOb.high
          : latestOb.low
        : ema20;
      const exactEntry = Math.abs(obProximal - livePrice) <= atr * 1.4 ? obProximal : livePrice;
      const rawStop =
        bias === 'BUY'
          ? (latestOb && latestOb.direction === 'BULLISH' ? latestOb.low - atr * 0.35 : exactEntry - atr * 1.1)
          : (latestOb && latestOb.direction === 'BEARISH' ? latestOb.high + atr * 0.35 : exactEntry + atr * 1.1);
      const score = 67 + (latestOb ? 11 : 0) + (isBosBull || isBosBear ? 11 : 0) + (bullTrend || bearTrend ? 7 : 0);
      return buildSinglePointPlan(
        'SMC',
        'SMC Concept',
        bias,
        score,
        exactEntry,
        rawStop,
        2.4,
        3.6,
        `SMC ${isBosBull ? 'Bullish BOS' : isBosBear ? 'Bearish BOS' : 'CHoCH Pivot'} anchored to proximal Order Block threshold ${roundP(exactEntry)}.`,
        [isBosBull || isBosBear ? 'BOS Confirmed' : 'CHoCH Watch', latestOb ? 'Order Block Proximal' : 'Protected Swing']
      );
    })(),

    PRICE_ACTION: (() => {
      const c = lastCandle;
      const prev = recent[recent.length - 2];
      const range = c ? Math.max(c.high - c.low, 1e-6) : atr;
      const lowerWick = c ? Math.min(c.open, c.close) - c.low : 0;
      const upperWick = c ? c.high - Math.max(c.open, c.close) : 0;
      const bullishPin = lowerWick / range >= 0.48;
      const bearishPin = upperWick / range >= 0.48;
      const bullishEngulf = Boolean(c && prev && c.close > c.open && prev.close < prev.open && c.close > prev.open);
      const bearishEngulf = Boolean(c && prev && c.close < c.open && prev.close > prev.open && c.close < prev.open);
      const bias: 'BUY' | 'SELL' =
        bullishPin || bullishEngulf || (livePrice >= ema20 && !bearishPin && !bearishEngulf) ? 'BUY' : 'SELL';
      const exactEntry = c ? (bias === 'BUY' ? Math.max(livePrice, c.close) : Math.min(livePrice, c.close)) : livePrice;
      const rawStop =
        bias === 'BUY' ? Math.min(c ? c.low - atr * 0.3 : livePrice - atr, livePrice - atr * 0.95) : Math.max(c ? c.high + atr * 0.3 : livePrice + atr, livePrice + atr * 0.95);
      const patternName = bullishEngulf
        ? 'Bullish Engulfing'
        : bearishEngulf
        ? 'Bearish Engulfing'
        : bullishPin
        ? 'Hammer / Pin Rejection'
        : bearishPin
        ? 'Shooting Star Rejection'
        : 'Momentum Impulse Close';
      const score = 64 + (bullishEngulf || bearishEngulf ? 15 : bullishPin || bearishPin ? 13 : 7) + (rsi14 > 35 && rsi14 < 68 ? 8 : 3);
      return buildSinglePointPlan(
        'PRICE_ACTION',
        'Price Action',
        bias,
        score,
        exactEntry,
        rawStop,
        2.0,
        3.0,
        `${patternName} close trigger at exact entry ${roundP(exactEntry)} with candle wick invalidation barrier.`,
        [patternName, `RSI ${rsi14}`]
      );
    })(),

    ELLIOTT_WAVE: (() => {
      const lastP = elliottPivots[elliottPivots.length - 1];
      const prevP = elliottPivots[elliottPivots.length - 2];
      const lastLegBull = lastP && prevP ? lastP.price > prevP.price : bullTrend;
      // Corrective pullback against last impulse or wave-3/wave-5 breakout alignment
      const bias: 'BUY' | 'SELL' = lastLegBull || (bullTrend && rsi14 < 66) ? 'BUY' : 'SELL';
      const fibWaveTargetMult = elliottPivots.length >= 4 ? 2.618 : 2.1;
      const exactEntry = livePrice;
      const rawStop =
        prevP && ((bias === 'BUY' && prevP.price < exactEntry) || (bias === 'SELL' && prevP.price > exactEntry))
          ? prevP.price
          : bias === 'BUY'
          ? exactEntry - atr * 1.25
          : exactEntry + atr * 1.25;
      const score = 63 + Math.min(18, elliottPivots.length * 4) + (bullTrend || bearTrend ? 9 : 4);
      return buildSinglePointPlan(
        'ELLIOTT_WAVE',
        'Elliott Wave',
        bias,
        score,
        exactEntry,
        rawStop,
        fibWaveTargetMult,
        fibWaveTargetMult + 1.15,
        `Elliott ${elliottPivots.map((p) => p.label).join('→') || 'W1→W3'} leg sequence targeting 1.618–2.618 Wave extension.`,
        [`${elliottPivots.length} Pivots Mapped`, 'Wave Extension']
      );
    })(),

    FUSION: (() => {
      const macdBull = ema20 > ema50 && rsi14 >= 50 && rsi14 <= 74;
      const macdBear = ema20 < ema50 && rsi14 <= 50 && rsi14 >= 26;
      const bias: 'BUY' | 'SELL' = macdBull || (!macdBear && livePrice >= ema20) ? 'BUY' : 'SELL';
      const exactEntry = livePrice;
      const rawStop = bias === 'BUY' ? Math.min(ema50, livePrice - atr * 1.05) : Math.max(ema50, livePrice + atr * 1.05);
      const alignedCount = (macdBull || macdBear ? 1 : 0) + (latestFvg ? 1 : 0) + (latestOb ? 1 : 0);
      const score = 70 + alignedCount * 7 + (rsi14 >= 42 && rsi14 <= 66 ? 7 : 3);
      return buildSinglePointPlan(
        'FUSION',
        'Fusion Concept',
        bias,
        score,
        exactEntry,
        rawStop,
        2.5,
        3.8,
        `Fusion DNA synthesis (EMA20 ${roundP(ema20)} vs EMA50 ${roundP(ema50)}, RSI ${rsi14}) pinpointing single execution trigger ${roundP(exactEntry)}.`,
        ['Multi-Factor DNA', `ATR ${roundP(atr)}`, `EMA20/50 Cross`]
      );
    })(),
  };

  const selectedEvaluations = activeFrameworks.map((id) => evaluatedMap[id]);

  // Unified Combine Mode synthesizes all active selected frameworks into a single consensus plan
  let unifiedSetup: VisionFrameworkSetup | null = null;
  if (combineMode || selectedEvaluations.length > 1) {
    const buyScore = selectedEvaluations.filter((s) => s.bias === 'BUY').reduce((acc, s) => acc + s.score, 0);
    const sellScore = selectedEvaluations.filter((s) => s.bias === 'SELL').reduce((acc, s) => acc + s.score, 0);
    const unifiedBias: 'BUY' | 'SELL' = buyScore >= sellScore ? 'BUY' : 'SELL';
    const matching = selectedEvaluations.filter((s) => s.bias === unifiedBias);
    const pool = matching.length > 0 ? matching : selectedEvaluations;
    const avgScore = Math.min(
      96,
      Math.round(pool.reduce((acc, s) => acc + s.score, 0) / Math.max(1, pool.length) + (matching.length >= 2 ? 4 : 0))
    );
    const avgEntry = pool.reduce((acc, s) => acc + s.entryPoint, 0) / pool.length;
    const strictStop =
      unifiedBias === 'BUY' ? Math.min(...pool.map((s) => s.stopLoss)) : Math.max(...pool.map((s) => s.stopLoss));
    const avgTp1Mult = pool.reduce((acc, s) => acc + s.riskReward, 0) / pool.length;

    unifiedSetup = buildSinglePointPlan(
      'UNIFIED',
      `Unified (${activeFrameworks.join(' + ')})`,
      unifiedBias,
      avgScore,
      avgEntry,
      strictStop,
      Math.max(2.0, avgTp1Mult),
      Math.max(3.2, avgTp1Mult + 1.15),
      `Combined ${activeFrameworks.join(' + ')} consensus (${matching.length}/${selectedEvaluations.length} aligned ${unifiedBias}) anchored to single price ${roundP(avgEntry)}.`,
      [`${matching.length}/${selectedEvaluations.length} Frameworks`, 'Unified Fusion']
    );
  }

  const candidateList = combineMode && unifiedSetup
    ? [unifiedSetup, ...selectedEvaluations]
    : selectedEvaluations;

  const filteredSetups = candidateList.filter((s) => passesQualityFilter(s.grade, qualityFilter));
  const primarySetup = filteredSetups[0] || null;

  return {
    symbol: resolved.symbol,
    timeframe: (params.timeframe || '1h').toUpperCase(),
    priceDecimals: dec,
    livePrice,
    atr14: roundP(atr),
    rsi14,
    combineMode,
    activeFrameworks,
    qualityFilter,
    allEvaluated: selectedEvaluations,
    filteredSetups,
    primarySetup,
    unifiedSetup: unifiedSetup && passesQualityFilter(unifiedSetup.grade, qualityFilter) ? unifiedSetup : null,
    elliottPivots,
    fvgBoxes: fvgBoxes.slice(-4),
    orderBlocks: orderBlocks.slice(-4),
    evaluatedAt: Date.now(),
  };
}
