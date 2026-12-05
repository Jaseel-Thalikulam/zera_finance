/**
 * WealthOS - Loan Model
 * Tracks personal, home, vehicle, education, gold, business, and other loans.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import {
  Currency,
  InterestCalculationMethod,
  LoanStatus,
  LoanType,
  RecurrenceFrequency,
} from '@/types/enums';
import { ILoan } from '@/types/models';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export interface LoanDocument extends Omit<ILoan, '_id'>, Document {}

const LoanSchema = new Schema<LoanDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User ID is required'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Loan name is required'],
      trim: true,
      maxlength: [120, 'Loan name cannot exceed 120 characters'],
    },
    lenderName: {
      type: String,
      required: [true, 'Lender name is required'],
      trim: true,
      maxlength: [120, 'Lender name cannot exceed 120 characters'],
    },
    loanType: {
      type: String,
      enum: Object.values(LoanType),
      required: [true, 'Loan type is required'],
    },
    originalPrincipal: {
      type: Schema.Types.Decimal128,
      required: [true, 'Original principal is required'],
      validate: {
        validator: (v: mongoose.Types.Decimal128) => Boolean(v) && Number(v.toString()) > 0,
        message: 'Original principal must be greater than zero',
      },
    },
    outstandingPrincipal: {
      type: Schema.Types.Decimal128,
      required: [true, 'Outstanding principal is required'],
      validate: {
        validator: (v: mongoose.Types.Decimal128) => Boolean(v) && Number(v.toString()) >= 0,
        message: 'Outstanding principal cannot be negative',
      },
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    annualInterestRate: {
      type: Schema.Types.Decimal128,
      required: [true, 'Annual interest rate is required'],
      validate: {
        validator: (v: mongoose.Types.Decimal128) => Boolean(v) && Number(v.toString()) >= 0,
        message: 'Annual interest rate cannot be negative',
      },
    },
    interestMethod: {
      type: String,
      enum: Object.values(InterestCalculationMethod),
      default: InterestCalculationMethod.REDUCING_BALANCE,
      required: true,
    },
    startDate: {
      type: Date,
      required: [true, 'Loan start date is required'],
    },
    firstPaymentDate: {
      type: Date,
      required: [true, 'First payment date is required'],
    },
    maturityDate: {
      type: Date,
      required: [true, 'Maturity date is required'],
    },
    nextDueDate: {
      type: Date,
      default: null,
      index: true,
    },
    tenureInstallments: {
      type: Number,
      required: [true, 'Tenure installments count is required'],
      min: [1, 'Tenure must be at least 1 installment'],
      max: [600, 'Tenure cannot exceed 600 installments'],
    },
    emiAmount: {
      type: Schema.Types.Decimal128,
      required: [true, 'EMI amount is required'],
    },
    paymentFrequency: {
      type: String,
      enum: [
        RecurrenceFrequency.MONTHLY,
        RecurrenceFrequency.BIWEEKLY,
        RecurrenceFrequency.WEEKLY,
        RecurrenceFrequency.QUARTERLY,
      ],
      default: RecurrenceFrequency.MONTHLY,
      required: true,
    },
    paymentAccountId: {
      type: Schema.Types.ObjectId,
      ref: 'Account',
      required: [true, 'Payment account ID is required'],
    },
    interestCategoryId: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      default: null,
    },
    recurringTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'RecurringTransaction',
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(LoanStatus),
      default: LoanStatus.ACTIVE,
      index: true,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [1000, 'Notes cannot exceed 1000 characters'],
    },
    version: {
      type: Number,
      default: 1,
    },
  },
  {
    timestamps: true,
    collection: 'loans',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        if (ret.originalPrincipal) ret.originalPrincipal = ret.originalPrincipal.toString();
        if (ret.outstandingPrincipal) ret.outstandingPrincipal = ret.outstandingPrincipal.toString();
        if (ret.annualInterestRate) ret.annualInterestRate = ret.annualInterestRate.toString();
        if (ret.emiAmount) ret.emiAmount = ret.emiAmount.toString();
        return ret;
      },
    },
    toObject: { virtuals: true },
  }
);

LoanSchema.index({ userId: 1, status: 1 });
LoanSchema.index({ userId: 1, nextDueDate: 1 });

export const Loan: Model<LoanDocument> =
  mongoose.models.Loan || mongoose.model<LoanDocument>('Loan', LoanSchema);
