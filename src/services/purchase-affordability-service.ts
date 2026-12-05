/**
 * WealthOS - Major Purchase Affordability & Scenario Persistence Service
 * Evaluates Car, Home, and Other major purchases against live user cashflow,
 * liquidity, emergency reserves, existing debt, and goal commitments.
 * Reuses LoanCalculator and FinancialPlanningService; strictly read-only on financial records.
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import {
  AccountType,
  AffordabilityClassification,
  AuditAction,
  AuditEntityType,
  Currency,
  InterestCalculationMethod,
  PurchaseCategory,
  RecurrenceFrequency,
} from '@/types/enums';
import {
  BuyNowVsSaveLaterComparison,
  FinancialFingerprint,
  PurchaseAffordabilityResult,
  PurchaseComparisonResponse,
  PurchaseFinancialContext,
  PurchaseInputPayload,
  SavedPurchaseScenarioItem,
} from '@/types/intelligence';
import { PurchaseScenario, PurchaseScenarioDocument, User } from '@/models';
import { MoneyUtil } from '@/lib/utils/money';
import { AFFORDABILITY_THRESHOLDS } from '@/lib/constants/intelligence';
import { ResponseMessages } from '@/lib/constants/messages';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/app-error';
import { AuditService } from './audit-service';
import { BalanceService } from './balance-service';
import { LoanService } from './loan-service';
import { LoanCalculator } from './loan-calculator';
import { InvestmentService } from './investment-service';
import { AssetService } from './asset-service';
import { GoalPlanningService } from './goal-planning-service';
import { FinancialPlanningService } from './financial-planning-service';
import {
  PurchaseAnalysisInput,
  PurchaseAnalysisSchema,
  PurchaseScenarioCompareInput,
  PurchaseScenarioCompareSchema,
  SavePurchaseScenarioInput,
  SavePurchaseScenarioSchema,
  UpdatePurchaseScenarioInput,
  UpdatePurchaseScenarioSchema,
} from '@/lib/validators/intelligence.validator';

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

interface AuditContext {
  ipAddress?: string;
  userAgent?: string;
}

export class PurchaseAffordabilityService {
  /**
   * Gathers live financial context in the requested currency without mixing currencies.
   */
  public static async buildFinancialContext(
    userId: string | mongoose.Types.ObjectId,
    requestedCurrency?: Currency,
    referenceDate: Date = new Date()
  ): Promise<PurchaseFinancialContext> {
    const user = await User.findById(userId).select('currency').lean();
    const userPrimary = (user?.currency as Currency) || Currency.INR;
    const currency = requestedCurrency || userPrimary;

    const [
      accountsRes,
      savingsCapacity,
      liabilitySummary,
      portfolioRes,
      assetsList,
      goalsOverview,
    ] = await Promise.all([
      BalanceService.getUserAccountsWithBalances(userId, { includeArchived: false }),
      FinancialPlanningService.calculateSavingsCapacity(userId, {
        lookbackMonths: 3,
        asOfDate: referenceDate.toISOString(),
        currency,
      }),
      LoanService.getDashboardLiabilitySummary(userId, currency, referenceDate),
      InvestmentService.getPortfolioAndHoldings(userId, currency, false),
      AssetService.listAssets(userId, false),
      GoalPlanningService.listGoalsWithProgress(userId, currency, false, referenceDate),
    ]);

    let liquidAssets = new Decimal(0);
    let creditCardDebt = new Decimal(0);
    for (const acc of accountsRes.accounts) {
      if (acc.currency !== currency) continue;
      const bal = MoneyUtil.toDecimal(acc.currentBalance);
      if (acc.accountType === AccountType.CREDIT_CARD) {
        if (bal.greaterThan(0)) {
          creditCardDebt = creditCardDebt.plus(bal);
        }
      } else {
        liquidAssets = liquidAssets.plus(bal);
      }
    }

    let trackedAssets = new Decimal(0);
    for (const asset of assetsList) {
      if (asset.currency === currency) {
        trackedAssets = trackedAssets.plus(MoneyUtil.toDecimal(asset.currentValuation));
      }
    }

    const investmentValue = MoneyUtil.toDecimal(portfolioRes.analytics.totalCurrentValue);
    const totalLiabilities = MoneyUtil.toDecimal(liabilitySummary.totalLiabilities);
    const netWorth = liquidAssets
      .plus(investmentValue)
      .plus(trackedAssets)
      .minus(totalLiabilities);

    const avgIncome = savingsCapacity
      ? MoneyUtil.toDecimal(savingsCapacity.averageMonthlyIncome)
      : new Decimal(0);
    const avgExpenses = savingsCapacity
      ? MoneyUtil.toDecimal(savingsCapacity.averageMonthlyExpenses)
      : new Decimal(0);
    const monthlySavingsCap = savingsCapacity
      ? MoneyUtil.toDecimal(savingsCapacity.estimatedMonthlySavingsCapacity)
      : new Decimal(0);
    const existingDebtEmi = MoneyUtil.toDecimal(liabilitySummary.monthlyEmiCommitments);
    const monthlyRecurring = savingsCapacity
      ? MoneyUtil.toDecimal(savingsCapacity.monthlyRecurringCommitments)
      : new Decimal(0);
    const monthlyInvestments = savingsCapacity
      ? MoneyUtil.toDecimal(savingsCapacity.averageMonthlyInvestmentContributions)
      : new Decimal(0);
    const monthlyGoalPlanned = MoneyUtil.toDecimal(goalsOverview.totalPlannedMonthlySavings);

    const essentialMonthlyBase = Decimal.max(avgExpenses, monthlyRecurring);
    const emergencyMonths = essentialMonthlyBase.greaterThan(0)
      ? liquidAssets.dividedBy(essentialMonthlyBase).toDecimalPlaces(1).toNumber()
      : liquidAssets.greaterThan(0)
        ? 12
        : 0;

    const hasSufficientHistory = avgIncome.greaterThan(0) || liquidAssets.greaterThan(0);

    return {
      currency,
      averageMonthlyIncome: avgIncome.toFixed(2),
      averageMonthlyExpenses: avgExpenses.toFixed(2),
      currentMonthlySavingsCapacity: monthlySavingsCap.toFixed(2),
      existingMonthlyDebtEmi: existingDebtEmi.toFixed(2),
      creditCardOutstanding: creditCardDebt.toFixed(2),
      monthlyRecurringCommitments: monthlyRecurring.toFixed(2),
      monthlyInvestmentCommitments: monthlyInvestments.toFixed(2),
      monthlyGoalContributions: monthlyGoalPlanned.toFixed(2),
      currentLiquidAssets: liquidAssets.toFixed(2),
      currentNetWorth: netWorth.toFixed(2),
      currentEmergencyFundMonths: emergencyMonths,
      hasSufficientHistory,
    };
  }

  private static evaluateWithContext(
    input: z.infer<typeof PurchaseAnalysisSchema>,
    context: PurchaseFinancialContext,
    goalsOverview: { activeGoalCount: number; totalRequiredMonthlySavings: string },
    scenarioLabel: string,
    referenceDate: Date
  ): PurchaseAffordabilityResult {
    const price = new Decimal(input.purchasePrice);
    const downPayment = new Decimal(input.downPayment);
    const loanAmount = Decimal.max(0, price.minus(downPayment));
    const annualRate = new Decimal(input.annualInterestRate);

    const oneTimeReg = new Decimal(input.oneTimeCosts?.registrationOrStampDuty ?? '0.00');
    const oneTimeProc = new Decimal(input.oneTimeCosts?.processingFees ?? '0.00');
    const oneTimeOther = new Decimal(input.oneTimeCosts?.otherOneTime ?? '0.00');
    const oneTimeTotal = oneTimeReg.plus(oneTimeProc).plus(oneTimeOther);

    const ownFuel = new Decimal(input.monthlyOwnershipCosts?.fuelOrUtilities ?? '0.00');
    const ownIns = new Decimal(input.monthlyOwnershipCosts?.insurance ?? '0.00');
    const ownMaint = new Decimal(input.monthlyOwnershipCosts?.maintenance ?? '0.00');
    const ownPark = new Decimal(input.monthlyOwnershipCosts?.parkingOrPropertyTax ?? '0.00');
    const ownOther = new Decimal(input.monthlyOwnershipCosts?.otherRecurring ?? '0.00');
    const monthlyOwnershipTotal = ownFuel.plus(ownIns).plus(ownMaint).plus(ownPark).plus(ownOther);

    // Reuse LoanCalculator for reducing-balance EMI & full amortization schedule
    let proposedEmi = new Decimal(0);
    let totalInterest = new Decimal(0);
    let totalRepayment = new Decimal(0);
    let firstYearPrincipal = new Decimal(0);
    let firstYearInterest = new Decimal(0);

    if (loanAmount.greaterThan(0)) {
      const schedule = LoanCalculator.generateAmortizationSchedule({
        openingPrincipal: loanAmount,
        annualInterestRate: annualRate,
        tenureInstallments: input.tenureMonths,
        method: InterestCalculationMethod.REDUCING_BALANCE,
        frequency: RecurrenceFrequency.MONTHLY,
        firstDueDate: input.expectedPurchaseDate
          ? new Date(input.expectedPurchaseDate)
          : referenceDate,
      });
      proposedEmi = schedule.emiAmount;
      totalInterest = schedule.totalInterest;
      totalRepayment = loanAmount.plus(totalInterest);

      for (const row of schedule.rows.slice(0, 12)) {
        firstYearPrincipal = firstYearPrincipal.plus(row.principalComponent);
        firstYearInterest = firstYearInterest.plus(row.interestComponent);
      }
    }

    const totalUpfrontCashRequired = downPayment.plus(oneTimeTotal);
    const totalPurchaseOutlay = price.plus(oneTimeTotal).plus(totalInterest);

    const liquidAssets = new Decimal(context.currentLiquidAssets);
    const remainingLiquid = liquidAssets.minus(totalUpfrontCashRequired);

    const avgIncome = new Decimal(context.averageMonthlyIncome);
    const existingDebtEmi = new Decimal(context.existingMonthlyDebtEmi);
    const currentSavingsCap = new Decimal(context.currentMonthlySavingsCapacity);
    const avgExpenses = new Decimal(context.averageMonthlyExpenses);
    const recurringExp = new Decimal(context.monthlyRecurringCommitments);
    const monthlyExpenseBase = Decimal.max(avgExpenses, recurringExp);

    const projectedMonthlySurplus = currentSavingsCap
      .minus(proposedEmi)
      .minus(monthlyOwnershipTotal);

    const totalMonthlyDebtAfter = existingDebtEmi.plus(proposedEmi);
    const dtiPct = avgIncome.greaterThan(0)
      ? totalMonthlyDebtAfter.dividedBy(avgIncome).times(100).toDecimalPlaces(1).toNumber()
      : totalMonthlyDebtAfter.greaterThan(0)
        ? 100
        : 0;

    const postPurchaseMonthlyEssential = monthlyExpenseBase.plus(monthlyOwnershipTotal);
    const postEmergencyMonths = postPurchaseMonthlyEssential.greaterThan(0)
      ? Decimal.max(0, remainingLiquid)
        .dividedBy(postPurchaseMonthlyEssential)
        .toDecimalPlaces(1)
        .toNumber()
      : remainingLiquid.greaterThan(0)
        ? 12
        : 0;

    const requiredGoalSavings = new Decimal(goalsOverview.totalRequiredMonthlySavings);
    const postPurchaseAvailableForGoals = Decimal.max(0, projectedMonthlySurplus);
    const goalShortfallMonthly = Decimal.max(
      0,
      requiredGoalSavings.minus(postPurchaseAvailableForGoals)
    );
    const impactsExistingGoals =
      goalsOverview.activeGoalCount > 0 && goalShortfallMonthly.greaterThan(0);

    // Deterministic Classification Rules
    const reasons: string[] = [];
    let classification: AffordabilityClassification;

    if (!context.hasSufficientHistory || avgIncome.lte(0)) {
      classification = AffordabilityClassification.INSUFFICIENT_DATA;
      reasons.push(
        'Insufficient historical income data in this currency to reliably evaluate monthly affordability.'
      );
    } else if (
      remainingLiquid.lessThan(0) ||
      projectedMonthlySurplus.lessThan(0) ||
      dtiPct > AFFORDABILITY_THRESHOLDS.STRETCHED_MAX_DTI_PCT
    ) {
      classification = AffordabilityClassification.NOT_RECOMMENDED;
      if (remainingLiquid.lessThan(0)) {
        reasons.push(
          `Upfront cash required (${totalUpfrontCashRequired.toFixed(2)}) exceeds available liquid assets (${liquidAssets.toFixed(2)}).`
        );
      }
      if (projectedMonthlySurplus.lessThan(0)) {
        reasons.push(
          `Proposed EMI plus ownership costs create a monthly cashflow deficit of ${projectedMonthlySurplus.abs().toFixed(2)}.`
        );
      }
      if (dtiPct > AFFORDABILITY_THRESHOLDS.STRETCHED_MAX_DTI_PCT) {
        reasons.push(
          `Post-purchase Debt-to-Income ratio (${dtiPct}%) exceeds ${AFFORDABILITY_THRESHOLDS.STRETCHED_MAX_DTI_PCT}% threshold.`
        );
      }
    } else if (
      postEmergencyMonths < AFFORDABILITY_THRESHOLDS.MANAGEABLE_MIN_EMERGENCY_MONTHS ||
      dtiPct > AFFORDABILITY_THRESHOLDS.MANAGEABLE_MAX_DTI_PCT ||
      (impactsExistingGoals && projectedMonthlySurplus.lessThan(requiredGoalSavings))
    ) {
      classification = AffordabilityClassification.STRETCHED;
      if (postEmergencyMonths < AFFORDABILITY_THRESHOLDS.MANAGEABLE_MIN_EMERGENCY_MONTHS) {
        reasons.push(
          `Post-purchase emergency reserves fall to ${postEmergencyMonths} month(s) (below ${AFFORDABILITY_THRESHOLDS.MANAGEABLE_MIN_EMERGENCY_MONTHS} months).`
        );
      }
      if (dtiPct > AFFORDABILITY_THRESHOLDS.MANAGEABLE_MAX_DTI_PCT) {
        reasons.push(
          `Debt-to-Income ratio (${dtiPct}%) is elevated (above ${AFFORDABILITY_THRESHOLDS.MANAGEABLE_MAX_DTI_PCT}%).`
        );
      }
      if (impactsExistingGoals) {
        reasons.push(
          `Reduces monthly capacity available for active financial goals by ${goalShortfallMonthly.toFixed(2)}/month.`
        );
      }
    } else {
      const surplusRatioPct = avgIncome.greaterThan(0)
        ? projectedMonthlySurplus.dividedBy(avgIncome).times(100).toNumber()
        : 0;
      if (
        postEmergencyMonths >= AFFORDABILITY_THRESHOLDS.COMFORTABLE_MIN_EMERGENCY_MONTHS &&
        dtiPct <= AFFORDABILITY_THRESHOLDS.COMFORTABLE_MAX_DTI_PCT &&
        surplusRatioPct >= AFFORDABILITY_THRESHOLDS.COMFORTABLE_MIN_SURPLUS_RATIO_PCT &&
        !impactsExistingGoals
      ) {
        classification = AffordabilityClassification.COMFORTABLE;
        reasons.push(
          `Healthy post-purchase emergency reserves (${postEmergencyMonths} months), DTI of ${dtiPct}%, and positive monthly surplus without impacting goals.`
        );
      } else {
        classification = AffordabilityClassification.MANAGEABLE;
        reasons.push(
          `Positive monthly surplus (${projectedMonthlySurplus.toFixed(2)}) and manageable DTI (${dtiPct}%), with moderate buffer remaining.`
        );
      }
    }

    // Buy Now vs Save Later comparison
    let buyNowVsSaveLater: BuyNowVsSaveLaterComparison | undefined;
    if (input.includeBuyNowVsSaveLater && loanAmount.greaterThan(0)) {
      const comfortTargetLiquid = totalUpfrontCashRequired.plus(
        postPurchaseMonthlyEssential.times(
          AFFORDABILITY_THRESHOLDS.COMFORTABLE_MIN_EMERGENCY_MONTHS
        )
      );
      const liquidityGap = Decimal.max(0, comfortTargetLiquid.minus(liquidAssets));
      const waitMonths =
        liquidityGap.greaterThan(0) && currentSavingsCap.greaterThan(0)
          ? Math.ceil(liquidityGap.dividedBy(currentSavingsCap).toNumber())
          : currentSavingsCap.greaterThan(0)
            ? 12
            : null;

      const saveHorizon = waitMonths ? Math.min(24, Math.max(6, waitMonths)) : 12;
      const additionalDown = Decimal.min(
        loanAmount,
        currentSavingsCap.times(saveHorizon).times('0.80')
      );
      const saveLaterLoan = Decimal.max(0, loanAmount.minus(additionalDown));
      let saveLaterEmi = new Decimal(0);
      let saveLaterInterest = new Decimal(0);
      if (saveLaterLoan.greaterThan(0)) {
        const laterSched = LoanCalculator.generateAmortizationSchedule({
          openingPrincipal: saveLaterLoan,
          annualInterestRate: annualRate,
          tenureInstallments: input.tenureMonths,
          method: InterestCalculationMethod.REDUCING_BALANCE,
          frequency: RecurrenceFrequency.MONTHLY,
          firstDueDate: referenceDate,
        });
        saveLaterEmi = laterSched.emiAmount;
        saveLaterInterest = laterSched.totalInterest;
      }

      buyNowVsSaveLater = {
        buyNowLoanAmount: loanAmount.toFixed(2),
        buyNowTotalInterest: totalInterest.toFixed(2),
        buyNowClassification: classification,
        waitMonthsToReachComfortableLiquidity: liquidityGap.greaterThan(0) ? waitMonths : 0,
        projectedAdditionalDownPayment: additionalDown.toFixed(2),
        saveLaterLoanAmount: saveLaterLoan.toFixed(2),
        saveLaterEmi: saveLaterEmi.toFixed(2),
        saveLaterTotalInterest: saveLaterInterest.toFixed(2),
        estimatedInterestSavedByWaiting: Decimal.max(
          0,
          totalInterest.minus(saveLaterInterest)
        ).toFixed(2),
      };
    }

    return {
      isSimulation: true,
      readOnly: true,
      disclaimer:
        'Affordability assessments use heuristic planning thresholds and historical cashflow averages, not universal lending or financial advice.',
      currency: context.currency,
      purchaseCategory: input.purchaseCategory,
      scenarioLabel,
      classification,
      classificationReasons: reasons,
      amortization: {
        loanAmount: loanAmount.toFixed(2),
        proposedEmi: proposedEmi.toFixed(2),
        totalInterestPayable: totalInterest.toFixed(2),
        totalLoanRepayment: totalRepayment.toFixed(2),
        totalPurchaseOutlay: totalPurchaseOutlay.toFixed(2),
        firstYearPrincipal: firstYearPrincipal.toFixed(2),
        firstYearInterest: firstYearInterest.toFixed(2),
      },
      monthlyOwnershipCostTotal: monthlyOwnershipTotal.toFixed(2),
      oneTimeCostTotal: oneTimeTotal.toFixed(2),
      totalUpfrontCashRequired: totalUpfrontCashRequired.toFixed(2),
      projectedMonthlySurplusAfterPurchase: projectedMonthlySurplus.toFixed(2),
      debtToIncomeRatioPercentage: dtiPct,
      remainingLiquidAssetsAfterPurchase: remainingLiquid.toFixed(2),
      postPurchaseEmergencyFundMonths: postEmergencyMonths,
      goalImpact: {
        activeGoalCount: goalsOverview.activeGoalCount,
        totalRequiredGoalMonthlySavings: requiredGoalSavings.toFixed(2),
        postPurchaseAvailableForGoals: postPurchaseAvailableForGoals.toFixed(2),
        goalShortfallMonthly: goalShortfallMonthly.toFixed(2),
        impactsExistingGoals,
      },
      context,
      buyNowVsSaveLater,
      dataSources: {
        actuals: [
          'Liquid account balances (excluding credit card liabilities)',
          'Existing loan EMI commitments',
          'Historical 3-month income and expense averages',
          'Active financial goal required monthly savings',
        ],
        userAssumptions: [
          `Purchase price (${price.toFixed(2)}), down payment (${downPayment.toFixed(2)}), ${annualRate.toFixed(2)}% p.a., ${input.tenureMonths} months`,
          `User-entered one-time costs (${oneTimeTotal.toFixed(2)}) and monthly ownership expenses (${monthlyOwnershipTotal.toFixed(2)})`,
        ],
        estimates: [
          'Post-purchase emergency fund coverage and Buy-Now vs. Save-Later interest savings',
        ],
      },
    };
  }

  public static async analyzePurchase(
    userId: string | mongoose.Types.ObjectId,
    rawInput: PurchaseAnalysisInput,
    referenceDate: Date = new Date()
  ): Promise<PurchaseAffordabilityResult> {
    const parsed = PurchaseAnalysisSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;
    const context = await this.buildFinancialContext(userId, input.currency, referenceDate);
    const goalsOverview = await GoalPlanningService.listGoalsWithProgress(
      userId,
      context.currency,
      false,
      referenceDate
    );

    return this.evaluateWithContext(
      input,
      context,
      goalsOverview,
      input.name || `${input.purchaseCategory} Purchase`,
      referenceDate
    );
  }

  public static async comparePurchaseScenarios(
    userId: string | mongoose.Types.ObjectId,
    rawInput: PurchaseScenarioCompareInput,
    referenceDate: Date = new Date()
  ): Promise<PurchaseComparisonResponse> {
    const parsed = PurchaseScenarioCompareSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const { baseInput, variants } = parsed.data;

    const context = await this.buildFinancialContext(userId, baseInput.currency, referenceDate);
    const goalsOverview = await GoalPlanningService.listGoalsWithProgress(
      userId,
      context.currency,
      false,
      referenceDate
    );

    const baseline = this.evaluateWithContext(
      baseInput,
      context,
      goalsOverview,
      baseInput.name || 'Baseline',
      referenceDate
    );

    const scenarios: PurchaseAffordabilityResult[] = variants.map((v) => {
      if (Number(v.downPayment) > Number(baseInput.purchasePrice)) {
        throw new ValidationError(
          `Scenario "${v.label}" down payment cannot exceed purchase price.`
        );
      }
      return this.evaluateWithContext(
        {
          ...baseInput,
          downPayment: v.downPayment,
          tenureMonths: v.tenureMonths,
          annualInterestRate: v.annualInterestRate ?? baseInput.annualInterestRate,
        },
        context,
        goalsOverview,
        v.label,
        referenceDate
      );
    });

    return {
      isSimulation: true,
      readOnly: true,
      disclaimer: baseline.disclaimer,
      baseline,
      scenarios,
    };
  }

  private static extractFingerprint(
    context: PurchaseFinancialContext,
    at: Date
  ): FinancialFingerprint {
    return {
      baselineMonthlyIncome: context.averageMonthlyIncome,
      baselineMonthlySurplus: context.currentMonthlySavingsCapacity,
      liquidAssets: context.currentLiquidAssets,
      monthlyDebtCommitments: context.existingMonthlyDebtEmi,
      totalLiabilities: context.creditCardOutstanding,
      totalInvestmentValue: context.currentNetWorth,
      requiredGoalMonthlySavings: context.monthlyGoalContributions,
      calculatedAt: at.toISOString(),
    };
  }

  private static detectStaleness(
    saved: FinancialFingerprint,
    live: PurchaseFinancialContext
  ): { isStale: boolean; staleReasons: string[] } {
    const reasons: string[] = [];
    const checks: Array<{ label: string; prev?: string; curr: string }> = [
      { label: 'Liquid assets', prev: saved.liquidAssets, curr: live.currentLiquidAssets },
      {
        label: 'Monthly savings capacity',
        prev: saved.baselineMonthlySurplus,
        curr: live.currentMonthlySavingsCapacity,
      },
      {
        label: 'Monthly debt commitments',
        prev: saved.monthlyDebtCommitments,
        curr: live.existingMonthlyDebtEmi,
      },
      {
        label: 'Average monthly income',
        prev: saved.baselineMonthlyIncome,
        curr: live.averageMonthlyIncome,
      },
      {
        label: 'Net worth',
        prev: saved.totalInvestmentValue,
        curr: live.currentNetWorth,
      },
      {
        label: 'Monthly goal commitments',
        prev: saved.requiredGoalMonthlySavings,
        curr: live.monthlyGoalContributions,
      },
    ];

    for (const c of checks) {
      if (c.prev === undefined) continue;
      const diff = new Decimal(c.curr).minus(new Decimal(c.prev)).abs();
      if (diff.greaterThan('100.00')) {
        reasons.push(`${c.label} changed from ${c.prev} to ${c.curr}.`);
      }
    }

    return { isStale: reasons.length > 0, staleReasons: reasons };
  }

  private static serializeScenario(
    doc: PurchaseScenarioDocument | (Record<string, unknown> & { _id: mongoose.Types.ObjectId }),
    liveContext: PurchaseFinancialContext
  ): SavedPurchaseScenarioItem {
    const d = doc as unknown as {
      _id: mongoose.Types.ObjectId;
      name: string;
      purchaseCategory: PurchaseCategory;
      currency: Currency;
      inputAssumptions: PurchaseInputPayload;
      snapshotResult: PurchaseAffordabilityResult;
      financialFingerprint: FinancialFingerprint;
      version: number;
      createdAt: Date;
      updatedAt: Date;
    };
    const { isStale, staleReasons } = this.detectStaleness(d.financialFingerprint, liveContext);
    return {
      id: d._id.toString(),
      name: d.name,
      purchaseCategory: d.purchaseCategory,
      currency: d.currency,
      inputAssumptions: d.inputAssumptions,
      snapshotResult: d.snapshotResult,
      financialFingerprint: d.financialFingerprint,
      isStale,
      staleReasons,
      version: d.version,
      createdAt: new Date(d.createdAt).toISOString(),
      updatedAt: new Date(d.updatedAt).toISOString(),
    };
  }

  public static async saveScenario(
    userId: string | mongoose.Types.ObjectId,
    rawInput: SavePurchaseScenarioInput,
    auditContext?: AuditContext
  ): Promise<SavedPurchaseScenarioItem> {
    const parsed = SavePurchaseScenarioSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const { name, inputAssumptions } = parsed.data;
    const now = new Date();
    const evaluation = await this.analyzePurchase(userId, inputAssumptions, now);
    const fingerprint = this.extractFingerprint(evaluation.context, now);

    const created = await PurchaseScenario.create({
      userId: new mongoose.Types.ObjectId(userId.toString()),
      name,
      purchaseCategory: evaluation.purchaseCategory,
      currency: evaluation.currency,
      inputAssumptions,
      snapshotResult: evaluation,
      financialFingerprint: fingerprint,
      version: 1,
    });

    await AuditService.log({
      userId,
      entityType: AuditEntityType.PURCHASE_SCENARIO,
      entityId: created._id as mongoose.Types.ObjectId,
      action: AuditAction.CREATE,
      newValues: {
        name,
        purchaseCategory: evaluation.purchaseCategory,
        classification: evaluation.classification,
      },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return this.serializeScenario(created, evaluation.context);
  }

  public static async listScenarios(
    userId: string | mongoose.Types.ObjectId
  ): Promise<SavedPurchaseScenarioItem[]> {
    const docs = await PurchaseScenario.find({ userId }).sort({ updatedAt: -1 }).lean();
    if (docs.length === 0) return [];

    const currencies = Array.from(new Set(docs.map((d) => d.currency)));
    const contextMap = new Map<Currency, PurchaseFinancialContext>();
    await Promise.all(
      currencies.map(async (curr) => {
        contextMap.set(curr, await this.buildFinancialContext(userId, curr));
      })
    );

    return docs.map((d) => this.serializeScenario(d, contextMap.get(d.currency)!));
  }

  public static async getScenarioById(
    userId: string | mongoose.Types.ObjectId,
    scenarioId: string
  ): Promise<SavedPurchaseScenarioItem> {
    if (!mongoose.Types.ObjectId.isValid(scenarioId)) {
      throw new ValidationError('Invalid scenario ID.');
    }
    const doc = await PurchaseScenario.findOne({ _id: scenarioId, userId }).lean();
    if (!doc) throw new NotFoundError(ResponseMessages.PURCHASE_SCENARIO_NOT_FOUND);

    const liveContext = await this.buildFinancialContext(userId, doc.currency);
    return this.serializeScenario(doc, liveContext);
  }

  public static async updateScenario(
    userId: string | mongoose.Types.ObjectId,
    scenarioId: string,
    rawInput: UpdatePurchaseScenarioInput,
    auditContext?: AuditContext
  ): Promise<SavedPurchaseScenarioItem> {
    if (!mongoose.Types.ObjectId.isValid(scenarioId)) {
      throw new ValidationError('Invalid scenario ID.');
    }
    const parsed = UpdatePurchaseScenarioSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const existing = await PurchaseScenario.findOne({ _id: scenarioId, userId });
    if (!existing) throw new NotFoundError(ResponseMessages.PURCHASE_SCENARIO_NOT_FOUND);
    if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
      throw new ConflictError('Scenario was modified concurrently.');
    }

    if (input.name !== undefined) existing.name = input.name;
    let liveContext: PurchaseFinancialContext;
    if (input.inputAssumptions !== undefined) {
      const now = new Date();
      const evalRes = await this.analyzePurchase(userId, input.inputAssumptions, now);
      existing.purchaseCategory = evalRes.purchaseCategory;
      existing.currency = evalRes.currency;
      existing.inputAssumptions = input.inputAssumptions;
      existing.snapshotResult = evalRes;
      existing.financialFingerprint = this.extractFingerprint(evalRes.context, now);
      liveContext = evalRes.context;
    } else {
      liveContext = await this.buildFinancialContext(userId, existing.currency);
    }

    existing.version += 1;
    await existing.save();

    await AuditService.log({
      userId,
      entityType: AuditEntityType.PURCHASE_SCENARIO,
      entityId: existing._id as mongoose.Types.ObjectId,
      action: AuditAction.UPDATE,
      newValues: { name: existing.name, version: existing.version },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return this.serializeScenario(existing, liveContext);
  }

  public static async deleteScenario(
    userId: string | mongoose.Types.ObjectId,
    scenarioId: string,
    auditContext?: AuditContext
  ): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(scenarioId)) {
      throw new ValidationError('Invalid scenario ID.');
    }
    const deleted = await PurchaseScenario.findOneAndDelete({ _id: scenarioId, userId });
    if (!deleted) throw new NotFoundError(ResponseMessages.PURCHASE_SCENARIO_NOT_FOUND);

    await AuditService.log({
      userId,
      entityType: AuditEntityType.PURCHASE_SCENARIO,
      entityId: deleted._id as mongoose.Types.ObjectId,
      action: AuditAction.DELETE,
      previousValues: { name: deleted.name },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });
  }
}

// Re-export z type inference helper cleanly
import { z } from 'zod';
