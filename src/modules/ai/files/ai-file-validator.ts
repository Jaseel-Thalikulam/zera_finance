/**
 * WealthOS - AI File Upload Validator & Malware Scan Hook (Phase 8.7)
 * Enforces file size, magic-byte signatures, safe filenames, and per-user quotas.
 */

import path from 'node:path';
import { AIFileFormat, AIFileStatus } from '@/types/enums';
import { BadRequestError } from '@/lib/errors/app-error';

export const READABLE_FILE_STATUSES = [
  AIFileStatus.READY,
  AIFileStatus.INDEXING,
  AIFileStatus.INDEXED,
  AIFileStatus.INDEX_FAILED,
] as const;

export const AI_FILE_LIMITS = {
  MAX_FILE_SIZE_BYTES: 10 * 1024 * 1024, // 10 MB
  MAX_ATTACHMENTS_PER_MESSAGE: 5,
  MAX_ACTIVE_FILES_PER_USER: 50,
  MAX_TOTAL_BYTES_PER_USER: 100 * 1024 * 1024, // 100 MB
  MAX_EXTRACTED_CHARS_PER_FILE: 60000,
  MAX_PDF_PAGES: 100,
  MAX_ZIP_ENTRIES: 200,
  MAX_DOCX_ENTRY_UNCOMPRESSED_BYTES: 5 * 1024 * 1024, // 5 MB
  MAX_DOCX_UNCOMPRESSED_BYTES: 10 * 1024 * 1024, // 10 MB
  MAX_ZIP_COMPRESSION_RATIO: 100,
  EXTRACTION_TIMEOUT_MS: 10000,
  MAX_CONCURRENT_EXTRACTIONS_PER_USER: 3,
  STALE_EXTRACTION_MS: 15 * 60 * 1000, // 15 minutes
  RETENTION_DAYS: 30,
} as const;

export type AIMalwareScanStatus = 'NOT_CONFIGURED' | 'CLEAN' | 'INFECTED' | 'SCAN_ERROR';

export interface MalwareScanResult {
  status: AIMalwareScanStatus;
  reason?: string;
  engine?: string;
}

export interface IMalwareScanner {
  scanBuffer(buffer: Buffer, format: AIFileFormat): Promise<MalwareScanResult>;
}

export interface AIFileSecurityPolicy {
  requireMalwareScan: boolean;
}

export function resolveFileSecurityPolicy(override?: {
  requireMalwareScan?: boolean;
}): AIFileSecurityPolicy {
  if (override?.requireMalwareScan !== undefined) {
    return { requireMalwareScan: override.requireMalwareScan };
  }
  const envRequired = process.env.AI_FILE_REQUIRE_MALWARE_SCAN === 'true';
  const prodDefault =
    process.env.NODE_ENV === 'production' &&
    process.env.AI_FILE_ALLOW_UNSCANNED_UPLOADS !== 'true';
  return {
    requireMalwareScan: envRequired || prodDefault,
  };
}

/**
 * Explicit unconfigured scanner: never returns CLEAN or clean: true when no AV engine is wired.
 */
export class DefaultMalwareScanner implements IMalwareScanner {
  async scanBuffer(): Promise<MalwareScanResult> {
    return {
      status: 'NOT_CONFIGURED',
      reason: 'No antivirus scanner is configured.',
    };
  }
}

export class AIFileValidator {
  public static sanitizeFilename(rawName: string): string {
    const base = path.basename(String(rawName || 'document.txt')).replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, '_').trim();
    return (base || 'document.txt').slice(0, 120);
  }

  public static validateAndDetectFormat(
    buffer: Buffer,
    rawFileName: string,
    mimeType?: string
  ): { format: AIFileFormat; safeFilename: string; normalizedMime: string } {
    if (!buffer || buffer.length === 0) {
      throw new BadRequestError('Uploaded file is empty.');
    }

    if (buffer.length > AI_FILE_LIMITS.MAX_FILE_SIZE_BYTES) {
      throw new BadRequestError('Uploaded file exceeds maximum allowed size of 10MB.');
    }

    const safeFilename = this.sanitizeFilename(rawFileName);
    const ext = safeFilename.split('.').pop()?.toLowerCase() ?? '';

    const normalizedRawMime = mimeType?.split(';')[0].trim().toLowerCase();
    const ALLOWED_UPLOAD_MIMES = new Set([
      'application/octet-stream',
      'application/pdf',
      'text/csv',
      'application/csv',
      'text/plain',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ]);
    if (normalizedRawMime && !ALLOWED_UPLOAD_MIMES.has(normalizedRawMime)) {
      if (normalizedRawMime.includes('ms-excel')) {
        throw new BadRequestError(
          'Legacy .xls binary format is not supported for security reasons. Please export as .xlsx or .csv.'
        );
      }
      throw new BadRequestError(`Unsupported MIME type "${normalizedRawMime}".`);
    }

    const isPdfMagic = buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    const isZipMagic =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07);
    const isOle2Magic =
      buffer.length >= 8 &&
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0 &&
      buffer[4] === 0xa1 &&
      buffer[5] === 0xb1 &&
      buffer[6] === 0x1a &&
      buffer[7] === 0xe1;

    if (ext === 'xls' || isOle2Magic || mimeType?.includes('ms-excel')) {
      throw new BadRequestError(
        'Legacy .xls binary format is not supported for security reasons. Please export as .xlsx or .csv.'
      );
    }

    if (ext === 'pdf' || mimeType === 'application/pdf') {
      if (!isPdfMagic) {
        throw new BadRequestError('Invalid PDF file signature.');
      }
      return {
        format: AIFileFormat.PDF,
        safeFilename,
        normalizedMime: 'application/pdf',
      };
    }

    if (ext === 'xlsx' || mimeType?.includes('spreadsheetml')) {
      if (!isZipMagic) {
        throw new BadRequestError('Invalid XLSX file signature.');
      }
      return {
        format: AIFileFormat.XLSX,
        safeFilename,
        normalizedMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      };
    }

    if (ext === 'docx' || mimeType?.includes('wordprocessingml')) {
      if (!isZipMagic) {
        throw new BadRequestError('Invalid DOCX file signature.');
      }
      return {
        format: AIFileFormat.DOCX,
        safeFilename,
        normalizedMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      };
    }

    if (ext === 'csv' || mimeType?.includes('csv')) {
      if (isZipMagic || isPdfMagic || buffer.subarray(0, 1024).includes(0x00)) {
        throw new BadRequestError('Invalid CSV file: binary content detected.');
      }
      return {
        format: AIFileFormat.CSV,
        safeFilename,
        normalizedMime: 'text/csv',
      };
    }

    if (ext === 'txt' || mimeType === 'text/plain') {
      if (isZipMagic || isPdfMagic || buffer.subarray(0, 1024).includes(0x00)) {
        throw new BadRequestError('Invalid TXT file: binary content detected.');
      }
      return {
        format: AIFileFormat.TXT,
        safeFilename,
        normalizedMime: 'text/plain',
      };
    }

    throw new BadRequestError(
      'Unsupported file format. Supported formats are PDF, CSV, XLSX, DOCX, and TXT.'
    );
  }
}
