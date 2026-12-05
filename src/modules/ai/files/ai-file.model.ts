/**
 * WealthOS - AI File Attachment Metadata Model (Phase 8.7)
 * Stores file metadata, provenance-tagged extracted sections, and retention policy.
 * Never stores raw file binaries directly inside MongoDB documents.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { AIFileFormat, AIFileStatus } from '@/types/enums';

export interface IAIFileSection {
  pageNumber?: number;
  worksheetName?: string;
  rowNumber?: number;
  text: string;
}

export interface IAIFile {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  conversationId?: mongoose.Types.ObjectId;
  originalFilename: string;
  storageKey: string;
  format: AIFileFormat;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  status: AIFileStatus;
  scanStatus: 'NOT_CONFIGURED' | 'CLEAN' | 'INFECTED' | 'SCAN_ERROR';
  scannedAt?: Date;
  extractionMethod: string;
  extractionVersion: string;
  extractedAt?: Date;
  embeddingProvider?: string;
  embeddingModel?: string;
  indexedSha256?: string;
  indexedExtractionVersion?: string;
  indexedChunkCount?: number;
  indexedAt?: Date;
  failureReason?: string;
  extractedSections: IAIFileSection[];
  retentionExpiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface AIFileDocument extends Omit<IAIFile, '_id'>, Document { }

const AIFileSchema = new Schema<AIFileDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: 'AIConversation',
      required: false,
      index: true,
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    storageKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    format: {
      type: String,
      enum: Object.values(AIFileFormat),
      required: true,
    },
    mimeType: {
      type: String,
      required: true,
      trim: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
    sha256: {
      type: String,
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(AIFileStatus),
      default: AIFileStatus.UPLOADED,
      required: true,
      index: true,
    },
    scanStatus: {
      type: String,
      enum: ['NOT_CONFIGURED', 'CLEAN', 'INFECTED', 'SCAN_ERROR'],
      default: 'NOT_CONFIGURED',
      required: true,
    },
    scannedAt: {
      type: Date,
      required: false,
    },
    extractionMethod: {
      type: String,
      required: true,
    },
    extractionVersion: {
      type: String,
      required: true,
      default: '8.7.2-v1',
    },
    extractedAt: {
      type: Date,
      required: false,
    },
    embeddingProvider: {
      type: String,
      required: false,
    },
    embeddingModel: {
      type: String,
      required: false,
    },
    indexedSha256: {
      type: String,
      required: false,
    },
    indexedExtractionVersion: {
      type: String,
      required: false,
    },
    indexedChunkCount: {
      type: Number,
      required: false,
      min: 0,
    },
    indexedAt: {
      type: Date,
      required: false,
    },
    failureReason: {
      type: String,
      required: false,
      maxlength: 500,
    },
    extractedSections: {
      type: Schema.Types.Mixed,
      default: [],
    },
    retentionExpiresAt: {
      type: Date,
      required: true,
      index: true,
    },
  },
  {
    timestamps: true,
    collection: 'ai_files',
  }
);

AIFileSchema.index({ userId: 1, status: 1, createdAt: -1 });

export const AIFile: Model<AIFileDocument> =
  mongoose.models.AIFile || mongoose.model<AIFileDocument>('AIFile', AIFileSchema);
