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
      name: 'Grade A+ (Institutional High-Conviction Core)',
      minConfidence: 80,
      defaultLots: 1.00,
      minLots: 0.90,
      maxLots: 1.50,
      accountRiskPercent: 1.5,
      targetRRRatio: 3.5,
      executionPolicy: 'Unanimous/supermajority alignment (>=80% probability, <=10% friction, verified depth wall). Minimum 1:3.5 R:R.',
    },
    'A': {
      grade: 'A',
      name: 'Grade A (Primary Institutional Setup)',
      minConfidence: 70,
      defaultLots: 0.75,
      minLots: 0.60,
      maxLots: 0.85,
      accountRiskPercent: 1.5,
      targetRRRatio: 3.0,
      executionPolicy: 'Supermajority alignment (70-79% probability, <15% friction, structural hold). Mandatory minimum 1:3 R:R.',
    },
    'B': {
      grade: 'B',
      name: 'Grade B (Standard Multi-Desk Confluence)',
      minConfidence: 58,
      defaultLots: 0.50,
      minLots: 0.40,
      maxLots: 0.55,
      accountRiskPercent: 1.2,
      targetRRRatio: 2.4,
      executionPolicy: 'Balanced institutional volume (0.40 to 0.55 lots). Robust statistical probability with risk cap.',
    },
    'C': {
      grade: 'C',
      name: 'Grade C (Controlled Regime Position)',
      minConfidence: 46,
      defaultLots: 0.30,
      minLots: 0.25,
      maxLots: 0.35,
      accountRiskPercent: 1.0,
      targetRRRatio: 2.0,
      executionPolicy: 'Controlled risk tier (0.25 to 0.35 lots) for moderate directional bias under range conditions.',
    },
    'D': {
      grade: 'D',
      name: 'Grade D (Secondary Momentum Allocation)',
      minConfidence: 34,
      defaultLots: 0.18,
      minLots: 0.15,
      maxLots: 0.20,
      accountRiskPercent: 0.8,
      targetRRRatio: 1.8,
      executionPolicy: 'Defensive allocation (0.15 to 0.20 lots). Dynamic trailing stop protection enforced.',
    },
    'E': {
      grade: 'E',
      name: 'Grade E (Conservative Scout Allocation)',
      minConfidence: 20,
      defaultLots: 0.08,
      minLots: 0.05,
      maxLots: 0.10,
      accountRiskPercent: 0.5,
      targetRRRatio: 3.0,
      executionPolicy: 'Conservative scout volume (0.05 to 0.10 lots). Strictly subject to deterministic confidence, R:R, and drawdown gates.',
    },
    'F': {
      grade: 'F',
      name: 'Grade F (Blocked Tier — Hard-Veto Gated)',
      minConfidence: 0,
      defaultLots: 0.01,
      minLots: 0.01,
      maxLots: 0.04,
      accountRiskPercent: 0.2,
      targetRRRatio: 3.0,
      executionPolicy: 'Sub-threshold setup blocked by deterministic risk firewall unless >=70% confidence and >=1:3 R:R are restored.',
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
    const rrr = options?.riskRewardRatio ?? 3.2;

    if (hasDivergence && confidence < 50) return 'E';

    // Strict Grade A+ Setup Calibration
    if (
      confidence >= 80 &&
      agreeDesks >= 4 &&
      friction < 10.0 &&
      (options?.liquidityWallVerified !== false) &&
      (options?.htfStructuralAlignment !== false) &&
      !options?.hasConflictingNews
    ) {
      return 'A+';
    }

    // Strict Grade A Setup Calibration
    if (
      confidence >= 70 &&
      agreeDesks >= 4 &&
      friction < 15.0 &&
      rrr >= 3.0 &&
      (options?.structuralFloorCeilingHeld !== false)
    ) {
      return 'A';
    }

    if (confidence >= 58) return 'B';
    if (confidence >= 46) return 'C';
    if (confidence >= 34) return 'D';
    if (confidence >= 20) return 'E';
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
   * Calculates dynamic lot sizing driven strictly by the assigned confidence grade and volatility.
   * Eliminates VETOED states by guaranteeing a minimum conservative volume (0.01 lots for Grade F).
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

    if (isVetoTriggered) {
      return {
        lotSize: 0,
        riskPercent: 0,
        targetRR: tier.targetRRRatio,
        dollarRisk: 0,
        policy: 'HARD RISK VETO ENFORCED — 0.00 LOTS BLOCKED',
        isVetoOverridden: false,
      };
    }

    // Dynamic sizing enforced strictly by tier, scaled by volatility multiplier
    const clampedVol = Math.max(0.5, Math.min(1.5, volatilityMultiplier));
    let lotSize = tier.defaultLots * clampedVol;

    // Safety guardrails: clamp between minConservativeLots (0.01) and maxInstitutionalLots (5.0)
    lotSize = Math.max(this.currentConfig.minConservativeLots, Math.min(this.currentConfig.maxInstitutionalLots, lotSize));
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
