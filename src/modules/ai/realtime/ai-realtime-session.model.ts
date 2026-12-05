/**
 * WealthOS - AI Realtime Voice Session Model (Phase 8.9)
 * Persists session lifecycle state, ownership, expiry, and usage counters.
 * Never stores raw audio recordings or permanent provider API keys.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { AIProviderType, RealtimeSessionStatus } from '@/types/enums';

export interface IAIRealtimeSession {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  conversationId: mongoose.Types.ObjectId;
  provider: AIProviderType;
  modelName: string;
  voice: string;
  status: RealtimeSessionStatus;
  providerSessionId: string;
  sessionTokenHash: string;
  expiresAt: Date;
  startedAt?: Date;
  endedAt?: Date;
  lastActivityAt: Date;
  durationSeconds: number;
  interruptionCount: number;
  turnCount: number;
  reconnectCount: number;
  failureReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AIRealtimeSessionDocument extends Omit<IAIRealtimeSession, '_id'>, Document {}

const AIRealtimeSessionSchema = new Schema<AIRealtimeSessionDocument>(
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
    voice: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40,
    },
    status: {
      type: String,
      enum: Object.values(RealtimeSessionStatus),
      default: RealtimeSessionStatus.CREATED,
      required: true,
      index: true,
    },
    providerSessionId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    sessionTokenHash: {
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
    startedAt: {
      type: Date,
      required: false,
    },
    endedAt: {
      type: Date,
      required: false,
    },
    lastActivityAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
    durationSeconds: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    interruptionCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    turnCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    reconnectCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    failureReason: {
      type: String,
      required: false,
      maxlength: 400,
    },
  },
  {
    timestamps: true,
    collection: 'ai_realtime_sessions',
  }
);

AIRealtimeSessionSchema.index({ userId: 1, status: 1, createdAt: -1 });
AIRealtimeSessionSchema.index({ conversationId: 1, status: 1 });

export const AIRealtimeSession: Model<AIRealtimeSessionDocument> =
  mongoose.models.AIRealtimeSession ||
  mongoose.model<AIRealtimeSessionDocument>('AIRealtimeSession', AIRealtimeSessionSchema);
