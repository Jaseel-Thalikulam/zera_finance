/**
 * WealthOS - Phase 8.3 Conversational Intelligence, Streaming & Decision Proposal Types
 */

import {
  AIProposalStatus,
  AIProposalType,
  AIStreamEventType,
} from './enums';
import type { FinancialContextDomain } from '@/modules/ai/context/financial-context-engine';
import type { AIActionItem } from './ai-action';

export interface AIConversationalState {
  activePeriodLabel?: string;
  activeStartDate?: string;
  activeEndDate?: string;
  comparisonPeriodLabel?: string;
  comparisonStartDate?: string;
  comparisonEndDate?: string;
  activeCategoryName?: string;
  activeCurrency?: string;
  activeEntityType?: 'LOAN' | 'GOAL' | 'INVESTMENT' | 'BUDGET' | 'SCENARIO' | 'SUBSCRIPTION';
  activeEntityId?: string;
  activeEntityLabel?: string;
  lastDomains: FinancialContextDomain[];
  turnSummary?: string;
  updatedAt: string;
}

export interface ClarificationCheckResult {
  needsClarification: boolean;
  reason?: string;
  clarifyingQuestion?: string;
  candidateInterpretations?: string[];
}

export interface AIProposalEvidenceSnapshot {
  capturedAt: string;
  currency: string;
  liquidBalance?: string;
  monthlyIncome?: string;
  monthlyExpense?: string;
  monthlySurplus?: string;
  totalDebt?: string;
  totalInvestments?: string;
  sourceTools: string[];
}

export interface AIProposalImpactEstimate {
  metric: string;
  currentValue: string;
  projectedValue: string;
  delta: string;
}

export interface AIProposalItem {
  id: string;
  conversationId: string;
  messageId?: string | null;
  type: AIProposalType;
  status: AIProposalStatus;
  title: string;
  summary: string;
  rationale: string;
  proposedParameters: Record<string, unknown>;
  impactEstimates: AIProposalImpactEstimate[];
  evidenceSnapshot: AIProposalEvidenceSnapshot;
  nonMutationNotice: string;
  expiresAt: string;
  confirmedAt?: string | null;
  rejectedAt?: string | null;
  cancelledAt?: string | null;
  decisionNote?: string | null;
  staleWarning?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AIStreamEvent =
  | {
      type: AIStreamEventType.MESSAGE_START;
      conversationId: string;
      userMessageId: string;
      requestId: string;
    }
  | {
      type: AIStreamEventType.CONTENT_DELTA;
      delta: string;
    }
  | {
      type: AIStreamEventType.TOOL_START;
      toolCallId: string;
      toolName: string;
      arguments: Record<string, unknown>;
    }
  | {
      type: AIStreamEventType.TOOL_COMPLETE;
      toolCallId: string;
      toolName: string;
      success: boolean;
      error?: string;
    }
  | {
      type: AIStreamEventType.EVIDENCE;
      toolResults: Array<{
        toolCallId: string;
        name: string;
        success: boolean;
        summary: Record<string, unknown>;
        error?: string;
      }>;
    }
  | {
      type: AIStreamEventType.PROPOSAL_CREATED;
      proposal: AIProposalItem;
    }
  | {
      type: AIStreamEventType.ACTION_DRAFT_CREATED;
      action: AIActionItem;
    }
  | {
      type: AIStreamEventType.DOCUMENT_EVIDENCE;
      citations: import('./ai').AIDocumentCitation[];
    }
  | {
      type: AIStreamEventType.MESSAGE_COMPLETE;
      conversationId: string;
      assistantMessageId: string;
      content: string;
      suggestedFollowUps: string[];
      conversationalState?: AIConversationalState;
      aborted?: boolean;
      usage: {
        provider: string;
        model: string;
        inputTokens: number;
        outputTokens: number;
        toolExecutions: number;
        durationMs: number;
        estimatedCostUsd?: string | null;
      };
    }
  | {
      type: AIStreamEventType.ERROR;
      code: string;
      message: string;
    };
