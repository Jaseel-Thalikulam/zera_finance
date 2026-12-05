/**
 * WealthOS - Import Batch Model
 * Tracks statement imports, row counts, failure diagnostics, and deduplication records.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { ImportBatchStatus, ImportFileType } from '@/types/enums';
import { IImportBatch } from '@/types/models';

export interface ImportBatchDocument extends Omit<IImportBatch, '_id'>, Document {}

const ImportBatchSchema = new Schema<ImportBatchDocument>(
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
    filename: {
      type: String,
      required: [true, 'Filename is required'],
      trim: true,
    },
    fileType: {
      type: String,
      enum: Object.values(ImportFileType),
      required: [true, 'File type is required'],
    },
    fileHash: {
      type: String,
      trim: true,
      index: true,
    },
    fileSize: {
      type: Number,
      default: 0,
      min: 0,
    },
    mimeType: {
      type: String,
      trim: true,
    },
    totalRows: {
      type: Number,
      default: 0,
      min: 0,
    },
    validRows: {
      type: Number,
      default: 0,
      min: 0,
    },
    invalidRows: {
      type: Number,
      default: 0,
      min: 0,
    },
    successfulRows: {
      type: Number,
      default: 0,
      min: 0,
    },
    duplicateRows: {
      type: Number,
      default: 0,
      min: 0,
    },
    duplicateCandidates: {
      type: Number,
      default: 0,
      min: 0,
    },
    skippedRows: {
      type: Number,
      default: 0,
      min: 0,
    },
    failedRows: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalDebit: {
      type: String,
      default: '0.00',
    },
    totalCredit: {
      type: String,
      default: '0.00',
    },
    rawHeaders: {
      type: [String],
      default: [],
    },
    sampleRows: {
      type: [Schema.Types.Mixed],
      default: [],
    },
    status: {
      type: String,
      enum: Object.values(ImportBatchStatus),
      default: ImportBatchStatus.UPLOADED,
      required: true,
      index: true,
    },
    errorSummary: {
      type: String,
      trim: true,
    },
    columnMapping: {
      type: Map,
      of: String,
      default: {},
    },
    mappingConfiguration: {
      type: Map,
      of: String,
      default: {},
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'import_batches',
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      virtuals: true,
    },
  }
);

// Indexes
ImportBatchSchema.index({ userId: 1, createdAt: -1 });
ImportBatchSchema.index({ accountId: 1, createdAt: -1 });

export const ImportBatch: Model<ImportBatchDocument> =
  mongoose.models.ImportBatch ||
  mongoose.model<ImportBatchDocument>('ImportBatch', ImportBatchSchema);
