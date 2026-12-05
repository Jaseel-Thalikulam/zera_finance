/**
 * WealthOS - AI Action Allowlist Registry (Phase 8.4)
 * Explicitly allowlists supported low-risk financial actions.
 * Transfers, investment trades, and loan prepayments are intentionally excluded.
 */

import { AIActionRiskTier, AIActionType } from '@/types/enums';
import { ForbiddenError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';

export interface AIActionDefinition {
  readonly actionType: AIActionType;
  readonly domain: 'BUDGETS' | 'GOALS' | 'RECURRING' | 'TRANSACTIONS';
  readonly riskTier: AIActionRiskTier;
  readonly reversible: boolean;
  readonly description: string;
}

const ACTION_ALLOWLIST: Record<AIActionType, AIActionDefinition> = {
  [AIActionType.CREATE_BUDGET]: {
    actionType: AIActionType.CREATE_BUDGET,
    domain: 'BUDGETS',
    riskTier: AIActionRiskTier.LOW,
    reversible: true,
    description: 'Create a monthly budget with optional category allocations.',
  },
  [AIActionType.UPDATE_BUDGET_ALLOCATIONS]: {
    actionType: AIActionType.UPDATE_BUDGET_ALLOCATIONS,
    domain: 'BUDGETS',
    riskTier: AIActionRiskTier.LOW,
    reversible: true,
    description: 'Update budget limits and category allocations.',
  },
  [AIActionType.ARCHIVE_BUDGET]: {
    actionType: AIActionType.ARCHIVE_BUDGET,
    domain: 'BUDGETS',
    riskTier: AIActionRiskTier.LOW,
    reversible: true,
    description: 'Archive an existing budget without deleting historical records.',
  },
  [AIActionType.CREATE_GOAL]: {
    actionType: AIActionType.CREATE_GOAL,
    domain: 'GOALS',
    riskTier: AIActionRiskTier.LOW,
    reversible: true,
    description: 'Create a new financial savings goal.',
  },
  [AIActionType.UPDATE_GOAL_TARGET]: {
    actionType: AIActionType.UPDATE_GOAL_TARGET,
    domain: 'GOALS',
    riskTier: AIActionRiskTier.LOW,
    reversible: true,
    description: 'Update a financial goal target amount or target date.',
  },
  [AIActionType.UPDATE_GOAL_CONTRIBUTION]: {
    actionType: AIActionType.UPDATE_GOAL_CONTRIBUTION,
    domain: 'GOALS',
    riskTier: AIActionRiskTier.LOW,
    reversible: true,
    description: 'Update planned monthly contribution for a financial goal.',
  },
  [AIActionType.CREATE_RECURRING_RULE]: {
    actionType: AIActionType.CREATE_RECURRING_RULE,
    domain: 'RECURRING',
    riskTier: AIActionRiskTier.LOW,
    reversible: true,
    description: 'Create a recurring income or expense schedule rule.',
  },
  [AIActionType.UPDATE_RECURRING_RULE]: {
    actionType: AIActionType.UPDATE_RECURRING_RULE,
    domain: 'RECURRING',
    riskTier: AIActionRiskTier.LOW,
    reversible: true,
    description: 'Update an existing recurring transaction rule.',
  },
  [AIActionType.PAUSE_RECURRING_RULE]: {
    actionType: AIActionType.PAUSE_RECURRING_RULE,
    domain: 'RECURRING',
    riskTier: AIActionRiskTier.LOW,
    reversible: true,
    description: 'Pause an active recurring transaction rule.',
  },
  [AIActionType.RESUME_RECURRING_RULE]: {
    actionType: AIActionType.RESUME_RECURRING_RULE,
    domain: 'RECURRING',
    riskTier: AIActionRiskTier.LOW,
    reversible: true,
    description: 'Resume a paused recurring transaction rule.',
  },
  [AIActionType.RECORD_EXPENSE]: {
    actionType: AIActionType.RECORD_EXPENSE,
    domain: 'TRANSACTIONS',
    riskTier: AIActionRiskTier.MEDIUM,
    reversible: true,
    description: 'Record an expense transaction in the ledger.',
  },
  [AIActionType.RECORD_INCOME]: {
    actionType: AIActionType.RECORD_INCOME,
    domain: 'TRANSACTIONS',
    riskTier: AIActionRiskTier.MEDIUM,
    reversible: true,
    description: 'Record an income transaction in the ledger.',
  },
  [AIActionType.CREATE_REFUND]: {
    actionType: AIActionType.CREATE_REFUND,
    domain: 'TRANSACTIONS',
    riskTier: AIActionRiskTier.MEDIUM,
    reversible: true,
    description: 'Record a refund linked to an eligible original expense transaction.',
  },
};

export class ActionRegistry {
  static isAllowlisted(actionType: string): actionType is AIActionType {
    return Object.prototype.hasOwnProperty.call(ACTION_ALLOWLIST, actionType);
  }

  static getDefinition(actionType: string): AIActionDefinition {
    if (!this.isAllowlisted(actionType)) {
      throw new ForbiddenError(ResponseMessages.AI_ACTION_DISALLOWED);
    }
    return ACTION_ALLOWLIST[actionType];
  }

  static listAllowlistedActions(): AIActionDefinition[] {
    return Object.values(ACTION_ALLOWLIST);
  }
}
