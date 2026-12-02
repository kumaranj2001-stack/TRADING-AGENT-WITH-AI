/**
 * lib/research/VisionStrategiesEngine.ts
 * Algorithmic Multi-Framework Strategy Evaluator for Vision Tools.
 * Supports: ICT, SMC Concept, Price Action, Elliott Wave, and Fusion Concept.
 * Strictly read-only consumer of live chart candles & canonical spot price (zero pricing mutations).
 */

import { Candle } from '../types';

export type VisionStrategyId =
  | 'ict'
  | 'smc'
  | 'price_action'
  | 'elliott_wave'
  | 'fusion';

export type SetupQualityGrade = 'A+' | 'A' | 'B';
export type SetupQualityFilter = 'A+' | 'A+_A' | 'A+_A_B';

export interface StrategyPatternGeometry {
  kind: 'FVG' | 'ORDER_BLOCK' | 'PIN_ENGULF' | 'ELLIOTT_WAVE' | 'FUSION_CONFLUENCE';
  label: string;
  startIndex: number;
  endIndex: number;
  highPrice?: number;
  lowPrice?: number;
  wavePoints?: Array<{ index: number; price: number; label: string }>;
}

export interface VisionStrategySetup {
  id: string;
  strategyId: VisionStrategyId;
  strategyLabel: string;
  direction: 'BUY' | 'SELL';
  grade: SetupQualityGrade;
  score: number; // 0 - 100
  entryPrice: number; // Single exact execution price point
  stopLoss: number;
  target1: number;
  target2: number;
  riskReward: number;
  candleIndex: number;
  timestamp: number;
  title: string;
  rationale: string;
  factors: string[];
  geometry?: StrategyPatternGeometry;
  isLocked?: boolean;
  lockedAt?: number;
  lockStatus?: 'ARMED' | 'ACTIVE_LOCKED' | 'EXITED_TP' | 'EXITED_SL';
  exitReason?: string;
}

const lockedVisionSetups = new Map<string, VisionStrategySetup>();

function getVisionLockKey(symbol: string, strategyId: VisionStrategyId): string {
  return `${symbol}::${strategyId}`;
}

export function lockVisionSetup(symbol: string, setup: VisionStrategySetup): VisionStrategySetup {
  const locked: VisionStrategySetup = {
    ...setup,
    isLocked: true,
    lockedAt: setup.lockedAt || Date.now(),
    lockStatus: 'ACTIVE_LOCKED',
    exitReason: undefined,
  };
  lockedVisionSetups.set(getVisionLockKey(symbol, setup.strategyId), locked);
  return locked;
}

export function unlockVisionSetup(symbol: string, strategyId?: VisionStrategyId): void {
  if (strategyId) {
    lockedVisionSetups.delete(getVisionLockKey(symbol, strategyId));
    return;
  }
  const prefix = `${symbol}::`;
  for (const key of lockedVisionSetups.keys()) {
    if (key.startsWith(prefix)) {
      lockedVisionSetups.delete(key);
    }
  }
}

export function getLockedVisionSetups(symbol: string): VisionStrategySetup[] {
  const prefix = `${symbol}::`;
  const result: VisionStrategySetup[] = [];
  for (const [key, val] of lockedVisionSetups.entries()) {
    if (key.startsWith(prefix)) {
      result.push(val);
    }
  }
  return result;
}

export function clearLockedVisionSetups(): void {
  lockedVisionSetups.clear();
}

export interface VisionStrategyEvaluationSummary {
  symbol: string;
  timeframe: string;
  priceDecimals: number;
  totalTodayByStrategy: Record<VisionStrategyId, number>;
  allQualifiedSetups: VisionStrategySetup[];
  filteredSetups: VisionStrategySetup[];
  primarySetup: VisionStrategySetup | null;
  evaluatedAt: number;
}

export const VISION_STRATEGY_METADATA: Array<{
  id: VisionStrategyId;
  label: string;
  shortTag: string;
  description: string;
}> = [
  {
    id: 'ict',
    label: 'ICT',
    shortTag: 'ICT',
    description: 'Fair Value Gaps (FVG), Buy/Sell Liquidity Sweeps & OTE 0.705 Precision Entry',
  },
  {
    id: 'smc',
    label: 'SMC Concept',
    shortTag: 'SMC',
    description: 'Break of Structure (BOS), CHoCH, Unmitigated Order Blocks & Premium/Discount',
  },
  {
    id: 'price_action',
    label: 'Price Action',
    shortTag: 'PA',
    description: 'Liquidity Rejection Pin Bars, Engulfing Displacements & Clean Key S/R Flips',
  },
  {
    id: 'elliott_wave',
    label: 'Elliott Wave',
    shortTag: 'EW',
    description: '5-Wave Impulse / ABC Corrective Structure with 1.272 & 1.618 Fib Projections',
  },
  {
    id: 'fusion',
    label: 'Fusion Concept',
    shortTag: 'FUSION',
    description: 'Multi-Framework Confluence unifying ICT + SMC + Price Action + Elliott Wave',
  },
];

function roundPrice(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function computeAtr14(candles: Candle[]): number {
  if (candles.length < 2) {
    const c = candles[0];
    return c ? Math.max(c.high - c.low, c.close * 0.002) : 1;
  }
  const slice = candles.slice(-15);
  let trSum = 0;
  for (let i = 1; i < slice.length; i++) {
    const prevClose = slice[i - 1].close;
    const h = slice[i].high;
    const l = slice[i].low;
    trSum += Math.max(h - l, Math.abs(h - prevClose), Math.abs(l - prevClose));
  }
  return Math.max(trSum / Math.max(1, slice.length - 1), candles[candles.length - 1].close * 0.0005);
}

interface SwingPivot {
  index: number;
  price: number;
  type: 'HIGH' | 'LOW';
}

function detectSwings(candles: Candle[], leftRight = 2): SwingPivot[] {
  const pivots: SwingPivot[] = [];
  for (let i = leftRight; i < candles.length - leftRight; i++) {
    const cur = candles[i];
    let isHigh = true;
    let isLow = true;
    for (let k = 1; k <= leftRight; k++) {
      if (candles[i - k].high >= cur.high || candles[i + k].high > cur.high) isHigh = false;
      if (candles[i - k].low <= cur.low || candles[i + k].low < cur.low) isLow = false;
    }
    if (isHigh) pivots.push({ index: i, price: cur.high, type: 'HIGH' });
    if (isLow) pivots.push({ index: i, price: cur.low, type: 'LOW' });
  }
  return pivots.sort((a, b) => a.index - b.index);
}

function assignGrade(score: number, riskReward: number): SetupQualityGrade | null {
  if (score >= 82 && riskReward >= 2.5) return 'A+';
  if (score >= 70 && riskReward >= 1.9) return 'A';
  if (score >= 58 && riskReward >= 1.45) return 'B';
  return null;
}

function matchesQualityFilter(grade: SetupQualityGrade, filter: SetupQualityFilter): boolean {
  if (filter === 'A+') return grade === 'A+';
  if (filter === 'A+_A') return grade === 'A+' || grade === 'A';
  return true;
}

function computeMacroTrendBias(candles: Candle[]): { direction: 'BULL' | 'BEAR'; strength: number } {
  const len = candles.length;
  if (len < 12) {
    const first = candles[0]?.close ?? 1;
    const last = candles[len - 1]?.close ?? 1;
    return { direction: last >= first ? 'BULL' : 'BEAR', strength: 65 };
  }
  const slice = candles.slice(-24);
  const firstHalf = slice.slice(0, Math.floor(slice.length / 2));
  const secondHalf = slice.slice(Math.floor(slice.length / 2));
  const meanA = firstHalf.reduce((s, c) => s + c.close, 0) / firstHalf.length;
  const meanB = secondHalf.reduce((s, c) => s + c.close, 0) / secondHalf.length;
  const latest = slice[slice.length - 1].close;
  const atr = computeAtr14(candles);
  const moveInAtr = (meanB - meanA) / Math.max(atr, 1e-9);
  const isBull = latest >= meanA && moveInAtr >= -0.35;
  const strength = Math.min(96, Math.max(52, Math.round(62 + Math.abs(moveInAtr) * 14)));
  return { direction: isBull ? 'BULL' : 'BEAR', strength };
}

function evaluateIctStrategy(
  candles: Candle[],
  swings: SwingPivot[],
  atr: number,
  decimals: number,
  macro: { direction: 'BULL' | 'BEAR'; strength: number }
): VisionStrategySetup[] {
  const setups: VisionStrategySetup[] = [];
  if (candles.length < 10) return setups;
  const latest = candles[candles.length - 1];
  const highs = swings.filter((s) => s.type === 'HIGH');
  const lows = swings.filter((s) => s.type === 'LOW');

  // Scan recent displacement Fair Value Gaps + Liquidity Sweeps
  for (let i = candles.length - 2; i >= Math.max(2, candles.length - 26); i--) {
    const c1 = candles[i - 2];
    const c2 = candles[i - 1];
    const c3 = candles[i];

    // Bullish FVG: gap between candle 1 high and candle 3 low
    if (c3.low > c1.high && c2.close > c2.open) {
      const gapSize = c3.low - c1.high;
      const bodySize = Math.abs(c2.close - c2.open);
      const ceMidpoint = roundPrice((c3.low + c1.high) / 2, decimals);
      const priorSL = lows.filter((l) => l.index <= i).slice(-1)[0]?.price ?? Math.min(c1.low, c2.low);
      const sweptLiquidity = lows.some((l) => l.index < i - 1 && l.index >= Math.max(0, i - 12) && c1.low < l.price && c2.close > l.price);
      const recentSwingHigh = highs.filter((h) => h.index >= i - 18).slice(-1)[0]?.price ?? Math.max(c3.high, latest.high + atr * 1.4);

      const entry = ceMidpoint;
      const sl = roundPrice(Math.min(c1.low, priorSL) - atr * 0.25, decimals);
      const risk = Math.max(entry - sl, atr * 0.35);

      let score = 60;
      if (gapSize > atr * 0.25) score += 8;
      if (bodySize > atr * 0.75) score += 8;
      if (sweptLiquidity) score += 11;
      if (macro.direction === 'BULL') score += 9;
      if (latest.close >= sl && latest.close <= entry * 1.015) score += 5;

      const minMultiple = score >= 82 ? 2.6 : score >= 70 ? 2.05 : 1.55;
      const tp1 = roundPrice(Math.max(entry + risk * minMultiple, recentSwingHigh), decimals);
      const tp2 = roundPrice(entry + risk * (minMultiple + 1.25), decimals);
      const rr = Number(((tp1 - entry) / risk).toFixed(2));

      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `ict-buy-${i}`,
          strategyId: 'ict',
          strategyLabel: 'ICT',
          direction: 'BUY',
          grade,
          score: Math.min(98, score),
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: i - 1,
          timestamp: c2.timestamp,
          title: 'ICT Bullish FVG Consequent Encroachment + OTE',
          rationale: `Buy limit anchored at 50% FVG midpoint (${entry.toFixed(decimals)}) following ${sweptLiquidity ? 'Sell-Side Liquidity (SSL) sweep' : 'bullish displacement'}.`,
          factors: [
            `FVG Gap: ${gapSize.toFixed(decimals)}`,
            sweptLiquidity ? 'SSL Stop Sweep Confirmed' : 'Displacement Impulse Leg',
            `OTE / CE Anchor: ${entry.toFixed(decimals)}`,
          ],
          geometry: {
            kind: 'FVG',
            label: `ICT FVG ${grade}`,
            startIndex: i - 2,
            endIndex: candles.length - 1,
            highPrice: c3.low,
            lowPrice: c1.high,
          },
        });
      }
      if (setups.length >= 2) break;
    }

    // Bearish FVG: gap between candle 1 low and candle 3 high
    if (c3.high < c1.low && c2.close < c2.open) {
      const gapSize = c1.low - c3.high;
      const bodySize = Math.abs(c2.open - c2.close);
      const ceMidpoint = roundPrice((c1.low + c3.high) / 2, decimals);
      const priorSH = highs.filter((h) => h.index <= i).slice(-1)[0]?.price ?? Math.max(c1.high, c2.high);
      const sweptLiquidity = highs.some((h) => h.index < i - 1 && h.index >= Math.max(0, i - 12) && c1.high > h.price && c2.close < h.price);
      const recentSwingLow = lows.filter((l) => l.index >= i - 18).slice(-1)[0]?.price ?? Math.min(c3.low, latest.low - atr * 1.4);

      const entry = ceMidpoint;
      const sl = roundPrice(Math.max(c1.high, priorSH) + atr * 0.25, decimals);
      const risk = Math.max(sl - entry, atr * 0.35);

      let score = 60;
      if (gapSize > atr * 0.25) score += 8;
      if (bodySize > atr * 0.75) score += 8;
      if (sweptLiquidity) score += 11;
      if (macro.direction === 'BEAR') score += 9;
      if (latest.close <= sl && latest.close >= entry * 0.985) score += 5;

      const minMultiple = score >= 82 ? 2.6 : score >= 70 ? 2.05 : 1.55;
      const tp1 = roundPrice(Math.min(entry - risk * minMultiple, recentSwingLow), decimals);
      const tp2 = roundPrice(entry - risk * (minMultiple + 1.25), decimals);
      const rr = Number(((entry - tp1) / risk).toFixed(2));

      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `ict-sell-${i}`,
          strategyId: 'ict',
          strategyLabel: 'ICT',
          direction: 'SELL',
          grade,
          score: Math.min(98, score),
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: i - 1,
          timestamp: c2.timestamp,
          title: 'ICT Bearish FVG Consequent Encroachment + OTE',
          rationale: `Sell limit anchored at 50% FVG midpoint (${entry.toFixed(decimals)}) following ${sweptLiquidity ? 'Buy-Side Liquidity (BSL) sweep' : 'bearish displacement'}.`,
          factors: [
            `FVG Gap: ${gapSize.toFixed(decimals)}`,
            sweptLiquidity ? 'BSL Stop Sweep Confirmed' : 'Bearish Displacement Leg',
            `OTE / CE Anchor: ${entry.toFixed(decimals)}`,
          ],
          geometry: {
            kind: 'FVG',
            label: `ICT FVG ${grade}`,
            startIndex: i - 2,
            endIndex: candles.length - 1,
            highPrice: c1.low,
            lowPrice: c3.high,
          },
        });
      }
      if (setups.length >= 2) break;
    }
  }

  // Fallback high-precision OTE setup from active swing impulse if no raw 3-bar gap present
  if (setups.length === 0 && highs.length > 0 && lows.length > 0) {
    const sh = highs[highs.length - 1];
    const slPivot = lows[lows.length - 1];
    const isBullLeg = macro.direction === 'BULL' || slPivot.index < sh.index;
    const range = Math.max(Math.abs(sh.price - slPivot.price), atr);
    if (isBullLeg) {
      const entry = roundPrice(slPivot.price + range * 0.295, decimals);
      const sl = roundPrice(slPivot.price - atr * 0.2, decimals);
      const risk = Math.max(entry - sl, atr * 0.3);
      const tp1 = roundPrice(Math.max(sh.price, entry + risk * 2.3), decimals);
      const tp2 = roundPrice(entry + risk * 3.6, decimals);
      const rr = Number(((tp1 - entry) / risk).toFixed(2));
      const score = macro.direction === 'BULL' ? 78 : 65;
      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `ict-ote-buy-${candles.length - 1}`,
          strategyId: 'ict',
          strategyLabel: 'ICT',
          direction: 'BUY',
          grade,
          score,
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: slPivot.index,
          timestamp: latest.timestamp,
          title: 'ICT 0.705 OTE Retracement Entry',
          rationale: `Optimal Trade Entry aligned at 0.705 retracement (${entry.toFixed(decimals)}) targeting external BSL at ${tp1.toFixed(decimals)}.`,
          factors: ['OTE 0.705 Level', 'Protected Swing Low Invalidation', `External BSL Target ${tp1.toFixed(decimals)}`],
          geometry: {
            kind: 'FVG',
            label: `ICT OTE ${grade}`,
            startIndex: Math.min(sh.index, slPivot.index),
            endIndex: candles.length - 1,
            highPrice: entry + atr * 0.12,
            lowPrice: entry - atr * 0.12,
          },
        });
      }
    } else {
      const entry = roundPrice(sh.price - range * 0.295, decimals);
      const sl = roundPrice(sh.price + atr * 0.2, decimals);
      const risk = Math.max(sl - entry, atr * 0.3);
      const tp1 = roundPrice(Math.min(slPivot.price, entry - risk * 2.3), decimals);
      const tp2 = roundPrice(entry - risk * 3.6, decimals);
      const rr = Number(((entry - tp1) / risk).toFixed(2));
      const score = macro.direction === 'BEAR' ? 78 : 65;
      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `ict-ote-sell-${candles.length - 1}`,
          strategyId: 'ict',
          strategyLabel: 'ICT',
          direction: 'SELL',
          grade,
          score,
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: sh.index,
          timestamp: latest.timestamp,
          title: 'ICT Bearish 0.705 OTE Rejection Entry',
          rationale: `Bearish Optimal Trade Entry at 0.705 premium level (${entry.toFixed(decimals)}) targeting SSL at ${tp1.toFixed(decimals)}.`,
          factors: ['OTE 0.705 Premium Level', 'Protected Swing High Invalidation', `External SSL Target ${tp1.toFixed(decimals)}`],
          geometry: {
            kind: 'FVG',
            label: `ICT OTE ${grade}`,
            startIndex: Math.min(sh.index, slPivot.index),
            endIndex: candles.length - 1,
            highPrice: entry + atr * 0.12,
            lowPrice: entry - atr * 0.12,
          },
        });
      }
    }
  }

  return setups;
}

function evaluateSmcStrategy(
  candles: Candle[],
  swings: SwingPivot[],
  atr: number,
  decimals: number,
  macro: { direction: 'BULL' | 'BEAR'; strength: number }
): VisionStrategySetup[] {
  const setups: VisionStrategySetup[] = [];
  if (candles.length < 12) return setups;
  const highs = swings.filter((s) => s.type === 'HIGH');
  const lows = swings.filter((s) => s.type === 'LOW');
  const latest = candles[candles.length - 1];

  const isBullBias = macro.direction === 'BULL';
  // Find last opposing candle prior to strongest impulse for Order Block proximal entry
  let obIdx = Math.max(1, candles.length - 8);
  let bestImpulse = 0;

  for (let i = Math.max(2, candles.length - 28); i < candles.length - 2; i++) {
    const c = candles[i];
    const next = candles[i + 1];
    if (isBullBias && c.close < c.open && next.close > next.open) {
      const move = next.close - c.low;
      if (move > bestImpulse) {
        bestImpulse = move;
        obIdx = i;
      }
    } else if (!isBullBias && c.close > c.open && next.close < next.open) {
      const move = c.high - next.close;
      if (move > bestImpulse) {
        bestImpulse = move;
        obIdx = i;
      }
    }
  }

  const obCandle = candles[obIdx];
  if (isBullBias) {
    const bosLevel = highs.slice(-1)[0]?.price ?? Math.max(latest.high, obCandle.high + atr * 1.5);
    const entry = roundPrice(obCandle.high, decimals); // Proximal OB boundary single-price limit
    const sl = roundPrice(obCandle.low - atr * 0.25, decimals);
    const risk = Math.max(entry - sl, atr * 0.35);
    const tp1 = roundPrice(Math.max(bosLevel, entry + risk * 2.2), decimals);
    const tp2 = roundPrice(entry + risk * 3.6, decimals);
    const rr = Number(((tp1 - entry) / risk).toFixed(2));
    const hasBos = latest.close > (highs[highs.length - 2]?.price ?? obCandle.high);
    const score = Math.min(96, Math.round(66 + (bestImpulse / Math.max(atr, 1e-9)) * 7 + (hasBos ? 12 : 4)));
    const grade = assignGrade(score, rr);
    if (grade) {
      setups.push({
        id: `smc-bull-ob-${obIdx}`,
        strategyId: 'smc',
        strategyLabel: 'SMC Concept',
        direction: 'BUY',
        grade,
        score,
        entryPrice: entry,
        stopLoss: sl,
        target1: tp1,
        target2: tp2,
        riskReward: rr,
        candleIndex: obIdx,
        timestamp: obCandle.timestamp,
        title: `SMC Bullish Order Block + ${hasBos ? 'BOS' : 'CHoCH'} Retest`,
        rationale: `Proximal Demand Order Block entry at ${entry.toFixed(decimals)} targeting weak structural high (${tp1.toFixed(decimals)}).`,
        factors: [
          `Unmitigated Demand OB @ ${entry.toFixed(decimals)}`,
          hasBos ? 'Confirmed Bullish BOS' : 'Internal CHoCH Alignment',
          `Discount Equilibrium R:R 1:${rr}`,
        ],
        geometry: {
          kind: 'ORDER_BLOCK',
          label: `SMC OB ${grade}`,
          startIndex: obIdx,
          endIndex: candles.length - 1,
          highPrice: obCandle.high,
          lowPrice: obCandle.low,
        },
      });
    }
  } else {
    const bosLevel = lows.slice(-1)[0]?.price ?? Math.min(latest.low, obCandle.low - atr * 1.5);
    const entry = roundPrice(obCandle.low, decimals);
    const sl = roundPrice(obCandle.high + atr * 0.25, decimals);
    const risk = Math.max(sl - entry, atr * 0.35);
    const tp1 = roundPrice(Math.min(bosLevel, entry - risk * 2.2), decimals);
    const tp2 = roundPrice(entry - risk * 3.6, decimals);
    const rr = Number(((entry - tp1) / risk).toFixed(2));
    const hasBos = latest.close < (lows[lows.length - 2]?.price ?? obCandle.low);
    const score = Math.min(96, Math.round(66 + (bestImpulse / Math.max(atr, 1e-9)) * 7 + (hasBos ? 12 : 4)));
    const grade = assignGrade(score, rr);
    if (grade) {
      setups.push({
        id: `smc-bear-ob-${obIdx}`,
        strategyId: 'smc',
        strategyLabel: 'SMC Concept',
        direction: 'SELL',
        grade,
        score,
        entryPrice: entry,
        stopLoss: sl,
        target1: tp1,
        target2: tp2,
        riskReward: rr,
        candleIndex: obIdx,
        timestamp: obCandle.timestamp,
        title: `SMC Bearish Supply OB + ${hasBos ? 'BOS' : 'CHoCH'} Retest`,
        rationale: `Proximal Supply Order Block entry at ${entry.toFixed(decimals)} targeting weak structural low (${tp1.toFixed(decimals)}).`,
        factors: [
          `Unmitigated Supply OB @ ${entry.toFixed(decimals)}`,
          hasBos ? 'Confirmed Bearish BOS' : 'Internal CHoCH Shift',
          `Premium Zone R:R 1:${rr}`,
        ],
        geometry: {
          kind: 'ORDER_BLOCK',
          label: `SMC OB ${grade}`,
          startIndex: obIdx,
          endIndex: candles.length - 1,
          highPrice: obCandle.high,
          lowPrice: obCandle.low,
        },
      });
    }
  }

  return setups;
}

function evaluatePriceActionStrategy(
  candles: Candle[],
  swings: SwingPivot[],
  atr: number,
  decimals: number,
  macro: { direction: 'BULL' | 'BEAR'; strength: number }
): VisionStrategySetup[] {
  const setups: VisionStrategySetup[] = [];
  if (candles.length < 10) return setups;

  // Detect institutional Pin Bars & Engulfing reversals in recent bars
  for (let i = candles.length - 1; i >= Math.max(2, candles.length - 16); i--) {
    const cur = candles[i];
    const prev = candles[i - 1];
    const range = Math.max(cur.high - cur.low, 1e-9);
    const body = Math.abs(cur.close - cur.open);
    const upperWick = cur.high - Math.max(cur.open, cur.close);
    const lowerWick = Math.min(cur.open, cur.close) - cur.low;

    const isBullPin = lowerWick >= range * 0.52 && cur.close >= cur.open;
    const isBullEngulf = cur.close > cur.open && prev.close < prev.open && cur.close > prev.open && cur.open <= prev.close;
    if (isBullPin || isBullEngulf) {
      const entry = roundPrice(isBullPin ? cur.close - lowerWick * 0.25 : cur.close, decimals);
      const sl = roundPrice(Math.min(cur.low, prev.low) - atr * 0.22, decimals);
      const risk = Math.max(entry - sl, atr * 0.35);
      const nearestRes = swings.filter((s) => s.type === 'HIGH' && s.price > entry).slice(-1)[0]?.price;
      const tp1 = roundPrice(Math.max(entry + risk * 2.0, nearestRes ?? entry + risk * 2.2), decimals);
      const tp2 = roundPrice(entry + risk * 3.1, decimals);
      const rr = Number(((tp1 - entry) / risk).toFixed(2));
      const score = Math.min(95, 65 + (isBullEngulf ? 10 : 8) + (macro.direction === 'BULL' ? 11 : 0) + (body / range > 0.55 ? 6 : 0));
      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `pa-buy-${i}`,
          strategyId: 'price_action',
          strategyLabel: 'Price Action',
          direction: 'BUY',
          grade,
          score,
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: i,
          timestamp: cur.timestamp,
          title: isBullEngulf ? 'Bullish Engulfing Key S/R Flip' : 'Bullish Liquidity Rejection Pin Bar',
          rationale: `Single-price trigger at ${entry.toFixed(decimals)} backed by ${isBullEngulf ? 'full-body engulfing absorption' : `${Math.round((lowerWick / range) * 100)}% lower wick rejection`}.`,
          factors: [
            isBullEngulf ? 'Bullish Engulfing Displacement' : 'Wick Rejection > 52%',
            `Exact Entry: ${entry.toFixed(decimals)}`,
            `Strict SL: ${sl.toFixed(decimals)}`,
          ],
          geometry: {
            kind: 'PIN_ENGULF',
            label: isBullEngulf ? `PA Engulf ${grade}` : `PA Pin ${grade}`,
            startIndex: Math.max(0, i - 1),
            endIndex: i,
            highPrice: cur.high,
            lowPrice: cur.low,
          },
        });
        break;
      }
    }

    const isBearPin = upperWick >= range * 0.52 && cur.close <= cur.open;
    const isBearEngulf = cur.close < cur.open && prev.close > prev.open && cur.close < prev.open && cur.open >= prev.close;
    if (isBearPin || isBearEngulf) {
      const entry = roundPrice(isBearPin ? cur.close + upperWick * 0.25 : cur.close, decimals);
      const sl = roundPrice(Math.max(cur.high, prev.high) + atr * 0.22, decimals);
      const risk = Math.max(sl - entry, atr * 0.35);
      const nearestSup = swings.filter((s) => s.type === 'LOW' && s.price < entry).slice(-1)[0]?.price;
      const tp1 = roundPrice(Math.min(entry - risk * 2.0, nearestSup ?? entry - risk * 2.2), decimals);
      const tp2 = roundPrice(entry - risk * 3.1, decimals);
      const rr = Number(((entry - tp1) / risk).toFixed(2));
      const score = Math.min(95, 65 + (isBearEngulf ? 10 : 8) + (macro.direction === 'BEAR' ? 11 : 0) + (body / range > 0.55 ? 6 : 0));
      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `pa-sell-${i}`,
          strategyId: 'price_action',
          strategyLabel: 'Price Action',
          direction: 'SELL',
          grade,
          score,
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: i,
          timestamp: cur.timestamp,
          title: isBearEngulf ? 'Bearish Engulfing Resistance Rejection' : 'Bearish Liquidity Pin Bar Reversal',
          rationale: `Single-price trigger at ${entry.toFixed(decimals)} backed by ${isBearEngulf ? 'bearish engulfing impulse' : `${Math.round((upperWick / range) * 100)}% upper rejection wick`}.`,
          factors: [
            isBearEngulf ? 'Bearish Engulfing Close' : 'Upper Wick Sweep > 52%',
            `Exact Entry: ${entry.toFixed(decimals)}`,
            `Strict SL: ${sl.toFixed(decimals)}`,
          ],
          geometry: {
            kind: 'PIN_ENGULF',
            label: isBearEngulf ? `PA Engulf ${grade}` : `PA Pin ${grade}`,
            startIndex: Math.max(0, i - 1),
            endIndex: i,
            highPrice: cur.high,
            lowPrice: cur.low,
          },
        });
        break;
      }
    }
  }

  // Clean Key S/R Break & Retest / Inside-Bar Continuation when trending momentum has no rejection wick
  const highs = swings.filter((s) => s.type === 'HIGH');
  const lows = swings.filter((s) => s.type === 'LOW');
  if (setups.length === 0 && highs.length > 0 && lows.length > 0) {
    const latest = candles[candles.length - 1];
    const isBull = macro.direction === 'BULL';
    const sh = highs[highs.length - 1];
    const slPivot = lows[lows.length - 1];
    if (isBull) {
      const supportLevel = roundPrice(Math.max(slPivot.price, latest.close - atr * 0.55), decimals);
      const entry = roundPrice(supportLevel, decimals);
      const sl = roundPrice(slPivot.price - atr * 0.25, decimals);
      const risk = Math.max(entry - sl, atr * 0.35);
      const tp1 = roundPrice(Math.max(sh.price, entry + risk * 2.15), decimals);
      const tp2 = roundPrice(entry + risk * 3.4, decimals);
      const rr = Number(((tp1 - entry) / risk).toFixed(2));
      const score = macro.strength >= 74 ? 78 : 66;
      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `pa-sr-buy-${candles.length - 1}`,
          strategyId: 'price_action',
          strategyLabel: 'Price Action',
          direction: 'BUY',
          grade,
          score,
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: candles.length - 1,
          timestamp: latest.timestamp,
          title: 'Price Action Key Support Retest & Breakout',
          rationale: `Single-price Limit Buy on key S/R flip level (${entry.toFixed(decimals)}) aligned with higher-high structural momentum.`,
          factors: [`Key S/R Flip @ ${entry.toFixed(decimals)}`, `SL Below Pivot Low ${sl.toFixed(decimals)}`, `Swing High Target ${tp1.toFixed(decimals)}`],
          geometry: {
            kind: 'PIN_ENGULF',
            label: `PA S/R ${grade}`,
            startIndex: slPivot.index,
            endIndex: candles.length - 1,
            highPrice: entry + atr * 0.14,
            lowPrice: entry - atr * 0.14,
          },
        });
      }
    } else {
      const resLevel = roundPrice(Math.min(sh.price, latest.close + atr * 0.55), decimals);
      const entry = roundPrice(resLevel, decimals);
      const sl = roundPrice(sh.price + atr * 0.25, decimals);
      const risk = Math.max(sl - entry, atr * 0.35);
      const tp1 = roundPrice(Math.min(slPivot.price, entry - risk * 2.15), decimals);
      const tp2 = roundPrice(entry - risk * 3.4, decimals);
      const rr = Number(((entry - tp1) / risk).toFixed(2));
      const score = macro.strength >= 74 ? 78 : 66;
      const grade = assignGrade(score, rr);
      if (grade) {
        setups.push({
          id: `pa-sr-sell-${candles.length - 1}`,
          strategyId: 'price_action',
          strategyLabel: 'Price Action',
          direction: 'SELL',
          grade,
          score,
          entryPrice: entry,
          stopLoss: sl,
          target1: tp1,
          target2: tp2,
          riskReward: rr,
          candleIndex: candles.length - 1,
          timestamp: latest.timestamp,
          title: 'Price Action Key Resistance Rejection & Breakdown',
          rationale: `Single-price Limit Sell on key resistance flip (${entry.toFixed(decimals)}) aligned with lower-low continuation.`,
          factors: [`Key Resistance Flip @ ${entry.toFixed(decimals)}`, `SL Above Pivot High ${sl.toFixed(decimals)}`, `Swing Low Target ${tp1.toFixed(decimals)}`],
          geometry: {
            kind: 'PIN_ENGULF',
            label: `PA S/R ${grade}`,
            startIndex: sh.index,
            endIndex: candles.length - 1,
            highPrice: entry + atr * 0.14,
            lowPrice: entry - atr * 0.14,
          },
        });
      }
    }
  }

  return setups;
}

function evaluateElliottWaveStrategy(
  candles: Candle[],
  swings: SwingPivot[],
  atr: number,
  decimals: number,
  macro: { direction: 'BULL' | 'BEAR'; strength: number }
): VisionStrategySetup[] {
  const setups: VisionStrategySetup[] = [];
  if (candles.length < 16) return setups;

  // Build alternating swing leg chain for Wave 1-2-3-4-5 / ABC labeling
  const alt: SwingPivot[] = [];
  for (const s of swings) {
    if (alt.length === 0) {
      alt.push(s);
    } else if (alt[alt.length - 1].type === s.type) {
      if ((s.type === 'HIGH' && s.price > alt[alt.length - 1].price) || (s.type === 'LOW' && s.price < alt[alt.length - 1].price)) {
        alt[alt.length - 1] = s;
      }
    } else {
      alt.push(s);
    }
  }

  const latest = candles[candles.length - 1];
  const waveLeg = alt.slice(-5);
  const waveLabels = waveLeg.length >= 4
    ? ['(0)', '(1)', '(2)', '(3)', '(4)'].slice(0, waveLeg.length)
    : ['(A)', '(B)', '(C)'].slice(0, waveLeg.length);
  const wavePoints = waveLeg.map((pt, idx) => ({
    index: pt.index,
    price: pt.price,
    label: waveLabels[idx] || `(W${idx})`,
  }));
  wavePoints.push({
    index: candles.length - 1,
    price: latest.close,
    label: waveLeg.length >= 4 ? '(5) Proj' : '(C) Live',
  });

  if (macro.direction === 'BULL') {
    const w0 = alt.filter((s) => s.type === 'LOW').slice(-2)[0]?.price ?? Math.min(...candles.slice(-24).map((c) => c.low));
    const w1High = alt.filter((s) => s.type === 'HIGH').slice(-1)[0]?.price ?? latest.high;
    const impulseSpan = Math.max(w1High - w0, atr * 1.4);
    const retrace50 = roundPrice(w1High - impulseSpan * 0.5, decimals);
    const entry = roundPrice(Math.min(latest.close, Math.max(retrace50, w0 + impulseSpan * 0.382)), decimals);
    const sl = roundPrice(w0 - atr * 0.25, decimals);
    const risk = Math.max(entry - sl, atr * 0.4);
    const tp1 = roundPrice(w1High + impulseSpan * 0.272, decimals); // 1.272 Fib Wave 3/5
    const tp2 = roundPrice(w1High + impulseSpan * 0.618, decimals); // 1.618 Golden Extension
    const rr = Number(((tp1 - entry) / risk).toFixed(2));
    const score = Math.min(94, 68 + (alt.length >= 4 ? 12 : 4) + (rr >= 2.2 ? 9 : 4));
    const grade = assignGrade(score, rr);
    if (grade) {
      setups.push({
        id: `ew-bull-${candles.length - 1}`,
        strategyId: 'elliott_wave',
        strategyLabel: 'Elliott Wave',
        direction: 'BUY',
        grade,
        score,
        entryPrice: entry,
        stopLoss: sl,
        target1: tp1,
        target2: tp2,
        riskReward: rr,
        candleIndex: candles.length - 1,
        timestamp: latest.timestamp,
        title: 'Elliott Wave Impulse Wave (3)/(5) Fib Extension',
        rationale: `Corrective Wave (2)/(4) anchor @ ${entry.toFixed(decimals)} targeting 1.272 (${tp1.toFixed(decimals)}) & 1.618 (${tp2.toFixed(decimals)}) Fib projections.`,
        factors: [
          `Wave Sequence Pivots: ${wavePoints.length} points`,
          `Wave Invalidation Floor: ${sl.toFixed(decimals)}`,
          `1.272 / 1.618 Fib Targets Active`,
        ],
        geometry: {
          kind: 'ELLIOTT_WAVE',
          label: `EW Wave ${grade}`,
          startIndex: wavePoints[0]?.index ?? 0,
          endIndex: candles.length - 1,
          wavePoints,
        },
      });
    }
  } else {
    const w0 = alt.filter((s) => s.type === 'HIGH').slice(-2)[0]?.price ?? Math.max(...candles.slice(-24).map((c) => c.high));
    const w1Low = alt.filter((s) => s.type === 'LOW').slice(-1)[0]?.price ?? latest.low;
    const impulseSpan = Math.max(w0 - w1Low, atr * 1.4);
    const retrace50 = roundPrice(w1Low + impulseSpan * 0.5, decimals);
    const entry = roundPrice(Math.max(latest.close, Math.min(retrace50, w0 - impulseSpan * 0.382)), decimals);
    const sl = roundPrice(w0 + atr * 0.25, decimals);
    const risk = Math.max(sl - entry, atr * 0.4);
    const tp1 = roundPrice(w1Low - impulseSpan * 0.272, decimals);
    const tp2 = roundPrice(w1Low - impulseSpan * 0.618, decimals);
    const rr = Number(((entry - tp1) / risk).toFixed(2));
    const score = Math.min(94, 68 + (alt.length >= 4 ? 12 : 4) + (rr >= 2.2 ? 9 : 4));
    const grade = assignGrade(score, rr);
    if (grade) {
      setups.push({
        id: `ew-sell-${candles.length - 1}`,
        strategyId: 'elliott_wave',
        strategyLabel: 'Elliott Wave',
        direction: 'SELL',
        grade,
        score,
        entryPrice: entry,
        stopLoss: sl,
        target1: tp1,
        target2: tp2,
        riskReward: rr,
        candleIndex: candles.length - 1,
        timestamp: latest.timestamp,
        title: 'Elliott Wave Bearish Wave (3)/(5) Extension',
        rationale: `Corrective Wave (2)/(4) supply anchor @ ${entry.toFixed(decimals)} targeting 1.272 (${tp1.toFixed(decimals)}) & 1.618 (${tp2.toFixed(decimals)}) extensions.`,
        factors: [
          `Wave Sequence Pivots: ${wavePoints.length} points`,
          `Wave-0 Invalidation Ceiling: ${sl.toFixed(decimals)}`,
          `1.272 / 1.618 Bearish Targets Active`,
        ],
        geometry: {
          kind: 'ELLIOTT_WAVE',
          label: `EW Wave ${grade}`,
          startIndex: wavePoints[0]?.index ?? 0,
          endIndex: candles.length - 1,
          wavePoints,
        },
      });
    }
  }

  return setups;
}

function evaluateFusionStrategy(
  constituents: VisionStrategySetup[],
  atr: number,
  decimals: number,
  candles: Candle[]
): VisionStrategySetup[] {
  if (constituents.length === 0) return [];
  const buys = constituents.filter((s) => s.direction === 'BUY');
  const sells = constituents.filter((s) => s.direction === 'SELL');
  const aligned = buys.length >= sells.length ? buys : sells;
  const direction: 'BUY' | 'SELL' = buys.length >= sells.length ? 'BUY' : 'SELL';
  if (aligned.length === 0) return [];

  const avgEntry = roundPrice(aligned.reduce((s, x) => s + x.entryPrice, 0) / aligned.length, decimals);
  const avgRisk = Math.max(
    atr * 0.55,
    aligned.reduce((s, x) => s + Math.abs(x.entryPrice - x.stopLoss), 0) / aligned.length
  );
  const validSls = aligned
    .map((x) => x.stopLoss)
    .filter((s) => (direction === 'BUY' ? s < avgEntry - atr * 0.35 : s > avgEntry + atr * 0.35));

  const tightestSl = roundPrice(
    direction === 'BUY'
      ? Math.min(
          avgEntry - Math.max(atr * 0.5, avgRisk * 0.7),
          validSls.length > 0 ? Math.max(...validSls) : avgEntry - avgRisk
        )
      : Math.max(
          avgEntry + Math.max(atr * 0.5, avgRisk * 0.7),
          validSls.length > 0 ? Math.min(...validSls) : avgEntry + avgRisk
        ),
    decimals
  );
  const risk = Math.max(Math.abs(avgEntry - tightestSl), atr * 0.5);
  const tp1 = roundPrice(
    direction === 'BUY'
      ? Math.max(avgEntry + risk * 2.5, ...aligned.map((x) => x.target1))
      : Math.min(avgEntry - risk * 2.5, ...aligned.map((x) => x.target1)),
    decimals
  );
  const tp2 = roundPrice(
    direction === 'BUY' ? Math.max(tp1 + risk * 1.2, avgEntry + risk * 4.0) : Math.min(tp1 - risk * 1.2, avgEntry - risk * 4.0),
    decimals
  );
  const rr = Number((Math.abs(tp1 - avgEntry) / risk).toFixed(2));
  const avgScore = aligned.reduce((s, x) => s + x.score, 0) / aligned.length;
  const confluenceBonus = Math.min(14, (aligned.length - 1) * 5);
  const finalScore = Math.min(99, Math.round(avgScore + confluenceBonus));
  const grade = assignGrade(finalScore, rr);
  if (!grade) return [];

  const alignedLabels = Array.from(new Set(aligned.map((a) => a.strategyLabel))).join(' + ');
  const latest = candles[candles.length - 1];
  return [
    {
      id: `fusion-${direction}-${candles.length - 1}`,
      strategyId: 'fusion',
      strategyLabel: 'Fusion Concept',
      direction,
      grade,
      score: finalScore,
      entryPrice: avgEntry,
      stopLoss: tightestSl,
      target1: tp1,
      target2: tp2,
      riskReward: rr,
      candleIndex: candles.length - 1,
      timestamp: latest?.timestamp ?? Date.now(),
      title: `Fusion Concept (${aligned.length}-Desk Unified Confluence)`,
      rationale: `Fused single-price execution at ${avgEntry.toFixed(decimals)} combining ${alignedLabels} with strict SL at ${tightestSl.toFixed(decimals)}.`,
      factors: [
        `Convergent Frameworks: ${alignedLabels}`,
        `Unified Single Entry: ${avgEntry.toFixed(decimals)}`,
        `Risk-to-Reward: 1:${rr} (${grade})`,
      ],
      geometry: {
        kind: 'FUSION_CONFLUENCE',
        label: `FUSION ${grade}`,
        startIndex: Math.max(0, candles.length - 14),
        endIndex: candles.length - 1,
        highPrice: avgEntry,
        lowPrice: tightestSl,
      },
    },
  ];
}

export function evaluateVisionStrategies(params: {
  candles: Candle[];
  symbol: string;
  timeframe: string;
  priceDecimals: number;
  activeStrategies: VisionStrategyId[];
  qualityFilter: SetupQualityFilter;
  unifiedMode?: boolean;
}): VisionStrategyEvaluationSummary {
  const { candles, symbol, timeframe, priceDecimals, activeStrategies, qualityFilter, unifiedMode } = params;
  const safeCandles = candles.length > 0 ? candles : [];
  const atr = computeAtr14(safeCandles);
  const swings = detectSwings(safeCandles, 2);
  const macro = computeMacroTrendBias(safeCandles);

  const ictSetups = evaluateIctStrategy(safeCandles, swings, atr, priceDecimals, macro);
  const smcSetups = evaluateSmcStrategy(safeCandles, swings, atr, priceDecimals, macro);
  const paSetups = evaluatePriceActionStrategy(safeCandles, swings, atr, priceDecimals, macro);
  const ewSetups = evaluateElliottWaveStrategy(safeCandles, swings, atr, priceDecimals, macro);
  const fusionSetups = evaluateFusionStrategy([...ictSetups, ...smcSetups, ...paSetups, ...ewSetups], atr, priceDecimals, safeCandles);

  const byStrategy: Record<VisionStrategyId, VisionStrategySetup[]> = {
    ict: ictSetups,
    smc: smcSetups,
    price_action: paSetups,
    elliott_wave: ewSetups,
    fusion: fusionSetups,
  };

  // 🔒 Immutable Strategy Entry Lock Lifecycle:
  // 1. Check any locked setup for formal SL/TP2 exit on the latest live bar.
  // 2. While still open inside [SL, TP2], preserve exact locked entry/SL/TP1/TP2 without shifting.
  // 3. When an active strategy's candidate entry price triggers against live bar range, lock it automatically.
  const latestCandle = safeCandles[safeCandles.length - 1];
  const liveHigh = latestCandle?.high ?? 0;
  const liveLow = latestCandle?.low ?? 0;
  const liveClose = latestCandle?.close ?? 0;
  const activeStrategySet = new Set<VisionStrategyId>(
    unifiedMode ? ['ict', 'smc', 'price_action', 'elliott_wave', 'fusion'] : activeStrategies
  );

  for (const stratId of ['ict', 'smc', 'price_action', 'elliott_wave', 'fusion'] as VisionStrategyId[]) {
    const lockKey = getVisionLockKey(symbol, stratId);
    const existingLocked = lockedVisionSetups.get(lockKey);

    if (existingLocked && latestCandle) {
      const canEvaluateExit =
        safeCandles.length - 1 > existingLocked.candleIndex ||
        (existingLocked.lockedAt !== undefined && Date.now() - existingLocked.lockedAt > 1500);

      if (canEvaluateExit) {
        const slHit =
          existingLocked.direction === 'BUY'
            ? liveLow <= existingLocked.stopLoss || liveClose <= existingLocked.stopLoss
            : liveHigh >= existingLocked.stopLoss || liveClose >= existingLocked.stopLoss;
        const tpHit =
          existingLocked.direction === 'BUY'
            ? liveHigh >= existingLocked.target2 || liveClose >= existingLocked.target2
            : liveLow <= existingLocked.target2 || liveClose <= existingLocked.target2;

        if (slHit || tpHit) {
          lockedVisionSetups.delete(lockKey);
          continue;
        } else {
          // Keep the immutable locked entry anchored as primary for this strategy
          const lockedHead: VisionStrategySetup = {
            ...existingLocked,
            isLocked: true,
            lockStatus: 'ACTIVE_LOCKED',
          };
          const remaining = byStrategy[stratId].filter((s) => s.id !== lockedHead.id);
          byStrategy[stratId] = [lockedHead, ...remaining];
          continue;
        }
      } else {
        const lockedHead: VisionStrategySetup = {
          ...existingLocked,
          isLocked: true,
          lockStatus: 'ACTIVE_LOCKED',
        };
        const remaining = byStrategy[stratId].filter((s) => s.id !== lockedHead.id);
        byStrategy[stratId] = [lockedHead, ...remaining];
        continue;
      }
    }

    // Auto-lock top candidate ONLY if strategy is enabled and live bar triggers its entry level
    if (activeStrategySet.has(stratId) && latestCandle && byStrategy[stratId].length > 0) {
      const topCandidate = byStrategy[stratId][0];
      if (matchesQualityFilter(topCandidate.grade, qualityFilter)) {
        const entryTouched =
          (liveLow <= topCandidate.entryPrice && liveHigh >= topCandidate.entryPrice) ||
          (atr > 0 && Math.abs(liveClose - topCandidate.entryPrice) <= atr * 0.25);
        if (entryTouched) {
          const lockedNow = lockVisionSetup(symbol, topCandidate);
          byStrategy[stratId][0] = lockedNow;
        }
      }
    }
  }

  const totalTodayByStrategy: Record<VisionStrategyId, number> = {
    ict: byStrategy.ict.filter((s) => matchesQualityFilter(s.grade, qualityFilter)).length,
    smc: byStrategy.smc.filter((s) => matchesQualityFilter(s.grade, qualityFilter)).length,
    price_action: byStrategy.price_action.filter((s) => matchesQualityFilter(s.grade, qualityFilter)).length,
    elliott_wave: byStrategy.elliott_wave.filter((s) => matchesQualityFilter(s.grade, qualityFilter)).length,
    fusion: byStrategy.fusion.filter((s) => matchesQualityFilter(s.grade, qualityFilter)).length,
  };

  const activeSetupsRaw: VisionStrategySetup[] = unifiedMode
    ? [...byStrategy.ict, ...byStrategy.smc, ...byStrategy.price_action, ...byStrategy.elliott_wave, ...byStrategy.fusion]
    : activeStrategies.flatMap((id) => byStrategy[id] || []);

  const filteredSetups = activeSetupsRaw
    .filter((s) => matchesQualityFilter(s.grade, qualityFilter))
    .sort((a, b) => {
      if (a.isLocked && !b.isLocked) return -1;
      if (!a.isLocked && b.isLocked) return 1;
      return b.score - a.score;
    });

  const allQualifiedSetups = [...byStrategy.ict, ...byStrategy.smc, ...byStrategy.price_action, ...byStrategy.elliott_wave, ...byStrategy.fusion].sort(
    (a, b) => b.score - a.score
  );

  return {
    symbol,
    timeframe,
    priceDecimals,
    totalTodayByStrategy,
    allQualifiedSetups,
    filteredSetups,
    primarySetup: filteredSetups[0] || null,
    evaluatedAt: Date.now(),
  };
}
