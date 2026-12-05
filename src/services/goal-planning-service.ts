/**
 * WealthOS - Financial Goals, Savings Planner & Wealth Projections Service
 * Integrates live Account balances, Investment holdings, Tracked Assets, and Cash Flow
 * without duplicating calculations or mutating ledger accounts.
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import {
  AccountType,
  AssetStatus,
  AuditAction,
  AuditEntityType,
  Currency,
  GoalContributionStatus,
  GoalContributionType,
  GoalHealthStatus,
  GoalStatus,
  InvestmentHoldingStatus,
} from '@/types/enums';
import {
  DashboardGoalsSummary,
  FinancialGoalItem,
  GoalContributionItem,
  GoalDetailData,
  GoalLinkedSourceSummary,
  GoalProgressPoint,
  GoalsOverviewSummary,
  WealthProjectionData,
  WealthScenarioOutcome,
  WealthScenarioYearPoint,
} from '@/types/goal';
import {
  Account,
  Asset,
  FinancialGoal,
  FinancialGoalDocument,
  GoalContribution,
  GoalContributionDocument,
  GoalContributionSourceType,
  InvestmentHolding,
  User,
} from '@/models';
import { MoneyUtil } from '@/lib/utils/money';
import { withTransaction } from '@/lib/mongodb';
import { AuditService } from './audit-service';
import { BalanceService } from './balance-service';
import { InvestmentService } from './investment-service';
import { AssetService } from './asset-service';
import { LoanService } from './loan-service';
import { GoalProjectionCalculator } from './goal-projection-calculator';
import { BadRequestError, ConflictError, NotFoundError, ValidationError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import {
  CreateFinancialGoalInput,
  CreateFinancialGoalSchema,
  GoalContributionInput,
  GoalContributionSchema,
  UpdateFinancialGoalInput,
  UpdateFinancialGoalSchema,
  WealthProjectionQueryInput,
  WealthProjectionQuerySchema,
} from '@/lib/validators/goal.validator';

interface AuditContext {
  ipAddress?: string;
  userAgent?: string;
}

export class GoalPlanningService {
  /**
   * Validates ownership and currency compatibility of linked Accounts, Holdings, and Assets.
   */
  private static async validateLinkedEntities(
    userId: string | mongoose.Types.ObjectId,
    currency: Currency,
    linkedAccountIds: string[],
    linkedHoldingIds: string[],
    linkedAssetIds: string[]
  ): Promise<void> {
    if (linkedAccountIds.length > 0) {
      const accounts = await Account.find({
        _id: { $in: linkedAccountIds },
        userId,
        isArchived: false,
      })
        .select('_id currency accountType')
        .lean();
      if (accounts.length !== new Set(linkedAccountIds).size) {
        throw new NotFoundError('One or more linked accounts were not found or access denied.');
      }
      for (const acc of accounts) {
        if (acc.currency !== currency) {
          throw new BadRequestError(
            `Linked account currency (${acc.currency}) must match goal currency (${currency}).`
          );
        }
        if (acc.accountType === AccountType.CREDIT_CARD) {
          throw new BadRequestError('Credit card liability accounts cannot fund savings goals.');
        }
      }
    }

    if (linkedHoldingIds.length > 0) {
      const holdings = await InvestmentHolding.find({
        _id: { $in: linkedHoldingIds },
        userId,
      })
        .select('_id currency')
        .lean();
      if (holdings.length !== new Set(linkedHoldingIds).size) {
        throw new NotFoundError('One or more linked investment holdings were not found.');
      }
      for (const h of holdings) {
        if (h.currency !== currency) {
          throw new BadRequestError(
            `Linked holding currency (${h.currency}) must match goal currency (${currency}).`
          );
        }
      }
    }

    if (linkedAssetIds.length > 0) {
      const assets = await Asset.find({
        _id: { $in: linkedAssetIds },
        userId,
      })
        .select('_id currency')
        .lean();
      if (assets.length !== new Set(linkedAssetIds).size) {
        throw new NotFoundError('One or more linked assets were not found.');
      }
      for (const a of assets) {
        if (a.currency !== currency) {
          throw new BadRequestError(
            `Linked asset currency (${a.currency}) must match goal currency (${currency}).`
          );
        }
      }
    }
  }

  public static async createGoal(
    userId: string | mongoose.Types.ObjectId,
    rawInput: CreateFinancialGoalInput,
    auditContext?: AuditContext
  ): Promise<FinancialGoalDocument> {
    const parsed = CreateFinancialGoalSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    if (input.idempotencyKey) {
      const existing = await FinancialGoal.findOne({
        userId,
        idempotencyKey: input.idempotencyKey,
      });
      if (existing) {
        return existing;
      }
    }

    await this.validateLinkedEntities(
      userId,
      input.currency,
      input.linkedAccountIds,
      input.linkedHoldingIds,
      input.linkedAssetIds
    );

    const created = await FinancialGoal.create({
      userId: new mongoose.Types.ObjectId(userId.toString()),
      name: input.name,
      description: input.description,
      goalType: input.goalType,
      targetAmount: MoneyUtil.toDecimal128(input.targetAmount),
      currency: input.currency,
      currentAmount: MoneyUtil.toDecimal128(input.currentAmount),
      startDate: new Date(input.startDate),
      targetDate: new Date(input.targetDate),
      priority: input.priority,
      expectedAnnualReturnRate: MoneyUtil.toDecimal128(input.expectedAnnualReturnRate),
      inflationRate: MoneyUtil.toDecimal128(input.inflationRate),
      monthlyContributionTarget: MoneyUtil.toDecimal128(input.monthlyContributionTarget),
      linkedAccountIds: input.linkedAccountIds.map((id) => new mongoose.Types.ObjectId(id)),
      linkedHoldingIds: input.linkedHoldingIds.map((id) => new mongoose.Types.ObjectId(id)),
      linkedAssetIds: input.linkedAssetIds.map((id) => new mongoose.Types.ObjectId(id)),
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      status: GoalStatus.ACTIVE,
      version: 1,
    });

    await AuditService.log({
      userId,
      entityType: AuditEntityType.FINANCIAL_GOAL,
      entityId: created._id,
      action: AuditAction.CREATE,
      newValues: {
        name: created.name,
        goalType: created.goalType,
        targetAmount: input.targetAmount,
      },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return created;
  }

  public static async updateGoal(
    userId: string | mongoose.Types.ObjectId,
    goalId: string,
    rawInput: UpdateFinancialGoalInput,
    auditContext?: AuditContext
  ): Promise<FinancialGoalDocument> {
    if (!mongoose.Types.ObjectId.isValid(goalId)) {
      throw new ValidationError('Invalid goal ID.');
    }
    const parsed = UpdateFinancialGoalSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const existing = await FinancialGoal.findOne({ _id: goalId, userId });
    if (!existing) throw new NotFoundError(ResponseMessages.GOAL_NOT_FOUND);

    if (input.expectedVersion !== undefined && existing.version !== input.expectedVersion) {
      throw new ConflictError('Goal was modified concurrently. Please refresh and try again.');
    }

    const nextAccounts =
      input.linkedAccountIds ?? existing.linkedAccountIds.map((id) => id.toString());
    const nextHoldings =
      input.linkedHoldingIds ?? existing.linkedHoldingIds.map((id) => id.toString());
    const nextAssets = input.linkedAssetIds ?? existing.linkedAssetIds.map((id) => id.toString());

    await this.validateLinkedEntities(
      userId,
      existing.currency,
      nextAccounts,
      nextHoldings,
      nextAssets
    );

    if (input.name !== undefined) existing.name = input.name;
    if (input.description !== undefined) existing.description = input.description;
    if (input.goalType !== undefined) existing.goalType = input.goalType;
    if (input.targetAmount !== undefined) {
      existing.targetAmount = MoneyUtil.toDecimal128(input.targetAmount);
    }
    if (input.currentAmount !== undefined) {
      existing.currentAmount = MoneyUtil.toDecimal128(input.currentAmount);
    }
    if (input.targetDate !== undefined) existing.targetDate = new Date(input.targetDate);
    if (input.priority !== undefined) existing.priority = input.priority;
    if (input.expectedAnnualReturnRate !== undefined) {
      existing.expectedAnnualReturnRate = MoneyUtil.toDecimal128(input.expectedAnnualReturnRate);
    }
    if (input.inflationRate !== undefined) {
      existing.inflationRate = MoneyUtil.toDecimal128(input.inflationRate);
    }
    if (input.monthlyContributionTarget !== undefined) {
      existing.monthlyContributionTarget = MoneyUtil.toDecimal128(input.monthlyContributionTarget);
    }
    if (input.linkedAccountIds !== undefined) {
      existing.linkedAccountIds = input.linkedAccountIds.map(
        (id) => new mongoose.Types.ObjectId(id)
      );
    }
    if (input.linkedHoldingIds !== undefined) {
      existing.linkedHoldingIds = input.linkedHoldingIds.map(
        (id) => new mongoose.Types.ObjectId(id)
      );
    }
    if (input.linkedAssetIds !== undefined) {
      existing.linkedAssetIds = input.linkedAssetIds.map((id) => new mongoose.Types.ObjectId(id));
    }
    if (input.status !== undefined) existing.status = input.status;

    existing.version += 1;
    await existing.save();

    await AuditService.log({
      userId,
      entityType: AuditEntityType.FINANCIAL_GOAL,
      entityId: existing._id,
      action: AuditAction.UPDATE,
      newValues: { version: existing.version, status: existing.status },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return existing;
  }

  public static async archiveGoal(
    userId: string | mongoose.Types.ObjectId,
    goalId: string,
    auditContext?: AuditContext
  ): Promise<FinancialGoalDocument> {
    return this.updateGoal(userId, goalId, { status: GoalStatus.ARCHIVED }, auditContext);
  }

  /**
   * Records an auditable, idempotent contribution or withdrawal against a Financial Goal.
   * Uses a MongoDB transaction, validates source balance without mutating bank/investment ledgers,
   * and rejects invalid withdrawals or negative funding.
   */
    public static async recordContribution(
      userId: string | mongoose.Types.ObjectId,
      goalId: string,
      rawInput: GoalContributionInput,
      auditContext?: AuditContext
  ): Promise < {
        contribution: GoalContributionItem;
        goal: FinancialGoalDocument;
        idempotentReplay: boolean;
      } > {
        if(!mongoose.Types.ObjectId.isValid(goalId)) {
        throw new ValidationError('Invalid goal ID.');
      }
      const parsed = GoalContributionSchema.safeParse(rawInput);
      if (!parsed.success) {
        throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
      }
      const input = parsed.data;

      const rawAmount = new Decimal(input.amount);
      if (rawAmount.isZero()) {
        throw new BadRequestError('Contribution amount cannot be zero.');
      }

      const resolvedType: GoalContributionType =
        input.contributionType ??
        (rawAmount.isNegative()
          ? GoalContributionType.WITHDRAWAL
          : GoalContributionType.MANUAL_ADJUSTMENT);

      let signedDelta: Decimal;
      if (resolvedType === GoalContributionType.WITHDRAWAL) {
        signedDelta = rawAmount.abs().negated();
      } else {
        if (rawAmount.isNegative()) {
          throw new BadRequestError(
            'Negative amounts are only permitted for WITHDRAWAL contributions.'
          );
        }
        signedDelta = rawAmount;
      }

      const contributionDate = input.contributionDate
        ? new Date(input.contributionDate)
        : new Date();

      return withTransaction(async (session) => {
        if (input.idempotencyKey) {
          const existingContrib = await GoalContribution.findOne({
            userId,
            idempotencyKey: input.idempotencyKey,
          }).session(session);

          if (existingContrib) {
            if (existingContrib.goalId.toString() !== goalId) {
              throw new ConflictError(
                'Idempotency key was already used for a different financial goal.'
              );
            }
            const existingGoal = await FinancialGoal.findOne({ _id: goalId, userId }).session(
              session
            );
            if (!existingGoal) throw new NotFoundError(ResponseMessages.GOAL_NOT_FOUND);
            return {
              contribution: this.serializeContribution(existingContrib),
              goal: existingGoal,
              idempotentReplay: true,
            };
          }
        }

        const goal = await FinancialGoal.findOne({ _id: goalId, userId }).session(session);
        if (!goal) throw new NotFoundError(ResponseMessages.GOAL_NOT_FOUND);
        if (goal.status === GoalStatus.ARCHIVED) {
          throw new BadRequestError('Cannot record contributions on an archived goal.');
        }

        let resolvedSourceType: GoalContributionSourceType = input.sourceType ?? 'MANUAL';
        let resolvedSourceId: mongoose.Types.ObjectId | null = null;
        let resolvedSourceLabel: string | undefined;

        if (input.sourceId) {
          if (resolvedSourceType === 'MANUAL') {
            resolvedSourceType = 'ACCOUNT';
          }
          if (resolvedSourceType === 'ACCOUNT') {
            const acc = await Account.findOne({
              _id: input.sourceId,
              userId,
              isArchived: false,
            }).session(session);
            if (!acc) throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
            if (acc.accountType === AccountType.CREDIT_CARD) {
              throw new BadRequestError('Credit card liability accounts cannot fund savings goals.');
            }
            if (acc.currency !== goal.currency) {
              throw new BadRequestError(
                `Source account currency (${acc.currency}) must match goal currency (${goal.currency}).`
              );
            }
            const available = MoneyUtil.toDecimal(acc.currentBalance);
            if (signedDelta.greaterThan(0) && signedDelta.greaterThan(available)) {
              throw new BadRequestError(
                `Contribution (${signedDelta.toFixed(2)}) exceeds available account balance (${available.toFixed(2)}).`
              );
            }
            resolvedSourceId = acc._id as mongoose.Types.ObjectId;
            resolvedSourceLabel = acc.name;
          } else if (resolvedSourceType === 'INVESTMENT_HOLDING') {
            const holding = await InvestmentHolding.findOne({
              _id: input.sourceId,
              userId,
              status: { $ne: InvestmentHoldingStatus.ARCHIVED },
            }).session(session);
            if (!holding) throw new NotFoundError('Investment holding not found or access denied.');
            if (holding.currency !== goal.currency) {
              throw new BadRequestError(
                `Source holding currency (${holding.currency}) must match goal currency (${goal.currency}).`
              );
            }
            const available = MoneyUtil.toDecimal(holding.currentValue);
            if (signedDelta.greaterThan(0) && signedDelta.greaterThan(available)) {
              throw new BadRequestError(
                `Contribution (${signedDelta.toFixed(2)}) exceeds available holding value (${available.toFixed(2)}).`
              );
            }
            resolvedSourceId = holding._id as mongoose.Types.ObjectId;
            resolvedSourceLabel = holding.investmentName;
          } else if (resolvedSourceType === 'ASSET') {
            const asset = await Asset.findOne({
              _id: input.sourceId,
              userId,
              status: { $ne: AssetStatus.ARCHIVED },
            }).session(session);
            if (!asset) throw new NotFoundError(ResponseMessages.ASSET_NOT_FOUND);
            if (asset.currency !== goal.currency) {
              throw new BadRequestError(
                `Source asset currency (${asset.currency}) must match goal currency (${goal.currency}).`
              );
            }
            const available = MoneyUtil.toDecimal(asset.currentValuation);
            if (signedDelta.greaterThan(0) && signedDelta.greaterThan(available)) {
              throw new BadRequestError(
                `Contribution (${signedDelta.toFixed(2)}) exceeds available asset valuation (${available.toFixed(2)}).`
              );
            }
            resolvedSourceId = asset._id as mongoose.Types.ObjectId;
            resolvedSourceLabel = asset.name;
          }
        }

        const currentManual = MoneyUtil.toDecimal(goal.currentAmount);
        const nextManual = currentManual.plus(signedDelta);
        if (nextManual.lessThan(0)) {
          throw new BadRequestError(
            `Withdrawal (${signedDelta.abs().toFixed(2)}) exceeds current manual funded allocation (${currentManual.toFixed(2)}).`
          );
        }

        goal.currentAmount = MoneyUtil.toDecimal128(nextManual);
        goal.version += 1;
        await goal.save({ session });

        const [contribDoc] = await GoalContribution.create(
          [
            {
              userId: new mongoose.Types.ObjectId(userId.toString()),
              goalId: goal._id,
              amount: MoneyUtil.toDecimal128(signedDelta),
              currency: goal.currency,
              contributionDate,
              contributionType: resolvedType,
              sourceType: resolvedSourceType,
              sourceId: resolvedSourceId,
              sourceLabel: resolvedSourceLabel,
              notes: input.notes,
              idempotencyKey: input.idempotencyKey,
              status: GoalContributionStatus.POSTED,
              isReversal: false,
            },
          ],
          { session }
        );

        await AuditService.log({
          userId,
          entityType: AuditEntityType.GOAL_CONTRIBUTION,
          entityId: contribDoc._id as mongoose.Types.ObjectId,
          action: AuditAction.CREATE,
          newValues: {
            goalId: goal._id.toString(),
            amount: signedDelta.toFixed(2),
            contributionType: resolvedType,
            sourceType: resolvedSourceType,
            currentAmount: nextManual.toFixed(2),
          },
          ipAddress: auditContext?.ipAddress,
          userAgent: auditContext?.userAgent,
        });

        return {
          contribution: this.serializeContribution(contribDoc),
          goal,
          idempotentReplay: false,
        };
      });
    }

  /**
   * Backward-compatible wrapper for manual contribution adjustments.
   */
  public static async recordManualContribution(
      userId: string | mongoose.Types.ObjectId,
      goalId: string,
      rawInput: GoalContributionInput,
      auditContext ?: AuditContext
    ): Promise < FinancialGoalDocument > {
      const result = await this.recordContribution(userId, goalId, rawInput, auditContext);
      return result.goal;
    }

  /**
   * Reverses a posted goal contribution without destroying historical ledger records.
   */
  public static async reverseContribution(
      userId: string | mongoose.Types.ObjectId,
      goalId: string,
      contributionId: string,
      auditContext ?: AuditContext
    ): Promise < {
      originalContribution: GoalContributionItem;
      reversalContribution: GoalContributionItem;
      goal: FinancialGoalDocument;
    } > {
      if(
      !mongoose.Types.ObjectId.isValid(goalId) ||
        !mongoose.Types.ObjectId.isValid(contributionId)
    ) {
  throw new ValidationError('Invalid goal ID or contribution ID.');
}

return withTransaction(async (session) => {
  const original = await GoalContribution.findOne({
    _id: contributionId,
    goalId,
    userId,
  }).session(session);
  if (!original) {
    throw new NotFoundError(ResponseMessages.GOAL_CONTRIBUTION_NOT_FOUND);
  }
  if (original.isReversal) {
    throw new BadRequestError('A reversal entry cannot itself be reversed.');
  }
  if (original.status === GoalContributionStatus.REVERSED) {
    throw new ConflictError('This contribution has already been reversed.');
  }

  const goal = await FinancialGoal.findOne({ _id: goalId, userId }).session(session);
  if (!goal) throw new NotFoundError(ResponseMessages.GOAL_NOT_FOUND);

  const originalAmount = MoneyUtil.toDecimal(original.amount);
  const reversalDelta = originalAmount.negated();
  const currentManual = MoneyUtil.toDecimal(goal.currentAmount);
  const nextManual = currentManual.plus(reversalDelta);

  if (nextManual.lessThan(0)) {
    throw new BadRequestError(
      'Cannot reverse contribution because resulting goal funded allocation would become negative.'
    );
  }

  goal.currentAmount = MoneyUtil.toDecimal128(nextManual);
  goal.version += 1;
  await goal.save({ session });

  const now = new Date();
  const [reversalDoc] = await GoalContribution.create(
    [
      {
        userId: new mongoose.Types.ObjectId(userId.toString()),
        goalId: goal._id,
        amount: MoneyUtil.toDecimal128(reversalDelta),
        currency: original.currency,
        contributionDate: now,
        contributionType: original.contributionType,
        sourceType: original.sourceType,
        sourceId: original.sourceId ?? null,
        sourceLabel: original.sourceLabel,
        notes: `Reversal of contribution ${original._id.toString()}`,
        status: GoalContributionStatus.POSTED,
        isReversal: true,
        reversalReferenceId: original._id,
      },
    ],
    { session }
  );

  original.status = GoalContributionStatus.REVERSED;
  original.reversedAt = now;
  original.reversedByContributionId = reversalDoc._id as mongoose.Types.ObjectId;
  await original.save({ session });

  await AuditService.log({
    userId,
    entityType: AuditEntityType.GOAL_CONTRIBUTION,
    entityId: original._id as mongoose.Types.ObjectId,
    action: AuditAction.REVERSE,
    newValues: {
      goalId: goal._id.toString(),
      reversalContributionId: reversalDoc._id.toString(),
      reversalDelta: reversalDelta.toFixed(2),
      currentAmount: nextManual.toFixed(2),
    },
    ipAddress: auditContext?.ipAddress,
    userAgent: auditContext?.userAgent,
  });

  return {
    originalContribution: this.serializeContribution(original),
    reversalContribution: this.serializeContribution(reversalDoc),
    goal,
  };
});
  }

  public static async listGoalContributions(
  userId: string | mongoose.Types.ObjectId,
  goalId: string
): Promise < GoalContributionItem[] > {
  if(!mongoose.Types.ObjectId.isValid(goalId)) {
  throw new ValidationError('Invalid goal ID.');
}
const goal = await FinancialGoal.findOne({ _id: goalId, userId }).select('_id').lean();
if (!goal) throw new NotFoundError(ResponseMessages.GOAL_NOT_FOUND);

const rows = await GoalContribution.find({ userId, goalId })
  .sort({ contributionDate: -1, createdAt: -1 })
  .lean();
return rows.map((row) => this.serializeContribution(row));
  }

  public static async getGoalDetail(
    userId: string | mongoose.Types.ObjectId,
    goalId: string,
    primaryCurrency: Currency = Currency.INR,
    referenceDate: Date = new Date()
  ): Promise<GoalDetailData> {
    if (!mongoose.Types.ObjectId.isValid(goalId)) {
      throw new ValidationError('Invalid goal ID.');
    }

    const [overview, contributions, accountsRes, portfolioRes, assetsList] = await Promise.all([
      this.listGoalsWithProgress(userId, primaryCurrency, true, referenceDate),
      this.listGoalContributions(userId, goalId),
      BalanceService.getUserAccountsWithBalances(userId, { includeArchived: false }),
      InvestmentService.getPortfolioAndHoldings(userId, primaryCurrency, false),
      AssetService.listAssets(userId, false),
    ]);

    const goal = overview.goals.find((g) => g.id === goalId);
    if (!goal) throw new NotFoundError(ResponseMessages.GOAL_NOT_FOUND);

    const linkedSources: GoalLinkedSourceSummary[] = [];
    for (const acc of accountsRes.accounts) {
      if (goal.linkedAccountIds.includes(acc._id.toString())) {
        linkedSources.push({
          id: acc._id.toString(),
          sourceType: 'ACCOUNT',
          name: acc.name,
          currency: acc.currency,
          currentValue: MoneyUtil.toDecimal(acc.currentBalance).toFixed(2),
        });
      }
    }
    for (const h of portfolioRes.holdings) {
      if (goal.linkedHoldingIds.includes(h.id)) {
        linkedSources.push({
          id: h.id,
          sourceType: 'INVESTMENT_HOLDING',
          name: h.investmentName,
          currency: h.currency,
          currentValue: MoneyUtil.toDecimal(h.currentValue).toFixed(2),
        });
      }
    }
    for (const a of assetsList) {
      if (goal.linkedAssetIds.includes(a.id)) {
        linkedSources.push({
          id: a.id,
          sourceType: 'ASSET',
          name: a.name,
          currency: a.currency,
          currentValue: MoneyUtil.toDecimal(a.currentValuation).toFixed(2),
        });
      }
    }

    const chronological = [...contributions].reverse();
    const linkedBaseline = new Decimal(goal.linkedValue);
    let runningManual = new Decimal(0);
    const progressHistory: GoalProgressPoint[] = chronological.map((c) => {
      const delta = new Decimal(c.amount);
      runningManual = Decimal.max(0, runningManual.plus(delta));
      return {
        date: c.contributionDate.slice(0, 10),
        deltaAmount: delta.toFixed(2),
        cumulativeManualAmount: runningManual.toFixed(2),
        cumulativeEffectiveAmount: runningManual.plus(linkedBaseline).toFixed(2),
      };
    });

    return {
      goal,
      contributions,
      linkedSources,
      progressHistory,
    };
  }

  private static serializeContribution(
    doc: GoalContributionDocument | (Record<string, unknown> & { _id: mongoose.Types.ObjectId })
  ): GoalContributionItem {
    const d = doc as unknown as {
      _id: mongoose.Types.ObjectId;
      goalId: mongoose.Types.ObjectId;
      amount: mongoose.Types.Decimal128;
      currency: Currency;
      contributionDate: Date;
      contributionType: GoalContributionType;
      sourceType: GoalContributionSourceType;
      sourceId?: mongoose.Types.ObjectId | null;
      sourceLabel?: string;
      notes?: string;
      idempotencyKey?: string;
      status: GoalContributionStatus;
      isReversal: boolean;
      reversalReferenceId?: mongoose.Types.ObjectId | null;
      reversedByContributionId?: mongoose.Types.ObjectId | null;
      reversedAt?: Date | null;
      createdAt: Date;
    };
    return {
      id: d._id.toString(),
      goalId: d.goalId.toString(),
      amount: MoneyUtil.toDecimal(d.amount).toFixed(2),
      currency: d.currency,
      contributionDate: new Date(d.contributionDate).toISOString(),
      contributionType: d.contributionType,
      sourceType: d.sourceType,
      sourceId: d.sourceId ? d.sourceId.toString() : null,
      sourceLabel: d.sourceLabel,
      notes: d.notes,
      idempotencyKey: d.idempotencyKey,
      status: d.status,
      isReversal: Boolean(d.isReversal),
      reversalReferenceId: d.reversalReferenceId ? d.reversalReferenceId.toString() : null,
      reversedByContributionId: d.reversedByContributionId
        ? d.reversedByContributionId.toString()
        : null,
      reversedAt: d.reversedAt ? new Date(d.reversedAt).toISOString() : null,
      createdAt: new Date(d.createdAt).toISOString(),
    };
  }

  /**
   * Computes live progress, required monthly savings, estimated completion date, and health
   * for all user goals without N+1 queries.
   */
  public static async listGoalsWithProgress(
    userId: string | mongoose.Types.ObjectId,
    primaryCurrency: Currency = Currency.INR,
    includeArchived: boolean = false,
    referenceDate: Date = new Date()
  ): Promise<GoalsOverviewSummary> {
    const filter: Record<string, unknown> = { userId };
    if (!includeArchived) {
      filter.status = { $ne: GoalStatus.ARCHIVED };
    }

    const [goalDocs, accountsRes, portfolioRes, assetsList] = await Promise.all([
      FinancialGoal.find(filter).sort({ priority: -1, targetDate: 1 }).lean(),
      BalanceService.getUserAccountsWithBalances(userId, { includeArchived: false }),
      InvestmentService.getPortfolioAndHoldings(userId, primaryCurrency, false),
      AssetService.listAssets(userId, false),
    ]);

    const accountBalMap = new Map<string, Decimal>();
    for (const a of accountsRes.accounts) {
      accountBalMap.set(a._id.toString(), MoneyUtil.toDecimal(a.currentBalance));
    }

    const holdingValMap = new Map<string, Decimal>();
    for (const h of portfolioRes.holdings) {
      holdingValMap.set(h.id, MoneyUtil.toDecimal(h.currentValue));
    }

    const assetValMap = new Map<string, Decimal>();
    for (const a of assetsList) {
      assetValMap.set(a.id, MoneyUtil.toDecimal(a.currentValuation));
    }

    let activeGoalCount = 0;
    let achievedGoalCount = 0;
    let totalTarget = new Decimal(0);
    let totalFunded = new Decimal(0);
    let totalRequiredMonthly = new Decimal(0);
    let totalPlannedMonthly = new Decimal(0);
    const countedAccountIds = new Set<string>();
    const countedHoldingIds = new Set<string>();
    const countedAssetIds = new Set<string>();

    const goals: FinancialGoalItem[] = goalDocs.map((g) => {
      const target = MoneyUtil.toDecimal(g.targetAmount);
      const manual = MoneyUtil.toDecimal(g.currentAmount);
      const retRate = MoneyUtil.toDecimal(g.expectedAnnualReturnRate);
      const infRate = MoneyUtil.toDecimal(g.inflationRate);
      const plannedMonthly = MoneyUtil.toDecimal(g.monthlyContributionTarget);

      let linkedVal = new Decimal(0);
      for (const accId of g.linkedAccountIds || []) {
        linkedVal = linkedVal.plus(accountBalMap.get(accId.toString()) || 0);
      }
      for (const hId of g.linkedHoldingIds || []) {
        linkedVal = linkedVal.plus(holdingValMap.get(hId.toString()) || 0);
      }
      for (const aId of g.linkedAssetIds || []) {
        linkedVal = linkedVal.plus(assetValMap.get(aId.toString()) || 0);
      }

      const effectiveCurrent = Decimal.max(0, manual.plus(linkedVal));
      const monthsRemaining = GoalProjectionCalculator.getMonthsRemaining(
        referenceDate,
        g.targetDate
      );
      const yearsRemaining = monthsRemaining / 12;

      const inflationAdjustedTarget =
        GoalProjectionCalculator.computeInflationAdjustedTarget(target, infRate, yearsRemaining);

      const remaining = Decimal.max(0, target.minus(effectiveCurrent));
      const progressPct = target.greaterThan(0)
        ? Decimal.min(100, effectiveCurrent.dividedBy(target).times(100))
          .toDecimalPlaces(1)
          .toNumber()
        : 0;

      const requiredMonthly =
        GoalProjectionCalculator.calculateRequiredMonthlyContribution(
          effectiveCurrent,
          target,
          retRate,
          monthsRemaining
        );

      const monthlyGap = Decimal.max(0, requiredMonthly.minus(plannedMonthly));

      const estimatedMonths = GoalProjectionCalculator.estimateMonthsToGoal(
        effectiveCurrent,
        target,
        plannedMonthly,
        retRate
      );

      let estimatedCompletionDate: string | null = null;
      if (estimatedMonths !== null) {
        const estDate = new Date(referenceDate);
        estDate.setUTCMonth(estDate.getUTCMonth() + estimatedMonths);
        estimatedCompletionDate = estDate.toISOString();
      }

      let healthStatus: GoalHealthStatus;
      if (effectiveCurrent.gte(target) || g.status === GoalStatus.ACHIEVED) {
        healthStatus = GoalHealthStatus.ACHIEVED;
      } else if (monthsRemaining === 0) {
        healthStatus = GoalHealthStatus.BEHIND;
      } else if (plannedMonthly.gte(requiredMonthly) || requiredMonthly.isZero()) {
        healthStatus = GoalHealthStatus.ON_TRACK;
      } else if (plannedMonthly.gte(requiredMonthly.times(0.75))) {
        healthStatus = GoalHealthStatus.AT_RISK;
      } else {
        healthStatus = GoalHealthStatus.BEHIND;
      }

      if (g.status === GoalStatus.ACHIEVED || healthStatus === GoalHealthStatus.ACHIEVED) {
        achievedGoalCount += 1;
      } else if (g.status === GoalStatus.ACTIVE) {
        activeGoalCount += 1;
      }

      if (g.currency === primaryCurrency && g.status !== GoalStatus.ARCHIVED) {
        totalTarget = totalTarget.plus(target);
        // Deduplicate shared linked accounts, holdings, and assets when aggregating funded totals
        let uniqueLinkedForAggregate = new Decimal(0);
        for (const accId of g.linkedAccountIds || []) {
          const key = accId.toString();
          if (!countedAccountIds.has(key)) {
            countedAccountIds.add(key);
            uniqueLinkedForAggregate = uniqueLinkedForAggregate.plus(accountBalMap.get(key) || 0);
          }
        }
        for (const hId of g.linkedHoldingIds || []) {
          const key = hId.toString();
          if (!countedHoldingIds.has(key)) {
            countedHoldingIds.add(key);
            uniqueLinkedForAggregate = uniqueLinkedForAggregate.plus(holdingValMap.get(key) || 0);
          }
        }
        for (const aId of g.linkedAssetIds || []) {
          const key = aId.toString();
          if (!countedAssetIds.has(key)) {
            countedAssetIds.add(key);
            uniqueLinkedForAggregate = uniqueLinkedForAggregate.plus(assetValMap.get(key) || 0);
          }
        }
        const uniqueFunded = Decimal.min(target, manual.plus(uniqueLinkedForAggregate));
        totalFunded = totalFunded.plus(uniqueFunded);
        if (healthStatus !== GoalHealthStatus.ACHIEVED) {
          totalRequiredMonthly = totalRequiredMonthly.plus(requiredMonthly);
          totalPlannedMonthly = totalPlannedMonthly.plus(plannedMonthly);
        }
      }

      return {
        id: g._id.toString(),
        name: g.name,
        description: g.description,
        goalType: g.goalType,
        targetAmount: target.toFixed(2),
        inflationAdjustedTarget: inflationAdjustedTarget.toFixed(2),
        currency: g.currency,
        manualAmount: manual.toFixed(2),
        linkedValue: linkedVal.toFixed(2),
        effectiveCurrentAmount: effectiveCurrent.toFixed(2),
        remainingAmount: remaining.toFixed(2),
        progressPercentage: progressPct,
        startDate: g.startDate.toISOString(),
        targetDate: g.targetDate.toISOString(),
        monthsRemaining,
        priority: g.priority,
        expectedAnnualReturnRate: retRate.toFixed(2),
        inflationRate: infRate.toFixed(2),
        monthlyContributionTarget: plannedMonthly.toFixed(2),
        requiredMonthlyContribution: requiredMonthly.toFixed(2),
        monthlyGap: monthlyGap.toFixed(2),
        estimatedCompletionDate,
        estimatedMonthsToGoal: estimatedMonths,
        healthStatus,
        linkedAccountIds: (g.linkedAccountIds || []).map((id) => id.toString()),
        linkedHoldingIds: (g.linkedHoldingIds || []).map((id) => id.toString()),
        linkedAssetIds: (g.linkedAssetIds || []).map((id) => id.toString()),
        status:
          healthStatus === GoalHealthStatus.ACHIEVED && g.status === GoalStatus.ACTIVE
            ? GoalStatus.ACHIEVED
            : g.status,
        isEstimate: true,
        version: g.version,
      };
    });

    const overallPct = totalTarget.greaterThan(0)
      ? Decimal.min(100, totalFunded.dividedBy(totalTarget).times(100))
        .toDecimalPlaces(1)
        .toNumber()
      : 0;

    return {
      currency: primaryCurrency,
      activeGoalCount,
      achievedGoalCount,
      totalTargetAmount: totalTarget.toFixed(2),
      totalFundedAmount: totalFunded.toFixed(2),
      overallProgressPercentage: overallPct,
      totalRequiredMonthlySavings: totalRequiredMonthly.toFixed(2),
      totalPlannedMonthlySavings: totalPlannedMonthly.toFixed(2),
      goals,
    };
  }

  /**
   * Generates Conservative, Moderate, and Optimistic multi-year wealth projections
   * and Financial Independence (FI) timelines grounded in the user's current Net Worth.
   */
  public static async generateWealthProjections(
    userId: string | mongoose.Types.ObjectId,
    rawQuery: WealthProjectionQueryInput = {},
    referenceDate: Date = new Date()
  ): Promise<WealthProjectionData> {
    const parsed = WealthProjectionQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const query = parsed.data;

    const user = await User.findById(userId).select('currency').lean();
    const primaryCurrency = (user?.currency as Currency) || Currency.INR;

    // Fetch live baseline from existing services (zero duplicate accounting)
    const [accountsRes, portfolioRes, assetsList, liabilityRes] = await Promise.all([
      BalanceService.getUserAccountsWithBalances(userId, { includeArchived: false }),
      InvestmentService.getPortfolioAndHoldings(userId, primaryCurrency, false),
      AssetService.listAssets(userId, false),
      LoanService.getDashboardLiabilitySummary(userId, primaryCurrency, referenceDate),
    ]);

    let liquidAssets = new Decimal(0);
    for (const acc of accountsRes.accounts) {
      if (acc.currency === primaryCurrency && acc.accountType !== AccountType.CREDIT_CARD) {
        liquidAssets = liquidAssets.plus(MoneyUtil.toDecimal(acc.currentBalance));
      }
    }

    let trackedAssets = new Decimal(0);
    for (const a of assetsList) {
      if (a.currency === primaryCurrency) {
        trackedAssets = trackedAssets.plus(MoneyUtil.toDecimal(a.currentValuation));
      }
    }

    const investmentValue = MoneyUtil.toDecimal(portfolioRes.analytics.totalCurrentValue);
    const totalLiabilities = MoneyUtil.toDecimal(liabilityRes.totalLiabilities);
    const baselineNetWorth = liquidAssets
      .plus(investmentValue)
      .plus(trackedAssets)
      .minus(totalLiabilities);

    // Estimate monthly surplus from trailing 90-day income minus expenses (or user override)
    const ninetyDaysAgo = new Date(referenceDate.getTime() - 90 * 24 * 60 * 60 * 1000);
    const { Transaction } = await import('@/models');
    const { TransactionStatus, TransactionType } = await import('@/types/enums');
    const recentTxs = await Transaction.find({
      userId,
      currency: primaryCurrency,
      status: { $in: [TransactionStatus.POSTED, TransactionStatus.CLEARED] },
      type: { $in: [TransactionType.INCOME, TransactionType.EXPENSE, TransactionType.REFUND] },
      transactionDate: { $gte: ninetyDaysAgo, $lte: referenceDate },
    })
      .select('type amount')
      .lean();

    let inc90 = new Decimal(0);
    let exp90 = new Decimal(0);
    for (const t of recentTxs) {
      const amt = MoneyUtil.toDecimal(t.amount);
      if (t.type === TransactionType.INCOME) inc90 = inc90.plus(amt);
      else if (t.type === TransactionType.EXPENSE) exp90 = exp90.plus(amt);
      else if (t.type === TransactionType.REFUND) exp90 = exp90.minus(amt);
    }
    if (exp90.lessThan(0)) exp90 = new Decimal(0);

    const avgMonthlyIncome = inc90.dividedBy(3);
    const avgMonthlyExpense = exp90.dividedBy(3);
    const baselineMonthlySurplus = Decimal.max(0, avgMonthlyIncome.minus(avgMonthlyExpense));

    const usedMonthlySavings = query.monthlySavingsOverride
      ? new Decimal(query.monthlySavingsOverride)
      : baselineMonthlySurplus;

    const estimatedAnnualExpenses = query.annualExpensesOverride
      ? new Decimal(query.annualExpensesOverride)
      : avgMonthlyExpense.greaterThan(0)
        ? avgMonthlyExpense.times(12)
        : new Decimal('600000.00'); // Fallback ₹6L/yr if no expense history yet

    const swr = new Decimal(query.safeWithdrawalRate);
    const fiTargetCorpus = swr.greaterThan(0)
      ? estimatedAnnualExpenses
        .times(100)
        .dividedBy(swr)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : new Decimal(0);

    const inflationRate = new Decimal(query.inflationRate);
    const consRate = new Decimal(query.conservativeReturnRate);
    const modRate = new Decimal(query.moderateReturnRate);
    const optRate = new Decimal(query.optimisticReturnRate);

    const consSim = GoalProjectionCalculator.simulateWealthScenario({
      startingNetWorth: baselineNetWorth,
      monthlySavings: usedMonthlySavings,
      annualReturnPercent: consRate,
      annualInflationPercent: inflationRate,
      horizonYears: query.horizonYears,
      fiTargetCorpus,
    });
    const modSim = GoalProjectionCalculator.simulateWealthScenario({
      startingNetWorth: baselineNetWorth,
      monthlySavings: usedMonthlySavings,
      annualReturnPercent: modRate,
      annualInflationPercent: inflationRate,
      horizonYears: query.horizonYears,
      fiTargetCorpus,
    });
    const optSim = GoalProjectionCalculator.simulateWealthScenario({
      startingNetWorth: baselineNetWorth,
      monthlySavings: usedMonthlySavings,
      annualReturnPercent: optRate,
      annualInflationPercent: inflationRate,
      horizonYears: query.horizonYears,
      fiTargetCorpus,
    });

    const baseYear = referenceDate.getUTCFullYear();
    const yearlySeries: WealthScenarioYearPoint[] = [];
    for (let yr = 0; yr <= query.horizonYears; yr++) {
      yearlySeries.push({
        year: yr,
        calendarYear: baseYear + yr,
        conservativeNominal: consSim.yearlyNominal[yr].toFixed(2),
        conservativeReal: consSim.yearlyReal[yr].toFixed(2),
        moderateNominal: modSim.yearlyNominal[yr].toFixed(2),
        moderateReal: modSim.yearlyReal[yr].toFixed(2),
        optimisticNominal: optSim.yearlyNominal[yr].toFixed(2),
        optimisticReal: optSim.yearlyReal[yr].toFixed(2),
        totalContributed: modSim.yearlyContributed[yr].toFixed(2),
      });
    }

    const buildOutcome = (
      scenarioName: WealthScenarioOutcome['scenarioName'],
      rate: Decimal,
      sim: ReturnType<typeof GoalProjectionCalculator.simulateWealthScenario>
    ): WealthScenarioOutcome => {
      const endNom = sim.yearlyNominal[query.horizonYears];
      const endReal = sim.yearlyReal[query.horizonYears];
      const endContrib = sim.yearlyContributed[query.horizonYears];
      return {
        scenarioName,
        annualReturnRate: rate.toFixed(2),
        projectedNominalEndValue: endNom.toFixed(2),
        projectedRealEndValue: endReal.toFixed(2),
        totalContributed: endContrib.toFixed(2),
        projectedGrowth: endNom.minus(endContrib).toFixed(2),
        estimatedYearsToFI: sim.yearsToFI,
        estimatedFIYear:
          sim.yearsToFI !== null ? Math.round(baseYear + sim.yearsToFI) : null,
      };
    };

    return {
      isEstimate: true,
      disclaimer:
        'Projections are mathematical estimates based on user-configured return and inflation assumptions, not guaranteed financial outcomes.',
      currency: primaryCurrency,
      baselineNetWorth: baselineNetWorth.toFixed(2),
      baselineMonthlySurplus: baselineMonthlySurplus.toFixed(2),
      usedMonthlySavings: usedMonthlySavings.toFixed(2),
      horizonYears: query.horizonYears,
      inflationRate: inflationRate.toFixed(2),
      safeWithdrawalRate: swr.toFixed(2),
      estimatedAnnualExpenses: estimatedAnnualExpenses.toFixed(2),
      fiTargetCorpus: fiTargetCorpus.toFixed(2),
      scenarios: [
        buildOutcome('Conservative', consRate, consSim),
        buildOutcome('Moderate', modRate, modSim),
        buildOutcome('Optimistic', optRate, optSim),
      ],
      yearlySeries,
    };
  }

  public static async getDashboardGoalsSummary(
    userId: string | mongoose.Types.ObjectId,
    primaryCurrency: Currency = Currency.INR
  ): Promise<DashboardGoalsSummary> {
    const overview = await this.listGoalsWithProgress(userId, primaryCurrency, false);
    const top = overview.goals[0] || null;

    return {
      currency: primaryCurrency,
      activeGoalCount: overview.activeGoalCount,
      achievedGoalCount: overview.achievedGoalCount,
      totalTargetAmount: overview.totalTargetAmount,
      totalFundedAmount: overview.totalFundedAmount,
      overallProgressPercentage: overview.overallProgressPercentage,
      topGoal: top
        ? {
          id: top.id,
          name: top.name,
          progressPercentage: top.progressPercentage,
          healthStatus: top.healthStatus,
          remainingAmount: top.remainingAmount,
        }
        : null,
    };
  }
}
