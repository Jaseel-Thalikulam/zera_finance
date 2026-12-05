/**
 * WealthOS - Physical & Alternative Asset Model
 * Tracks real estate, gold, retirement accounts (EPF/PPF/NPS), FDs, and manually valued assets.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { AssetStatus, AssetType, Currency } from '@/types/enums';
import { IAsset } from '@/types/models';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export interface AssetDocument extends Omit<IAsset, '_id'>, Document {}

const AssetValuationEntrySchema = new Schema(
  {
    valuationDate: { type: Date, required: true },
    valuation: { type: Schema.Types.Decimal128, required: true },
    notes: { type: String, trim: true, maxlength: 250 },
  },
  { _id: false }
);

const AssetSchema = new Schema<AssetDocument>(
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
    assetType: {
      type: String,
      enum: Object.values(AssetType),
      required: true,
      index: true,
    },
    institutionName: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    acquisitionDate: {
      type: Date,
      required: true,
    },
    acquisitionCost: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    currentValuation: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    currency: {
      type: String,
      enum: Object.values(Currency),
      default: SYSTEM_DEFAULTS.DEFAULT_CURRENCY,
      required: true,
    },
    valuationDate: {
      type: Date,
      required: true,
    },
    ownershipPercentage: {
      type: Number,
      default: 100,
      min: 0.01,
      max: 100,
    },
    maturityDate: {
      type: Date,
      default: null,
    },
    isLiquid: {
      type: Boolean,
      default: false,
    },
    valuationHistory: {
      type: [AssetValuationEntrySchema],
      default: [],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    status: {
      type: String,
      enum: Object.values(AssetStatus),
      default: AssetStatus.ACTIVE,
      index: true,
    },
    version: {
      type: Number,
      default: 1,
    },
  },
  {
    timestamps: true,
    collection: 'assets',
  }
);

AssetSchema.index({ userId: 1, status: 1, assetType: 1 });

export const Asset: Model<AssetDocument> =
  mongoose.models.Asset || mongoose.model<AssetDocument>('Asset', AssetSchema);
