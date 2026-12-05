/**
 * WealthOS - Loan Amortization Installment Model
 * Authoritative schedule of loan installments reconciling to outstanding principal.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { LoanInstallmentStatus } from '@/types/enums';
import { ILoanInstallment } from '@/types/models';

export interface LoanInstallmentDocument extends Omit<ILoanInstallment, '_id'>, Document {}

const LoanInstallmentSchema = new Schema<LoanInstallmentDocument>(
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
    installmentNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    dueDate: {
      type: Date,
      required: true,
      index: true,
    },
    openingPrincipal: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    emiAmount: {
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
    closingPrincipal: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    paidAmount: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    paidPrincipal: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    paidInterest: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0.00'),
    },
    status: {
      type: String,
      enum: Object.values(LoanInstallmentStatus),
      default: LoanInstallmentStatus.PENDING,
      index: true,
    },
    actualPaymentDate: {
      type: Date,
      default: null,
    },
    linkedRepaymentId: {
      type: Schema.Types.ObjectId,
      ref: 'LoanRepayment',
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'loan_installments',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        for (const k of [
          'openingPrincipal',
          'emiAmount',
          'principalComponent',
          'interestComponent',
          'closingPrincipal',
          'paidAmount',
          'paidPrincipal',
          'paidInterest',
        ]) {
          if (ret[k]) ret[k] = ret[k].toString();
        }
        return ret;
      },
    },
    toObject: { virtuals: true },
  }
);

LoanInstallmentSchema.index(
  { loanId: 1, installmentNumber: 1 },
  { unique: true, name: 'unique_loan_installment_number' }
);
LoanInstallmentSchema.index({ userId: 1, status: 1, dueDate: 1 });

export const LoanInstallment: Model<LoanInstallmentDocument> =
  mongoose.models.LoanInstallment ||
  mongoose.model<LoanInstallmentDocument>('LoanInstallment', LoanInstallmentSchema);
