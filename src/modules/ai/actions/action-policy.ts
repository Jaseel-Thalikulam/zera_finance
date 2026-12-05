/**
 * WealthOS - AI Action Policy & Rollout Guard (Phase 8.4)
 * Action execution is disabled by default until explicitly enabled via AI_ACTION_EXECUTION_ENABLED=true.
 */

import { AIActionType } from '@/types/enums';
import { ForbiddenError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { ActionRegistry } from './action-registry';

export interface ActionPolicyOptions {
  executionEnabledOverride?: boolean;
  allowedTypesOverride?: AIActionType[];
}

export class ActionPolicy {
  static isExecutionEnabled(options: ActionPolicyOptions = {}): boolean {
    if (typeof options.executionEnabledOverride === 'boolean') {
      return options.executionEnabledOverride;
    }
    return process.env.AI_ACTION_EXECUTION_ENABLED === 'true';
  }

  static assertExecutionAllowed(
    actionType: AIActionType,
    options: ActionPolicyOptions = {}
  ): void {
    ActionRegistry.getDefinition(actionType);

    if (!this.isExecutionEnabled(options)) {
      throw new ForbiddenError(ResponseMessages.AI_ACTION_EXECUTION_DISABLED);
    }

    if (
      options.allowedTypesOverride &&
      !options.allowedTypesOverride.includes(actionType)
    ) {
      throw new ForbiddenError(ResponseMessages.AI_ACTION_DISALLOWED);
    }
  }
}
