/**
 * WealthOS - Audit Log Model
 * Immutable audit trail capturing state transitions, adjustments, reversals, and financial operations.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { AuditAction, AuditEntityType } from '@/types/enums';
import { IAuditLog } from '@/types/models';

export interface AuditLogDocument extends Omit<IAuditLog, '_id'>, Document {}

const AuditLogSchema = new Schema<AuditLogDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    entityType: {
      type: String,
      enum: Object.values(AuditEntityType),
      required: [true, 'Entity type is required'],
      index: true,
    },
    entityId: {
      type: Schema.Types.ObjectId,
      required: [true, 'Entity ID is required'],
      index: true,
    },
    action: {
      type: String,
      enum: Object.values(AuditAction),
      required: [true, 'Audit action is required'],
      index: true,
    },
    previousValues: {
      type: Schema.Types.Mixed,
      default: null,
    },
    newValues: {
      type: Schema.Types.Mixed,
      default: null,
    },
    ipAddress: {
      type: String,
      trim: true,
    },
    userAgent: {
      type: String,
      trim: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true, // Audit records can never be updated once written
      index: true,
    },
  },
  {
    timestamps: false,
    collection: 'audit_logs',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      virtuals: true,
    },
  }
);

// High-Performance Query Indexes
AuditLogSchema.index({ userId: 1, entityType: 1, entityId: 1 });
AuditLogSchema.index({ userId: 1, createdAt: -1 });

export const AuditLog: Model<AuditLogDocument> =
  mongoose.models.AuditLog ||
  mongoose.model<AuditLogDocument>('AuditLog', AuditLogSchema);
