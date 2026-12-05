/**
 * WealthOS - Session Model
 * Stores hashed session tokens and manages user session lifecycles with TTL expiration.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { ISession } from '@/types/models';

export interface SessionDocument extends Omit<ISession, '_id'>, Document {}

const SessionSchema = new Schema<SessionDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    tokenHash: {
      type: String,
      required: [true, 'Token hash is required'],
      unique: true,
      index: true,
    },
    expiresAt: {
      type: Date,
      required: [true, 'Expiration date is required'],
    },
    lastUsedAt: {
      type: Date,
      default: Date.now,
    },
    ipAddress: {
      type: String,
      trim: true,
    },
    userAgent: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'sessions',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        delete ret.tokenHash; // Never expose tokenHash in JSON
        return ret;
      },
    },
  }
);

// Indexes
// TTL index: MongoDB automatically purges document when expiresAt passes
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
SessionSchema.index({ userId: 1, createdAt: -1 });

export const Session: Model<SessionDocument> =
  mongoose.models.Session || mongoose.model<SessionDocument>('Session', SessionSchema);
