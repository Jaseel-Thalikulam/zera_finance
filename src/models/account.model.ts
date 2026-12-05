/**
 * WealthOS - Account Model
 * Manages bank accounts, cash wallets, digital wallets, and credit cards.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { AccountType, Currency } from '@/types/enums';
import { IAccount } from '@/types/models';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export interface AccountDocument extends Omit<IAccount, '_id'>, Document { }

const AccountSchema = new Schema<AccountDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Account name is required'],
      trim: true,
      maxlength: [100, 'Account name cannot exceed 100 characters'],
    },
    accountType: {
      type: String,
      enum: Object.values(AccountType),
      required: [true, 'Account type is required'],
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    openingBalance: {
      type: Schema.Types.Decimal128,
      required: [true, 'Opening balance is required'],
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    currentBalance: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    institutionName: {
      type: String,
      trim: true,
      maxlength: [100, 'Institution name cannot exceed 100 characters'],
    },
    accountNumberLast4: {
      type: String,
      trim: true,
      maxlength: [4, 'Only last 4 digits are permitted'],
      match: [/^\d{4}$/, 'Account number last 4 must be exactly 4 digits'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters'],
    },
    color: {
      type: String,
      default: '#10B981',
      trim: true,
      match: [/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Color must be a valid hex code'],
    },
    icon: {
      type: String,
      default: 'landmark',
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    isArchived: {
      type: Boolean,
      default: false,
      index: true,
    },
    creditCardDetails: {
      creditLimit: {
        type: Schema.Types.Decimal128,
        default: null,
      },
      statementDayOfMonth: {
        type: Number,
        min: 1,
        max: 31,
        default: null,
      },
      paymentDueDayOfMonth: {
        type: Number,
        min: 1,
        max: 31,
        default: null,
      },
      latestStatementBalance: {
        type: Schema.Types.Decimal128,
        default: null,
      },
      minimumAmountDue: {
        type: Schema.Types.Decimal128,
        default: null,
      },
      statementGeneratedAt: {
        type: Date,
        default: null,
      },
    },
  },
  {
    timestamps: true,
    collection: 'accounts',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        if (ret.openingBalance) ret.openingBalance = ret.openingBalance.toString();
        if (ret.currentBalance) ret.currentBalance = ret.currentBalance.toString();
        if (ret.creditCardDetails && typeof ret.creditCardDetails === 'object') {
          const cc = ret.creditCardDetails as Record<string, unknown>;
          if (cc.creditLimit) cc.creditLimit = cc.creditLimit.toString();
          if (cc.latestStatementBalance) {
            cc.latestStatementBalance = cc.latestStatementBalance.toString();
          }
          if (cc.minimumAmountDue) cc.minimumAmountDue = cc.minimumAmountDue.toString();
        }
        return ret;
      },
    },
    toObject: {
      virtuals: true,
    },
  }
);

// Indexes
AccountSchema.index({ userId: 1, name: 1 });
AccountSchema.index({ userId: 1, isActive: 1 });
AccountSchema.index({ userId: 1, accountType: 1 });
AccountSchema.index({ userId: 1, isArchived: 1 });

export const Account: Model<AccountDocument> =
  mongoose.models.Account || mongoose.model<AccountDocument>('Account', AccountSchema);
