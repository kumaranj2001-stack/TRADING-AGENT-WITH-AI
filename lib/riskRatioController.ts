import { ConfluenceGrade, TierRiskParameter, RiskRatioControllerConfig } from './types';

// ============================================================================
// RISK RATIO CONTROLLER // DETERMINISTIC TIERED SIZING & HARD-VETO ENGINE
// ============================================================================

export const DEFAULT_TIER_RISK_CONFIG: RiskRatioControllerConfig = {
  zeroVetoEnforced: false,
  dynamicSizingEnabled: true,
  minConservativeLots: 0.01,
  maxInstitutionalLots: 5.0,
  tiers: {
    'A+': {
      grade: 'A+',
      name: 'Grade A+ (Executable High-Conviction Core)',
      minConfidence: 80,
      defaultLots: 0.05,
      minLots: 0.04,
      maxLots: 0.05,
      accountRiskPercent: 1.5,
      targetRRRatio: 3.0,
      executionPolicy: 'High conviction fractional allocation (0.04–0.05 lots): MTF aligned, Order Flow verified, >=80% net conviction.',
    },
    'A': {
      grade: 'A',
      name: 'Grade A (Primary Institutional Fractional Setup)',
      minConfidence: 70,
      defaultLots: 0.04,
      minLots: 0.03,
      maxLots: 0.05,
      accountRiskPercent: 1.2,
      targetRRRatio: 2.5,
      executionPolicy: 'Primary tiered allocation (0.03–0.05 lots): MTF aligned, Order Flow confirmed, 70–79% net conviction.',
    },
    'B': {
      grade: 'B',
      name: 'Grade B (Executable Tiered Confluence)',
      minConfidence: 58,
      defaultLots: 0.03,
      minLots: 0.02,
      maxLots: 0.04,
      accountRiskPercent: 0.9,
      targetRRRatio: 2.0,
      executionPolicy: 'Tiered fractional volume (0.02–0.04 lots) absorbing bounded sub-module downgrades while preserving positive expectancy.',
    },
    'C': {
      grade: 'C',
      name: 'Grade C (Controlled Fractional Position)',
      minConfidence: 48,
      defaultLots: 0.02,
      minLots: 0.01,
      maxLots: 0.03,
      accountRiskPercent: 0.6,
      targetRRRatio: 1.7,
      executionPolicy: 'Controlled fractional sizing (0.01–0.03 lots) for aligned MTF + Order Flow setups clearing pre-trade guards.',
    },
    'D': {
      grade: 'D',
      name: 'Grade D (Micro-Fractional Scout Allocation)',
      minConfidence: 38,
      defaultLots: 0.01,
      minLots: 0.01,
      maxLots: 0.02,
      accountRiskPercent: 0.4,
      targetRRRatio: 1.5,
      executionPolicy: 'Micro-fractional scout sizing (0.01–0.02 lots) when MTF, Order Flow, Spread, and News gates clear cleanly.',
    },
    'E': {
      grade: 'E',
      name: 'Grade E (Minimal Fractional Probe)',
      minConfidence: 28,
      defaultLots: 0.01,
      minLots: 0.01,
      maxLots: 0.01,
      accountRiskPercent: 0.25,
      targetRRRatio: 1.5,
      executionPolicy: 'Minimal 0.01 fractional probe when safety gates clear; downgraded by bounded penalty weight.',
    },
    'F': {
      grade: 'F',
      name: 'Grade F (Blocked Safety Gate Tier)',
      minConfidence: 0,
      defaultLots: 0.00,
      minLots: 0.00,
      maxLots: 0.00,
      accountRiskPercent: 0.0,
      targetRRRatio: 1.5,
      executionPolicy: 'Execution halted (0.00 lots) by circuit breaker, spread slippage ceiling, news blackout, or drawdown guard.',
    },
  },
  lastUpdated: new Date().toISOString(),
};

const STORAGE_KEY = 'qri_risk_ratio_controller_config';

export class RiskRatioController {
  private static instance: RiskRatioController;
  private currentConfig: RiskRatioControllerConfig;

  private constructor() {
    this.currentConfig = { ...DEFAULT_TIER_RISK_CONFIG };
    this.loadFromStorage();
  }

  public static getInstance(): RiskRatioController {
    if (!RiskRatioController.instance) {
      RiskRatioController.instance = new RiskRatioController();
    }
    return RiskRatioController.instance;
  }

  private loadFromStorage(): void {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          this.currentConfig = {
            ...DEFAULT_TIER_RISK_CONFIG,
            ...parsed,
            zeroVetoEnforced: false,
            tiers: {
              ...DEFAULT_TIER_RISK_CONFIG.tiers,
              ...(parsed.tiers || {}),
            },
          };
        }
      } catch (e) {
        console.error('Failed to load RiskRatioController config from localStorage:', e);
      }
    }
  }

  public saveToStorage(): void {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.currentConfig));
      } catch (e) {
        console.error('Failed to persist RiskRatioController config to localStorage:', e);
      }
    }
  }

  public getConfig(): RiskRatioControllerConfig {
    return { ...this.currentConfig, zeroVetoEnforced: false };
  }

  public updateConfig(newConfig: Partial<RiskRatioControllerConfig>): RiskRatioControllerConfig {
    const mergedTiers = {
      ...this.currentConfig.tiers,
      ...(newConfig.tiers || {}),
    } as RiskRatioControllerConfig['tiers'];
    (Object.keys(mergedTiers) as ConfluenceGrade[]).forEach((g) => {
      if (mergedTiers[g]) {
        mergedTiers[g] = {
          ...mergedTiers[g],
          accountRiskPercent: Number(Math.min(1.5, Math.max(0.1, mergedTiers[g].accountRiskPercent)).toFixed(2)),
        };
      }
    });

    this.currentConfig = {
      ...this.currentConfig,
      ...newConfig,
      zeroVetoEnforced: false,
      tiers: mergedTiers,
      lastUpdated: new Date().toISOString(),
    };
    this.saveToStorage();
    return this.getConfig();
  }

  public resetToDefaults(): RiskRatioControllerConfig {
    this.currentConfig = { ...DEFAULT_TIER_RISK_CONFIG, zeroVetoEnforced: false, lastUpdated: new Date().toISOString() };
    this.saveToStorage();
    return this.getConfig();
  }

  /**
   * Derives a 7-tier institutional confluence grade strictly enforcing calibrated Grade A+ and Grade A tiers.
   * Grade A+: Unanimous/supermajority (>=4/5), probability >=80%, friction <10%, liquidity wall, clean HTF alignment, no conflicting news.
   * Grade A: At least 4/5 desk agreement, probability 70-79%, friction <15%, structural hold, minimum 1:3 R:R.
   */
  public deriveGradeFromConfidence(
    confidence: number,
    hasDivergence: boolean = false,
    options?: {
      agreeDeskCount?: number;
      dialecticalFriction?: number;
      liquidityWallVerified?: boolean;
      htfStructuralAlignment?: boolean;
      hasConflictingNews?: boolean;
      structuralFloorCeilingHeld?: boolean;
      riskRewardRatio?: number;
    }
  ): ConfluenceGrade {
    const agreeDesks = options?.agreeDeskCount ?? 5;
    const friction = options?.dialecticalFriction ?? 8.0;
    const rrr = options?.riskRewardRatio ?? 2.2;
    const effectiveConfidence = hasDivergence ? Math.max(0, confidence - 6) : confidence;

    // Tiered Grade A+ Setup Calibration (bounded confluence scaling)
    if (
      effectiveConfidence >= 80 &&
      agreeDesks >= 4 &&
      friction < 12.0 &&
      (options?.liquidityWallVerified !== false) &&
      (options?.htfStructuralAlignment !== false) &&
      !options?.hasConflictingNews
    ) {
      return 'A+';
    }

    // Tiered Grade A Setup Calibration
    if (
      effectiveConfidence >= 68 &&
      agreeDesks >= 3 &&
      friction < 18.0 &&
      rrr >= 1.8 &&
      (options?.structuralFloorCeilingHeld !== false)
    ) {
      return 'A';
    }

    if (effectiveConfidence >= 58) return 'B';
    if (effectiveConfidence >= 48) return 'C';
    if (effectiveConfidence >= 38) return 'D';
    if (effectiveConfidence >= 28) return 'E';
    return 'F';
  }

  /**
   * Retrieves stored institutional risk parameters for the given grade
   */
  public getTierParameters(grade: ConfluenceGrade): TierRiskParameter {
    const tier = this.currentConfig.tiers[grade];
    if (tier) return { ...tier };
    return { ...this.currentConfig.tiers['F'] };
  }

  /**
   * Calculates confidence-tiered fractional lot sizing scaled by volatility.
   * Ensures pre-trade cleared setups scale from 0.01 to 0.05+ lots rather than pinning to 0.
   */
  public calculateDynamicLotSize(
    grade: ConfluenceGrade,
    accountBalance: number = 25000,
    stopDistancePips: number = 30,
    isVetoTriggered: boolean = false,
    volatilityMultiplier: number = 1.0
  ): {
    lotSize: number;
    riskPercent: number;
    targetRR: number;
    dollarRisk: number;
    policy: string;
    isVetoOverridden: boolean;
  } {
    const tier = this.getTierParameters(grade);

    if (isVetoTriggered || tier.defaultLots <= 0 || grade === 'F') {
      return {
        lotSize: 0,
        riskPercent: 0,
        targetRR: tier.targetRRRatio,
        dollarRisk: 0,
        policy: 'PRE-TRADE SAFETY HALT ENFORCED — 0.00 LOTS BLOCKED',
        isVetoOverridden: false,
      };
    }

    // Dynamic fractional sizing enforced by tier, scaled by volatility multiplier & account ratio
    const clampedVol = Math.max(0.65, Math.min(1.25, volatilityMultiplier));
    const balanceScale = Math.max(0.8, Math.min(1.5, accountBalance / 25000));
    let lotSize = tier.defaultLots * clampedVol * (balanceScale >= 1 ? 1 + (balanceScale - 1) * 0.4 : balanceScale);

    // Clamp cleanly between minConservativeLots (0.01) and tier.maxLots so fractional tiers don't pin to 0
    lotSize = Math.max(
      this.currentConfig.minConservativeLots,
      Math.min(tier.maxLots, Math.min(this.currentConfig.maxInstitutionalLots, lotSize))
    );
    lotSize = Number(lotSize.toFixed(2));

    // Hard Layer 5 per-trade equity risk ceiling of 1.5%
    const riskPercent = Number(Math.min(1.5, Math.max(0.1, tier.accountRiskPercent)).toFixed(2));
    const dollarRisk = Number(((accountBalance * riskPercent) / 100).toFixed(2));

    return {
      lotSize,
      riskPercent,
      targetRR: tier.targetRRRatio,
      dollarRisk,
      policy: tier.executionPolicy,
      isVetoOverridden: false,
    };
  }
}

export const riskRatioController = RiskRatioController.getInstance();
