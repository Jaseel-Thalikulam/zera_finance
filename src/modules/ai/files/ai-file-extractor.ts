/**
 * WealthOS - AI Document Extraction & Provenance Pipeline (Phase 8.7 / 8.7.1)
 * Extracts normalized, provenance-tagged sections from PDF, CSV, XLSX, DOCX, and TXT files.
 * Enforces ZIP-bomb bounds, XXE rejection, PDF page/time limits, and strict UTF-8 validation.
 */

import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { AIFileFormat } from '@/types/enums';
import { BadRequestError, ServiceUnavailableError } from '@/lib/errors/app-error';
import { StatementParser } from '@/services/statement-parser';
import { sanitizeUntrustedText } from '@/modules/ai/prompts/system-prompt';
import type { IAIFileSection } from './ai-file.model';
import { AI_FILE_LIMITS } from './ai-file-validator';
import { inspectZipArchiveSafety } from './zip-safety';

export interface ExtractionResult {
  extractionMethod: string;
  sections: IAIFileSection[];
}

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

async function readZipEntryBounded(
  entry: JSZip.JSZipObject,
  maxBytes: number
): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const stream = entry.nodeStream('nodebuffer');
    stream.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        settled = true;
        (stream as unknown as { destroy?: () => void }).destroy?.();
        reject(
          new BadRequestError(
            `DOCX decompressed content exceeds maximum allowed limit (${maxBytes} bytes).`
          )
        );
        return;
      }
      chunks.push(chunk);
    });
    stream.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks).toString('utf8'));
      }
    });
    stream.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

export class AIFileExtractor {
  public static async extract(
    buffer: Buffer,
    format: AIFileFormat,
    safeFilename: string,
    mimeType: string
  ): Promise<ExtractionResult> {
    const timeoutPromise = new Promise<never>((_, reject) => {
      const t = setTimeout(() => {
        reject(new ServiceUnavailableError('Document extraction timed out.'));
      }, AI_FILE_LIMITS.EXTRACTION_TIMEOUT_MS);
      if (t.unref) t.unref();
    });

    return Promise.race([
      this.extractInternal(buffer, format, safeFilename, mimeType),
      timeoutPromise,
    ]);
  }

  private static async extractInternal(
    buffer: Buffer,
    format: AIFileFormat,
    safeFilename: string,
    mimeType: string
  ): Promise<ExtractionResult> {
    switch (format) {
      case AIFileFormat.PDF:
        return this.extractPdf(buffer);
      case AIFileFormat.CSV:
        return this.extractCsv(buffer, safeFilename, mimeType);
      case AIFileFormat.XLSX:
        return this.extractXlsx(buffer, safeFilename, mimeType);
      case AIFileFormat.DOCX:
        return this.extractDocx(buffer);
      case AIFileFormat.TXT:
        return this.extractTxt(buffer);
    }
  }

  private static async extractPdf(buffer: Buffer): Promise<ExtractionResult> {
    if (typeof (globalThis as { DOMMatrix?: unknown }).DOMMatrix === 'undefined') {
      (globalThis as unknown as { DOMMatrix: unknown }).DOMMatrix = class DOMMatrixPolyfill {
        a = 1;
        b = 0;
        c = 0;
        d = 1;
        e = 0;
        f = 0;
        m11 = 1;
        m12 = 0;
        m13 = 0;
        m14 = 0;
        m21 = 0;
        m22 = 1;
        m23 = 0;
        m24 = 0;
        m31 = 0;
        m32 = 0;
        m33 = 1;
        m34 = 0;
        m41 = 0;
        m42 = 0;
        m43 = 0;
        m44 = 1;
        is2D = true;
        isIdentity = true;
        multiply() {
          return new DOMMatrixPolyfill();
        }
        translate() {
          return new DOMMatrixPolyfill();
        }
        scale() {
          return new DOMMatrixPolyfill();
        }
        inverse() {
          return new DOMMatrixPolyfill();
        }
      };
    }

    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: buffer });
    let textResult;
    try {
      textResult = await parser.getText();
    } catch {
      throw new BadRequestError(
        'Failed to parse PDF document. The file may be corrupt or password-protected.'
      );
    } finally {
      await parser.destroy().catch(() => undefined);
    }

    const totalPages = textResult.total ?? textResult.pages?.length ?? 0;
    if (totalPages > AI_FILE_LIMITS.MAX_PDF_PAGES) {
      throw new BadRequestError(
        `PDF contains ${totalPages} pages, exceeding the maximum allowed limit of ${AI_FILE_LIMITS.MAX_PDF_PAGES}.`
      );
    }

    const sections: IAIFileSection[] = [];
    let totalChars = 0;

    for (const page of textResult.pages ?? []) {
      const cleaned = sanitizeUntrustedText(page.text, 4000);
      if (!cleaned) continue;
      if (totalChars + cleaned.length > AI_FILE_LIMITS.MAX_EXTRACTED_CHARS_PER_FILE) {
        break;
      }
      totalChars += cleaned.length;
      sections.push({
        pageNumber: page.num,
        text: cleaned,
      });
    }

    if (sections.length === 0) {
      throw new BadRequestError(
        'PDF contains no extractable text. Scanned image-only PDFs require OCR and are not currently supported.'
      );
    }

    return {
      extractionMethod: 'pdf-parse:v2',
      sections,
    };
  }

  private static async extractCsv(
    buffer: Buffer,
    safeFilename: string,
    mimeType: string
  ): Promise<ExtractionResult> {
    const parsed = await StatementParser.parseFileBuffer(buffer, safeFilename, mimeType);
    const sections: IAIFileSection[] = [];
    let totalChars = 0;

    parsed.rows.forEach((row, idx) => {
      const line = Object.entries(row)
        .filter(([, v]) => Boolean(v))
        .map(([k, v]) => `${k}: ${v}`)
        .join(' | ');
      const cleaned = sanitizeUntrustedText(line, 1000);
      if (!cleaned) return;
      if (totalChars + cleaned.length > AI_FILE_LIMITS.MAX_EXTRACTED_CHARS_PER_FILE) {
        return;
      }
      totalChars += cleaned.length;
      sections.push({
        rowNumber: idx + 1,
        text: cleaned,
      });
    });

    return {
      extractionMethod: 'statement-parser:csv',
      sections,
    };
  }

  private static async extractXlsx(
    buffer: Buffer,
    safeFilename: string,
    mimeType: string
  ): Promise<ExtractionResult> {
    const [parsed, wb] = await Promise.all([
      StatementParser.parseFileBuffer(buffer, safeFilename, mimeType),
      (async () => {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
        return workbook;
      })(),
    ]);

    const worksheetName = wb.worksheets[0]?.name || 'Sheet1';
    const sections: IAIFileSection[] = [];
    let totalChars = 0;

    parsed.rows.forEach((row, idx) => {
      const line = Object.entries(row)
        .filter(([, v]) => Boolean(v))
        .map(([k, v]) => `${k}: ${v}`)
        .join(' | ');
      const cleaned = sanitizeUntrustedText(line, 1000);
      if (!cleaned) return;
      if (totalChars + cleaned.length > AI_FILE_LIMITS.MAX_EXTRACTED_CHARS_PER_FILE) {
        return;
      }
      totalChars += cleaned.length;
      sections.push({
        worksheetName,
        rowNumber: idx + 1,
        text: cleaned,
      });
    });

    return {
      extractionMethod: 'exceljs:statement-parser',
      sections,
    };
  }

  private static async extractDocx(buffer: Buffer): Promise<ExtractionResult> {
    // Pre-decompression Central Directory inspection before loading archive into JSZip
    inspectZipArchiveSafety(buffer, { requiredEntry: 'word/document.xml' });

    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(buffer);
    } catch {
      throw new BadRequestError('Failed to open DOCX archive.');
    }

    const docFile = zip.file('word/document.xml');
    if (!docFile) {
      throw new BadRequestError('Invalid DOCX file: missing word/document.xml.');
    }

    const xml = await readZipEntryBounded(
      docFile,
      AI_FILE_LIMITS.MAX_DOCX_ENTRY_UNCOMPRESSED_BYTES
    );

    const xmlByteLength = Buffer.byteLength(xml, 'utf8');
    if (
      buffer.length > 0 &&
      xmlByteLength / buffer.length > AI_FILE_LIMITS.MAX_ZIP_COMPRESSION_RATIO &&
      xmlByteLength > 1024 * 1024
    ) {
      throw new BadRequestError('DOCX archive exceeds safe compression ratio limits.');
    }

    // XXE & external entity/stylesheet protection
    if (/<!DOCTYPE\b|<!ENTITY\b|<\?xml-stylesheet\b/i.test(xml)) {
      throw new BadRequestError('DOCX XML contains disallowed DOCTYPE, ENTITY, or stylesheet declarations.');
    }

    const paragraphs = xml
      .split(/<\/w:p>/g)
      .map((p) =>
        decodeXmlEntities(p.replace(/<[^>]+>/g, ' '))
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter((p) => p.length > 0);

    if (paragraphs.length === 0) {
      throw new BadRequestError('DOCX document contains no readable text.');
    }

    const sections: IAIFileSection[] = [];
    let totalChars = 0;
    paragraphs.forEach((p, idx) => {
      const cleaned = sanitizeUntrustedText(p, 1500);
      if (!cleaned) return;
      if (totalChars + cleaned.length > AI_FILE_LIMITS.MAX_EXTRACTED_CHARS_PER_FILE) {
        return;
      }
      totalChars += cleaned.length;
      sections.push({
        rowNumber: idx + 1,
        text: cleaned,
      });
    });

    return {
      extractionMethod: 'jszip:docx-xml',
      sections,
    };
  }

  private static extractTxt(buffer: Buffer): ExtractionResult {
    if (buffer.includes(0x00)) {
      throw new BadRequestError('Text file contains invalid null bytes.');
    }

    let rawText: string;
    try {
      rawText = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
    } catch {
      throw new BadRequestError('Text file is not valid UTF-8 encoded text.');
    }

    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length === 0) {
      throw new BadRequestError('Text file is empty.');
    }

    const sections: IAIFileSection[] = [];
    let totalChars = 0;
    lines.forEach((l, idx) => {
      const cleaned = sanitizeUntrustedText(l, 1500);
      if (!cleaned) return;
      if (totalChars + cleaned.length > AI_FILE_LIMITS.MAX_EXTRACTED_CHARS_PER_FILE) {
        return;
      }
      totalChars += cleaned.length;
      sections.push({
        rowNumber: idx + 1,
        text: cleaned,
      });
    });

    return {
      extractionMethod: 'utf8:text',
      sections,
    };
  }
}
