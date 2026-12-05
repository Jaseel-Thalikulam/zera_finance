/**
 * WealthOS - Subscription Model
 * Tracks recurring subscriptions linked 1-to-1 with a RecurringTransaction schedule.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { Currency, RecurrenceFrequency, SubscriptionStatus } from '@/types/enums';
import { ISubscription } from '@/types/models';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export interface SubscriptionDocument extends Omit<ISubscription, '_id'>, Document {}

const SubscriptionSchema = new Schema<SubscriptionDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Subscription name is required'],
      trim: true,
      maxlength: [120, 'Name cannot exceed 120 characters'],
    },
    merchantName: {
      type: String,
      required: [true, 'Merchant or service name is required'],
      trim: true,
      maxlength: [120, 'Merchant name cannot exceed 120 characters'],
    },
    amount: {
      type: Schema.Types.Decimal128,
      required: [true, 'Subscription amount is required'],
      validate: {
        validator: (v: mongoose.Types.Decimal128) => Boolean(v) && Number(v.toString()) > 0,
        message: 'Subscription amount must be strictly greater than zero',
      },
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    billingFrequency: {
      type: String,
      enum: Object.values(RecurrenceFrequency),
      required: true,
    },
    interval: {
      type: Number,
      default: 1,
      min: 1,
      max: 365,
    },
    nextBillingDate: {
      type: Date,
      default: null,
      index: true,
    },
    accountId: {
      type: Schema.Types.ObjectId,
      ref: 'Account',
      required: true,
    },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      default: null,
    },
    cancellationDate: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: Object.values(SubscriptionStatus),
      default: SubscriptionStatus.ACTIVE,
      index: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [500, 'Notes cannot exceed 500 characters'],
    },
    recurringTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'RecurringTransaction',
      required: true,
      unique: true,
    },
  },
  {
    timestamps: true,
    collection: 'subscriptions',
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

SubscriptionSchema.index({ userId: 1, status: 1, nextBillingDate: 1 });

export const Subscription: Model<SubscriptionDocument> =
  mongoose.models.Subscription ||
  mongoose.model<SubscriptionDocument>('Subscription', SubscriptionSchema);
