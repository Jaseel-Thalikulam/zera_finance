/**
 * WealthOS - Loan Repayment Record Model
 * Audit-grade repayment ledger linking EMI/prepayment/closure payments to atomic Transaction entries.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { LoanPaymentType, LoanRepaymentStatus, PrepaymentStrategy } from '@/types/enums';
import { ILoanRepayment } from '@/types/models';

export interface LoanRepaymentDocument extends Omit<ILoanRepayment, '_id'>, Document {}

const LoanRepaymentSchema = new Schema<LoanRepaymentDocument>(
  {
    loanId: {
      type: Schema.Types.ObjectId,
      ref: 'Loan',
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    installmentId: {
      type: Schema.Types.ObjectId,
      ref: 'LoanInstallment',
      default: null,
    },
    paymentAccountId: {
      type: Schema.Types.ObjectId,
      ref: 'Account',
      required: true,
    },
    paymentType: {
      type: String,
      enum: Object.values(LoanPaymentType),
      required: true,
    },
    totalAmount: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    principalComponent: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    interestComponent: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    lateFeeComponent: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    paymentDate: {
      type: Date,
      required: true,
      index: true,
    },
    prepaymentStrategy: {
      type: String,
      enum: [...Object.values(PrepaymentStrategy), null],
      default: null,
    },
    estimatedInterestSaved: {
      type: Schema.Types.Decimal128,
      default: null,
    },
    principalTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'Transaction',
      default: null,
    },
    interestTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'Transaction',
      default: null,
    },
    lateFeeTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'Transaction',
      default: null,
    },
    status: {
      type: String,
      enum: Object.values(LoanRepaymentStatus),
      default: LoanRepaymentStatus.COMPLETED,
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
    collection: 'loan_repayments',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        for (const k of [
          'totalAmount',
          'principalComponent',
          'interestComponent',
          'lateFeeComponent',
          'estimatedInterestSaved',
        ]) {
          if (ret[k]) ret[k] = ret[k].toString();
        }
        return ret;
      },
    },
    toObject: { virtuals: true },
  }
);

LoanRepaymentSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
    name: 'unique_loan_repayment_idempotency',
  }
);
LoanRepaymentSchema.index({ loanId: 1, paymentDate: -1 });

export const LoanRepayment: Model<LoanRepaymentDocument> =
  mongoose.models.LoanRepayment ||
  mongoose.model<LoanRepaymentDocument>('LoanRepayment', LoanRepaymentSchema);
