/**
 * WealthOS - Goal Contribution Ledger Model
 * Auditable, idempotent contribution and withdrawal history for Financial Goals.
 * Supports non-destructive reversals without inventing synthetic bank transactions.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import {
  Currency,
  GoalContributionStatus,
  GoalContributionType,
} from '@/types/enums';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export type GoalContributionSourceType =
  | 'ACCOUNT'
  | 'INVESTMENT_HOLDING'
  | 'ASSET'
  | 'MANUAL';

export interface IGoalContribution {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  goalId: mongoose.Types.ObjectId;
  amount: mongoose.Types.Decimal128;
  currency: Currency;
  contributionDate: Date;
  contributionType: GoalContributionType;
  sourceType: GoalContributionSourceType;
  sourceId?: mongoose.Types.ObjectId | null;
  sourceLabel?: string;
  notes?: string;
  idempotencyKey?: string;
  status: GoalContributionStatus;
  isReversal: boolean;
  reversalReferenceId?: mongoose.Types.ObjectId | null;
  reversedByContributionId?: mongoose.Types.ObjectId | null;
  reversedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface GoalContributionDocument extends Omit<IGoalContribution, '_id'>, Document {}

const GoalContributionSchema = new Schema<GoalContributionDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    goalId: {
      type: Schema.Types.ObjectId,
      ref: 'FinancialGoal',
      required: true,
      index: true,
    },
    amount: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    contributionDate: {
      type: Date,
      required: true,
      default: () => new Date(),
      index: true,
    },
    contributionType: {
      type: String,
      enum: Object.values(GoalContributionType),
      required: true,
      default: GoalContributionType.MANUAL_ADJUSTMENT,
    },
    sourceType: {
      type: String,
      enum: ['ACCOUNT', 'INVESTMENT_HOLDING', 'ASSET', 'MANUAL'],
      required: true,
      default: 'MANUAL',
    },
    sourceId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    sourceLabel: {
      type: String,
      trim: true,
      maxlength: 140,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 400,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    status: {
      type: String,
      enum: Object.values(GoalContributionStatus),
      default: GoalContributionStatus.POSTED,
      required: true,
      index: true,
    },
    isReversal: {
      type: Boolean,
      default: false,
      required: true,
    },
    reversalReferenceId: {
      type: Schema.Types.ObjectId,
      ref: 'GoalContribution',
      default: null,
    },
    reversedByContributionId: {
      type: Schema.Types.ObjectId,
      ref: 'GoalContribution',
      default: null,
    },
    reversedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'goal_contributions',
  }
);

GoalContributionSchema.index({ userId: 1, goalId: 1, contributionDate: -1, createdAt: -1 });
GoalContributionSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

export const GoalContribution: Model<GoalContributionDocument> =
  mongoose.models.GoalContribution ||
  mongoose.model<GoalContributionDocument>('GoalContribution', GoalContributionSchema);
