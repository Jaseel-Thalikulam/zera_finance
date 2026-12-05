/**
 * WealthOS - Phase 8.4 AI Financial Action Execution & Approval Types
 */

import {
  AIActionRiskTier,
  AIActionStatus,
  AIActionType,
} from './enums';

export interface AIActionStateTransition {
  from: AIActionStatus | 'NONE';
  to: AIActionStatus;
  timestamp: string;
  actor: 'USER' | 'SYSTEM' | 'AI_SUGGESTION';
  reason?: string;
}

export interface AIActionEvidenceSnapshot {
  capturedAt: string;
  currency: string;
  netLiquidBalance: string;
  sourceEntityId?: string;
  sourceEntityBalance?: string;
  resource?: {
    entityType?: string;
    entityId?: string;
    version?: number;
    status?: string;
    targetAmount?: string;
    plannedMonthlyContribution?: string;
    remainingRefundable?: string;
  };
}

export interface AIActionAffectedResource {
  entityType: string;
  entityId: string;
  label?: string;
}

export interface AIActionItem {
  id: string;
  conversationId?: string | null;
  proposalId?: string | null;
  actionType: AIActionType;
  status: AIActionStatus;
  riskTier: AIActionRiskTier;
  version: number;
  title: string;
  summary: string;
  beforeSummary: string;
  afterSummary: string;
  riskDescription: string;
  payload: Record<string, unknown>;
  payloadHash: string;
  evidenceSnapshot: AIActionEvidenceSnapshot;
  idempotencyKey?: string | null;
  executionIdempotencyKey: string;
  expiresAt: string;
  approvedAt?: string | null;
  executedAt?: string | null;
  rejectedAt?: string | null;
  cancelledAt?: string | null;
  executionResult?: Record<string, unknown> | null;
  affectedResources: AIActionAffectedResource[];
  failureReason?: string | null;
  reconfirmationReason?: string | null;
  decisionNote?: string | null;
  stateTransitions: AIActionStateTransition[];
  createdAt: string;
  updatedAt: string;
}
