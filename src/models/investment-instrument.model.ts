/**
 * WealthOS - Investment Instrument Model
 * Reusable metadata for stocks, ETFs, mutual funds, FDs, retirement funds, and provider abstractions.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { Currency, InvestmentAssetClass, InvestmentInstrumentType } from '@/types/enums';
import { IInvestmentInstrument } from '@/types/models';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export interface InvestmentInstrumentDocument extends Omit<IInvestmentInstrument, '_id'>, Document {}

const InvestmentInstrumentSchema = new Schema<InvestmentInstrumentDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Instrument name is required'],
      trim: true,
      maxlength: 160,
    },
    assetClass: {
      type: String,
      enum: Object.values(InvestmentAssetClass),
      required: true,
      index: true,
    },
    instrumentType: {
      type: String,
      enum: Object.values(InvestmentInstrumentType),
      required: true,
    },
    symbol: { type: String, trim: true, uppercase: true, maxlength: 32 },
    exchange: { type: String, trim: true, uppercase: true, maxlength: 24 },
    isin: { type: String, trim: true, uppercase: true, maxlength: 16 },
    schemeCode: { type: String, trim: true, maxlength: 32 },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    externalProvider: { type: String, trim: true, maxlength: 64 },
    externalInstrumentId: { type: String, trim: true, maxlength: 128 },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  {
    timestamps: true,
    collection: 'investment_instruments',
  }
);

InvestmentInstrumentSchema.index({ userId: 1, assetClass: 1, name: 1 });
InvestmentInstrumentSchema.index({ symbol: 1, exchange: 1 });

export const InvestmentInstrument: Model<InvestmentInstrumentDocument> =
  mongoose.models.InvestmentInstrument ||
  mongoose.model<InvestmentInstrumentDocument>('InvestmentInstrument', InvestmentInstrumentSchema);
