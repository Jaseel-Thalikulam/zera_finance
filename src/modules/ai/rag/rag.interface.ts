/**
 * WealthOS - Provider-Independent RAG Document Intelligence Interfaces (Phase 8.10)
 */

import type mongoose from 'mongoose';
import type { AIFileFormat, AIFileStatus, AIProviderType } from '@/types/enums';
import type { AIDocumentCitation, AIFileAttachmentSummary } from '@/types/ai';
import type { IAIFileSection } from '@/modules/ai/files/ai-file.model';

export interface AIEmbeddingModelInfo {
  id: string;
  dimensions: number;
}

export interface AIEmbeddingCapabilities {
  supportsEmbeddings: boolean;
  embeddingModels: readonly AIEmbeddingModelInfo[];
  defaultEmbeddingModel: string | null;
}

export interface IEmbeddingProvider {
  readonly providerType: AIProviderType;
  readonly model: string;
  readonly dimensions: number;
  embedTexts(texts: string[], signal?: AbortSignal): Promise<number[][]>;
}

export interface DocumentChunkInput {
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
}

export interface IDocumentChunker {
  chunkSections(params: {
    userId: mongoose.Types.ObjectId;
    fileId: mongoose.Types.ObjectId;
    conversationId?: mongoose.Types.ObjectId;
    originalFilename: string;
    format: AIFileFormat;
    extractionVersion: string;
    sections: IAIFileSection[];
  }): DocumentChunkInput[];
}

export interface StoredDocumentChunk extends DocumentChunkInput {
  id: string;
  embeddingProvider: AIProviderType;
  embeddingModel: string;
  embeddingDimensions: number;
  embedding: number[];
  extractedAt: string;
  extractionMethod: string;
  fileSha256: string;
}

export interface RetrievedChunkMatch {
  chunk: StoredDocumentChunk;
  similarityScore: number;
}

export interface IDocumentVectorStore {
  upsertChunks(
    fileId: mongoose.Types.ObjectId,
    chunks: Array<
      DocumentChunkInput & {
        embeddingProvider: AIProviderType;
        embeddingModel: string;
        embeddingDimensions: number;
        embedding: number[];
      }
    >
  ): Promise<number>;
  deleteByFileId(fileId: mongoose.Types.ObjectId | string): Promise<number>;
  searchByUser(params: {
    userId: mongoose.Types.ObjectId | string;
    queryEmbedding: number[];
    embeddingProvider: AIProviderType;
    embeddingModel: string;
    fileIds?: string[];
    conversationId?: string;
    documentType?: AIFileFormat;
    topK: number;
    minSimilarity: number;
  }): Promise<RetrievedChunkMatch[]>;
}

export interface RAGIndexStatusInfo {
  fileId: string;
  originalFilename: string;
  status: AIFileStatus;
  scanStatus: string;
  extractionVersion: string;
  embeddingProvider?: string;
  embeddingModel?: string;
  indexedChunkCount: number;
  indexedAt?: string;
  failureReason?: string;
}

export interface IDocumentIndexingService {
  indexFile(
    userId: string | mongoose.Types.ObjectId,
    fileId: string,
    options?: {
      provider?: AIProviderType;
      model?: string;
      embeddingProviderOverride?: IEmbeddingProvider;
      allowUnscannedForDev?: boolean;
    }
  ): Promise<RAGIndexStatusInfo>;
  getIndexStatus(
    userId: string | mongoose.Types.ObjectId,
    fileId: string
  ): Promise<RAGIndexStatusInfo>;
  deleteFileIndex(fileId: string | mongoose.Types.ObjectId): Promise<number>;
  reconcileInterruptedIndexing(): Promise<{ cleanedCount: number }>;
}

export interface DocumentRetrievalResult {
  attachments: AIFileAttachmentSummary[];
  citations: AIDocumentCitation[];
  promptBlock: string;
  insufficientEvidence: boolean;
  insufficientReason?: string;
}

export interface IDocumentRetrievalService {
  retrieveEvidence(
    params: {
      userId: string | mongoose.Types.ObjectId;
      query: string;
      fileIds?: string[];
      conversationId?: string;
      documentType?: AIFileFormat;
      topK?: number;
      minSimilarity?: number;
      provider?: AIProviderType;
      model?: string;
    },
    options?: {
      embeddingProviderOverride?: IEmbeddingProvider;
      allowUnscannedForDev?: boolean;
    }
  ): Promise<DocumentRetrievalResult>;
}
