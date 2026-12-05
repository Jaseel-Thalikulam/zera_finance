/**
 * WealthOS - Atomic AI File Quota & Concurrency Reservation Model (Phase 8.7.2)
 * Prevents race conditions on file count, total stored bytes, and concurrent extractions per user.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IAIFileQuota {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  activeCount: number;
  activeBytes: number;
  inFlightExtractions: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AIFileQuotaDocument extends Omit<IAIFileQuota, '_id'>, Document {}

const AIFileQuotaSchema = new Schema<AIFileQuotaDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    activeCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    activeBytes: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    inFlightExtractions: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
    collection: 'ai_file_quotas',
  }
);

export const AIFileQuota: Model<AIFileQuotaDocument> =
  mongoose.models.AIFileQuota ||
  mongoose.model<AIFileQuotaDocument>('AIFileQuota', AIFileQuotaSchema);
