/**
 * WealthOS - AI Action Model (Phase 8.4)
 * Persisted explicit-approval action proposals with immutable payload hash, version guard,
 * idempotency keys, state transition history, and execution result tracking.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import {
  AIActionRiskTier,
  AIActionStatus,
  AIActionType,
} from '@/types/enums';
import type {
  AIActionAffectedResource,
  AIActionEvidenceSnapshot,
  AIActionStateTransition,
} from '@/types/ai-action';

export interface IAIAction {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  conversationId?: mongoose.Types.ObjectId;
  proposalId?: mongoose.Types.ObjectId;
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
  idempotencyKey?: string;
  approvalIdempotencyKey?: string;
  executionIdempotencyKey: string;
  expiresAt: Date;
  approvedAt?: Date;
  executionStartedAt?: Date;
  executedAt?: Date;
  rejectedAt?: Date;
  cancelledAt?: Date;
  executionResult?: Record<string, unknown>;
  affectedResources: AIActionAffectedResource[];
  failureReason?: string;
  reconfirmationReason?: string;
  decisionNote?: string;
  stateTransitions: AIActionStateTransition[];
  createdAt: Date;
  updatedAt: Date;
}

export interface AIActionDocument extends Omit<IAIAction, '_id'>, Document {}

const AIActionSchema = new Schema<AIActionDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: 'AIConversation',
      required: false,
      index: true,
    },
    proposalId: {
      type: Schema.Types.ObjectId,
      ref: 'AIProposal',
      required: false,
    },
    actionType: {
      type: String,
      enum: Object.values(AIActionType),
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(AIActionStatus),
      default: AIActionStatus.AWAITING_APPROVAL,
      required: true,
      index: true,
    },
    riskTier: {
      type: String,
      enum: Object.values(AIActionRiskTier),
      required: true,
    },
    version: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    summary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    beforeSummary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    afterSummary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    riskDescription: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    payload: {
      type: Schema.Types.Mixed,
      required: true,
    },
    payloadHash: {
      type: String,
      required: true,
    },
    evidenceSnapshot: {
      type: Schema.Types.Mixed,
      required: true,
    },
    idempotencyKey: {
      type: String,
      required: false,
      trim: true,
      maxlength: 128,
    },
    approvalIdempotencyKey: {
      type: String,
      required: false,
      trim: true,
      maxlength: 128,
    },
    executionIdempotencyKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    approvedAt: { type: Date, required: false },
    executionStartedAt: { type: Date, required: false },
    executedAt: { type: Date, required: false },
    rejectedAt: { type: Date, required: false },
    cancelledAt: { type: Date, required: false },
    executionResult: { type: Schema.Types.Mixed, required: false },
    affectedResources: { type: Schema.Types.Mixed, default: [] },
    failureReason: { type: String, required: false, maxlength: 1000 },
    reconfirmationReason: { type: String, required: false, maxlength: 500 },
    decisionNote: { type: String, required: false, maxlength: 500 },
    stateTransitions: { type: Schema.Types.Mixed, default: [] },
  },
  {
    timestamps: true,
    collection: 'ai_actions',
  }
);

AIActionSchema.index({ userId: 1, status: 1, createdAt: -1 });
AIActionSchema.index({ userId: 1, conversationId: 1, createdAt: -1 });
AIActionSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);
AIActionSchema.index(
  { userId: 1, executionIdempotencyKey: 1 },
  { unique: true }
);

export const AIAction: Model<AIActionDocument> =
  mongoose.models.AIAction ||
  mongoose.model<AIActionDocument>('AIAction', AIActionSchema);
