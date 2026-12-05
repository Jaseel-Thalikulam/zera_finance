/**
 * WealthOS - MongoDB User-Isolated Vector Store (Phase 8.10)
 *
 * Deployment Architecture Note:
 * - Works out-of-the-box on standard MongoDB and MongoMemoryReplSet without external vector DBs.
 * - Enforces userId, file ownership, scan status, and retention expiry at the database query layer
 *   BEFORE similarity ranking (never performs unfiltered global search).
 * - If deployed on MongoDB Atlas with Atlas Vector Search, an optional $vectorSearch index on
 *   `ai_document_chunks` (filter fields: userId, fileId, embeddingModel; vector path: embedding)
 *   can be layered in while preserving the exact same IDocumentVectorStore contract.
 */

import mongoose from 'mongoose';
import { AIFileFormat, AIFileStatus, AIProviderType } from '@/types/enums';
import { AIFile } from '@/modules/ai/files/ai-file.model';
import { AIDocumentChunk } from './document-chunk.model';
import {
  DocumentChunkInput,
  IDocumentVectorStore,
  RetrievedChunkMatch,
} from './rag.interface';

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    if (!Number.isFinite(va) || !Number.isFinite(vb)) return 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function numericFingerprint(text: string): string {
  const matches = text.match(/\b\d[\d.,/-]*\b/g) ?? [];
  return matches.join('|');
}

function tokenJaccard(a: string, b: string): number {
  const setA = new Set(a.toLowerCase().split(/\W+/).filter((w) => w.length >= 3));
  const setB = new Set(b.toLowerCase().split(/\W+/).filter((w) => w.length >= 3));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export class MongoDocumentVectorStore implements IDocumentVectorStore {
  public async upsertChunks(
    fileId: mongoose.Types.ObjectId,
    chunks: Array<
      DocumentChunkInput & {
        embeddingProvider: AIProviderType;
        embeddingModel: string;
        embeddingDimensions: number;
        embedding: number[];
      }
    >
  ): Promise<number> {
    await AIDocumentChunk.deleteMany({ fileId });
    if (chunks.length === 0) return 0;
    const inserted = await AIDocumentChunk.insertMany(chunks, { ordered: true });
    return inserted.length;
  }

  public async deleteByFileId(fileId: mongoose.Types.ObjectId | string): Promise<number> {
    const res = await AIDocumentChunk.deleteMany({
      fileId: new mongoose.Types.ObjectId(fileId.toString()),
    });
    return res.deletedCount ?? 0;
  }

  public async searchByUser(params: {
    userId: mongoose.Types.ObjectId | string;
    queryEmbedding: number[];
    embeddingProvider: AIProviderType;
    embeddingModel: string;
    fileIds?: string[];
    conversationId?: string;
    documentType?: AIFileFormat;
    topK: number;
    minSimilarity: number;
  }): Promise<RetrievedChunkMatch[]> {
    const userObjectId = new mongoose.Types.ObjectId(params.userId.toString());
    const now = new Date();

    // 1. Strict DB-level ownership, status, and retention filter BEFORE chunk lookup
    const fileFilter: Record<string, unknown> = {
      userId: userObjectId,
      status: AIFileStatus.INDEXED,
      retentionExpiresAt: { $gt: now },
      embeddingProvider: params.embeddingProvider,
      embeddingModel: params.embeddingModel,
    };

    if (params.fileIds && params.fileIds.length > 0) {
      fileFilter._id = {
        $in: params.fileIds
          .filter((id) => mongoose.Types.ObjectId.isValid(id))
          .map((id) => new mongoose.Types.ObjectId(id)),
      };
    }
    if (params.conversationId && mongoose.Types.ObjectId.isValid(params.conversationId)) {
      fileFilter.conversationId = new mongoose.Types.ObjectId(params.conversationId);
    }
    if (params.documentType) {
      fileFilter.format = params.documentType;
    }

    const ownedFiles = await AIFile.find(fileFilter)
      .select('_id sha256 extractionMethod extractedAt')
      .lean();

    if (ownedFiles.length === 0) return [];

    const fileMetaById = new Map(
      ownedFiles.map((f) => [
        f._id.toString(),
        {
          sha256: f.sha256,
          extractionMethod: f.extractionMethod,
          extractedAt: f.extractedAt
            ? new Date(f.extractedAt).toISOString()
            : new Date().toISOString(),
        },
      ])
    );

    const allowedFileIds = ownedFiles.map((f) => f._id);

    // 2. Query only chunks belonging to the authenticated user & verified files
    const candidateChunks = await AIDocumentChunk.find({
      userId: userObjectId,
      fileId: { $in: allowedFileIds },
      embeddingProvider: params.embeddingProvider,
      embeddingModel: params.embeddingModel,
      embeddingDimensions: params.queryEmbedding.length,
    })
      .limit(1000)
      .lean();

    // 3. Score by cosine similarity & filter by minSimilarity
    const scored = candidateChunks
      .map((c) => ({
        doc: c,
        score: cosineSimilarity(params.queryEmbedding, c.embedding),
      }))
      .filter((item) => item.score >= params.minSimilarity)
      .sort((a, b) => b.score - a.score);

    // 4. Material-difference-aware near-duplicate suppression + topK limit
    // Never suppress chunks from different files or chunks with different numeric/date tokens.
    const selected: RetrievedChunkMatch[] = [];
    for (const item of scored) {
      if (selected.length >= params.topK) break;
      const itemNumFp = numericFingerprint(item.doc.text);
      const isDuplicate = selected.some(
          (existing) =>
      existing.chunk.fileId.toString() === item.doc.fileId.toString() &&
        numericFingerprint(existing.chunk.text) === itemNumFp &&
        tokenJaccard(existing.chunk.text, item.doc.text) > 0.9
      );
      if (isDuplicate) continue;

      const fMeta = fileMetaById.get(item.doc.fileId.toString());
      if (!fMeta) continue;

      selected.push({
        similarityScore: Number(item.score.toFixed(4)),
        chunk: {
          id: item.doc._id.toString(),
          userId: item.doc.userId,
          fileId: item.doc.fileId,
          ...(item.doc.conversationId ? { conversationId: item.doc.conversationId } : {}),
          originalFilename: item.doc.originalFilename,
          format: item.doc.format,
          ...(item.doc.pageNumber !== undefined ? { pageNumber: item.doc.pageNumber } : {}),
          ...(item.doc.worksheetName ? { worksheetName: item.doc.worksheetName } : {}),
          ...(item.doc.rowStart !== undefined ? { rowStart: item.doc.rowStart } : {}),
          ...(item.doc.rowEnd !== undefined ? { rowEnd: item.doc.rowEnd } : {}),
          sectionRef: item.doc.sectionRef,
          chunkIndex: item.doc.chunkIndex,
          extractionVersion: item.doc.extractionVersion,
          contentHash: item.doc.contentHash,
          text: item.doc.text,
          embeddingProvider: item.doc.embeddingProvider,
          embeddingModel: item.doc.embeddingModel,
          embeddingDimensions: item.doc.embeddingDimensions,
          embedding: item.doc.embedding,
          extractedAt: fMeta.extractedAt,
          extractionMethod: fMeta.extractionMethod,
          fileSha256: fMeta.sha256,
        },
      });
    }

    return selected;
  }
}

export const defaultVectorStore = new MongoDocumentVectorStore();
