/**
 * WealthOS - Recurring Occurrence Tracking Model
 * Independent occurrence ledger with unique index on (recurringTransactionId, scheduledDate)
 * to guarantee idempotency and prevent duplicate transaction generation under concurrency.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { OccurrenceStatus } from '@/types/enums';
import { IRecurringOccurrence } from '@/types/models';

export interface RecurringOccurrenceDocument extends Omit<IRecurringOccurrence, '_id'>, Document {}

const RecurringOccurrenceSchema = new Schema<RecurringOccurrenceDocument>(
  {
    recurringTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'RecurringTransaction',
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    scheduledDate: {
      type: Date,
      required: true,
      index: true,
    },
    amount: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(OccurrenceStatus),
      default: OccurrenceStatus.UPCOMING,
      required: true,
      index: true,
    },
    generatedTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'Transaction',
      default: null,
    },
    generatedTransferGroupId: {
      type: Schema.Types.ObjectId,
      ref: 'TransferGroup',
      default: null,
    },
    executedAt: {
      type: Date,
      default: null,
    },
    errorMessage: {
      type: String,
      default: null,
      maxlength: 1000,
    },
    retryCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
    collection: 'recurring_occurrences',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        if (ret.amount) ret.amount = ret.amount.toString();
        return ret;
      },
    },
    toObject: { virtuals: true },
  }
);

// Hard database-level uniqueness preventing duplicate occurrences for the same schedule & date
RecurringOccurrenceSchema.index(
  { recurringTransactionId: 1, scheduledDate: 1 },
  { unique: true, name: 'unique_recurring_scheduled_date' }
);
RecurringOccurrenceSchema.index({ userId: 1, status: 1, scheduledDate: 1 });

export const RecurringOccurrence: Model<RecurringOccurrenceDocument> =
  mongoose.models.RecurringOccurrence ||
  mongoose.model<RecurringOccurrenceDocument>('RecurringOccurrence', RecurringOccurrenceSchema);
