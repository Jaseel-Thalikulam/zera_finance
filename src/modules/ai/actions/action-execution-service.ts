/**
 * WealthOS - AI Action Execution Service (Phase 8.4)
 * Executes ONLY explicitly approved, integrity-verified, policy-enabled actions by delegating
 * strictly to existing domain services. Never writes to financial collections directly.
 */

import mongoose from 'mongoose';
import { Account, AIAction } from '@/models';
import {
  AIActionStatus,
  AIActionType,
  AuditAction,
  AuditEntityType,
} from '@/types/enums';
import type {
  AIActionAffectedResource,
  AIActionItem,
} from '@/types/ai-action';
import type { AIActionExecuteInput } from '@/lib/validators/ai.validator';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { BudgetService } from '@/services/budget-service';
import { GoalPlanningService } from '@/services/goal-planning-service';
import { RecurringService } from '@/services/recurring-service';
import { TransactionService } from '@/services/transaction-service';
import { AuditService } from '@/services/audit-service';
import { ActionPolicy, ActionPolicyOptions } from './action-policy';
import { ActionIntegrity } from './action-integrity';
import { ActionAuthorizationService } from './action-authorization-service';
import { ActionRevalidationService } from './action-revalidation';
import type { CreateBudgetInput, UpdateBudgetInput } from '@/lib/validators/budget.validator';
import type {
  CreateFinancialGoalInput,
  UpdateFinancialGoalInput,
} from '@/lib/validators/goal.validator';
import type {
  CreateRecurringTransactionInput,
  UpdateRecurringTransactionInput,
} from '@/lib/validators/recurring.validator';
import type { CreateTransactionInput } from '@/lib/validators/transaction.validator';

export interface ActionExecutionOptions {
  policy?: ActionPolicyOptions;
  auditContext?: { ipAddress?: string; userAgent?: string };
}

export class ActionExecutionService {
  private static async dispatchToDomainService(
    userId: string,
    actionId: string,
    actionType: AIActionType,
    payload: Record<string, unknown>,
    executionIdempotencyKey: string,
    auditContext?: { ipAddress?: string; userAgent?: string }
  ): Promise<{
    executionResult: Record<string, unknown>;
    affectedResources: AIActionAffectedResource[];
  }> {
    switch (actionType) {
      case AIActionType.CREATE_BUDGET: {
        const created = await BudgetService.createBudget(
          userId,
          {
            ...payload,
            idempotencyKey: executionIdempotencyKey,
          } as unknown as CreateBudgetInput,
          auditContext
        );
        const id = created._id.toString();
        return {
          executionResult: { budgetId: id, name: created.name },
          affectedResources: [{ entityType: 'BUDGET', entityId: id, label: created.name }],
        };
      }

      case AIActionType.UPDATE_BUDGET_ALLOCATIONS: {
        const { budgetId, updates } = payload as {
          budgetId: string;
          updates: UpdateBudgetInput;
        };
        const updated = await BudgetService.updateBudget(userId, budgetId, updates, auditContext);
        const id = updated._id.toString();
        return {
          executionResult: { budgetId: id, name: updated.name },
          affectedResources: [{ entityType: 'BUDGET', entityId: id, label: updated.name }],
        };
      }

      case AIActionType.ARCHIVE_BUDGET: {
        const { budgetId } = payload as { budgetId: string };
        const archived = await BudgetService.archiveBudget(userId, budgetId, auditContext);
        const id = archived._id.toString();
        return {
          executionResult: { budgetId: id, status: archived.status },
          affectedResources: [{ entityType: 'BUDGET', entityId: id, label: archived.name }],
        };
      }

      case AIActionType.CREATE_GOAL: {
        const created = await GoalPlanningService.createGoal(
          userId,
          {
            ...payload,
            idempotencyKey: executionIdempotencyKey,
          } as unknown as CreateFinancialGoalInput,
          auditContext
        );
        const id = created._id.toString();
        return {
          executionResult: { goalId: id, name: created.name },
          affectedResources: [{ entityType: 'FINANCIAL_GOAL', entityId: id, label: created.name }],
        };
      }

      case AIActionType.UPDATE_GOAL_TARGET:
      case AIActionType.UPDATE_GOAL_CONTRIBUTION: {
        const { goalId, updates } = payload as {
          goalId: string;
          updates: UpdateFinancialGoalInput;
        };
        const updated = await GoalPlanningService.updateGoal(userId, goalId, updates, auditContext);
        const id = updated._id.toString();
        return {
          executionResult: { goalId: id, name: updated.name },
          affectedResources: [{ entityType: 'FINANCIAL_GOAL', entityId: id, label: updated.name }],
        };
      }

      case AIActionType.CREATE_RECURRING_RULE: {
        const created = await RecurringService.createRecurring(
          userId,
          {
            ...payload,
            idempotencyKey: executionIdempotencyKey,
          } as unknown as CreateRecurringTransactionInput,
          auditContext
        );
        const id = created._id.toString();
        return {
          executionResult: { recurringId: id, name: created.name },
          affectedResources: [
            { entityType: 'RECURRING_TRANSACTION', entityId: id, label: created.name },
          ],
        };
      }

      case AIActionType.UPDATE_RECURRING_RULE: {
        const { recurringId, updates } = payload as {
          recurringId: string;
          updates: UpdateRecurringTransactionInput;
        };
        const updated = await RecurringService.updateRecurring(
          userId,
          recurringId,
          updates,
          auditContext
        );
        const id = updated._id.toString();
        return {
          executionResult: { recurringId: id, name: updated.name },
          affectedResources: [
            { entityType: 'RECURRING_TRANSACTION', entityId: id, label: updated.name },
          ],
        };
      }

      case AIActionType.PAUSE_RECURRING_RULE: {
        const { recurringId } = payload as { recurringId: string };
        const paused = await RecurringService.pauseRecurring(userId, recurringId, auditContext);
        const id = paused._id.toString();
        return {
          executionResult: { recurringId: id, status: paused.status },
          affectedResources: [
            { entityType: 'RECURRING_TRANSACTION', entityId: id, label: paused.name },
          ],
        };
      }

      case AIActionType.RESUME_RECURRING_RULE: {
        const { recurringId } = payload as { recurringId: string };
        const resumed = await RecurringService.resumeRecurring(userId, recurringId, auditContext);
        const id = resumed._id.toString();
        return {
          executionResult: { recurringId: id, status: resumed.status },
          affectedResources: [
            { entityType: 'RECURRING_TRANSACTION', entityId: id, label: resumed.name },
          ],
        };
      }

      case AIActionType.RECORD_EXPENSE:
      case AIActionType.RECORD_INCOME:
      case AIActionType.CREATE_REFUND: {
        const accountId = payload.accountId as string | undefined;
        const payloadCurrency = payload.currency as string | undefined;
        if (accountId && payloadCurrency) {
          const acc = await Account.findOne({ _id: accountId, userId })
            .select('currency')
            .lean();
          if (!acc) {
            throw new NotFoundError('Target account not found or access denied.');
          }
          if (acc.currency !== payloadCurrency) {
            throw new BadRequestError(
              `Currency mismatch: account currency is ${acc.currency}, action payload specified ${payloadCurrency}.`
            );
          }
        }

        const existingMetadata =
          (payload.metadata as Record<string, unknown> | undefined) ?? {};
        const txInput = {
          ...payload,
          metadata: {
            ...existingMetadata,
            idempotencyKey: executionIdempotencyKey,
            aiActionId: actionId,
          },
        } as unknown as CreateTransactionInput;

        const created = await TransactionService.createTransaction(userId, txInput, {
          ip: auditContext?.ipAddress,
          userAgent: auditContext?.userAgent,
        });
        const id = (created as { _id: mongoose.Types.ObjectId })._id.toString();
        const desc = (created as { description?: string }).description;
        return {
          executionResult: { transactionId: id, type: actionType },
          affectedResources: [{ entityType: 'TRANSACTION', entityId: id, label: desc }],
        };
      }
    }
  }

  static async executeAction(
    userId: string,
    actionId: string,
    input: AIActionExecuteInput,
    options: ActionExecutionOptions = {}
  ): Promise<AIActionItem> {
    if (!mongoose.Types.ObjectId.isValid(actionId)) {
      throw new NotFoundError(ResponseMessages.AI_ACTION_NOT_FOUND);
    }

    const doc = await AIAction.findOne({ _id: actionId, userId }).lean();
    if (!doc) {
      throw new NotFoundError(ResponseMessages.AI_ACTION_NOT_FOUND);
    }

    ActionPolicy.assertExecutionAllowed(doc.actionType, options.policy);

    // Idempotent return if already executed
    if (doc.status === AIActionStatus.EXECUTED) {
      return ActionAuthorizationService.toDTO(doc);
    }

    const allowRecovery = Boolean(input.allowRecovery);
    const allowedClaimStatuses = allowRecovery
      ? [AIActionStatus.APPROVED, AIActionStatus.EXECUTING]
      : [AIActionStatus.APPROVED];

    if (!allowedClaimStatuses.includes(doc.status)) {
      throw new ConflictError(ResponseMessages.AI_ACTION_INVALID_TRANSITION);
    }

    ActionIntegrity.assertIntegrity({
      actionType: doc.actionType,
      version: doc.version,
      expectedVersion: Number(input.expectedVersion),
      payload: doc.payload,
      storedHash: doc.payloadHash,
    });

    const now = new Date();
    if (new Date(doc.expiresAt).getTime() < now.getTime()) {
      throw new BadRequestError(ResponseMessages.AI_ACTION_EXPIRED);
    }

    // Revalidate target resource state right before execution (only when starting fresh from APPROVED)
    if (doc.status === AIActionStatus.APPROVED) {
      const resourceCheck = await ActionRevalidationService.revalidateResourceState({
        userId,
        actionType: doc.actionType,
        payload: doc.payload,
        evidenceSnapshot: doc.evidenceSnapshot,
      });
      if (!resourceCheck.valid && resourceCheck.requiresReconfirmation) {
        const reason = resourceCheck.reason || 'Target financial resource changed after approval.';
        await AIAction.updateOne(
          { _id: doc._id, userId, status: AIActionStatus.APPROVED },
          {
            $set: {
              status: AIActionStatus.REQUIRES_RECONFIRMATION,
              reconfirmationReason: reason,
            },
            $push: {
              stateTransitions: {
                from: AIActionStatus.APPROVED,
                to: AIActionStatus.REQUIRES_RECONFIRMATION,
                timestamp: now.toISOString(),
                actor: 'SYSTEM',
                reason,
              },
            },
          }
        );
        throw new ConflictError(
          `${ResponseMessages.AI_ACTION_RECONFIRMATION_REQUIRED} ${reason}`
        );
      }
    }

    // Atomic state claim (prevents concurrent double-execution)
    const claimed = await AIAction.findOneAndUpdate(
      {
        _id: doc._id,
        userId,
        status: { $in: allowedClaimStatuses },
        version: Number(input.expectedVersion),
      },
      {
        $set: {
          status: AIActionStatus.EXECUTING,
          executionStartedAt: now,
        },
        $push: {
          stateTransitions: {
            from: doc.status,
            to: AIActionStatus.EXECUTING,
            timestamp: now.toISOString(),
            actor: 'SYSTEM',
            reason:
              doc.status === AIActionStatus.EXECUTING
                ? 'Recovering interrupted execution'
                : 'Claimed for backend execution',
          },
        },
      },
      { new: true }
    ).lean();

    if (!claimed) {
      throw new ConflictError(ResponseMessages.AI_ACTION_CONCURRENT_CONFLICT);
    }

    try {
      const { executionResult, affectedResources } =
        await this.dispatchToDomainService(
          userId,
          claimed._id.toString(),
          claimed.actionType,
          claimed.payload,
          claimed.executionIdempotencyKey,
          options.auditContext
        );

      const completedAt = new Date();
      const executedDoc = await AIAction.findOneAndUpdate(
        { _id: claimed._id, userId, status: AIActionStatus.EXECUTING },
        {
          $set: {
            status: AIActionStatus.EXECUTED,
            executedAt: completedAt,
            executionResult,
            affectedResources,
          },
          $push: {
            stateTransitions: {
              from: AIActionStatus.EXECUTING,
              to: AIActionStatus.EXECUTED,
              timestamp: completedAt.toISOString(),
              actor: 'SYSTEM',
              reason: 'Domain service execution completed',
            },
          },
        },
        { new: true }
      ).lean();

      await AuditService.log({
        userId,
        entityType: AuditEntityType.AI_ACTION,
        entityId: claimed._id.toString(),
        action: AuditAction.UPDATE,
        previousValues: { status: AIActionStatus.EXECUTING },
        newValues: {
          status: AIActionStatus.EXECUTED,
          affectedResources,
          executionIdempotencyKey: claimed.executionIdempotencyKey,
        },
      });

      return ActionAuthorizationService.toDTO(executedDoc ?? claimed);
    } catch (err) {
      const failedAt = new Date();
      const failureReason =
        err instanceof Error ? err.message : 'Action execution failed.';

      await AIAction.findOneAndUpdate(
        { _id: claimed._id, userId, status: AIActionStatus.EXECUTING },
        {
          $set: {
            status: AIActionStatus.FAILED,
            failureReason,
          },
          $push: {
            stateTransitions: {
              from: AIActionStatus.EXECUTING,
              to: AIActionStatus.FAILED,
              timestamp: failedAt.toISOString(),
              actor: 'SYSTEM',
              reason: failureReason,
            },
          },
        }
      );

      await AuditService.log({
        userId,
        entityType: AuditEntityType.AI_ACTION,
        entityId: claimed._id.toString(),
        action: AuditAction.UPDATE,
        previousValues: { status: AIActionStatus.EXECUTING },
        newValues: {
          status: AIActionStatus.FAILED,
          failureReason,
        },
      });

      throw err;
    }
  }
}
