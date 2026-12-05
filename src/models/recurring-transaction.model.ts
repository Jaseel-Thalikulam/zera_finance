/**
 * WealthOS - Recurring Transaction Configuration Model
 * Stores schedule rules, execution modes, missed-occurrence policies, and linked subscriptions.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import {
  Currency,
  RecurrenceExecutionMode,
  RecurrenceFrequency,
  RecurrenceMissedPolicy,
  RecurringStatus,
  TransactionType,
} from '@/types/enums';
import { IRecurringTransaction } from '@/types/models';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export interface RecurringTransactionDocument extends Omit<IRecurringTransaction, '_id'>, Document {}

const RecurringTransactionSchema = new Schema<RecurringTransactionDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Recurring rule name is required'],
      trim: true,
      maxlength: [120, 'Name cannot exceed 120 characters'],
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters'],
    },
    type: {
      type: String,
      enum: [TransactionType.INCOME, TransactionType.EXPENSE, TransactionType.TRANSFER],
      required: [true, 'Transaction type is required'],
    },
    amount: {
      type: Schema.Types.Decimal128,
      required: [true, 'Amount is required'],
      validate: {
        validator: (v: mongoose.Types.Decimal128) => Boolean(v) && Number(v.toString()) > 0,
        message: 'Amount must be strictly greater than zero',
      },
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    accountId: {
      type: Schema.Types.ObjectId,
      ref: 'Account',
      required: [true, 'Account ID is required'],
      index: true,
    },
    destinationAccountId: {
      type: Schema.Types.ObjectId,
      ref: 'Account',
      default: null,
    },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
    },
    frequency: {
      type: String,
      enum: Object.values(RecurrenceFrequency),
      required: [true, 'Recurrence frequency is required'],
    },
    interval: {
      type: Number,
      default: 1,
      min: [1, 'Interval must be at least 1'],
      max: [365, 'Interval cannot exceed 365'],
    },
    anchorDayOfMonth: {
      type: Number,
      required: true,
      min: 1,
      max: 31,
    },
    startDate: {
      type: Date,
      required: [true, 'Start date is required'],
    },
    endDate: {
      type: Date,
      default: null,
    },
    nextOccurrenceDate: {
      type: Date,
      default: null,
      index: true,
    },
    lastExecutedDate: {
      type: Date,
      default: null,
    },
    executionMode: {
      type: String,
      enum: Object.values(RecurrenceExecutionMode),
      default: RecurrenceExecutionMode.MANUAL,
      required: true,
    },
    missedPolicy: {
      type: String,
      enum: Object.values(RecurrenceMissedPolicy),
      default: RecurrenceMissedPolicy.REQUIRE_MANUAL_CONFIRMATION,
      required: true,
    },
    reminderConfig: {
      enabled: { type: Boolean, default: true },
      daysBefore: { type: Number, default: 3, min: 0, max: 30 },
    },
    status: {
      type: String,
      enum: Object.values(RecurringStatus),
      default: RecurringStatus.ACTIVE,
      index: true,
    },
    subscriptionId: {
      type: Schema.Types.ObjectId,
      ref: 'Subscription',
      default: null,
      index: true,
    },
    loanId: {
      type: Schema.Types.ObjectId,
      ref: 'Loan',
      default: null,
      index: true,
    },
    holdingId: {
      type: Schema.Types.ObjectId,
      ref: 'InvestmentHolding',
      default: null,
      index: true,
    },
    idempotencyKey: {
      type: String,
      required: false,
      trim: true,
      maxlength: 128,
    },
    version: {
      type: Number,
      default: 1,
    },
  },
  {
    timestamps: true,
    collection: 'recurring_transactions',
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

RecurringTransactionSchema.index({ userId: 1, status: 1, nextOccurrenceDate: 1 });
RecurringTransactionSchema.index({ status: 1, executionMode: 1, nextOccurrenceDate: 1 });
RecurringTransactionSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

export const RecurringTransaction: Model<RecurringTransactionDocument> =
  mongoose.models.RecurringTransaction ||
  mongoose.model<RecurringTransactionDocument>('RecurringTransaction', RecurringTransactionSchema);
