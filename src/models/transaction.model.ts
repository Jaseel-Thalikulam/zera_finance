/**
 * WealthOS - Transaction Model
 * Core financial ledger record for income, expenses, transfers, refunds, and adjustments.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { Currency, TransactionSource, TransactionStatus, TransactionType } from '@/types/enums';
import { ITransaction } from '@/types/models';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export interface TransactionDocument extends Omit<ITransaction, '_id'>, Document { }

const TransactionSchema = new Schema<TransactionDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    accountId: {
      type: Schema.Types.ObjectId,
      ref: 'Account',
      required: [true, 'Account ID is required'],
      index: true,
    },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
      index: true,
    },
    type: {
      type: String,
      enum: Object.values(TransactionType),
      required: [true, 'Transaction type is required'],
      index: true,
    },
    amount: {
      type: Schema.Types.Decimal128,
      required: [true, 'Transaction amount is required'],
      validate: {
        validator: (v: mongoose.Types.Decimal128) => {
          if (!v) return false;
          return Number(v.toString()) > 0;
        },
        message: 'Transaction amount must be strictly greater than zero',
      },
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    description: {
      type: String,
      required: [true, 'Transaction description is required'],
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters'],
    },
    transactionDate: {
      type: Date,
      required: [true, 'Transaction date is required'],
      index: true,
    },
    source: {
      type: String,
      enum: Object.values(TransactionSource),
      default: TransactionSource.MANUAL,
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(TransactionStatus),
      default: TransactionStatus.POSTED,
      required: true,
      index: true,
    },
    transferGroupId: {
      type: Schema.Types.ObjectId,
      ref: 'TransferGroup',
      default: null,
    },
    originalTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'Transaction',
      default: null,
      index: true,
    },
    importBatchId: {
      type: Schema.Types.ObjectId,
      ref: 'ImportBatch',
      default: null,
    },
    payee: {
      type: String,
      trim: true,
      maxlength: [150, 'Payee cannot exceed 150 characters'],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [1000, 'Notes cannot exceed 1000 characters'],
    },
    tags: {
      type: [String],
      default: [],
      index: true,
    },
    splits: [
      {
        categoryId: {
          type: Schema.Types.ObjectId,
          ref: 'Category',
          required: true,
        },
        amount: {
          type: Schema.Types.Decimal128,
          required: true,
        },
        description: {
          type: String,
          trim: true,
          maxlength: [250, 'Split description cannot exceed 250 characters'],
        },
      },
    ],
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    collection: 'transactions',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        if (ret.amount) ret.amount = ret.amount.toString();
        if (ret.splits && Array.isArray(ret.splits)) {
          ret.splits = ret.splits.map((s: Record<string, unknown>) => {
            if (s.amount) s.amount = s.amount.toString();
            return s;
          });
        }
        return ret;
      },
    },
    toObject: {
      virtuals: true,
    },
  }
);

// High-Traffic Compound Indexes
TransactionSchema.index({ userId: 1, transactionDate: -1 });
TransactionSchema.index({ userId: 1, accountId: 1, transactionDate: -1 });
TransactionSchema.index({ userId: 1, categoryId: 1, transactionDate: -1 });
TransactionSchema.index({ userId: 1, type: 1, transactionDate: -1 });
TransactionSchema.index({ 'splits.categoryId': 1 }, { sparse: true });
TransactionSchema.index({ transferGroupId: 1 }, { sparse: true });
TransactionSchema.index({ importBatchId: 1 }, { sparse: true });

export const Transaction: Model<TransactionDocument> =
  mongoose.models.Transaction || mongoose.model<TransactionDocument>('Transaction', TransactionSchema);
