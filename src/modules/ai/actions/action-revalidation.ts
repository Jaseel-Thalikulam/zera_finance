/**
 * WealthOS - Resource-Specific Action Revalidation Service (Phase 8.5)
 * Captures target resource state at proposal time and revalidates before approval/execution
 * so changed budgets, goals, recurring rules, or refundable expense balances trigger
 * REQUIRES_RECONFIRMATION instead of silently operating on stale assumptions.
 */

import Decimal from 'decimal.js';
import {
  Budget,
  FinancialGoal,
  RecurringTransaction,
  Transaction,
} from '@/models';
import {
  AIActionType,
  TransactionStatus,
  TransactionType,
} from '@/types/enums';
import type { AIActionEvidenceSnapshot } from '@/types/ai-action';

export interface ResourceSnapshotData {
  entityType?: string;
  entityId?: string;
  version?: number;
  status?: string;
  targetAmount?: string;
  plannedMonthlyContribution?: string;
  remainingRefundable?: string;
}

export interface ResourceRevalidationResult {
  valid: boolean;
  requiresReconfirmation: boolean;
  reason?: string;
}

export class ActionRevalidationService {
  static async captureResourceSnapshot(
    userId: string,
    actionType: AIActionType,
    payload: Record<string, unknown>
  ): Promise<ResourceSnapshotData> {
    if (
      actionType === AIActionType.UPDATE_BUDGET_ALLOCATIONS ||
      actionType === AIActionType.ARCHIVE_BUDGET
    ) {
      const budgetId = payload.budgetId as string | undefined;
      if (budgetId) {
        const b = await Budget.findOne({ _id: budgetId, userId })
          .select('status version overallLimit')
          .lean();
        if (b) {
          return {
            entityType: 'BUDGET',
            entityId: budgetId,
            status: b.status,
            version: (b as { version?: number }).version ?? 1,
            targetAmount: b.overallLimit?.toString(),
          };
        }
      }
    }

    if (
      actionType === AIActionType.UPDATE_GOAL_TARGET ||
      actionType === AIActionType.UPDATE_GOAL_CONTRIBUTION
    ) {
      const goalId = payload.goalId as string | undefined;
      if (goalId) {
        const g = await FinancialGoal.findOne({ _id: goalId, userId })
          .select('status version targetAmount monthlyContributionTarget')
          .lean();
        if (g) {
          return {
            entityType: 'FINANCIAL_GOAL',
            entityId: goalId,
            status: g.status,
            version: g.version,
            targetAmount: g.targetAmount?.toString(),
            plannedMonthlyContribution: g.monthlyContributionTarget?.toString(),
          };
        }
      }
    }

    if (
      actionType === AIActionType.UPDATE_RECURRING_RULE ||
      actionType === AIActionType.PAUSE_RECURRING_RULE ||
      actionType === AIActionType.RESUME_RECURRING_RULE
    ) {
      const recurringId = payload.recurringId as string | undefined;
      if (recurringId) {
        const r = await RecurringTransaction.findOne({ _id: recurringId, userId })
          .select('status version amount')
          .lean();
        if (r) {
          return {
            entityType: 'RECURRING_TRANSACTION',
            entityId: recurringId,
            status: r.status,
            version: r.version,
            targetAmount: r.amount?.toString(),
          };
        }
      }
    }

    if (actionType === AIActionType.CREATE_REFUND) {
      const origId = payload.originalTransactionId as string | undefined;
      if (origId) {
        const orig = await Transaction.findOne({ _id: origId, userId })
          .select('amount status')
          .lean();
        if (orig) {
          const priorRefunds = await Transaction.find({
            userId,
            originalTransactionId: origId,
            type: TransactionType.REFUND,
            status: { $in: [TransactionStatus.POSTED, TransactionStatus.CLEARED] },
          })
            .select('amount')
            .lean();
          const refundedSum = priorRefunds.reduce(
            (acc, r) => acc.plus(new Decimal(r.amount.toString())),
            new Decimal(0)
          );
          const remaining = new Decimal(orig.amount.toString()).minus(refundedSum);
          return {
            entityType: 'TRANSACTION',
            entityId: origId,
            status: orig.status,
            remainingRefundable: remaining.toFixed(2),
          };
        }
      }
    }

    return {};
  }

  static async revalidateResourceState(params: {
    userId: string;
    actionType: AIActionType;
    payload: Record<string, unknown>;
    evidenceSnapshot: AIActionEvidenceSnapshot & { resource?: ResourceSnapshotData };
  }): Promise<ResourceRevalidationResult> {
    const snap = params.evidenceSnapshot.resource;
    if (!snap || !snap.entityId) {
      return { valid: true, requiresReconfirmation: false };
    }

    if (snap.entityType === 'BUDGET') {
      const b = await Budget.findOne({ _id: snap.entityId, userId: params.userId })
        .select('status version')
        .lean();
      if (!b) {
        return {
          valid: false,
          requiresReconfirmation: true,
          reason: 'Target budget no longer exists.',
        };
      }
      if (snap.status && b.status !== snap.status) {
        return {
          valid: false,
          requiresReconfirmation: true,
          reason: `Budget status changed from ${snap.status} to ${b.status}.`,
        };
      }
    }

    if (snap.entityType === 'FINANCIAL_GOAL') {
      const g = await FinancialGoal.findOne({ _id: snap.entityId, userId: params.userId })
        .select('status version targetAmount plannedMonthlyContribution')
        .lean();
      if (!g) {
        return {
          valid: false,
          requiresReconfirmation: true,
          reason: 'Target financial goal no longer exists.',
        };
      }
      if (snap.version !== undefined && g.version !== snap.version) {
        return {
          valid: false,
          requiresReconfirmation: true,
          reason: `Financial goal was modified (version ${snap.version} -> ${g.version}).`,
        };
      }
    }

    if (snap.entityType === 'RECURRING_TRANSACTION') {
      const r = await RecurringTransaction.findOne({
        _id: snap.entityId,
        userId: params.userId,
      })
        .select('status version')
        .lean();
      if (!r) {
        return {
          valid: false,
          requiresReconfirmation: true,
          reason: 'Target recurring transaction rule no longer exists.',
        };
      }
      if (snap.status && r.status !== snap.status) {
        return {
          valid: false,
          requiresReconfirmation: true,
          reason: `Recurring rule status changed from ${snap.status} to ${r.status}.`,
        };
      }
      if (snap.version !== undefined && r.version !== snap.version) {
        return {
          valid: false,
          requiresReconfirmation: true,
          reason: `Recurring rule was modified (version ${snap.version} -> ${r.version}).`,
        };
      }
    }

    if (snap.entityType === 'TRANSACTION' && params.actionType === AIActionType.CREATE_REFUND) {
      const priorRefunds = await Transaction.find({
        userId: params.userId,
        originalTransactionId: snap.entityId,
        type: TransactionType.REFUND,
        status: { $in: [TransactionStatus.POSTED, TransactionStatus.CLEARED] },
      })
        .select('amount')
        .lean();
      const orig = await Transaction.findOne({
        _id: snap.entityId,
        userId: params.userId,
      })
        .select('amount')
        .lean();
      if (!orig) {
        return {
          valid: false,
          requiresReconfirmation: true,
          reason: 'Original expense transaction no longer exists.',
        };
      }
      const refundedSum = priorRefunds.reduce(
        (acc, r) => acc.plus(new Decimal(r.amount.toString())),
        new Decimal(0)
      );
      const remaining = new Decimal(orig.amount.toString()).minus(refundedSum);
      if (
        snap.remainingRefundable &&
        remaining.toFixed(2) !== snap.remainingRefundable
      ) {
        return {
          valid: false,
          requiresReconfirmation: true,
          reason: `Remaining refundable amount changed from ${snap.remainingRefundable} to ${remaining.toFixed(2)}.`,
        };
      }
    }

    return { valid: true, requiresReconfirmation: false };
  }
}
