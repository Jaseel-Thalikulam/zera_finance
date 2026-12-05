/**
 * WealthOS - Investment Valuation Snapshot Model
 * Preserves historical market/manual valuations without overwriting prior snapshots.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { Currency } from '@/types/enums';
import { IInvestmentValuation } from '@/types/models';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export interface InvestmentValuationDocument extends Omit<IInvestmentValuation, '_id'>, Document {}

const InvestmentValuationSchema = new Schema<InvestmentValuationDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    holdingId: {
      type: Schema.Types.ObjectId,
      ref: 'InvestmentHolding',
      required: true,
      index: true,
    },
    valuationDate: {
      type: Date,
      required: true,
      index: true,
    },
    quantity: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    unitPrice: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    marketValue: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    costBasis: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    unrealizedGainLoss: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    valuationSource: {
      type: String,
      default: 'MANUAL',
      trim: true,
    },
    isManual: {
      type: Boolean,
      default: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'investment_valuations',
  }
);

InvestmentValuationSchema.index({ holdingId: 1, valuationDate: -1 });
InvestmentValuationSchema.index({ userId: 1, valuationDate: -1 });

export const InvestmentValuation: Model<InvestmentValuationDocument> =
  mongoose.models.InvestmentValuation ||
  mongoose.model<InvestmentValuationDocument>('InvestmentValuation', InvestmentValuationSchema);
