/**
 * WealthOS - Document Indexing Lifecycle Service (Phase 8.10)
 * Handles idempotent chunking & embedding, scan-status gating, concurrency/rate quotas,
 * failure cleanup, and interrupted indexing reconciliation.
 */

import mongoose from 'mongoose';
import { AIFileStatus, AIRequestStatus } from '@/types/enums';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  RateLimitError,
} from '@/lib/errors/app-error';
import { AIUsageService } from '@/services/ai-usage-service';
import { AIFile } from '@/modules/ai/files/ai-file.model';
import { EXTRACTION_VERSION } from '@/modules/ai/files/ai-file-service';
import { DeterministicDocumentChunker } from './document-chunker';
import { AIDocumentChunk } from './document-chunk.model';
import { EmbeddingProviderFactory } from './embedding-provider-factory';
import { defaultVectorStore } from './mongo-vector-store';
import {
  IDocumentIndexingService,
  IEmbeddingProvider,
  RAGIndexStatusInfo,
} from './rag.interface';
import { AIProviderType } from '@/types/enums';

export const AI_RAG_INDEX_LIMITS = {
  MAX_CONCURRENT_INDEXING_PER_USER: 2,
  MAX_INDEX_REQUESTS_PER_MINUTE: 20,
  EMBEDDING_BATCH_SIZE: 32,
  STALE_INDEXING_MS: 10 * 60 * 1000,
} as const;

const activeIndexingByUser = new Map<string, number>();
const indexRateWindowByUser = new Map<string, { windowStart: number; count: number }>();

class DocumentIndexingServiceImpl implements IDocumentIndexingService {
  private readonly chunker = new DeterministicDocumentChunker();

  public clearLimitsForTesting(): void {
    activeIndexingByUser.clear();
    indexRateWindowByUser.clear();
  }

  private acquireUserSlot(userIdStr: string): void {
    const now = Date.now();
    const rate = indexRateWindowByUser.get(userIdStr);
    if (!rate || now - rate.windowStart >= 60_000) {
      indexRateWindowByUser.set(userIdStr, { windowStart: now, count: 1 });
    } else {
      if (rate.count >= AI_RAG_INDEX_LIMITS.MAX_INDEX_REQUESTS_PER_MINUTE) {
        throw new RateLimitError('Too many document indexing requests. Please wait.');
      }
      rate.count += 1;
    }

    const active = activeIndexingByUser.get(userIdStr) ?? 0;
    if (active >= AI_RAG_INDEX_LIMITS.MAX_CONCURRENT_INDEXING_PER_USER) {
      throw new RateLimitError('Too many concurrent document indexing jobs in progress.');
    }
    activeIndexingByUser.set(userIdStr, active + 1);
  }

  private releaseUserSlot(userIdStr: string): void {
    const current = activeIndexingByUser.get(userIdStr) ?? 1;
    if (current <= 1) activeIndexingByUser.delete(userIdStr);
    else activeIndexingByUser.set(userIdStr, current - 1);
  }

  public async indexFile(
    userId: string | mongoose.Types.ObjectId,
    fileId: string,
    options: {
      provider?: AIProviderType;
      model?: string;
      embeddingProviderOverride?: IEmbeddingProvider;
      allowUnscannedForDev?: boolean;
    } = {}
  ): Promise<RAGIndexStatusInfo> {
    if (!mongoose.Types.ObjectId.isValid(fileId)) {
      throw new BadRequestError('Invalid file ID.');
    }

    const userObjectId = new mongoose.Types.ObjectId(userId.toString());
    const userIdStr = userObjectId.toString();
    const now = new Date();

    const doc = await AIFile.findOne({
      _id: fileId,
      userId: userObjectId,
      retentionExpiresAt: { $gt: now },
    });

    if (!doc) {
      throw new NotFoundError('AI file not found, expired, or access denied.');
    }

    if (
      doc.status === AIFileStatus.REJECTED ||
      doc.status === AIFileStatus.FAILED ||
      doc.status === AIFileStatus.DELETED
    ) {
      throw new BadRequestError(`Cannot index file in ${doc.status} status.`);
    }

    // Strict scan-status enforcement: reject NOT_CONFIGURED, SCAN_ERROR, INFECTED unless explicitly opted-in for dev
    if (doc.scanStatus !== 'CLEAN') {
      const devAllowed =
        options.allowUnscannedForDev === true && doc.scanStatus === 'NOT_CONFIGURED';
      if (!devAllowed) {
        throw new BadRequestError(
          `File cannot be indexed for RAG due to scan status "${doc.scanStatus}".`
        );
      }
    }

    if (
      doc.status !== AIFileStatus.READY &&
      doc.status !== AIFileStatus.INDEXED &&
      doc.status !== AIFileStatus.INDEX_FAILED &&
      doc.status !== AIFileStatus.INDEXING
    ) {
      throw new BadRequestError(`File must complete extraction before indexing (status: ${doc.status}).`);
    }

    const provider =
      options.embeddingProviderOverride ??
      EmbeddingProviderFactory.createProvider(options.provider, options.model);

    const extractionVer = doc.extractionVersion || EXTRACTION_VERSION;

    // Idempotency check: if already INDEXED with identical sha256, extractionVersion, provider, & model
    if (
      doc.status === AIFileStatus.INDEXED &&
      doc.embeddingProvider === provider.providerType &&
      doc.embeddingModel === provider.model &&
      doc.indexedSha256 === doc.sha256 &&
      (doc.indexedExtractionVersion || doc.extractionVersion) === extractionVer
    ) {
      const existingCount = await AIDocumentChunk.countDocuments({
        fileId: doc._id,
        userId: userObjectId,
      });
      if (existingCount > 0) {
        return {
          fileId: doc._id.toString(),
          originalFilename: doc.originalFilename,
          status: doc.status,
          scanStatus: doc.scanStatus,
          extractionVersion: extractionVer,
          embeddingProvider: doc.embeddingProvider,
          embeddingModel: doc.embeddingModel,
          indexedChunkCount: existingCount,
          indexedAt: doc.indexedAt?.toISOString(),
        };
      }
    }

    const dbActiveCount = await AIFile.countDocuments({
      userId: userObjectId,
      status: AIFileStatus.INDEXING,
    });
    if (dbActiveCount >= AI_RAG_INDEX_LIMITS.MAX_CONCURRENT_INDEXING_PER_USER) {
      throw new RateLimitError('Too many concurrent document indexing jobs in progress.');
    }

    this.acquireUserSlot(userIdStr);
    const start = Date.now();
    let usageStatus = AIRequestStatus.SUCCESS;

    try {
      // Atomic claim: prevent duplicate concurrent indexing of the same file
      const claimed = await AIFile.findOneAndUpdate(
        {
          _id: doc._id,
          userId: userObjectId,
          retentionExpiresAt: { $gt: new Date() },
          status: {
            $in: [AIFileStatus.READY, AIFileStatus.INDEXED, AIFileStatus.INDEX_FAILED],
          },
        },
        { $set: { status: AIFileStatus.INDEXING, failureReason: undefined } },
        { returnDocument: 'after' }
      );

      if (!claimed) {
        throw new ConflictError('File indexing is already in progress or file is no longer eligible.');
      }

      const chunks = this.chunker.chunkSections({
        userId: userObjectId,
        fileId: doc._id as mongoose.Types.ObjectId,
        conversationId: doc.conversationId,
        originalFilename: doc.originalFilename,
        format: doc.format,
        extractionVersion: extractionVer,
        sections: doc.extractedSections || [],
      });

      if (chunks.length === 0) {
        throw new BadRequestError('No extractable text sections available to index.');
      }

      const allEmbeddings: number[][] = [];
      for (let i = 0; i < chunks.length; i += AI_RAG_INDEX_LIMITS.EMBEDDING_BATCH_SIZE) {
        const batch = chunks.slice(i, i + AI_RAG_INDEX_LIMITS.EMBEDDING_BATCH_SIZE);
        const vectors = await provider.embedTexts(batch.map((c) => c.text));
        if (vectors.length !== batch.length) {
          throw new BadRequestError('Embedding count mismatch.');
        }
        allEmbeddings.push(...vectors);
      }

      // Guard against file deletion or expiry during embedding API calls
      const stillEligible = await AIFile.findOne({
        _id: doc._id,
        userId: userObjectId,
        status: AIFileStatus.INDEXING,
        retentionExpiresAt: { $gt: new Date() },
      })
        .select('_id')
        .lean();

      if (!stillEligible) {
        await defaultVectorStore.deleteByFileId(doc._id).catch(() => undefined);
        throw new NotFoundError('File was deleted or expired during indexing.');
      }

      const chunksWithVectors = chunks.map((c, idx) => ({
        ...c,
        embeddingProvider: provider.providerType,
        embeddingModel: provider.model,
        embeddingDimensions: provider.dimensions,
        embedding: allEmbeddings[idx],
      }));

      const insertedCount = await defaultVectorStore.upsertChunks(
        doc._id as mongoose.Types.ObjectId,
        chunksWithVectors
      );

      const indexedAt = new Date();
      const finalized = await AIFile.findOneAndUpdate(
        {
          _id: doc._id,
          userId: userObjectId,
          status: AIFileStatus.INDEXING,
          retentionExpiresAt: { $gt: new Date() },
        },
        {
          $set: {
            status: AIFileStatus.INDEXED,
            embeddingProvider: provider.providerType,
            embeddingModel: provider.model,
            indexedSha256: doc.sha256,
            indexedExtractionVersion: extractionVer,
            indexedChunkCount: insertedCount,
            indexedAt,
          },
        },
        { returnDocument: 'after' }
      );

      if (!finalized) {
        await defaultVectorStore.deleteByFileId(doc._id).catch(() => undefined);
        throw new NotFoundError('File was deleted or expired before indexing finalized.');
      }

      return {
        fileId: doc._id.toString(),
        originalFilename: doc.originalFilename,
        status: AIFileStatus.INDEXED,
        scanStatus: doc.scanStatus,
        extractionVersion: extractionVer,
        embeddingProvider: provider.providerType,
        embeddingModel: provider.model,
        indexedChunkCount: insertedCount,
        indexedAt: indexedAt.toISOString(),
      };
    } catch (err) {
      usageStatus =
        err instanceof RateLimitError ? AIRequestStatus.RATE_LIMITED : AIRequestStatus.FAILED;
      if (!(err instanceof ConflictError)) {
        await defaultVectorStore.deleteByFileId(doc._id).catch(() => undefined);
        await AIFile.updateOne(
          { _id: doc._id, status: AIFileStatus.INDEXING },
          {
            $set: {
              status: AIFileStatus.INDEX_FAILED,
              indexedChunkCount: 0,
              failureReason:
                err instanceof Error ? err.message.slice(0, 400) : 'Indexing failed.',
            },
          }
        ).catch(() => undefined);
      }
      throw err;
    } finally {
      this.releaseUserSlot(userIdStr);
        await AIUsageService.recordUsage({
          userId: userObjectId,
          requestType: 'EMBEDDING',
          provider: provider.providerType,
          modelName: `embed:${provider.model}`,
          inputTokens: 0,
          outputTokens: 0,
          toolExecutions: 0,
          durationMs: Date.now() - start,
          status: usageStatus,
        }).catch(() => undefined);
      }
  }

  public async getIndexStatus(
        userId: string | mongoose.Types.ObjectId,
        fileId: string
      ): Promise<RAGIndexStatusInfo> {
    if (!mongoose.Types.ObjectId.isValid(fileId)) {
      throw new BadRequestError('Invalid file ID.');
    }
    const doc = await AIFile.findOne({
      _id: fileId,
      userId: new mongoose.Types.ObjectId(userId.toString()),
      status: { $ne: AIFileStatus.DELETED },
    }).lean();

    if (!doc) {
      throw new NotFoundError('AI file not found or access denied.');
    }

    return {
      fileId: doc._id.toString(),
      originalFilename: doc.originalFilename,
      status: doc.status,
      scanStatus: doc.scanStatus,
      extractionVersion: doc.extractionVersion || EXTRACTION_VERSION,
      embeddingProvider: doc.embeddingProvider,
      embeddingModel: doc.embeddingModel,
      indexedChunkCount: doc.indexedChunkCount ?? 0,
      indexedAt: doc.indexedAt ? new Date(doc.indexedAt).toISOString() : undefined,
      failureReason: doc.failureReason,
    };
  }

  public async deleteFileIndex(fileId: string | mongoose.Types.ObjectId): Promise<number> {
    return defaultVectorStore.deleteByFileId(fileId);
  }

  public async reconcileInterruptedIndexing(): Promise<{ cleanedCount: number }> {
    const staleCutoff = new Date(Date.now() - AI_RAG_INDEX_LIMITS.STALE_INDEXING_MS);
    const staleFiles = await AIFile.find({
      status: AIFileStatus.INDEXING,
      updatedAt: { $lte: staleCutoff },
    }).limit(100);

    let cleanedCount = 0;
    for (const file of staleFiles) {
      const claimed = await AIFile.findOneAndUpdate(
        {
          _id: file._id,
          status: AIFileStatus.INDEXING,
          updatedAt: { $lte: staleCutoff },
        },
        {
          $set: {
            status: AIFileStatus.INDEX_FAILED,
            indexedChunkCount: 0,
            failureReason: 'Interrupted indexing job cleaned up by reconciliation.',
          },
        },
        { returnDocument: 'before' }
      );
      if (!claimed) continue;
      await defaultVectorStore.deleteByFileId(file._id).catch(() => undefined);
      cleanedCount++;
    }

    return { cleanedCount };
  }
}

export const DocumentIndexingService = new DocumentIndexingServiceImpl();
