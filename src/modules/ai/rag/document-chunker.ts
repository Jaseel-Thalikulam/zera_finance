/**
 * WealthOS - Deterministic Provenance-Preserving Document Chunker (Phase 8.10)
 * Reuses extracted sections from AIFileExtractor without reimplementing extraction.
 * Preserves table rows for CSV/XLSX and page boundaries for PDF.
 */

import crypto from 'node:crypto';
import type mongoose from 'mongoose';
import { AIFileFormat } from '@/types/enums';
import { sanitizeUntrustedText } from '@/modules/ai/prompts/system-prompt';
import type { IAIFileSection } from '@/modules/ai/files/ai-file.model';
import { DocumentChunkInput, IDocumentChunker } from './rag.interface';

export const AI_RAG_CHUNKING_LIMITS = {
  DEFAULT_CHUNK_SIZE_CHARS: 900,
  DEFAULT_CHUNK_OVERLAP_CHARS: 150,
  MAX_CHUNKS_PER_FILE: 150,
  MAX_TOTAL_CHUNK_CHARS: 60000,
} as const;

export class DeterministicDocumentChunker implements IDocumentChunker {
  private readonly chunkSize: number;
  private readonly overlapChars: number;

  constructor(options?: { chunkSize?: number; overlapChars?: number }) {
    this.chunkSize = Math.max(200, options?.chunkSize ?? AI_RAG_CHUNKING_LIMITS.DEFAULT_CHUNK_SIZE_CHARS);
    this.overlapChars = Math.max(0, Math.min(300, options?.overlapChars ?? AI_RAG_CHUNKING_LIMITS.DEFAULT_CHUNK_OVERLAP_CHARS));
  }

  private computeHash(text: string, sectionRef: string): string {
    return crypto
      .createHash('sha256')
      .update(`${sectionRef}::${text}`)
      .digest('hex');
  }

  public chunkSections(params: {
    userId: mongoose.Types.ObjectId;
    fileId: mongoose.Types.ObjectId;
    conversationId?: mongoose.Types.ObjectId;
    originalFilename: string;
    format: AIFileFormat;
    extractionVersion: string;
    sections: IAIFileSection[];
  }): DocumentChunkInput[] {
    const safeFilename = sanitizeUntrustedText(params.originalFilename, 140) || 'document';
    const validSections = (params.sections || []).filter(
      (s) => typeof s?.text === 'string' && s.text.trim().length > 0
    );
    if (validSections.length === 0) return [];

    const chunks: DocumentChunkInput[] = [];
    let totalChars = 0;

    const pushChunk = (item: {
      text: string;
      pageNumber?: number;
      worksheetName?: string;
      rowStart?: number;
      rowEnd?: number;
      sectionRef: string;
    }) => {
      if (chunks.length >= AI_RAG_CHUNKING_LIMITS.MAX_CHUNKS_PER_FILE) return;
      const trimmed = item.text.trim();
      if (!trimmed) return;
      if (totalChars + trimmed.length > AI_RAG_CHUNKING_LIMITS.MAX_TOTAL_CHUNK_CHARS) {
        return;
      }
      totalChars += trimmed.length;
      chunks.push({
        userId: params.userId,
        fileId: params.fileId,
        ...(params.conversationId ? { conversationId: params.conversationId } : {}),
        originalFilename: safeFilename,
        format: params.format,
        ...(item.pageNumber !== undefined ? { pageNumber: item.pageNumber } : {}),
        ...(item.worksheetName ? { worksheetName: item.worksheetName } : {}),
        ...(item.rowStart !== undefined ? { rowStart: item.rowStart } : {}),
        ...(item.rowEnd !== undefined ? { rowEnd: item.rowEnd } : {}),
        sectionRef: item.sectionRef,
        chunkIndex: chunks.length,
        extractionVersion: params.extractionVersion,
        contentHash: this.computeHash(trimmed, item.sectionRef),
        text: trimmed,
      });
    };

    // Table-preserving chunking for CSV / XLSX: never split a row mid-line
    if (params.format === AIFileFormat.CSV || params.format === AIFileFormat.XLSX) {
      let currentLines: string[] = [];
      let currentWorksheet = validSections[0]?.worksheetName;
      let rowStart = validSections[0]?.rowNumber ?? 1;
      let rowEnd = rowStart;
      let currentLen = 0;

      const flushTableChunk = () => {
        if (currentLines.length === 0) return;
        const ref = currentWorksheet
          ? `sheet:${currentWorksheet}:rows:${rowStart}-${rowEnd}`
          : `rows:${rowStart}-${rowEnd}`;
        pushChunk({
          text: currentLines.join('\n'),
          worksheetName: currentWorksheet,
          rowStart,
          rowEnd,
          sectionRef: ref,
        });
      };

      for (let i = 0; i < validSections.length; i++) {
        const sec = validSections[i];
        const rowNum = sec.rowNumber ?? i + 1;
        const line = sec.text.trim();
        const wsChanged = sec.worksheetName !== currentWorksheet;

        if ((wsChanged || currentLen + line.length + 1 > this.chunkSize) && currentLines.length > 0) {
          flushTableChunk();
          if (wsChanged) {
            currentLines = [];
            currentLen = 0;
            currentWorksheet = sec.worksheetName;
            rowStart = rowNum;
          } else {
            // Keep last row as 1-row overlap for continuity without splitting rows
            const lastLine = currentLines[currentLines.length - 1];
            const prevRowEnd = rowEnd;
            currentLines = lastLine && lastLine.length < this.chunkSize / 2 ? [lastLine] : [];
            currentLen = currentLines.reduce((acc, l) => acc + l.length + 1, 0);
            rowStart = currentLines.length > 0 ? prevRowEnd : rowNum;
          }
        }

        currentLines.push(line);
        currentLen += line.length + 1;
        rowEnd = rowNum;
      }
      flushTableChunk();
      return chunks;
    }

    // Page-aware chunking for PDF (never cross page boundaries)
    if (params.format === AIFileFormat.PDF) {
      for (let i = 0; i < validSections.length; i++) {
        const sec = validSections[i];
        const pageNum = sec.pageNumber ?? i + 1;
        const text = sec.text.trim();
        if (text.length <= this.chunkSize) {
          pushChunk({
            text,
            pageNumber: pageNum,
            sectionRef: `page:${pageNum}:part:1`,
          });
          continue;
        }

        let offset = 0;
        let part = 1;
        while (offset < text.length) {
          const end = Math.min(text.length, offset + this.chunkSize);
          const slice = text.slice(offset, end);
          pushChunk({
            text: slice,
            pageNumber: pageNum,
            sectionRef: `page:${pageNum}:part:${part}`,
          });
          if (end >= text.length) break;
          offset = Math.max(offset + 1, end - this.overlapChars);
          part += 1;
        }
      }
      return chunks;
    }

    // Paragraph / line grouping with overlap for DOCX and TXT
    let bufferLines: string[] = [];
    let bufferLen = 0;
    let startRow = validSections[0]?.rowNumber ?? 1;
    let endRow = startRow;

    const flushTextChunk = () => {
      if (bufferLines.length === 0) return;
      pushChunk({
        text: bufferLines.join('\n'),
        rowStart: startRow,
        rowEnd: endRow,
        sectionRef: `lines:${startRow}-${endRow}`,
      });
    };

    for (let i = 0; i < validSections.length; i++) {
      const sec = validSections[i];
      const lineNum = sec.rowNumber ?? i + 1;
      const line = sec.text.trim();
      if (bufferLen + line.length + 1 > this.chunkSize && bufferLines.length > 0) {
        flushTextChunk();
        const overlapLine = bufferLines[bufferLines.length - 1];
        const keepOverlap = overlapLine && overlapLine.length <= this.overlapChars;
        bufferLines = keepOverlap ? [overlapLine] : [];
        bufferLen = bufferLines.reduce((acc, l) => acc + l.length + 1, 0);
        startRow = keepOverlap ? endRow : lineNum;
      }
      bufferLines.push(line);
      bufferLen += line.length + 1;
      endRow = lineNum;
    }
    flushTextChunk();

    return chunks;
  }
}
