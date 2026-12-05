/**
 * WealthOS - Purchase Scenario Model
 * Persists user-created major purchase affordability scenarios with historical
 * calculation snapshots and financial fingerprints for stale detection.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { Currency, PurchaseCategory } from '@/types/enums';
import { SYSTEM_DEFAULTS } from '@/lib/constants';
import type {
  FinancialFingerprint,
  PurchaseAffordabilityResult,
  PurchaseInputPayload,
} from '@/types/intelligence';

export interface IPurchaseScenario {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  name: string;
  purchaseCategory: PurchaseCategory;
  currency: Currency;
  inputAssumptions: PurchaseInputPayload;
  snapshotResult: PurchaseAffordabilityResult;
  financialFingerprint: FinancialFingerprint;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface PurchaseScenarioDocument extends Omit<IPurchaseScenario, '_id'>, Document {}

const PurchaseScenarioSchema = new Schema<PurchaseScenarioDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    purchaseCategory: {
      type: String,
      enum: Object.values(PurchaseCategory),
      required: true,
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    inputAssumptions: {
      type: Schema.Types.Mixed,
      required: true,
    },
    snapshotResult: {
      type: Schema.Types.Mixed,
      required: true,
    },
    financialFingerprint: {
      type: Schema.Types.Mixed,
      required: true,
    },
    version: {
      type: Number,
      default: 1,
    },
  },
  {
    timestamps: true,
    collection: 'purchase_scenarios',
  }
);

PurchaseScenarioSchema.index({ userId: 1, updatedAt: -1 });

export const PurchaseScenario: Model<PurchaseScenarioDocument> =
  mongoose.models.PurchaseScenario ||
  mongoose.model<PurchaseScenarioDocument>('PurchaseScenario', PurchaseScenarioSchema);
