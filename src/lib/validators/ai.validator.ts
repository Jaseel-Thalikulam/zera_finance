/**
 * WealthOS - Phase 8.1 AI Assistant Validators
 */

import { z } from 'zod';
import { AI_LIMITS } from '@/lib/constants/ai';
import {
  AIActionStatus,
  AIActionType,
  AIConversationStatus,
  AIProposalStatus,
  AIProposalType,
  AIProviderType,
} from '@/types/enums';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

export const CreateAIConversationSchema = z.object({
  title: z.string().trim().min(1).max(140).optional().default('New Financial Conversation'),
  provider: z.nativeEnum(AIProviderType).optional(),
  model: z.string().trim().min(1).max(100).optional(),
});

export const UpdateAIConversationSchema = z
  .object({
    title: z.string().trim().min(1).max(140).optional(),
    status: z.nativeEnum(AIConversationStatus).optional(),
    provider: z.nativeEnum(AIProviderType).optional(),
    model: z.string().trim().min(1).max(100).optional(),
  })
  .refine((d) => Boolean(d.title || d.status || d.provider || d.model), {
    message: 'At least one field must be provided to update the conversation.',
  });

export const AIChatRequestSchema = z.object({
  conversationId: z.string().regex(objectIdRegex, 'Invalid conversation ID.').optional(),
  message: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty.')
    .max(AI_LIMITS.MAX_MESSAGE_CHARS, `Message cannot exceed ${AI_LIMITS.MAX_MESSAGE_CHARS} characters.`),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  provider: z.nativeEnum(AIProviderType).optional(),
  model: z.string().trim().min(1).max(100).optional(),
  attachmentIds: z.array(z.string().regex(objectIdRegex, 'Invalid attachment ID.')).max(5).optional(),
});

export const CreateAIProposalSchema = z.object({
  conversationId: z.string().regex(objectIdRegex, 'Invalid conversation ID.'),
  messageId: z.string().regex(objectIdRegex, 'Invalid message ID.').optional(),
  type: z.nativeEnum(AIProposalType),
  title: z.string().trim().min(3).max(160),
  summary: z.string().trim().min(5).max(1000),
  rationale: z.string().trim().min(5).max(2000),
  proposedParameters: z.record(z.string(), z.unknown()).default({}),
  impactEstimates: z
    .array(
      z.object({
        metric: z.string().trim().min(1).max(120),
        currentValue: z.string().trim().min(1).max(120),
        projectedValue: z.string().trim().min(1).max(120),
        delta: z.string().trim().min(1).max(120),
      })
    )
    .max(10)
    .default([]),
  sourceTools: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  expiresInHours: z.coerce.number().int().min(1).max(168).optional().default(24),
});

export const AIProposalListQuerySchema = z.object({
  conversationId: z.string().regex(objectIdRegex, 'Invalid conversation ID.').optional(),
  status: z.nativeEnum(AIProposalStatus).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

export const AIProposalDecisionSchema = z.object({
  decisionNote: z.string().trim().max(500).optional(),
  acknowledgeStaleWarning: z.boolean().optional().default(false),
});

export const CreateAIActionSchema = z.object({
  conversationId: z.string().regex(objectIdRegex, 'Invalid conversation ID.').optional(),
  proposalId: z.string().regex(objectIdRegex, 'Invalid proposal ID.').optional(),
  actionType: z.nativeEnum(AIActionType),
  title: z.string().trim().min(3).max(160),
  summary: z.string().trim().min(5).max(1000),
  beforeSummary: z.string().trim().min(2).max(500),
  afterSummary: z.string().trim().min(2).max(500),
  riskDescription: z.string().trim().min(2).max(500),
  payload: z.record(z.string(), z.unknown()),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  expiresInHours: z.coerce.number().int().min(1).max(168).optional().default(24),
  submitForApproval: z.boolean().optional().default(true),
});

export const AIActionListQuerySchema = z.object({
  conversationId: z.string().regex(objectIdRegex, 'Invalid conversation ID.').optional(),
  status: z.nativeEnum(AIActionStatus).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

export const AIActionApproveSchema = z.object({
  expectedVersion: z.coerce.number().int().min(1),
  approvalIdempotencyKey: z.string().trim().min(8).max(128).optional(),
  acknowledgeReconfirmation: z.boolean().optional().default(false),
  decisionNote: z.string().trim().max(500).optional(),
});

export const AIActionDecisionSchema = z.object({
  decisionNote: z.string().trim().max(500).optional(),
});

export const AIActionExecuteSchema = z.object({
  expectedVersion: z.coerce.number().int().min(1),
  allowRecovery: z.boolean().optional().default(false),
});

export const AIConversationListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.nativeEnum(AIConversationStatus).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

export const AIConversationDetailQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});

export type CreateAIConversationInput = z.input<typeof CreateAIConversationSchema>;
export type UpdateAIConversationInput = z.input<typeof UpdateAIConversationSchema>;
export type AIChatRequestInput = z.input<typeof AIChatRequestSchema>;
export type CreateAIProposalInput = z.input<typeof CreateAIProposalSchema>;
export type AIProposalListQueryInput = z.input<typeof AIProposalListQuerySchema>;
export type AIProposalDecisionInput = z.input<typeof AIProposalDecisionSchema>;
export type CreateAIActionInput = z.input<typeof CreateAIActionSchema>;
export type AIActionListQueryInput = z.input<typeof AIActionListQuerySchema>;
export type AIActionApproveInput = z.input<typeof AIActionApproveSchema>;
export type AIActionDecisionInput = z.input<typeof AIActionDecisionSchema>;
export type AIActionExecuteInput = z.input<typeof AIActionExecuteSchema>;
export type AIConversationListQueryInput = z.input<typeof AIConversationListQuerySchema>;
export type AIConversationDetailQueryInput = z.input<typeof AIConversationDetailQuerySchema>;
