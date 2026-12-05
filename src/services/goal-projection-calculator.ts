/**
 * WealthOS - Deterministic Goal & Wealth Projection Calculator
 * Uses Decimal.js (precision 28, ROUND_HALF_UP) for all compounding & annuity formulas.
 */

import Decimal from 'decimal.js';

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export class GoalProjectionCalculator {
  /**
   * Returns whole months remaining from `fromDate` to `toDate` (0 if deadline passed).
   */
  public static getMonthsRemaining(fromDate: Date, toDate: Date): number {
    if (toDate.getTime() <= fromDate.getTime()) return 0;
    const years = toDate.getUTCFullYear() - fromDate.getUTCFullYear();
    const months = toDate.getUTCMonth() - fromDate.getUTCMonth();
    const dayAdj = toDate.getUTCDate() >= fromDate.getUTCDate() ? 0 : -1;
    return Math.max(1, years * 12 + months + dayAdj);
  }

  /**
   * Computes inflation-adjusted target corpus over `years`.
   */
  public static computeInflationAdjustedTarget(
    nominalTarget: Decimal,
    annualInflationPercent: Decimal,
    years: number
  ): Decimal {
    if (annualInflationPercent.lte(0) || years <= 0) {
      return nominalTarget.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    }
    const infFactor = new Decimal(1)
      .plus(annualInflationPercent.dividedBy(100))
      .pow(years);
    return nominalTarget.times(infFactor).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }

  /**
   * Calculates required monthly contribution to bridge (Target - FV(currentAmount)) over N months.
   */
  public static calculateRequiredMonthlyContribution(
    currentAmount: Decimal,
    targetAmount: Decimal,
    annualReturnPercent: Decimal,
    monthsRemaining: number
  ): Decimal {
    if (currentAmount.gte(targetAmount)) {
      return new Decimal('0.00');
    }

    if (monthsRemaining <= 0) {
      return Decimal.max(0, targetAmount.minus(currentAmount)).toDecimalPlaces(
        2,
        Decimal.ROUND_HALF_UP
      );
    }

    if (annualReturnPercent.lte(0)) {
      return targetAmount
        .minus(currentAmount)
        .dividedBy(monthsRemaining)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    }

    const r = annualReturnPercent.dividedBy(1200);
    const compoundFactor = new Decimal(1).plus(r).pow(monthsRemaining);
    const fvCurrent = currentAmount.times(compoundFactor);

    if (fvCurrent.gte(targetAmount)) {
      return new Decimal('0.00');
    }

    const shortfall = targetAmount.minus(fvCurrent);
    const pmt = shortfall.times(r).dividedBy(compoundFactor.minus(1));
    return pmt.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }

  /**
   * Estimates months required to reach `targetAmount` given `monthlyContribution` and return rate.
   * Caps simulation at 600 months (50 years); returns null if unreachable.
   */
  public static estimateMonthsToGoal(
    currentAmount: Decimal,
    targetAmount: Decimal,
    monthlyContribution: Decimal,
    annualReturnPercent: Decimal
  ): number | null {
    if (currentAmount.gte(targetAmount)) return 0;
    if (monthlyContribution.lte(0) && annualReturnPercent.lte(0)) return null;

    const r = annualReturnPercent.dividedBy(1200);
    let balance = currentAmount;

    for (let m = 1; m <= 600; m++) {
      balance = balance.times(new Decimal(1).plus(r)).plus(monthlyContribution);
      if (balance.gte(targetAmount)) {
        return m;
      }
    }

    return null;
  }

  /**
   * Simulates a single wealth growth scenario year-by-year with monthly compounding.
   */
  public static simulateWealthScenario(params: {
    startingNetWorth: Decimal;
    monthlySavings: Decimal;
    annualReturnPercent: Decimal;
    annualInflationPercent: Decimal;
    horizonYears: number;
    fiTargetCorpus: Decimal;
  }): {
    yearlyNominal: Decimal[];
    yearlyReal: Decimal[];
    yearlyContributed: Decimal[];
    yearsToFI: number | null;
  } {
    const monthlyRate = params.annualReturnPercent.dividedBy(1200);
    const yearlyNominal: Decimal[] = [params.startingNetWorth.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)];
    const yearlyReal: Decimal[] = [params.startingNetWorth.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)];
    const yearlyContributed: Decimal[] = [params.startingNetWorth.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)];

    let balance = params.startingNetWorth;
    let contributed = params.startingNetWorth;
    let yearsToFI: number | null =
      params.fiTargetCorpus.greaterThan(0) && balance.gte(params.fiTargetCorpus) ? 0 : null;

    for (let yr = 1; yr <= params.horizonYears; yr++) {
      for (let m = 1; m <= 12; m++) {
        balance = balance.times(new Decimal(1).plus(monthlyRate)).plus(params.monthlySavings);
        contributed = contributed.plus(params.monthlySavings);
        if (
          yearsToFI === null &&
          params.fiTargetCorpus.greaterThan(0) &&
          balance.gte(params.fiTargetCorpus)
        ) {
          yearsToFI = Number(((yr - 1) + m / 12).toFixed(1));
        }
      }

      const inflationFactor = new Decimal(1)
        .plus(params.annualInflationPercent.dividedBy(100))
        .pow(yr);

      yearlyNominal.push(balance.toDecimalPlaces(2, Decimal.ROUND_HALF_UP));
      yearlyReal.push(balance.dividedBy(inflationFactor).toDecimalPlaces(2, Decimal.ROUND_HALF_UP));
      yearlyContributed.push(contributed.toDecimalPlaces(2, Decimal.ROUND_HALF_UP));
    }

    return { yearlyNominal, yearlyReal, yearlyContributed, yearsToFI };
  }
}
