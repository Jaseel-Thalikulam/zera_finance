/**
 * WealthOS - Central Financial Decision Intelligence Configuration
 * Configurable scoring weights and affordability classification thresholds.
 * These are planning heuristics, not universal financial standards.
 */

export const FINANCIAL_HEALTH_WEIGHTS = {
  cashFlow: 20,
  savingsDiscipline: 20,
  debtManagement: 20,
  emergencyReserves: 15,
  investmentDiversification: 15,
  goalProgress: 10,
} as const;

export const AFFORDABILITY_THRESHOLDS = {
  // Debt-to-Income (Total Monthly Debt EMIs / Monthly Income)
  COMFORTABLE_MAX_DTI_PCT: 35,
  MANAGEABLE_MAX_DTI_PCT: 45,
  STRETCHED_MAX_DTI_PCT: 55,

  // Post-purchase Emergency Fund Coverage (months of essential/average expenses)
  COMFORTABLE_MIN_EMERGENCY_MONTHS: 6,
  MANAGEABLE_MIN_EMERGENCY_MONTHS: 3,
  STRETCHED_MIN_EMERGENCY_MONTHS: 1,

  // Minimum positive monthly surplus after EMI and ownership costs
  COMFORTABLE_MIN_SURPLUS_RATIO_PCT: 15, // remaining surplus >= 15% of income
  MANAGEABLE_MIN_SURPLUS_RATIO_PCT: 5,
} as const;

export const OPPORTUNITY_THRESHOLDS = {
  HIGH_EXPENSE_RATIO_PCT: 80,
  EXPENSIVE_DEBT_APR_PCT: 10,
  TARGET_EMERGENCY_MONTHS: 6,
  HIGH_CONCENTRATION_PCT: 70,
  UNUSED_SAVINGS_MIN_AMOUNT: 5000,
} as const;
