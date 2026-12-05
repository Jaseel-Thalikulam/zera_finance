/**
 * WealthOS - Budget Model
 * Monthly spending plans, category-level allocations, rollover configuration, and alert thresholds.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import {
  BudgetPeriodType,
  BudgetRolloverOverspendPolicy,
  BudgetStatus,
  Currency,
} from '@/types/enums';
import { IBudget } from '@/types/models';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export interface BudgetDocument extends Omit<IBudget, '_id'>, Document {}

const BudgetAllocationSchema = new Schema(
  {
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      required: [true, 'Category ID is required for budget allocation'],
    },
    limit: {
      type: Schema.Types.Decimal128,
      required: [true, 'Allocation limit is required'],
      validate: {
        validator: (v: mongoose.Types.Decimal128) => {
          if (!v) return false;
          return Number(v.toString()) >= 0;
        },
        message: 'Allocation limit must be zero or greater',
      },
    },
    rolloverEnabled: {
      type: Boolean,
      default: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [250, 'Allocation notes cannot exceed 250 characters'],
    },
  },
  { _id: false }
);

const BudgetSchema = new Schema<BudgetDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Budget name is required'],
      trim: true,
      maxlength: [120, 'Budget name cannot exceed 120 characters'],
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    periodType: {
      type: String,
      enum: Object.values(BudgetPeriodType),
      default: BudgetPeriodType.MONTHLY,
      required: true,
    },
    year: {
      type: Number,
      required: [true, 'Budget year is required'],
      min: [2000, 'Year must be 2000 or later'],
      max: [2100, 'Year must be 2100 or earlier'],
    },
    month: {
      type: Number,
      required: [true, 'Budget month is required'],
      min: [1, 'Month must be between 1 and 12'],
      max: [12, 'Month must be between 1 and 12'],
    },
    periodStart: {
      type: Date,
      required: [true, 'Period start date is required'],
      index: true,
    },
    periodEnd: {
      type: Date,
      required: [true, 'Period end date is required'],
      index: true,
    },
    overallLimit: {
      type: Schema.Types.Decimal128,
      required: [true, 'Overall spending limit is required'],
      validate: {
        validator: (v: mongoose.Types.Decimal128) => {
          if (!v) return false;
          return Number(v.toString()) >= 0;
        },
        message: 'Overall spending limit must be zero or greater',
      },
    },
    allocations: {
      type: [BudgetAllocationSchema],
      default: [],
    },
    rolloverConfig: {
      enabled: {
        type: Boolean,
        default: false,
      },
      overspendPolicy: {
        type: String,
        enum: Object.values(BudgetRolloverOverspendPolicy),
        default: BudgetRolloverOverspendPolicy.RESET_TO_ZERO,
      },
      maxCarryoverPercent: {
        type: Number,
        default: null,
        min: [0, 'Max carryover percent cannot be negative'],
        max: [200, 'Max carryover percent cannot exceed 200%'],
      },
    },
    alertThresholds: {
      approachingPercent: {
        type: Number,
        default: 85,
        min: [1, 'Approaching threshold must be at least 1%'],
        max: [99, 'Approaching threshold must be under 100%'],
      },
      exhaustedPercent: {
        type: Number,
        default: 100,
        min: [50, 'Exhausted threshold must be at least 50%'],
        max: [100, 'Exhausted threshold cannot exceed 100%'],
      },
    },
    status: {
      type: String,
      enum: Object.values(BudgetStatus),
      default: BudgetStatus.ACTIVE,
      index: true,
    },
    version: {
      type: Number,
      default: 1,
    },
    idempotencyKey: {
      type: String,
      required: false,
      trim: true,
      maxlength: 128,
    },
  },
  {
    timestamps: true,
    collection: 'budgets',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        if (ret.overallLimit) ret.overallLimit = ret.overallLimit.toString();
        if (Array.isArray(ret.allocations)) {
          ret.allocations = ret.allocations.map((a: Record<string, unknown>) => ({
            ...a,
            limit: a.limit ? a.limit.toString() : '0.00',
          }));
        }
        return ret;
      },
    },
    toObject: {
      virtuals: true,
    },
  }
);

// Prevent overlapping active monthly budgets for the same user, currency, and month
BudgetSchema.index(
  { userId: 1, currency: 1, periodType: 1, year: 1, month: 1 },
  {
    unique: true,
    partialFilterExpression: { status: BudgetStatus.ACTIVE },
    name: 'unique_active_monthly_budget',
  }
);

// Fast lookup for user's historical & active budgets ordered chronologically
BudgetSchema.index({ userId: 1, status: 1, year: -1, month: -1 });
BudgetSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

export const Budget: Model<BudgetDocument> =
  mongoose.models.Budget || mongoose.model<BudgetDocument>('Budget', BudgetSchema);
