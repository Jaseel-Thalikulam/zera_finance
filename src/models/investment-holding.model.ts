/**
 * WealthOS - Investment Holding Model
 * Tracks user positions, cost basis method, unit quantities, cost basis, and current market valuation.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import {
  CompoundingFrequency,
  CostBasisMethod,
  Currency,
  InvestmentAssetClass,
  InvestmentHoldingStatus,
} from '@/types/enums';
import { IInvestmentHolding } from '@/types/models';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export interface InvestmentHoldingDocument extends Omit<IInvestmentHolding, '_id'>, Document {}

const InvestmentHoldingSchema = new Schema<InvestmentHoldingDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    instrumentId: {
      type: Schema.Types.ObjectId,
      ref: 'InvestmentInstrument',
      required: true,
      index: true,
    },
    accountId: {
      type: Schema.Types.ObjectId,
      ref: 'Account',
      default: null,
    },
    assetClass: {
      type: String,
      enum: Object.values(InvestmentAssetClass),
      required: true,
      index: true,
    },
    investmentName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    folioNumberMasked: {
      type: String,
      trim: true,
      maxlength: 20,
    },
    costBasisMethod: {
      type: String,
      enum: Object.values(CostBasisMethod),
      default: CostBasisMethod.WEIGHTED_AVERAGE,
      required: true,
    },
    quantity: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    averageCost: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    totalCostBasis: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    realizedGainLoss: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    currentPrice: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    currentValue: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    acquisitionDate: {
      type: Date,
      required: true,
    },
    lastValuationDate: {
      type: Date,
      default: null,
    },
    fixedDepositDetails: {
      institutionName: { type: String, trim: true, maxlength: 120 },
      principal: { type: Schema.Types.Decimal128 },
      interestRate: { type: Schema.Types.Decimal128 },
      compoundingFrequency: { type: String, enum: Object.values(CompoundingFrequency) },
      startDate: { type: Date },
      maturityDate: { type: Date },
      expectedMaturityValue: { type: Schema.Types.Decimal128 },
      prematurePenaltyRate: { type: Schema.Types.Decimal128 },
    },
    status: {
      type: String,
      enum: Object.values(InvestmentHoldingStatus),
      default: InvestmentHoldingStatus.ACTIVE,
      index: true,
    },
    version: {
      type: Number,
      default: 1,
    },
  },
  {
    timestamps: true,
    collection: 'investment_holdings',
  }
);

InvestmentHoldingSchema.index({ userId: 1, status: 1, assetClass: 1 });

export const InvestmentHolding: Model<InvestmentHoldingDocument> =
  mongoose.models.InvestmentHolding ||
  mongoose.model<InvestmentHoldingDocument>('InvestmentHolding', InvestmentHoldingSchema);
