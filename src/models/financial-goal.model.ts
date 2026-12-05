/**
 * WealthOS - Financial Goal Model
 * Tracks savings targets, deadlines, linked accounts/investments/assets, and return assumptions.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { Currency, GoalPriority, GoalStatus, GoalType } from '@/types/enums';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export interface IFinancialGoal {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  name: string;
  description?: string;
  goalType: GoalType;
  targetAmount: mongoose.Types.Decimal128;
  currency: Currency;
  currentAmount: mongoose.Types.Decimal128;
  startDate: Date;
  targetDate: Date;
  priority: GoalPriority;
  expectedAnnualReturnRate: mongoose.Types.Decimal128;
  inflationRate: mongoose.Types.Decimal128;
  monthlyContributionTarget: mongoose.Types.Decimal128;
  linkedAccountIds: mongoose.Types.ObjectId[];
  linkedHoldingIds: mongoose.Types.ObjectId[];
  linkedAssetIds: mongoose.Types.ObjectId[];
  status: GoalStatus;
  idempotencyKey?: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface FinancialGoalDocument extends Omit<IFinancialGoal, '_id'>, Document {}

const FinancialGoalSchema = new Schema<FinancialGoalDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Goal name is required'],
      trim: true,
      maxlength: 140,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    goalType: {
      type: String,
      enum: Object.values(GoalType),
      required: true,
    },
    targetAmount: {
      type: Schema.Types.Decimal128,
      required: true,
      validate: {
        validator: (v: mongoose.Types.Decimal128) => Boolean(v) && Number(v.toString()) > 0,
        message: 'Target amount must be greater than zero',
      },
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    currentAmount: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    startDate: {
      type: Date,
      required: true,
    },
    targetDate: {
      type: Date,
      required: true,
      index: true,
    },
    priority: {
      type: String,
      enum: Object.values(GoalPriority),
      default: GoalPriority.MEDIUM,
    },
    expectedAnnualReturnRate: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    inflationRate: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    monthlyContributionTarget: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    linkedAccountIds: [{ type: Schema.Types.ObjectId, ref: 'Account' }],
    linkedHoldingIds: [{ type: Schema.Types.ObjectId, ref: 'InvestmentHolding' }],
    linkedAssetIds: [{ type: Schema.Types.ObjectId, ref: 'Asset' }],
    status: {
      type: String,
      enum: Object.values(GoalStatus),
      default: GoalStatus.ACTIVE,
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
    collection: 'financial_goals',
  }
);

FinancialGoalSchema.index({ userId: 1, status: 1, targetDate: 1 });
FinancialGoalSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

export const FinancialGoal: Model<FinancialGoalDocument> =
  mongoose.models.FinancialGoal ||
  mongoose.model<FinancialGoalDocument>('FinancialGoal', FinancialGoalSchema);
