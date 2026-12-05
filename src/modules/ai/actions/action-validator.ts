/**
 * WealthOS - AI Action Payload Validator (Phase 8.4)
 * Validates allowlisted action payloads against domain Zod schemas before persistence or execution.
 */

import { z } from 'zod';
import { AIActionType, TransactionType } from '@/types/enums';
import { ValidationError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { CreateBudgetSchema, UpdateBudgetSchema } from '@/lib/validators/budget.validator';
import {
  CreateFinancialGoalSchema,
  UpdateFinancialGoalSchema,
} from '@/lib/validators/goal.validator';
import {
  CreateRecurringTransactionSchema,
  UpdateRecurringTransactionSchema,
} from '@/lib/validators/recurring.validator';
import { CreateTransactionSchema } from '@/lib/validators/transaction.validator';
import { ActionRegistry } from './action-registry';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid target ID.');

const BudgetUpdateActionPayloadSchema = z.object({
  budgetId: objectIdSchema,
  updates: UpdateBudgetSchema,
});

const BudgetArchiveActionPayloadSchema = z.object({
  budgetId: objectIdSchema,
});

const GoalUpdateActionPayloadSchema = z.object({
  goalId: objectIdSchema,
  updates: UpdateFinancialGoalSchema,
});

const RecurringUpdateActionPayloadSchema = z.object({
  recurringId: objectIdSchema,
  updates: UpdateRecurringTransactionSchema,
});

const RecurringTargetActionPayloadSchema = z.object({
  recurringId: objectIdSchema,
});

export class ActionValidator {
  static validatePayload(
    actionType: AIActionType,
    rawPayload: Record<string, unknown>
  ): Record<string, unknown> {
    ActionRegistry.getDefinition(actionType);

    switch (actionType) {
      case AIActionType.CREATE_BUDGET: {
        const res = CreateBudgetSchema.safeParse(rawPayload);
        if (!res.success) {
          throw new ValidationError(ResponseMessages.VALIDATION_FAILED, res.error.flatten());
        }
        return rawPayload;
      }

      case AIActionType.UPDATE_BUDGET_ALLOCATIONS: {
        const res = BudgetUpdateActionPayloadSchema.safeParse(rawPayload);
        if (!res.success) {
          throw new ValidationError(ResponseMessages.VALIDATION_FAILED, res.error.flatten());
        }
        return rawPayload;
      }

      case AIActionType.ARCHIVE_BUDGET: {
        const res = BudgetArchiveActionPayloadSchema.safeParse(rawPayload);
        if (!res.success) {
          throw new ValidationError(ResponseMessages.VALIDATION_FAILED, res.error.flatten());
        }
        return rawPayload;
      }

      case AIActionType.CREATE_GOAL: {
        const res = CreateFinancialGoalSchema.safeParse(rawPayload);
        if (!res.success) {
          throw new ValidationError(ResponseMessages.VALIDATION_FAILED, res.error.flatten());
        }
        return rawPayload;
      }

      case AIActionType.UPDATE_GOAL_TARGET:
      case AIActionType.UPDATE_GOAL_CONTRIBUTION: {
        const res = GoalUpdateActionPayloadSchema.safeParse(rawPayload);
        if (!res.success) {
          throw new ValidationError(ResponseMessages.VALIDATION_FAILED, res.error.flatten());
        }
        return rawPayload;
      }

      case AIActionType.CREATE_RECURRING_RULE: {
        const res = CreateRecurringTransactionSchema.safeParse(rawPayload);
        if (!res.success) {
          throw new ValidationError(ResponseMessages.VALIDATION_FAILED, res.error.flatten());
        }
        if (res.data.type === TransactionType.TRANSFER) {
          throw new ValidationError('Transfers are not supported in AI recurring actions.');
        }
        return rawPayload;
      }

      case AIActionType.UPDATE_RECURRING_RULE: {
        const res = RecurringUpdateActionPayloadSchema.safeParse(rawPayload);
        if (!res.success) {
          throw new ValidationError(ResponseMessages.VALIDATION_FAILED, res.error.flatten());
        }
        return rawPayload;
      }

      case AIActionType.PAUSE_RECURRING_RULE:
      case AIActionType.RESUME_RECURRING_RULE: {
        const res = RecurringTargetActionPayloadSchema.safeParse(rawPayload);
        if (!res.success) {
          throw new ValidationError(ResponseMessages.VALIDATION_FAILED, res.error.flatten());
        }
        return rawPayload;
      }

      case AIActionType.RECORD_EXPENSE: {
        const candidate = { ...rawPayload, type: TransactionType.EXPENSE };
        const res = CreateTransactionSchema.safeParse(candidate);
        if (!res.success) {
          throw new ValidationError(ResponseMessages.VALIDATION_FAILED, res.error.flatten());
        }
        return candidate;
      }

      case AIActionType.RECORD_INCOME: {
        const candidate = { ...rawPayload, type: TransactionType.INCOME };
        const res = CreateTransactionSchema.safeParse(candidate);
        if (!res.success) {
          throw new ValidationError(ResponseMessages.VALIDATION_FAILED, res.error.flatten());
        }
        return candidate;
      }

      case AIActionType.CREATE_REFUND: {
        const candidate = { ...rawPayload, type: TransactionType.REFUND };
        const res = CreateTransactionSchema.safeParse(candidate);
        if (!res.success) {
          throw new ValidationError(ResponseMessages.VALIDATION_FAILED, res.error.flatten());
        }
        if (!res.data.originalTransactionId) {
          throw new ValidationError('Refund action requires originalTransactionId.');
        }
        return candidate;
      }
    }
  }
}
