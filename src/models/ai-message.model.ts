/**
 * WealthOS - AI Message Model
 * Stores user-visible conversation messages and concise tool summaries.
 * Never stores hidden reasoning, chain-of-thought, or raw bank statements.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { AIMessageRole, AIMessageStatus } from '@/types/enums';
import type { AIToolCallSummary, AIToolExecutionRecord } from '@/types/ai';

export interface IAIMessage {
  _id: mongoose.Types.ObjectId;
  conversationId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  role: AIMessageRole;
  content: string;
  toolCalls?: AIToolCallSummary[];
  toolResults?: AIToolExecutionRecord[];
  status: AIMessageStatus;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface AIMessageDocument extends Omit<IAIMessage, '_id'>, Document {}

const AIMessageSchema = new Schema<AIMessageDocument>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: 'AIConversation',
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: Object.values(AIMessageRole),
      required: true,
    },
    content: {
      type: String,
      required: true,
      maxlength: 12000,
    },
    toolCalls: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
    toolResults: {
      type: Schema.Types.Mixed,
      default: undefined,
    },
    status: {
      type: String,
      enum: Object.values(AIMessageStatus),
      default: AIMessageStatus.COMPLETED,
      required: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    collection: 'ai_messages',
  }
);

AIMessageSchema.index({ conversationId: 1, createdAt: 1 });
AIMessageSchema.index({ userId: 1, createdAt: -1 });

export const AIMessage: Model<AIMessageDocument> =
  mongoose.models.AIMessage ||
  mongoose.model<AIMessageDocument>('AIMessage', AIMessageSchema);
