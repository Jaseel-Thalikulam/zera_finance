/**
 * WealthOS - Transfer Group Model
 * Ensures atomic tracking and reconciliation of double-entry transfers between two accounts.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { Currency, TransferStatus } from '@/types/enums';
import { ITransferGroup } from '@/types/models';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export interface TransferGroupDocument extends Omit<ITransferGroup, '_id'>, Document { }

const TransferGroupSchema = new Schema<TransferGroupDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    sourceAccountId: {
      type: Schema.Types.ObjectId,
      ref: 'Account',
      required: [true, 'Source account is required'],
      index: true,
    },
    destinationAccountId: {
      type: Schema.Types.ObjectId,
      ref: 'Account',
      required: [true, 'Destination account is required'],
      index: true,
    },
    sourceTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'Transaction',
      default: null,
    },
    destinationTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'Transaction',
      default: null,
    },
    amount: {
      type: Schema.Types.Decimal128,
      required: [true, 'Transfer amount is required'],
      validate: {
        validator: (v: mongoose.Types.Decimal128) => {
          if (!v) return false;
          return Number(v.toString()) > 0;
        },
        message: 'Transfer amount must be strictly greater than zero',
      },
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    transactionDate: {
      type: Date,
      required: [true, 'Transaction date is required'],
      index: true,
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters'],
    },
    status: {
      type: String,
      enum: Object.values(TransferStatus),
      default: TransferStatus.COMPLETED,
      required: true,
      index: true,
    },
  },
  {
    timestamps: true,
    collection: 'transfer_groups',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        if (ret.amount) ret.amount = ret.amount.toString();
        return ret;
      },
    },
    toObject: {
      virtuals: true,
    },
  }
);

// Indexes
TransferGroupSchema.index({ userId: 1, transactionDate: -1 });

export const TransferGroup: Model<TransferGroupDocument> =
  mongoose.models.TransferGroup ||
  mongoose.model<TransferGroupDocument>('TransferGroup', TransferGroupSchema);
