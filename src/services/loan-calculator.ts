/**
 * WealthOS - Deterministic Loan Interest & Amortization Calculator
 * Uses Decimal.js (precision 28, ROUND_HALF_UP) for zero floating-point drift.
 */

import Decimal from 'decimal.js';
import { InterestCalculationMethod, RecurrenceFrequency } from '@/types/enums';
import { RecurrenceScheduler } from './recurrence-scheduler';

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export interface ComputedInstallmentRow {
  installmentNumber: number;
  dueDate: Date;
  openingPrincipal: Decimal;
  emiAmount: Decimal;
  principalComponent: Decimal;
  interestComponent: Decimal;
  closingPrincipal: Decimal;
}

export class LoanCalculator {
  public static getPeriodsPerYear(frequency: RecurrenceFrequency): number {
    switch (frequency) {
      case RecurrenceFrequency.WEEKLY:
        return 52;
      case RecurrenceFrequency.BIWEEKLY:
        return 26;
      case RecurrenceFrequency.QUARTERLY:
        return 4;
      case RecurrenceFrequency.MONTHLY:
      default:
        return 12;
    }
  }

  /**
   * Converts nominal annual interest rate (%) into periodic rate:
   * r = annualRatePercent / (100 * periodsPerYear)
   */
  public static getPeriodicRate(
    annualRatePercent: Decimal | string,
    frequency: RecurrenceFrequency
  ): Decimal {
    const rate =
      annualRatePercent instanceof Decimal ? annualRatePercent : new Decimal(annualRatePercent);
    if (rate.isZero()) return new Decimal(0);
    const periods = this.getPeriodsPerYear(frequency);
    return rate.dividedBy(100 * periods);
  }

  /**
   * Calculates periodic EMI rounded to 2 decimal places (ROUND_HALF_UP).
   */
  public static calculateEMI(
    principal: Decimal | string,
    annualRatePercent: Decimal | string,
    tenureInstallments: number,
    method: InterestCalculationMethod,
    frequency: RecurrenceFrequency
  ): Decimal {
    const p = principal instanceof Decimal ? principal : new Decimal(principal);
    const n = Math.max(1, tenureInstallments);
    const r = this.getPeriodicRate(annualRatePercent, frequency);

    if (p.lte(0)) return new Decimal('0.00');
    if (r.isZero()) {
      return p.dividedBy(n).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    }

    if (method === InterestCalculationMethod.FIXED_RATE) {
      const rateDec =
        annualRatePercent instanceof Decimal ? annualRatePercent : new Decimal(annualRatePercent);
      const periods = this.getPeriodsPerYear(frequency);
      const totalInterest = p.times(rateDec).dividedBy(100).times(n).dividedBy(periods);
      return p.plus(totalInterest).dividedBy(n).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    }

    // Reducing balance formula: P * r * (1+r)^n / ((1+r)^n - 1)
    const onePlusR = new Decimal(1).plus(r);
    const factor = onePlusR.pow(n);
    const emi = p.times(r).times(factor).dividedBy(factor.minus(1));
    return emi.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }

  /**
   * Generates a complete amortization schedule reconciling exactly to 0.00 closing principal.
   */
  public static generateAmortizationSchedule(params: {
    openingPrincipal: Decimal | string;
    annualInterestRate: Decimal | string;
    tenureInstallments: number;
    method: InterestCalculationMethod;
    frequency: RecurrenceFrequency;
    firstDueDate: Date;
    anchorDayOfMonth?: number;
    startInstallmentNumber?: number;
    fixedEmiOverride?: Decimal;
  }): {
    emiAmount: Decimal;
    rows: ComputedInstallmentRow[];
    totalInterest: Decimal;
    maturityDate: Date;
  } {
    const startPrincipal =
      params.openingPrincipal instanceof Decimal
        ? params.openingPrincipal
        : new Decimal(params.openingPrincipal);
    const r = this.getPeriodicRate(params.annualInterestRate, params.frequency);
    const n = Math.max(1, params.tenureInstallments);
    const startNum = params.startInstallmentNumber ?? 1;

    const emi =
      params.fixedEmiOverride ??
      this.calculateEMI(startPrincipal, params.annualInterestRate, n, params.method, params.frequency);

    const rows: ComputedInstallmentRow[] = [];
    let balance = startPrincipal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    let totalInterest = new Decimal(0);
    let currentDue = RecurrenceScheduler.normalizeToISTDate(params.firstDueDate);
    const anchor =
      params.anchorDayOfMonth ?? RecurrenceScheduler.getISTDateParts(currentDue).day;

    // For fixed/flat rate, per-period interest is constant on opening principal of schedule
    const fixedPeriodInterest =
      params.method === InterestCalculationMethod.FIXED_RATE
        ? startPrincipal.times(r).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        : null;

    // Safety cap to prevent infinite loop if fixedEmiOverride <= periodic interest
    const maxIterations = params.fixedEmiOverride ? 600 : n;

    for (let i = 0; i < maxIterations && balance.greaterThan(0); i++) {
      const isFinalScheduled = !params.fixedEmiOverride && i === n - 1;

      const interest =
        params.method === InterestCalculationMethod.FIXED_RATE && fixedPeriodInterest
          ? fixedPeriodInterest
          : balance.times(r).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

      let principal: Decimal;
      let rowEmi: Decimal;

      if (isFinalScheduled || balance.plus(interest).lte(emi)) {
        principal = balance;
        rowEmi = principal.plus(interest);
      } else {
        principal = emi.minus(interest);
        if (principal.lte(0)) {
          // Guard against negative amortization when override EMI is smaller than interest
          principal = balance;
          rowEmi = principal.plus(interest);
        } else {
          rowEmi = emi;
        }
      }

      const closing = Decimal.max(0, balance.minus(principal));
      totalInterest = totalInterest.plus(interest);

      rows.push({
        installmentNumber: startNum + i,
        dueDate: currentDue,
        openingPrincipal: balance,
        emiAmount: rowEmi,
        principalComponent: principal,
        interestComponent: interest,
        closingPrincipal: closing,
      });

      balance = closing;
      if (balance.greaterThan(0)) {
        const nextDue = RecurrenceScheduler.computeNextOccurrenceDate(
          currentDue,
          params.frequency,
          1,
          anchor
        );
        currentDue = nextDue!;
      }
    }

    const maturityDate = rows.length > 0 ? rows[rows.length - 1].dueDate : currentDue;

    return {
      emiAmount: emi,
      rows,
      totalInterest,
      maturityDate,
    };
  }
}
