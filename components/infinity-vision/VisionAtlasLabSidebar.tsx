'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { 
  Compass, 
  HelpCircle, 
  Play, 
  Volume2, 
  VolumeX, 
  Layers, 
  Filter,
  Sparkles
} from 'lucide-react';
import { Candle, CurrencyPair } from '@/lib/types';
import { ResearchReportSnapshot } from '@/lib/research/types';
import { computeLiveVisionAtlasSnapshot } from '@/lib/research/VisionAtlasLiveAnalytics';
import {
  ALL_VISION_FRAMEWORKS,
  evaluateVisionFrameworks,
  VisionFrameworkEvaluationResult,
  VisionFrameworkId,
  VisionQualityFilter,
} from '@/lib/research/VisionFrameworkAnalyzer';

export interface VisionAtlasLabSidebarProps {
  pair: CurrencyPair;
  timeframe: string;
  theme?: 'light' | 'dark';
  onSimulate?: () => void;
  livePrice?: number;
  candles?: Candle[];
  report?: ResearchReportSnapshot | null;
  activeFrameworks?: VisionFrameworkId[];
  combineMode?: boolean;
  qualityFilter?: VisionQualityFilter;
  onChangeFrameworks?: (next: VisionFrameworkId[]) => void;
  onChangeCombineMode?: (combine: boolean) => void;
  onChangeQualityFilter?: (filter: VisionQualityFilter) => void;
  onFrameworkEvalChange?: (result: VisionFrameworkEvaluationResult) => void;
}

export const VisionAtlasLabSidebar: React.FC<VisionAtlasLabSidebarProps> = ({
  pair,
  timeframe,
  theme = 'light',
  onSimulate,
  livePrice: propLivePrice,
  candles = [],
  report = null,
  activeFrameworks: propFrameworks,
  combineMode: propCombine,
  qualityFilter: propFilter,
  onChangeFrameworks,
  onChangeCombineMode,
  onChangeQualityFilter,
  onFrameworkEvalChange,
}) => {
  const isLight = theme === 'light';
  const cleanPair = pair.replace('/', '');
  const [selectedLanguage, setSelectedLanguage] = useState<'ta' | 'en'>('en');
  const [isVoiceOn, setIsVoiceOn] = useState<boolean>(true);
  const [voiceSpeed, setVoiceSpeed] = useState<'SLOW' | 'NORMAL' | 'FAST'>('NORMAL');
  const [isExplaining, setIsExplaining] = useState<boolean>(false);
  const [explanationText, setExplanationText] = useState<string>('');

  const [localFrameworks, setLocalFrameworks] = useState<VisionFrameworkId[]>(['ICT', 'SMC', 'PRICE_ACTION']);
  const [localCombineMode, setLocalCombineMode] = useState<boolean>(true);
  const [localQualityFilter, setLocalQualityFilter] = useState<VisionQualityFilter>('ALL_AB');

  const activeFrameworks = propFrameworks ?? localFrameworks;
  const combineMode = propCombine ?? localCombineMode;
  const qualityFilter = propFilter ?? localQualityFilter;

  const setFrameworks = (next: VisionFrameworkId[]) => {
    const safeNext: VisionFrameworkId[] = next.length > 0 ? next : ['ICT'];
    setLocalFrameworks(safeNext);
    onChangeFrameworks?.(safeNext);
  };

  const setCombine = (next: boolean) => {
    setLocalCombineMode(next);
    onChangeCombineMode?.(next);
  };

  const setQuality = (next: VisionQualityFilter) => {
    setLocalQualityFilter(next);
    onChangeQualityFilter?.(next);
  };

  const toggleFramework = (id: VisionFrameworkId) => {
    if (activeFrameworks.includes(id)) {
      if (activeFrameworks.length === 1) return;
      setFrameworks(activeFrameworks.filter((f) => f !== id));
    } else {
      setFrameworks([...activeFrameworks, id]);
    }
  };

  const vaSnapshot = computeLiveVisionAtlasSnapshot({
    pair,
    timeframe,
    livePrice: propLivePrice,
    candles,
    report,
  });
  const decimals = vaSnapshot.priceDecimals;
  const activePrice = vaSnapshot.livePrice;
  const sweepPrice = vaSnapshot.sweepPrice.toFixed(decimals);
  const entryZone = vaSnapshot.zones.find(z => z.id === 'entry')!;
  const dangerZone = vaSnapshot.zones.find(z => z.id === 'danger')!;
  const exactEntryStr = entryZone.min.toFixed(decimals);
  const stopThreshold = dangerZone.max.toFixed(decimals);

  const fwEval = useMemo(
    () =>
      evaluateVisionFrameworks({
        symbol: pair,
        timeframe,
        candles,
        livePrice: activePrice,
        activeFrameworks,
        combineMode,
        qualityFilter,
      }),
    [pair, timeframe, candles, activePrice, activeFrameworks, combineMode, qualityFilter]
  );

  useEffect(() => {
    onFrameworkEvalChange?.(fwEval);
  }, [fwEval, onFrameworkEvalChange]);

  const handleAnalyseAndExplain = () => {
    setIsExplaining(true);
    const primary = fwEval.primarySetup;
    const fwText = primary
      ? ` Framework ${primary.frameworkLabel} (${primary.grade}) ${primary.bias} Exact Entry: ${primary.entryPoint.toFixed(decimals)}, SL: ${primary.stopLoss.toFixed(decimals)}, Target Zone: ${primary.targetZoneMin.toFixed(decimals)}–${primary.targetZoneMax.toFixed(decimals)} (${primary.riskReward}:1 R:R).`
      : '';
    const aiContextEn = report
      ? ` Multi-Agent Composite Score is ${report.compositeScore}/100 (Grade ${report.grade}, ${report.signal.replace(/_/g, ' ')}).`
      : '';
    const textEn = `Institutional Order Flow for ${cleanPair} on ${timeframe} (Live ${activePrice.toFixed(decimals)}): ${vaSnapshot.sweepSummary} with ${vaSnapshot.structureSummary}. Bullish probability is ${vaSnapshot.bullishPct}% vs Bearish ${vaSnapshot.bearishPct}%. Exact Entry Point is ${exactEntryStr}; invalidation threshold near ${stopThreshold}.${fwText}${aiContextEn}`;
    const textTa = `${cleanPair} ${timeframe} நேரடி பகுப்பாய்வு (விலை ${activePrice.toFixed(decimals)}): ${sweepPrice} இல் பணப்புழக்க ஸ்வீப் (${vaSnapshot.bullishPct}% Bullish / ${vaSnapshot.bearishPct}% Bearish). துல்லிய என்ட்ரி: ${exactEntryStr}; ஸ்டாப் லாஸ்: ${stopThreshold}.`;
    
    const textToSpeak = selectedLanguage === 'ta' ? textTa : textEn;
    setExplanationText(textToSpeak);

    if (isVoiceOn && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      utterance.lang = selectedLanguage === 'ta' ? 'ta-IN' : 'en-US';
      utterance.rate = voiceSpeed === 'SLOW' ? 0.8 : voiceSpeed === 'FAST' ? 1.2 : 1.0;
      utterance.onend = () => setIsExplaining(false);
      window.speechSynthesis.speak(utterance);
    } else {
      setTimeout(() => setIsExplaining(false), 3000);
    }
  };

  return (
    <div className={`w-full h-full flex flex-col select-none overflow-y-auto custom-scrollbar font-sans text-xs ${
      isLight ? 'text-slate-800' : 'text-slate-100'
    }`}>
      {/* Header */}
      <div className="p-3 border-b border-slate-200 dark:border-terminal-border flex items-start justify-between">
        <div>
          <div className="flex items-center gap-1.5">
            <Compass className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <h2 className="font-black text-xs uppercase tracking-wider text-slate-900 dark:text-white">
              VISION ATLAS LAB
            </h2>
          </div>
          <p className="text-[10px] text-slate-500 font-medium">Daily Advanced Market Analysis</p>
        </div>

        <button className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:underline">
          <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
          <span>How to use</span>
        </button>
      </div>

      <div className="p-3.5 space-y-3.5 flex-1">
        {/* Expanded Vision Tools Management: Methodologies, Unified Combine & A+/A/B Quality Filter */}
        <div className="p-2.5 rounded-lg border border-cyan-500/40 bg-cyan-500/5 dark:bg-terminal-900/70 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-black text-[11px] uppercase tracking-wider text-cyan-700 dark:text-cyan-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-cyan-500" />
              Vision Framework Manager
            </span>
            <button
              type="button"
              onClick={() => setCombine(!combineMode)}
              className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors ${
                combineMode
                  ? 'bg-cyan-600 text-white border-cyan-700'
                  : 'border-slate-300 dark:border-terminal-border text-slate-600 dark:text-slate-300'
              }`}
              title="Combine selected methodologies into unified institutional consensus"
            >
              {combineMode ? 'Unified: ON' : 'Unified: OFF'}
            </button>
          </div>

          {/* 5 Methodology Selector Chips */}
          <div className="flex flex-wrap gap-1">
            {ALL_VISION_FRAMEWORKS.map((fw) => {
              const active = activeFrameworks.includes(fw.id);
              return (
                <button
                  key={fw.id}
                  type="button"
                  onClick={() => toggleFramework(fw.id)}
                  title={fw.description}
                  className={`px-2 py-1 rounded text-[10px] font-bold border transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                      : 'bg-white dark:bg-terminal-950 border-slate-300 dark:border-terminal-border text-slate-600 dark:text-slate-300 hover:border-cyan-500/50'
                  }`}
                >
                  {fw.shortLabel}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setFrameworks(ALL_VISION_FRAMEWORKS.map((f) => f.id));
                setCombine(true);
              }}
              className="px-2 py-1 rounded text-[10px] font-bold border border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
            >
              Combine All
            </button>
          </div>

          {/* Quality Tier Filtering */}
          <div className="space-y-1 pt-1 border-t border-slate-200 dark:border-terminal-border/70">
            <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 uppercase">
              <span className="flex items-center gap-1">
                <Filter className="w-3 h-3 text-amber-500" />
                Setup Quality Filter
              </span>
              <span className="font-mono text-cyan-600 dark:text-cyan-400">
                {fwEval.filteredSetups.length}/{fwEval.allEvaluated.length + (combineMode ? 1 : 0)} Active
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 text-[10px] font-bold">
              {(
                [
                  { id: 'A+_ONLY', label: 'A+ Only' },
                  { id: 'A+_AND_A', label: 'A+ & A' },
                  { id: 'ALL_AB', label: 'A+ / A / B' },
                ] as const
              ).map((tier) => (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => setQuality(tier.id)}
                  className={`py-1 px-1.5 rounded border transition-colors ${
                    qualityFilter === tier.id
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : 'bg-white dark:bg-terminal-950 border-slate-300 dark:border-terminal-border text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tier.label}
                </button>
              ))}
            </div>
          </div>

          {/* Auto-Evaluated Single-Point Setups (No Corridors) */}
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5 custom-scrollbar">
            {fwEval.filteredSetups.length === 0 ? (
              <div className="p-2 rounded border border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300">
                No setups meet {qualityFilter.replace('_', ' ')} on {cleanPair} ({timeframe}). Widen filter to A+ & A or A+/A/B.
              </div>
            ) : (
              fwEval.filteredSetups.map((setup) => {
                const gradeBadge =
                  setup.grade === 'A+'
                    ? 'bg-emerald-600 text-white'
                    : setup.grade === 'A'
                    ? 'bg-cyan-600 text-white'
                    : 'bg-amber-600 text-white';
                return (
                  <div
                    key={setup.frameworkId}
                    className="p-2 rounded border border-slate-200 dark:border-terminal-border bg-white/90 dark:bg-terminal-950/90 space-y-1 font-mono text-[10px]"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold text-slate-900 dark:text-white truncate">
                        {setup.frameworkLabel}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className={`px-1.5 py-0.5 rounded font-black ${setup.bias === 'BUY' ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'}`}>
                          {setup.bias}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded font-black ${gradeBadge}`}>
                          {setup.grade} ({setup.score})
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-1 text-[10px] pt-0.5">
                      <div>
                        <span className="text-slate-500 block">ENTRY PT</span>
                        <strong className="text-cyan-600 dark:text-cyan-300">{setup.entryPoint.toFixed(decimals)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">STOP LOSS</span>
                        <strong className="text-rose-600 dark:text-rose-400">{setup.stopLoss.toFixed(decimals)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">TARGET ZONE</span>
                        <strong className="text-emerald-600 dark:text-emerald-400">
                          {setup.target1.toFixed(decimals)}–{setup.target2.toFixed(decimals)}
                        </strong>
                      </div>
                    </div>
                    <div className="text-[9px] text-slate-500 dark:text-slate-400 font-sans leading-tight">
                      R:R {setup.riskReward}:1 • {setup.rationale}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Language Selection: தமிழ் / English */}
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-terminal-border bg-slate-50 dark:bg-terminal-900/40 space-y-1.5">
          <span className="font-bold text-[11px] text-slate-800 dark:text-white block">
            Language - மொழி
          </span>
          <p className="text-[10px] text-slate-500 leading-tight">
            Choose the language for the analysis, the chart labels and the voice. பகுப்பாய்வுக்கான மொழியைத் தேர்வு செய்யவும், விளக்கப்பட லேபிள்கள் மற்றும் குரல்.
          </p>

          <div className="flex items-center gap-1.5 pt-1">
            <button
              onClick={() => setSelectedLanguage('ta')}
              className={`px-3 py-1 rounded text-xs font-bold transition-colors ${
                selectedLanguage === 'ta'
                  ? 'bg-slate-900 text-white dark:bg-cyan-600'
                  : 'border border-slate-300 dark:border-terminal-border text-slate-600 dark:text-slate-300 hover:bg-slate-100'
              }`}
            >
              தமிழ் (Tamil)
            </button>
            <button
              onClick={() => setSelectedLanguage('en')}
              className={`px-3 py-1 rounded text-xs font-bold transition-colors ${
                selectedLanguage === 'en'
                  ? 'bg-slate-900 text-white dark:bg-cyan-600'
                  : 'border border-slate-300 dark:border-terminal-border text-slate-600 dark:text-slate-300 hover:bg-slate-100'
              }`}
            >
              English
            </button>
          </div>
        </div>

        {/* Institutional Liquidity Snapshot */}
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-terminal-border space-y-2 font-mono text-[11px]">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Institutional liquidity
            </span>
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-terminal-800 font-bold text-slate-500">
              ESTIMATED
            </span>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-sans">Liquidity sweep:</span>
              <span className="font-bold text-slate-800 dark:text-slate-200 text-right">{vaSnapshot.sweepSummary}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 font-sans">Structure:</span>
              <span className="font-bold text-slate-800 dark:text-slate-200 text-right">{vaSnapshot.structureSummary}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 font-sans">Analysis confidence:</span>
              <span className={`font-bold ${vaSnapshot.confidenceLabel === 'High' ? 'text-emerald-500' : vaSnapshot.confidenceLabel === 'Medium' ? 'text-cyan-500' : 'text-amber-600'}`}>
                {vaSnapshot.confidenceLabel}
              </span>
            </div>
          </div>

          {/* Split Bar */}
          <div className="space-y-1 pt-1">
            <div className="flex justify-between text-[10px] font-bold">
              <span className="text-emerald-600">Bullish {vaSnapshot.bullishPct}%</span>
              <span className="text-rose-600">Bearish {vaSnapshot.bearishPct}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-terminal-800 overflow-hidden flex">
              <div className="bg-emerald-500 h-full transition-all" style={{ width: `${vaSnapshot.bullishPct}%` }} />
              <div className="bg-rose-500 h-full transition-all" style={{ width: `${vaSnapshot.bearishPct}%` }} />
            </div>
          </div>

          {/* Possible Reaction Zones */}
          <div className="pt-2 border-t border-slate-200 dark:border-terminal-border space-y-1">
            <span className="text-[10px] font-bold text-slate-500 uppercase block font-sans">Possible reaction zones</span>
            <div className="space-y-1 text-[11px] font-mono">
              {vaSnapshot.zones.map((z) => {
                const dotColor =
                  z.tone === 'rose'
                    ? 'bg-rose-500'
                    : z.tone === 'amber'
                    ? 'bg-amber-600'
                    : z.tone === 'cyan'
                    ? 'bg-cyan-500'
                    : 'bg-emerald-500';
                return (
                  <div key={z.id} className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${dotColor}`} />
                      <span className="text-slate-700 dark:text-slate-300">{z.name}</span>
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {z.id === 'entry'
                        ? z.min.toFixed(decimals)
                        : `${z.min.toFixed(decimals)} - ${z.max.toFixed(decimals)}`}
                    </span>
                  </div>
                );
              })}
            </div>
            <p className="text-[9px] text-slate-400 italic pt-1 font-sans">
              Entry areas, invalidation and targets appear only when a sweep, a structure confirmation and enough history agree.
            </p>
          </div>
        </div>

        {/* Market Analysis & Explanation Form */}
        <div className="p-3 rounded-lg border border-slate-200 dark:border-terminal-border space-y-2.5">
          <span className="font-bold text-[11px] text-slate-900 dark:text-white block">
            Market analysis & explanation - {cleanPair} {timeframe}
          </span>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <select className="px-2 py-1 rounded border border-slate-300 dark:border-terminal-border bg-white dark:bg-terminal-900 font-semibold">
              <option>{cleanPair}</option>
            </select>
            <select className="px-2 py-1 rounded border border-slate-300 dark:border-terminal-border bg-white dark:bg-terminal-900 font-semibold">
              <option>{timeframe}</option>
            </select>
          </div>

          <button
            onClick={handleAnalyseAndExplain}
            disabled={isExplaining}
            className="w-full py-2 px-3 rounded-lg bg-slate-950 hover:bg-slate-900 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-md active:scale-98"
          >
            <Play className={`w-3.5 h-3.5 fill-current ${isExplaining ? 'animate-spin' : ''}`} />
            <span>{isExplaining ? 'ANALYSING & VOICING...' : 'ANALYSE & EXPLAIN'}</span>
          </button>

          {/* Voice Narration & Speed Controls */}
          <div className="flex items-center justify-between gap-1 pt-1 text-[11px]">
            <button
              onClick={() => setIsVoiceOn(!isVoiceOn)}
              className={`px-2 py-1 rounded border text-[10px] font-bold flex items-center gap-1 ${
                isVoiceOn 
                  ? 'bg-slate-900 text-white dark:bg-cyan-600' 
                  : 'border-slate-300 dark:border-terminal-border text-slate-400'
              }`}
            >
              {isVoiceOn ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
              <span>{isVoiceOn ? 'Voice On' : 'Voice Off'}</span>
            </button>

            <span className="text-slate-400 text-[10px]">Speed:</span>
            {(['SLOW', 'NORMAL', 'FAST'] as const).map(s => (
              <button
                key={s}
                onClick={() => setVoiceSpeed(s)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                  voiceSpeed === s
                    ? 'bg-slate-200 dark:bg-terminal-800 text-slate-900 dark:text-white'
                    : 'text-slate-400 hover:text-slate-600'
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          {/* Explanation Output Box */}
          {explanationText && (
            <div className="p-2.5 rounded bg-slate-50 dark:bg-terminal-900/60 border border-slate-200 dark:border-terminal-border text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
              {explanationText}
            </div>
          )}
        </div>

        {/* Live Scenario Simulator */}
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-terminal-border space-y-2">
          <span className="font-bold text-[11px] text-slate-900 dark:text-white block">
            Live scenario simulator - {cleanPair} {timeframe}
          </span>
          <button
            onClick={onSimulate}
            className="w-full py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white dark:bg-terminal-800 dark:hover:bg-terminal-700 font-bold text-xs transition-colors"
          >
            SIMULATE
          </button>
        </div>

        {/* Signal Engine Status */}
        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-terminal-border space-y-1">
          <span className="font-bold text-[11px] text-slate-900 dark:text-white block">
            Signal engine - {cleanPair} {timeframe}
          </span>
          <p className="text-[10px] font-bold text-cyan-600 dark:text-cyan-400 font-mono">
            {vaSnapshot.signalEngineHeadline}
          </p>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
            {vaSnapshot.signalEngineDetail}
          </p>
        </div>
      </div>
    </div>
  );
};
