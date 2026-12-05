/**
 * WealthOS - Budget & Monthly Financial Planning Service
 * Domain engine for budget creation, category-level allocations, hierarchy validation,
 * deterministic rollover calculations, spending pace projections, and ledger tracking.
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import {
  AuditAction,
  AuditEntityType,
  BudgetPeriodType,
  BudgetRolloverOverspendPolicy,
  BudgetSpendingStatus,
  BudgetStatus,
  CategoryType,
  Currency,
  TransactionStatus,
  TransactionType,
} from '@/types/enums';
import {
  BudgetCategoryPerformance,
  BudgetCategoryRiskItem,
  BudgetListItem,
  BudgetSpendingPace,
  BudgetSummaryData,
  BudgetUpcomingCommitments,
  DashboardBudgetCompactSummary,
} from '@/types/budget';
import { RecurringService } from './recurring-service';
import { Budget, BudgetDocument, Category, Transaction } from '@/models';
import { MoneyUtil } from '@/lib/utils/money';
import { withTransaction } from '@/lib/mongodb';
import { AuditService } from './audit-service';
import {
  ConflictError,
  FinancialIntegrityError,
  NotFoundError,
  ValidationError,
} from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import {
  BudgetListQueryInput,
  BudgetListQuerySchema,
  CopyBudgetInput,
  CopyBudgetSchema,
  CreateBudgetInput,
  CreateBudgetSchema,
  UpdateBudgetInput,
  UpdateBudgetSchema,
} from '@/lib/validators/budget.validator';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MAX_ROLLOVER_CHAIN_MONTHS = 12;

interface AuditContext {
  ipAddress?: string;
  userAgent?: string;
}

interface LeanCategory {
  _id: mongoose.Types.ObjectId;
  userId?: mongoose.Types.ObjectId | null;
  name: string;
  type: CategoryType;
  parentId?: mongoose.Types.ObjectId | null;
  icon?: string;
  color?: string;
  isDefault: boolean;
  isActive: boolean;
}

export class BudgetService {
  /**
   * Computes exact UTC Date boundaries for a calendar month in Asia/Kolkata (IST, UTC+05:30).
   */
  public static getISTMonthBounds(
    year: number,
    month: number
  ): {
    periodStart: Date;
    periodEnd: Date;
    totalDaysInMonth: number;
    financialYearLabel: string;
    defaultName: string;
  } {
    // 1st day of month at 00:00:00.000 IST converted to UTC
    const startUtcMs = Date.UTC(year, month - 1, 1, 0, 0, 0, 0) - IST_OFFSET_MS;
    // Last day of month at 23:59:59.999 IST converted to UTC
    const endUtcMs = Date.UTC(year, month, 0, 23, 59, 59, 999) - IST_OFFSET_MS;
    const totalDaysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

    // Indian Financial Year runs April (4) through March (3)
    const fyStart = month >= 4 ? year : year - 1;
    const financialYearLabel = `FY ${fyStart}-${String(fyStart + 1).slice(2)}`;

    const monthName = new Date(Date.UTC(year, month - 1, 1)).toLocaleString('en-US', {
      month: 'long',
      timeZone: 'UTC',
    });

    return {
      periodStart: new Date(startUtcMs),
      periodEnd: new Date(endUtcMs),
      totalDaysInMonth,
      financialYearLabel,
      defaultName: `${monthName} ${year} Budget`,
    };
  }

  /**
   * Returns current year, month (1-12), and day-of-month in Asia/Kolkata timezone.
   */
  public static getCurrentISTDateParts(referenceDate: Date = new Date()): {
    year: number;
    month: number;
    day: number;
  } {
    const istDate = new Date(referenceDate.getTime() + IST_OFFSET_MS);
    return {
      year: istDate.getUTCFullYear(),
      month: istDate.getUTCMonth() + 1,
      day: istDate.getUTCDate(),
    };
  }

  /**
   * Resolves status based on utilization percentage and configurable thresholds.
   */
  public static resolveSpendingStatus(
    utilizationPercentage: number,
    effectiveLimit: Decimal,
    actualSpending: Decimal,
    approachingPercent: number = 85,
    exhaustedPercent: number = 100
  ): BudgetSpendingStatus {
    if (effectiveLimit.isZero()) {
      return actualSpending.greaterThan(0)
        ? BudgetSpendingStatus.OVER_BUDGET
        : BudgetSpendingStatus.UNDER_BUDGET;
    }

    if (actualSpending.greaterThan(effectiveLimit) || utilizationPercentage > exhaustedPercent) {
      return BudgetSpendingStatus.OVER_BUDGET;
    }

    if (utilizationPercentage >= exhaustedPercent || actualSpending.equals(effectiveLimit)) {
      return BudgetSpendingStatus.BUDGET_EXHAUSTED;
    }

    if (utilizationPercentage >= approachingPercent) {
      return BudgetSpendingStatus.APPROACHING_LIMIT;
    }

    return BudgetSpendingStatus.UNDER_BUDGET;
  }

  /**
   * Validates category allocations for ownership, expense compatibility, duplicates,
   * parent-child hierarchy double-counting, and overall limit adherence.
   */
  private static async validateAllocations(
    userId: string | mongoose.Types.ObjectId,
    overallLimit: Decimal,
    allocations: Array<{ categoryId: string; limit: string; rolloverEnabled?: boolean; notes?: string }>
  ): Promise<void> {
    if (allocations.length === 0) {
      return;
    }

    // 1. Prevent duplicate category allocations
    const seenIds = new Set<string>();
    for (const alloc of allocations) {
      if (seenIds.has(alloc.categoryId)) {
        throw new ValidationError('Duplicate category allocations are not allowed within the same budget.');
      }
      seenIds.add(alloc.categoryId);
    }

    // 2. Fetch all active categories accessible to this user
    const allAccessibleCategories = (await Category.find({
      $or: [{ userId }, { isDefault: true, userId: null }],
      isActive: true,
    })
      .select('_id userId name type parentId isDefault isActive')
      .lean()) as LeanCategory[];

    const categoryMap = new Map<string, LeanCategory>();
    for (const cat of allAccessibleCategories) {
      categoryMap.set(cat._id.toString(), cat);
    }

    // 3. Validate ownership, expense type, and total allocation sum
    let totalAllocated = new Decimal(0);
    for (const alloc of allocations) {
      const cat = categoryMap.get(alloc.categoryId);
      if (!cat) {
        throw new ValidationError(`Category ${alloc.categoryId} not found or access denied.`);
      }

      if (cat.type !== CategoryType.EXPENSE) {
        throw new ValidationError(
          `Category "${cat.name}" is an income category. Only expense categories can receive budget allocations.`
        );
      }

      totalAllocated = totalAllocated.plus(MoneyUtil.toDecimal(alloc.limit));
    }

    if (totalAllocated.greaterThan(overallLimit)) {
      throw new FinancialIntegrityError(ResponseMessages.BUDGET_ALLOCATION_EXCEEDS_LIMIT, {
        overallLimit: overallLimit.toFixed(2),
        totalAllocated: totalAllocated.toFixed(2),
      });
    }

    // 4. Prevent parent-child hierarchy double allocation
    for (const alloc of allocations) {
      let current = categoryMap.get(alloc.categoryId);
      const visited = new Set<string>([alloc.categoryId]);

      while (current?.parentId) {
        const parentIdStr = current.parentId.toString();
        if (visited.has(parentIdStr)) break;
        visited.add(parentIdStr);

        if (seenIds.has(parentIdStr)) {
          const allocatedCat = categoryMap.get(alloc.categoryId);
          const parentCat = categoryMap.get(parentIdStr);
          throw new ValidationError(
            `Cannot allocate both parent category "${parentCat?.name}" and child category "${allocatedCat?.name}" in the same budget to prevent double counting.`
          );
        }
        current = categoryMap.get(parentIdStr);
      }
    }
  }

  /**
   * Creates a new monthly budget with category allocations and rollover settings.
   */
  public static async createBudget(
    userId: string | mongoose.Types.ObjectId,
    rawInput: CreateBudgetInput,
    auditContext?: AuditContext
  ): Promise<BudgetDocument> {
    const parsed = CreateBudgetSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }

    const input = parsed.data;

    if (input.idempotencyKey) {
      const existingByKey = await Budget.findOne({
        userId,
        idempotencyKey: input.idempotencyKey,
      });
      if (existingByKey) {
        return existingByKey;
      }
    }

    const { periodStart, periodEnd, defaultName } = this.getISTMonthBounds(input.year, input.month);
    const overallLimitDecimal = MoneyUtil.toDecimal(input.overallLimit);

    // Ensure no overlapping active budget exists for user, currency, year, and month
    const existingActive = await Budget.findOne({
      userId,
      currency: input.currency,
      periodType: input.periodType,
      year: input.year,
      month: input.month,
      status: BudgetStatus.ACTIVE,
    }).lean();

    if (existingActive) {
      throw new ConflictError(ResponseMessages.BUDGET_DUPLICATE_PERIOD);
    }

    await this.validateAllocations(userId, overallLimitDecimal, input.allocations);

    return withTransaction(async (session) => {
      const [created] = await Budget.create(
        [
          {
            userId: new mongoose.Types.ObjectId(userId.toString()),
            name: input.name || defaultName,
            currency: input.currency,
            periodType: input.periodType,
            year: input.year,
            month: input.month,
            periodStart,
            periodEnd,
            overallLimit: MoneyUtil.toDecimal128(overallLimitDecimal),
            allocations: input.allocations.map((a) => ({
              categoryId: new mongoose.Types.ObjectId(a.categoryId),
              limit: MoneyUtil.toDecimal128(a.limit),
              rolloverEnabled: a.rolloverEnabled ?? true,
              notes: a.notes,
            })),
            rolloverConfig: input.rolloverConfig,
            alertThresholds: input.alertThresholds,
            ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
            status: BudgetStatus.ACTIVE,
            version: 1,
          },
        ],
        { session }
      );

      await AuditService.log({
        userId,
        entityType: AuditEntityType.BUDGET,
        entityId: created._id,
        action: AuditAction.CREATE,
        newValues: {
          name: created.name,
          year: created.year,
          month: created.month,
          currency: created.currency,
          overallLimit: overallLimitDecimal.toFixed(2),
          allocationCount: created.allocations.length,
        },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return created;
    });
  }

  /**
   * Updates an active budget atomically using optimistic version control.
   */
  public static async updateBudget(
    userId: string | mongoose.Types.ObjectId,
    budgetId: string,
    rawInput: UpdateBudgetInput,
    auditContext?: AuditContext
  ): Promise<BudgetDocument> {
    if (!mongoose.Types.ObjectId.isValid(budgetId)) {
      throw new ValidationError('Invalid budget ID format.');
    }

    const parsed = UpdateBudgetSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    return withTransaction(async (session) => {
      const existing = await Budget.findOne({ _id: budgetId, userId }).session(session);
      if (!existing) {
        throw new NotFoundError(ResponseMessages.BUDGET_NOT_FOUND);
      }

      if (existing.status === BudgetStatus.ARCHIVED) {
        throw new ValidationError('Archived budgets cannot be modified.');
      }

      if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
        throw new ConflictError(ResponseMessages.BUDGET_CONCURRENCY_CONFLICT);
      }

      const nextOverallLimit =
        input.overallLimit !== undefined
          ? MoneyUtil.toDecimal(input.overallLimit)
          : MoneyUtil.toDecimal(existing.overallLimit);

      const nextAllocations =
        input.allocations !== undefined
          ? input.allocations
          : existing.allocations.map((a) => ({
            categoryId: a.categoryId.toString(),
            limit: MoneyUtil.toDecimal(a.limit).toFixed(2),
            rolloverEnabled: a.rolloverEnabled,
            notes: a.notes,
          }));

      await this.validateAllocations(userId, nextOverallLimit, nextAllocations);

      const updateFields: Record<string, unknown> = {};
      if (input.name !== undefined) updateFields.name = input.name;
      if (input.overallLimit !== undefined) {
        updateFields.overallLimit = MoneyUtil.toDecimal128(nextOverallLimit);
      }
      if (input.allocations !== undefined) {
        updateFields.allocations = nextAllocations.map((a) => ({
          categoryId: new mongoose.Types.ObjectId(a.categoryId),
          limit: MoneyUtil.toDecimal128(a.limit),
          rolloverEnabled: a.rolloverEnabled ?? true,
          notes: a.notes,
        }));
      }
      if (input.rolloverConfig !== undefined) updateFields.rolloverConfig = input.rolloverConfig;
      if (input.alertThresholds !== undefined) updateFields.alertThresholds = input.alertThresholds;

      const updated = await Budget.findOneAndUpdate(
        {
          _id: existing._id,
          userId,
          version: existing.version,
          status: BudgetStatus.ACTIVE,
        },
        {
          $set: updateFields,
          $inc: { version: 1 },
        },
        { new: true, session }
      );

      if (!updated) {
        throw new ConflictError(ResponseMessages.BUDGET_CONCURRENCY_CONFLICT);
      }

      await AuditService.log({
        userId,
        entityType: AuditEntityType.BUDGET,
        entityId: updated._id,
        action: AuditAction.UPDATE,
        previousValues: {
          overallLimit: MoneyUtil.toDecimal(existing.overallLimit).toFixed(2),
          version: existing.version,
        },
        newValues: {
          overallLimit: MoneyUtil.toDecimal(updated.overallLimit).toFixed(2),
          version: updated.version,
        },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return updated;
    });
  }

  /**
   * Archives a budget (soft deletion) while preserving historical reproducibility.
   */
  public static async archiveBudget(
    userId: string | mongoose.Types.ObjectId,
    budgetId: string,
    auditContext?: AuditContext
  ): Promise<BudgetDocument> {
    if (!mongoose.Types.ObjectId.isValid(budgetId)) {
      throw new ValidationError('Invalid budget ID format.');
    }

    return withTransaction(async (session) => {
      const existing = await Budget.findOne({ _id: budgetId, userId }).session(session);
      if (!existing) {
        throw new NotFoundError(ResponseMessages.BUDGET_NOT_FOUND);
      }

      if (existing.status === BudgetStatus.ARCHIVED) {
        return existing;
      }

      existing.status = BudgetStatus.ARCHIVED;
      existing.version += 1;
      await existing.save({ session });

      await AuditService.log({
        userId,
        entityType: AuditEntityType.BUDGET,
        entityId: existing._id,
        action: AuditAction.ARCHIVE,
        previousValues: { status: BudgetStatus.ACTIVE },
        newValues: { status: BudgetStatus.ARCHIVED },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return existing;
    });
  }

  /**
   * Copies an existing budget's limits and category allocations to a target month.
   */
  public static async copyBudget(
    userId: string | mongoose.Types.ObjectId,
    sourceBudgetId: string,
    rawInput: CopyBudgetInput,
    auditContext?: AuditContext
  ): Promise<BudgetDocument> {
    if (!mongoose.Types.ObjectId.isValid(sourceBudgetId)) {
      throw new ValidationError('Invalid source budget ID format.');
    }

    const parsed = CopyBudgetSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const source = await Budget.findOne({ _id: sourceBudgetId, userId }).lean();
    if (!source) {
      throw new NotFoundError(ResponseMessages.BUDGET_NOT_FOUND);
    }

    const { defaultName } = this.getISTMonthBounds(input.targetYear, input.targetMonth);

    return this.createBudget(
      userId,
      {
        name: input.name || defaultName,
        currency: source.currency,
        periodType: source.periodType,
        year: input.targetYear,
        month: input.targetMonth,
        overallLimit: MoneyUtil.toDecimal(source.overallLimit).toFixed(2),
        allocations: source.allocations.map((a) => ({
          categoryId: a.categoryId.toString(),
          limit: MoneyUtil.toDecimal(a.limit).toFixed(2),
          rolloverEnabled: a.rolloverEnabled,
          notes: a.notes,
        })),
        rolloverConfig: input.includeRolloverConfig
          ? {
            enabled: source.rolloverConfig?.enabled ?? false,
            overspendPolicy:
              source.rolloverConfig?.overspendPolicy ?? BudgetRolloverOverspendPolicy.RESET_TO_ZERO,
            maxCarryoverPercent: source.rolloverConfig?.maxCarryoverPercent ?? null,
          }
          : {
            enabled: false,
            overspendPolicy: BudgetRolloverOverspendPolicy.RESET_TO_ZERO,
            maxCarryoverPercent: null,
          },
        alertThresholds: {
          approachingPercent: source.alertThresholds?.approachingPercent ?? 85,
          exhaustedPercent: source.alertThresholds?.exhaustedPercent ?? 100,
        },
      },
      auditContext
    );
  }

  /**
   * Computes category-level net spending from the Transaction ledger for a given period & currency.
   * - Unwinds split transactions to split categories (no parent double-counting)
   * - Deducts refunds as contra-expenses (falling back to originalTransactionId category when needed)
   * - Excludes transfers, income, and cancelled/deleted transactions
   * - Follows FinancialCalculator rules for outflow/inflow adjustments
   */
  private static async computePeriodCategorySpendingMap(
    userId: string | mongoose.Types.ObjectId,
    currency: Currency,
    periodStart: Date,
    periodEnd: Date
  ): Promise<Map<string, Decimal>> {
    const transactions = await Transaction.find({
      userId,
      currency,
      status: { $in: [TransactionStatus.POSTED, TransactionStatus.CLEARED] },
      type: { $in: [TransactionType.EXPENSE, TransactionType.REFUND, TransactionType.ADJUSTMENT] },
      transactionDate: { $gte: periodStart, $lte: periodEnd },
    })
      .select('type amount categoryId splits originalTransactionId metadata')
      .lean();

    // Resolve any refunds missing categoryId by looking up originalTransactionId in a single batch
    const refundOriginalsToFetch = transactions
      .filter((t) => t.type === TransactionType.REFUND && !t.categoryId && (!t.splits || t.splits.length === 0) && t.originalTransactionId)
      .map((t) => t.originalTransactionId as mongoose.Types.ObjectId);

    const originalTxMap = new Map<string, { categoryId?: mongoose.Types.ObjectId | null }>();
    if (refundOriginalsToFetch.length > 0) {
      const originals = await Transaction.find({
        _id: { $in: refundOriginalsToFetch },
        userId,
      })
        .select('_id categoryId')
        .lean();
      for (const orig of originals) {
        originalTxMap.set(orig._id.toString(), { categoryId: orig.categoryId });
      }
    }

    const spendingMap = new Map<string, Decimal>();

    const addAmount = (catKey: string, delta: Decimal) => {
      const current = spendingMap.get(catKey) || new Decimal(0);
      spendingMap.set(catKey, current.plus(delta));
    };

    for (const tx of transactions) {
      // Determine signed multiplier: +1 for expense/outflow adjustment, -1 for refund/inflow adjustment
      let sign = 1;
      if (tx.type === TransactionType.REFUND) {
        sign = -1;
      } else if (tx.type === TransactionType.ADJUSTMENT) {
        const isOutflow = Boolean((tx.metadata as Record<string, unknown> | undefined)?.isOutflow);
        // Only expense-categorized adjustments affect budget spending
        if (!tx.categoryId && (!tx.splits || tx.splits.length === 0)) {
          continue;
        }
        sign = isOutflow ? 1 : -1;
      }

      if (tx.splits && tx.splits.length > 0) {
        for (const split of tx.splits) {
          const splitAmt = MoneyUtil.toDecimal(split.amount).times(sign);
          const catKey = split.categoryId ? split.categoryId.toString() : 'uncategorized';
          addAmount(catKey, splitAmt);
        }
      } else {
        const txAmt = MoneyUtil.toDecimal(tx.amount).times(sign);
        let resolvedCatId = tx.categoryId ? tx.categoryId.toString() : null;
        if (!resolvedCatId && tx.type === TransactionType.REFUND && tx.originalTransactionId) {
          const orig = originalTxMap.get(tx.originalTransactionId.toString());
          resolvedCatId = orig?.categoryId ? orig.categoryId.toString() : null;
        }
        addAmount(resolvedCatId || 'uncategorized', txAmt);
      }
    }

    return spendingMap;
  }

  /**
   * Maps any child category ID to its allocated ancestor category ID (if an ancestor is allocated).
   * Guarantees child expenses roll up into an allocated parent category cleanly.
   */
  private static buildCategoryAllocationRollupMap(
    allocatedCategoryIds: Set<string>,
    allCategories: LeanCategory[]
  ): Map<string, string> {
    const parentLookup = new Map<string, string | null>();
    for (const c of allCategories) {
      parentLookup.set(c._id.toString(), c.parentId ? c.parentId.toString() : null);
    }

    const rollupMap = new Map<string, string>();
    for (const c of allCategories) {
      const catId = c._id.toString();
      if (allocatedCategoryIds.has(catId)) {
        rollupMap.set(catId, catId);
        continue;
      }

      let cursor: string | null | undefined = parentLookup.get(catId);
      const visited = new Set<string>([catId]);
      while (cursor) {
        if (visited.has(cursor)) break;
        visited.add(cursor);
        if (allocatedCategoryIds.has(cursor)) {
          rollupMap.set(catId, cursor);
          break;
        }
        cursor = parentLookup.get(cursor);
      }
    }

    return rollupMap;
  }

  /**
   * Calculates deterministic category-level rollover carryovers into the target budget
   * by walking consecutive active preceding monthly budgets (up to MAX_ROLLOVER_CHAIN_MONTHS).
   */
  private static async computeCategoryRollovers(
    userId: string | mongoose.Types.ObjectId,
    targetBudget: BudgetDocument | (IBudgetLean & { _id: mongoose.Types.ObjectId }),
    allCategories: LeanCategory[]
  ): Promise<Map<string, Decimal>> {
    const rolloverMap = new Map<string, Decimal>();

    if (!targetBudget.rolloverConfig?.enabled) {
      return rolloverMap;
    }

    // Build chronological list of up to MAX_ROLLOVER_CHAIN_MONTHS preceding (year, month) pairs
    const priorMonths: Array<{ year: number; month: number }> = [];
    let y = targetBudget.year;
    let m = targetBudget.month;
    for (let i = 0; i < MAX_ROLLOVER_CHAIN_MONTHS; i++) {
      m -= 1;
      if (m === 0) {
        m = 12;
        y -= 1;
      }
      priorMonths.push({ year: y, month: m });
    }

    // Fetch all active budgets in those prior months in 1 query
    const priorBudgets = await Budget.find({
      userId,
      currency: targetBudget.currency,
      periodType: BudgetPeriodType.MONTHLY,
      status: BudgetStatus.ACTIVE,
      $or: priorMonths.map((pm) => ({ year: pm.year, month: pm.month })),
    }).lean();

    if (priorBudgets.length === 0) {
      return rolloverMap;
    }

    const budgetByYm = new Map<string, typeof priorBudgets[number]>();
    for (const pb of priorBudgets) {
      budgetByYm.set(`${pb.year}-${pb.month}`, pb);
    }

    // Find contiguous chain starting from M-1 backwards while rollover is enabled
    const contiguousChain: typeof priorBudgets = [];
    for (const pm of priorMonths) {
      const found = budgetByYm.get(`${pm.year}-${pm.month}`);
      if (!found) break;
      contiguousChain.unshift(found); // oldest first
      if (!found.rolloverConfig?.enabled) {
        break; // Stop chain if an earlier month had rollover disabled
      }
    }

    if (contiguousChain.length === 0) {
      return rolloverMap;
    }

    // Fetch all relevant transactions across the entire chain window in 1 batched query
    const chainStart = contiguousChain[0].periodStart;
    const chainEnd = contiguousChain[contiguousChain.length - 1].periodEnd;

    const chainTxs = await Transaction.find({
      userId,
      currency: targetBudget.currency,
      status: { $in: [TransactionStatus.POSTED, TransactionStatus.CLEARED] },
      type: { $in: [TransactionType.EXPENSE, TransactionType.REFUND, TransactionType.ADJUSTMENT] },
      transactionDate: { $gte: chainStart, $lte: chainEnd },
    })
      .select('type amount categoryId splits originalTransactionId transactionDate metadata')
      .lean();

    // Propagate carryovers chronologically from oldest month in chain to targetBudget
    let incomingCarryover = new Map<string, Decimal>();

    for (const periodBudget of contiguousChain) {
      const allocatedIds = new Set(periodBudget.allocations.map((a) => a.categoryId.toString()));
      const rollupMap = this.buildCategoryAllocationRollupMap(allocatedIds, allCategories);

      // Sum spending for this period's window
      const rawSpending = new Map<string, Decimal>();
      const periodTxs = chainTxs.filter(
        (t) => t.transactionDate >= periodBudget.periodStart && t.transactionDate <= periodBudget.periodEnd
      );

      for (const tx of periodTxs) {
        let sign = 1;
        if (tx.type === TransactionType.REFUND) sign = -1;
        else if (tx.type === TransactionType.ADJUSTMENT) {
          if (!tx.categoryId && (!tx.splits || tx.splits.length === 0)) continue;
          sign = (tx.metadata as Record<string, unknown> | undefined)?.isOutflow ? 1 : -1;
        }

        if (tx.splits && tx.splits.length > 0) {
          for (const split of tx.splits) {
            const cId = split.categoryId ? split.categoryId.toString() : 'uncategorized';
            const targetId = rollupMap.get(cId) || cId;
            rawSpending.set(
              targetId,
              (rawSpending.get(targetId) || new Decimal(0)).plus(MoneyUtil.toDecimal(split.amount).times(sign))
            );
          }
        } else {
          const cId = tx.categoryId ? tx.categoryId.toString() : 'uncategorized';
          const targetId = rollupMap.get(cId) || cId;
          rawSpending.set(
            targetId,
            (rawSpending.get(targetId) || new Decimal(0)).plus(MoneyUtil.toDecimal(tx.amount).times(sign))
          );
        }
      }

      const outgoingCarryover = new Map<string, Decimal>();
      const policy =
        periodBudget.rolloverConfig?.overspendPolicy || BudgetRolloverOverspendPolicy.RESET_TO_ZERO;
      const maxPct = periodBudget.rolloverConfig?.maxCarryoverPercent;

      for (const alloc of periodBudget.allocations) {
        const catId = alloc.categoryId.toString();
        const baseLimit = MoneyUtil.toDecimal(alloc.limit);
        const carryIn = incomingCarryover.get(catId) || new Decimal(0);
        const effective = Decimal.max(0, baseLimit.plus(carryIn));
        const spent = Decimal.max(0, rawSpending.get(catId) || new Decimal(0));
        const delta = effective.minus(spent);

        if (alloc.rolloverEnabled === false) {
          outgoingCarryover.set(catId, new Decimal(0));
          continue;
        }

        if (delta.greaterThan(0)) {
          let capped = delta;
          if (maxPct !== null && maxPct !== undefined) {
            const cap = baseLimit.times(maxPct).dividedBy(100);
            capped = Decimal.min(delta, cap);
          }
          outgoingCarryover.set(catId, capped);
        } else if (delta.lessThan(0) && policy === BudgetRolloverOverspendPolicy.DEDUCT_FROM_NEXT) {
          outgoingCarryover.set(catId, delta);
        } else {
          outgoingCarryover.set(catId, new Decimal(0));
        }
      }

      incomingCarryover = outgoingCarryover;
    }

    // Apply only to categories that exist in targetBudget and have rolloverEnabled
    for (const alloc of targetBudget.allocations) {
      const catId = alloc.categoryId.toString();
      if (alloc.rolloverEnabled !== false && incomingCarryover.has(catId)) {
        rolloverMap.set(catId, incomingCarryover.get(catId)!);
      }
    }

    return rolloverMap;
  }

  /**
   * Computes full budget tracking summary, category performance, rollover, and spending pace projections.
   */
  public static async getBudgetSummary(
    userId: string | mongoose.Types.ObjectId,
    budgetId: string,
    referenceDate: Date = new Date()
  ): Promise<BudgetSummaryData> {
    if (!mongoose.Types.ObjectId.isValid(budgetId)) {
      throw new ValidationError('Invalid budget ID format.');
    }

    const budget = await Budget.findOne({ _id: budgetId, userId }).lean();
    if (!budget) {
      throw new NotFoundError(ResponseMessages.BUDGET_NOT_FOUND);
    }

    return this.buildBudgetSummaryFromDoc(userId, budget, referenceDate);
  }

  /**
   * Builds complete BudgetSummaryData from a lean Budget document.
   */
  private static async buildBudgetSummaryFromDoc(
    userId: string | mongoose.Types.ObjectId,
    budget: IBudgetLean & { _id: mongoose.Types.ObjectId },
    referenceDate: Date = new Date()
  ): Promise<BudgetSummaryData> {
    const allCategories = (await Category.find({
      $or: [{ userId }, { isDefault: true, userId: null }],
    })
      .select('_id userId name type parentId icon color isDefault isActive')
      .lean()) as LeanCategory[];

    const categoryMap = new Map<string, LeanCategory>();
    for (const c of allCategories) {
      categoryMap.set(c._id.toString(), c);
    }

    const [rawSpendingMap, rolloverMap, upcomingCommitmentsRaw] = await Promise.all([
      this.computePeriodCategorySpendingMap(userId, budget.currency, budget.periodStart, budget.periodEnd),
      this.computeCategoryRollovers(userId, budget, allCategories),
      RecurringService.getUpcomingCommitmentsInRange(
        userId,
        budget.currency,
        budget.periodStart,
        budget.periodEnd
      ),
    ]);

    const allocatedCategoryIds = new Set(budget.allocations.map((a) => a.categoryId.toString()));
    const rollupMap = this.buildCategoryAllocationRollupMap(allocatedCategoryIds, allCategories);

    // Aggregate raw spending into allocated categories vs unallocated spending
    const allocatedSpendingMap = new Map<string, Decimal>();
    let unallocatedSpending = new Decimal(0);

    for (const [catId, amount] of rawSpendingMap.entries()) {
      const targetAllocatedId = rollupMap.get(catId);
      if (targetAllocatedId) {
        allocatedSpendingMap.set(
          targetAllocatedId,
          (allocatedSpendingMap.get(targetAllocatedId) || new Decimal(0)).plus(amount)
        );
      } else {
        unallocatedSpending = unallocatedSpending.plus(amount);
      }
    }

    if (unallocatedSpending.lessThan(0)) {
      unallocatedSpending = new Decimal(0);
    }

    // Pace & calendar calculations in Asia/Kolkata
    const { totalDaysInMonth, financialYearLabel } = this.getISTMonthBounds(budget.year, budget.month);
    const istNow = this.getCurrentISTDateParts(referenceDate);

    let elapsedDays = 0;
    if (budget.year < istNow.year || (budget.year === istNow.year && budget.month < istNow.month)) {
      elapsedDays = totalDaysInMonth;
    } else if (budget.year === istNow.year && budget.month === istNow.month) {
      elapsedDays = Math.max(1, Math.min(istNow.day, totalDaysInMonth));
    } else {
      elapsedDays = 0; // Future month
    }
    const remainingDays = Math.max(0, totalDaysInMonth - elapsedDays);

    const approachingThreshold = budget.alertThresholds?.approachingPercent ?? 85;
    const exhaustedThreshold = budget.alertThresholds?.exhaustedPercent ?? 100;

    let totalAllocated = new Decimal(0);
    let totalRolloverAmount = new Decimal(0);
    let totalAllocatedSpending = new Decimal(0);

    const categories: BudgetCategoryPerformance[] = [];
    const categoriesAtRisk: BudgetCategoryRiskItem[] = [];

    for (const alloc of budget.allocations) {
      const catId = alloc.categoryId.toString();
      const catMeta = categoryMap.get(catId);
      const allocatedDecimal = MoneyUtil.toDecimal(alloc.limit);
      const rolloverDecimal = rolloverMap.get(catId) || new Decimal(0);
      const effectiveLimit = Decimal.max(0, allocatedDecimal.plus(rolloverDecimal));

      const rawCatSpent = allocatedSpendingMap.get(catId) || new Decimal(0);
      const actualCatSpending = Decimal.max(0, rawCatSpent);

      const remainingCat = Decimal.max(0, effectiveLimit.minus(actualCatSpending));
      const overspentCat = Decimal.max(0, actualCatSpending.minus(effectiveLimit));

      const utilizationPct = effectiveLimit.greaterThan(0)
        ? actualCatSpending.dividedBy(effectiveLimit).times(100).toDecimalPlaces(1).toNumber()
        : actualCatSpending.greaterThan(0)
          ? 100
          : 0;

      const status = this.resolveSpendingStatus(
        utilizationPct,
        effectiveLimit,
        actualCatSpending,
        approachingThreshold,
        exhaustedThreshold
      );

      const projectedCatSpending =
        elapsedDays > 0
          ? actualCatSpending.dividedBy(elapsedDays).times(totalDaysInMonth)
          : new Decimal(0);

      const likelyToExceed =
        elapsedDays > 0 &&
        actualCatSpending.greaterThan(0) &&
        projectedCatSpending.greaterThan(effectiveLimit);

      totalAllocated = totalAllocated.plus(allocatedDecimal);
      totalRolloverAmount = totalRolloverAmount.plus(rolloverDecimal);
      totalAllocatedSpending = totalAllocatedSpending.plus(actualCatSpending);

      if (
        likelyToExceed ||
        status === BudgetSpendingStatus.APPROACHING_LIMIT ||
        status === BudgetSpendingStatus.OVER_BUDGET ||
        status === BudgetSpendingStatus.BUDGET_EXHAUSTED
      ) {
        categoriesAtRisk.push({
          categoryId: catId,
          categoryName: catMeta?.name || 'Unknown Category',
          projectedSpending: projectedCatSpending.toFixed(2),
          effectiveLimit: effectiveLimit.toFixed(2),
          status,
        });
      }

      categories.push({
        categoryId: catId,
        categoryName: catMeta?.name || 'Unknown Category',
        categoryIcon: catMeta?.icon,
        categoryColor: catMeta?.color,
        parentCategoryId: catMeta?.parentId ? catMeta.parentId.toString() : undefined,
        allocatedAmount: allocatedDecimal.toFixed(2),
        rolloverAmount: rolloverDecimal.toFixed(2),
        effectiveLimit: effectiveLimit.toFixed(2),
        actualSpending: actualCatSpending.toFixed(2),
        remainingAmount: remainingCat.toFixed(2),
        overspentAmount: overspentCat.toFixed(2),
        utilizationPercentage: utilizationPct,
        status,
        rolloverEnabled: alloc.rolloverEnabled !== false,
        projectedSpending: projectedCatSpending.toFixed(2),
        likelyToExceed,
        notes: alloc.notes,
      });
    }

    // Sort categories by utilization % descending, then allocated amount descending
    categories.sort((a, b) => b.utilizationPercentage - a.utilizationPercentage);

    const overallLimitDecimal = MoneyUtil.toDecimal(budget.overallLimit);
    const effectiveOverallLimit = Decimal.max(0, overallLimitDecimal.plus(totalRolloverAmount));
    const unallocatedAmount = Decimal.max(0, overallLimitDecimal.minus(totalAllocated));
    const totalActualSpending = Decimal.max(0, totalAllocatedSpending.plus(unallocatedSpending));
    const remainingBudget = Decimal.max(0, effectiveOverallLimit.minus(totalActualSpending));
    const overspentAmount = Decimal.max(0, totalActualSpending.minus(effectiveOverallLimit));

    const overallUtilization = effectiveOverallLimit.greaterThan(0)
      ? totalActualSpending.dividedBy(effectiveOverallLimit).times(100).toDecimalPlaces(1).toNumber()
      : totalActualSpending.greaterThan(0)
        ? 100
        : 0;

    const overallStatus = this.resolveSpendingStatus(
      overallUtilization,
      effectiveOverallLimit,
      totalActualSpending,
      approachingThreshold,
      exhaustedThreshold
    );

    const insufficientData = elapsedDays === 0 || totalActualSpending.isZero();
    const avgDaily =
      elapsedDays > 0 ? totalActualSpending.dividedBy(elapsedDays) : new Decimal(0);
    const expectedMonthEnd = avgDaily.times(totalDaysInMonth);
    const projectedRemaining = Decimal.max(0, effectiveOverallLimit.minus(expectedMonthEnd));
    const projectedOverspend = Decimal.max(0, expectedMonthEnd.minus(effectiveOverallLimit));

    const pace: BudgetSpendingPace = {
      isEstimate: true,
      totalDaysInMonth,
      elapsedDays,
      remainingDays,
      averageDailySpending: avgDaily.toFixed(2),
      actualSpendingSoFar: totalActualSpending.toFixed(2),
      expectedMonthEndSpending: expectedMonthEnd.toFixed(2),
      projectedRemainingBudget: projectedRemaining.toFixed(2),
      projectedOverspendAmount: projectedOverspend.toFixed(2),
      insufficientData,
      categoriesAtRisk,
    };

    // Roll up upcoming recurring commitments into allocated categories (zero double counting)
    const upcomingByAllocatedCat = new Map<string, Decimal>();
    for (const [catId, amt] of upcomingCommitmentsRaw.expenseByCategory.entries()) {
      const targetId = rollupMap.get(catId) || catId;
      upcomingByAllocatedCat.set(
        targetId,
        (upcomingByAllocatedCat.get(targetId) || new Decimal(0)).plus(amt)
      );
    }

    const categoriesAtRiskOfOverspend: BudgetUpcomingCommitments['categoriesAtRiskOfOverspend'] = [];
    for (const cat of categories) {
      const upcomingCatAmt = upcomingByAllocatedCat.get(cat.categoryId) || new Decimal(0);
      if (upcomingCatAmt.isZero()) continue;
      const actualCat = MoneyUtil.toDecimal(cat.actualSpending);
      const effectiveCat = MoneyUtil.toDecimal(cat.effectiveLimit);
      const forecastedCat = actualCat.plus(upcomingCatAmt);
      if (forecastedCat.greaterThan(effectiveCat)) {
        categoriesAtRiskOfOverspend.push({
          categoryId: cat.categoryId,
          categoryName: cat.categoryName,
          actualSpending: actualCat.toFixed(2),
          upcomingCommitment: upcomingCatAmt.toFixed(2),
          forecastedTotal: forecastedCat.toFixed(2),
          effectiveLimit: effectiveCat.toFixed(2),
        });
      }
    }

    const forecastedTotalSpending = totalActualSpending.plus(
      upcomingCommitmentsRaw.totalExpenseCommitment
    );
    const forecastedOverspendAmount = Decimal.max(
      0,
      forecastedTotalSpending.minus(effectiveOverallLimit)
    );

    const upcomingCommitments: BudgetUpcomingCommitments = {
      isEstimate: true,
      totalUpcomingExpense: upcomingCommitmentsRaw.totalExpenseCommitment.toFixed(2),
      forecastedTotalSpending: forecastedTotalSpending.toFixed(2),
      forecastedOverspendAmount: forecastedOverspendAmount.toFixed(2),
      categoriesAtRiskOfOverspend,
    };

    return {
      id: budget._id.toString(),
      name: budget.name,
      currency: budget.currency,
      periodType: budget.periodType,
      year: budget.year,
      month: budget.month,
      financialYearLabel,
      periodStart: budget.periodStart.toISOString(),
      periodEnd: budget.periodEnd.toISOString(),
      status: budget.status,
      version: budget.version,
      overallLimit: overallLimitDecimal.toFixed(2),
      totalRolloverAmount: totalRolloverAmount.toFixed(2),
      effectiveOverallLimit: effectiveOverallLimit.toFixed(2),
      totalAllocated: totalAllocated.toFixed(2),
      unallocatedAmount: unallocatedAmount.toFixed(2),
      actualSpending: totalActualSpending.toFixed(2),
      unallocatedSpending: unallocatedSpending.toFixed(2),
      remainingBudget: remainingBudget.toFixed(2),
      overspentAmount: overspentAmount.toFixed(2),
      utilizationPercentage: overallUtilization,
      spendingStatus: overallStatus,
      rolloverConfig: {
        enabled: budget.rolloverConfig?.enabled ?? false,
        overspendPolicy:
          budget.rolloverConfig?.overspendPolicy ?? BudgetRolloverOverspendPolicy.RESET_TO_ZERO,
        maxCarryoverPercent: budget.rolloverConfig?.maxCarryoverPercent ?? null,
      },
      alertThresholds: {
        approachingPercent: approachingThreshold,
        exhaustedPercent: exhaustedThreshold,
      },
      categories,
      pace,
      upcomingCommitments,
      createdAt: budget.createdAt.toISOString(),
      updatedAt: budget.updatedAt.toISOString(),
    };
  }

  /**
   * Lists budgets for the authenticated user with lightweight spending summaries.
   * Avoids N+1 queries by batching transaction retrieval across the returned page window.
   */
  public static async listBudgets(
    userId: string | mongoose.Types.ObjectId,
    rawQuery: BudgetListQueryInput = {}
  ): Promise<{
    budgets: BudgetListItem[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const parsed = BudgetListQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const query = parsed.data;

    const filter: Record<string, unknown> = { userId };
    if (query.status) filter.status = query.status;
    if (query.year) filter.year = query.year;
    if (query.month) filter.month = query.month;
    if (query.currency) filter.currency = query.currency;

    const skip = (query.page - 1) * query.limit;

    const [docs, total] = await Promise.all([
      Budget.find(filter)
        .sort({ year: -1, month: -1, createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean(),
      Budget.countDocuments(filter),
    ]);

    if (docs.length === 0) {
      return {
        budgets: [],
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit) || 1,
      };
    }

    // Batch-fetch all transactions spanning the listed budgets in a single query
    const minStart = docs.reduce(
      (min, d) => (d.periodStart < min ? d.periodStart : min),
      docs[0].periodStart
    );
    const maxEnd = docs.reduce(
      (max, d) => (d.periodEnd > max ? d.periodEnd : max),
      docs[0].periodEnd
    );

    const txs = await Transaction.find({
      userId,
      status: { $in: [TransactionStatus.POSTED, TransactionStatus.CLEARED] },
      type: { $in: [TransactionType.EXPENSE, TransactionType.REFUND, TransactionType.ADJUSTMENT] },
      transactionDate: { $gte: minStart, $lte: maxEnd },
    })
      .select('type amount currency transactionDate categoryId splits metadata')
      .lean();

    const budgets: BudgetListItem[] = docs.map((doc) => {
      const overallLimit = MoneyUtil.toDecimal(doc.overallLimit);
      let totalAllocated = new Decimal(0);
      for (const a of doc.allocations) {
        totalAllocated = totalAllocated.plus(MoneyUtil.toDecimal(a.limit));
      }
      const unallocated = Decimal.max(0, overallLimit.minus(totalAllocated));

      let spent = new Decimal(0);
      for (const tx of txs) {
        if (
          tx.currency !== doc.currency ||
          tx.transactionDate < doc.periodStart ||
          tx.transactionDate > doc.periodEnd
        ) {
          continue;
        }
        let sign = 1;
        if (tx.type === TransactionType.REFUND) sign = -1;
        else if (tx.type === TransactionType.ADJUSTMENT) {
          if (!tx.categoryId && (!tx.splits || tx.splits.length === 0)) continue;
          sign = (tx.metadata as Record<string, unknown> | undefined)?.isOutflow ? 1 : -1;
        }
        spent = spent.plus(MoneyUtil.toDecimal(tx.amount).times(sign));
      }

      if (spent.lessThan(0)) spent = new Decimal(0);

      const remaining = Decimal.max(0, overallLimit.minus(spent));
      const utilizationPct = overallLimit.greaterThan(0)
        ? spent.dividedBy(overallLimit).times(100).toDecimalPlaces(1).toNumber()
        : spent.greaterThan(0)
          ? 100
          : 0;

      const status = this.resolveSpendingStatus(
        utilizationPct,
        overallLimit,
        spent,
        doc.alertThresholds?.approachingPercent ?? 85,
        doc.alertThresholds?.exhaustedPercent ?? 100
      );

      const { financialYearLabel } = this.getISTMonthBounds(doc.year, doc.month);

      return {
        id: doc._id.toString(),
        name: doc.name,
        currency: doc.currency,
        periodType: doc.periodType,
        year: doc.year,
        month: doc.month,
        financialYearLabel,
        status: doc.status,
        version: doc.version,
        overallLimit: overallLimit.toFixed(2),
        totalAllocated: totalAllocated.toFixed(2),
        unallocatedAmount: unallocated.toFixed(2),
        actualSpending: spent.toFixed(2),
        remainingBudget: remaining.toFixed(2),
        utilizationPercentage: utilizationPct,
        spendingStatus: status,
        rolloverEnabled: doc.rolloverConfig?.enabled ?? false,
        categoryCount: doc.allocations.length,
        updatedAt: doc.updatedAt.toISOString(),
      };
    });

    return {
      budgets,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit) || 1,
    };
  }

  /**
   * Returns a compact summary of the current IST month's active budget for Dashboard integration.
   */
  public static async getCurrentMonthDashboardSummary(
    userId: string | mongoose.Types.ObjectId,
    referenceDate: Date = new Date()
  ): Promise<DashboardBudgetCompactSummary> {
    const { year, month } = this.getCurrentISTDateParts(referenceDate);

    const activeBudget = await Budget.findOne({
      userId,
      periodType: BudgetPeriodType.MONTHLY,
      year,
      month,
      status: BudgetStatus.ACTIVE,
    }).lean();

    if (!activeBudget) {
      return {
        hasActiveBudget: false,
        approachingCategories: [],
      };
    }

    const summary = await this.buildBudgetSummaryFromDoc(userId, activeBudget, referenceDate);

    const approachingCategories = summary.categories
      .filter(
        (c) =>
          c.status === BudgetSpendingStatus.APPROACHING_LIMIT ||
          c.status === BudgetSpendingStatus.BUDGET_EXHAUSTED ||
          c.status === BudgetSpendingStatus.OVER_BUDGET
      )
      .slice(0, 4)
      .map((c) => ({
        categoryId: c.categoryId,
        categoryName: c.categoryName,
        utilizationPercentage: c.utilizationPercentage,
        status: c.status,
        remainingAmount: c.remainingAmount,
      }));

    return {
      hasActiveBudget: true,
      budgetId: summary.id,
      budgetName: summary.name,
      year: summary.year,
      month: summary.month,
      currency: summary.currency,
      overallLimit: summary.overallLimit,
      effectiveOverallLimit: summary.effectiveOverallLimit,
      actualSpending: summary.actualSpending,
      remainingBudget: summary.remainingBudget,
      utilizationPercentage: summary.utilizationPercentage,
      spendingStatus: summary.spendingStatus,
      approachingCategories,
    };
  }
}

type IBudgetLean = {
  userId: mongoose.Types.ObjectId;
  name: string;
  currency: Currency;
  periodType: BudgetPeriodType;
  year: number;
  month: number;
  periodStart: Date;
  periodEnd: Date;
  overallLimit: mongoose.Types.Decimal128;
  allocations: Array<{
    categoryId: mongoose.Types.ObjectId;
    limit: mongoose.Types.Decimal128;
    rolloverEnabled: boolean;
    notes?: string;
  }>;
  rolloverConfig?: {
    enabled: boolean;
    overspendPolicy: BudgetRolloverOverspendPolicy;
    maxCarryoverPercent?: number | null;
  };
  alertThresholds?: {
    approachingPercent: number;
    exhaustedPercent: number;
  };
  status: BudgetStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};
