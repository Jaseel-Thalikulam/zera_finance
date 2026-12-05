/**
 * WealthOS - AI Document Chunk & Vector Storage Model (Phase 8.10)
 * Stores deterministic provenance-tagged document chunks and vector embeddings.
 * Every query MUST filter by userId and active file ownership at the database layer.
 */

import mongoose, { Document, Model, Schema } from 'mongoose';
import { AIFileFormat, AIProviderType } from '@/types/enums';

export interface IAIDocumentChunk {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  fileId: mongoose.Types.ObjectId;
  conversationId?: mongoose.Types.ObjectId;
  originalFilename: string;
  format: AIFileFormat;
  pageNumber?: number;
  worksheetName?: string;
  rowStart?: number;
  rowEnd?: number;
  sectionRef: string;
  chunkIndex: number;
  extractionVersion: string;
  contentHash: string;
  text: string;
  embeddingProvider: AIProviderType;
  embeddingModel: string;
  embeddingDimensions: number;
  embedding: number[];
  createdAt: Date;
  updatedAt: Date;
}

export interface AIDocumentChunkDocument extends Omit<IAIDocumentChunk, '_id'>, Document {}

const AIDocumentChunkSchema = new Schema<AIDocumentChunkDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    fileId: {
      type: Schema.Types.ObjectId,
      ref: 'AIFile',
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
    format: {
      type: String,
      enum: Object.values(AIFileFormat),
      required: true,
    },
    pageNumber: { type: Number, required: false },
    worksheetName: { type: String, required: false, maxlength: 120 },
    rowStart: { type: Number, required: false },
    rowEnd: { type: Number, required: false },
    sectionRef: {
      type: String,
      required: true,
      maxlength: 160,
    },
    chunkIndex: {
      type: Number,
      required: true,
      min: 0,
    },
    extractionVersion: {
      type: String,
      required: true,
      maxlength: 40,
    },
    contentHash: {
      type: String,
      required: true,
      maxlength: 128,
    },
    text: {
      type: String,
      required: true,
      maxlength: 4000,
    },
    embeddingProvider: {
      type: String,
      enum: Object.values(AIProviderType),
      required: true,
    },
    embeddingModel: {
      type: String,
      required: true,
      maxlength: 100,
    },
    embeddingDimensions: {
      type: Number,
      required: true,
      min: 1,
    },
    embedding: {
      type: [Number],
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'ai_document_chunks',
  }
);

AIDocumentChunkSchema.index({ userId: 1, fileId: 1, chunkIndex: 1 }, { unique: true });
AIDocumentChunkSchema.index({ userId: 1, embeddingProvider: 1, embeddingModel: 1 });

export const AIDocumentChunk: Model<AIDocumentChunkDocument> =
  mongoose.models.AIDocumentChunk ||
  mongoose.model<AIDocumentChunkDocument>('AIDocumentChunk', AIDocumentChunkSchema);
