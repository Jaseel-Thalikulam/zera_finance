/**
 * WealthOS - AI Decision Proposal Model (Phase 8.3)
 * Persisted read-only decision proposals awaiting explicit user confirmation.
 * Confirming a proposal records user intent only and never mutates financial ledgers.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { AIProposalStatus, AIProposalType } from '@/types/enums';
import type {
  AIProposalEvidenceSnapshot,
  AIProposalImpactEstimate,
} from '@/types/ai-proposal';

export interface IAIProposal {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  conversationId: mongoose.Types.ObjectId;
  messageId?: mongoose.Types.ObjectId;
  type: AIProposalType;
  status: AIProposalStatus;
  title: string;
  summary: string;
  rationale: string;
  proposedParameters: Record<string, unknown>;
  impactEstimates: AIProposalImpactEstimate[];
  evidenceSnapshot: AIProposalEvidenceSnapshot;
  nonMutationNotice: string;
  idempotencyKey?: string;
  expiresAt: Date;
  confirmedAt?: Date;
  rejectedAt?: Date;
  cancelledAt?: Date;
  decisionNote?: string;
  staleWarning?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AIProposalDocument extends Omit<IAIProposal, '_id'>, Document {}

const AIProposalSchema = new Schema<AIProposalDocument>(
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
      required: true,
      index: true,
    },
    messageId: {
      type: Schema.Types.ObjectId,
      ref: 'AIMessage',
      required: false,
    },
    type: {
      type: String,
      enum: Object.values(AIProposalType),
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(AIProposalStatus),
      default: AIProposalStatus.AWAITING_CONFIRMATION,
      required: true,
      index: true,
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
    rationale: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    proposedParameters: {
      type: Schema.Types.Mixed,
      default: {},
    },
    impactEstimates: {
      type: Schema.Types.Mixed,
      default: [],
    },
    evidenceSnapshot: {
      type: Schema.Types.Mixed,
      required: true,
    },
    nonMutationNotice: {
      type: String,
      required: true,
      default:
        'Confirming this proposal records your decision only. No transactions, accounts, budgets, loans, investments, or goals are automatically modified.',
    },
    idempotencyKey: {
      type: String,
      required: false,
      trim: true,
      maxlength: 128,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    confirmedAt: {
      type: Date,
      required: false,
    },
    rejectedAt: {
      type: Date,
      required: false,
    },
    cancelledAt: {
      type: Date,
      required: false,
    },
    decisionNote: {
      type: String,
      required: false,
      trim: true,
      maxlength: 500,
    },
    staleWarning: {
      type: String,
      required: false,
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
    collection: 'ai_proposals',
  }
);

AIProposalSchema.index({ userId: 1, conversationId: 1, createdAt: -1 });
AIProposalSchema.index({ userId: 1, status: 1, createdAt: -1 });
AIProposalSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

export const AIProposal: Model<AIProposalDocument> =
  mongoose.models.AIProposal ||
  mongoose.model<AIProposalDocument>('AIProposal', AIProposalSchema);
