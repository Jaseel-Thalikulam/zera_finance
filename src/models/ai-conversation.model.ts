/**
 * WealthOS - AI Conversation Model
 * User-scoped conversation metadata without provider secrets.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { AIConversationStatus } from '@/types/enums';

export interface IAIConversation {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  title: string;
  status: AIConversationStatus;
  lastMessageAt: Date;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface AIConversationDocument extends Omit<IAIConversation, '_id'>, Document {}

const AIConversationSchema = new Schema<AIConversationDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
      default: 'New Financial Conversation',
    },
    status: {
      type: String,
      enum: Object.values(AIConversationStatus),
      default: AIConversationStatus.ACTIVE,
      required: true,
      index: true,
    },
    lastMessageAt: {
      type: Date,
      default: () => new Date(),
      index: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    collection: 'ai_conversations',
  }
);

AIConversationSchema.index({ userId: 1, status: 1, lastMessageAt: -1 });

export const AIConversation: Model<AIConversationDocument> =
  mongoose.models.AIConversation ||
  mongoose.model<AIConversationDocument>('AIConversation', AIConversationSchema);
