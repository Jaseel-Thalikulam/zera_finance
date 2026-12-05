/**
 * WealthOS - AI Usage & Rate-Limit Telemetry Model
 * Tracks token counts, tool execution counts, latency, and status per user.
 * Never stores prompt contents or sensitive financial records.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { AIProviderType, AIRequestStatus } from '@/types/enums';

export type AIUsageRequestType =
  | 'CHAT'
  | 'STREAM'
  | 'TOOL_CALL'
  | 'EMBEDDING'
  | 'STT'
  | 'TTS'
  | 'REALTIME';

export interface IAIUsageLog {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  conversationId?: mongoose.Types.ObjectId;
  requestId?: string;
  requestType?: AIUsageRequestType;
  provider: AIProviderType;
  modelName: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
  toolExecutions: number;
  durationMs: number;
  status: AIRequestStatus;
  errorClassification?: string | null;
  estimatedCostUsd?: string | null;
  isCostEstimated?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AIUsageLogDocument extends Omit<IAIUsageLog, '_id'>, Document {}

const AIUsageLogSchema = new Schema<AIUsageLogDocument>(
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
    },
    requestId: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    requestType: {
      type: String,
      enum: ['CHAT', 'STREAM', 'TOOL_CALL', 'EMBEDDING', 'STT', 'TTS', 'REALTIME'],
      default: 'CHAT',
    },
    provider: {
      type: String,
      enum: Object.values(AIProviderType),
      required: true,
    },
    modelName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    inputTokens: {
      type: Number,
      default: 0,
      min: 0,
    },
    outputTokens: {
      type: Number,
      default: 0,
      min: 0,
    },
    cachedTokens: {
      type: Number,
      default: 0,
      min: 0,
    },
    toolExecutions: {
      type: Number,
      default: 0,
      min: 0,
    },
    durationMs: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: Object.values(AIRequestStatus),
      required: true,
      index: true,
    },
    errorClassification: {
      type: String,
      default: null,
      maxlength: 120,
    },
    estimatedCostUsd: {
      type: String,
      default: null,
    },
    isCostEstimated: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    collection: 'ai_usage_logs',
  }
);

AIUsageLogSchema.index({ userId: 1, createdAt: -1 });

export const AIUsageLog: Model<AIUsageLogDocument> =
  mongoose.models.AIUsageLog ||
  mongoose.model<AIUsageLogDocument>('AIUsageLog', AIUsageLogSchema);
