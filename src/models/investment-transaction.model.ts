/**
 * WealthOS - Investment Transaction Model
 * Tracks buys, sells, SIP contributions, withdrawals, dividends, interest, splits, and bonus issues.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import {
  Currency,
  InvestmentTransactionStatus,
  InvestmentTransactionType,
} from '@/types/enums';
import { IInvestmentTransaction } from '@/types/models';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export interface InvestmentTransactionDocument extends Omit<IInvestmentTransaction, '_id'>, Document {}

const InvestmentTransactionSchema = new Schema<InvestmentTransactionDocument>(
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
    instrumentId: {
      type: Schema.Types.ObjectId,
      ref: 'InvestmentInstrument',
      required: true,
    },
    accountId: {
      type: Schema.Types.ObjectId,
      ref: 'Account',
      default: null,
    },
    transactionType: {
      type: String,
      enum: Object.values(InvestmentTransactionType),
      required: true,
      index: true,
    },
    transactionDate: {
      type: Date,
      required: true,
      index: true,
    },
    quantity: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    unitPrice: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    grossAmount: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    fees: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    taxes: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    netAmount: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    realizedGainLoss: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    splitRatio: {
      type: Schema.Types.Decimal128,
      default: null,
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    linkedLedgerTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'Transaction',
      default: null,
    },
    status: {
      type: String,
      enum: Object.values(InvestmentTransactionStatus),
      default: InvestmentTransactionStatus.COMPLETED,
      index: true,
    },
    idempotencyKey: {
      type: String,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
    collection: 'investment_transactions',
  }
);

InvestmentTransactionSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
    name: 'unique_investment_tx_idempotency',
  }
);
InvestmentTransactionSchema.index({ holdingId: 1, transactionDate: 1, createdAt: 1 });

export const InvestmentTransaction: Model<InvestmentTransactionDocument> =
  mongoose.models.InvestmentTransaction ||
  mongoose.model<InvestmentTransactionDocument>(
    'InvestmentTransaction',
    InvestmentTransactionSchema
  );
