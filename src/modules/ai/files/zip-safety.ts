/**
 * WealthOS - Pre-Decompression ZIP Archive Safety Inspector (Phase 8.7.2)
 * Inspects raw ZIP End-of-Central-Directory and Central Directory headers BEFORE
 * any decompression occurs so ZIP bombs, path traversals, duplicate entries,
 * encrypted entries, and oversized archives are rejected in O(CD) memory/time.
 */

import { BadRequestError } from '@/lib/errors/app-error';
import { AI_FILE_LIMITS } from './ai-file-validator';

const EOCD_SIGNATURE = 0x06054b50;
const CD_HEADER_SIGNATURE = 0x02014b50;

export interface ZipInspectionSummary {
  entryCount: number;
  totalDeclaredUncompressedBytes: number;
  entryNames: string[];
}

export function inspectZipArchiveSafety(
  buffer: Buffer,
  options: { requiredEntry?: string } = {}
): ZipInspectionSummary {
  if (buffer.length < 22) {
    throw new BadRequestError('Invalid DOCX archive: file too small.');
  }
  if (buffer.length > AI_FILE_LIMITS.MAX_FILE_SIZE_BYTES) {
    throw new BadRequestError('DOCX archive exceeds maximum compressed upload size.');
  }

  // Locate End of Central Directory (EOCD) within trailing 65,557 bytes
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new BadRequestError('Invalid DOCX archive: missing ZIP end-of-central-directory record.');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new BadRequestError('ZIP64 archives are not supported.');
  }

  if (totalEntries > AI_FILE_LIMITS.MAX_ZIP_ENTRIES) {
    throw new BadRequestError(
      `DOCX archive contains ${totalEntries} entries, exceeding the maximum allowed limit of ${AI_FILE_LIMITS.MAX_ZIP_ENTRIES}.`
    );
  }

  if (cdOffset + cdSize > eocdOffset) {
    throw new BadRequestError('Invalid DOCX archive: central directory bounds are corrupt.');
  }

  const seenEntries = new Set<string>();
  let totalDeclaredUncompressedBytes = 0;
  let cursor = cdOffset;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > eocdOffset) {
      throw new BadRequestError('Invalid DOCX archive: truncated central directory entry.');
    }

    const sig = buffer.readUInt32LE(cursor);
    if (sig !== CD_HEADER_SIGNATURE) {
      throw new BadRequestError('Invalid DOCX archive: corrupt central directory header.');
    }

    const flags = buffer.readUInt16LE(cursor + 8);
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const externalAttrs = buffer.readUInt32LE(cursor + 38);

    const headerEnd = cursor + 46 + nameLen + extraLen + commentLen;
    if (headerEnd > eocdOffset) {
      throw new BadRequestError('Invalid DOCX archive: entry metadata exceeds directory bounds.');
    }

    const entryName = buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor = headerEnd;

    // 1. Encrypted entry check
    if ((flags & 0x0001) !== 0) {
      throw new BadRequestError('Encrypted DOCX archives are not supported.');
    }

    // 2. Only STORE (0) or DEFLATE (8) allowed
    if (compressionMethod !== 0 && compressionMethod !== 8) {
      throw new BadRequestError(`Unsupported ZIP compression method (${compressionMethod}).`);
    }

    // 3. Symlink check (Unix mode 0120000 in upper 16 bits)
    const unixMode = (externalAttrs >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      throw new BadRequestError('DOCX archive contains disallowed symbolic link entries.');
    }

    // 4. Path traversal / unsafe entry name check
    if (
      !entryName ||
      entryName.includes('..') ||
      entryName.startsWith('/') ||
      entryName.includes('\\') ||
      entryName.includes(':') ||
      entryName.includes('\0')
    ) {
      throw new BadRequestError('DOCX archive contains unsafe path traversal entries.');
    }

    // 5. Duplicate entry check
    if (seenEntries.has(entryName)) {
      throw new BadRequestError(`DOCX archive contains suspicious duplicate entry "${entryName}".`);
    }
    seenEntries.add(entryName);

    // 6. Individual & aggregate uncompressed size bounds (pre-decompression)
    if (uncompressedSize > AI_FILE_LIMITS.MAX_DOCX_ENTRY_UNCOMPRESSED_BYTES) {
      throw new BadRequestError(
        `DOCX entry "${entryName}" exceeds maximum individual uncompressed size limit.`
      );
    }

    totalDeclaredUncompressedBytes += uncompressedSize;
    if (totalDeclaredUncompressedBytes > AI_FILE_LIMITS.MAX_DOCX_UNCOMPRESSED_BYTES) {
      throw new BadRequestError(
        'DOCX archive aggregate uncompressed size exceeds maximum allowed limit.'
      );
    }

    // 7. Declared compression ratio check (pre-decompression)
    if (
      uncompressedSize > 65536 &&
      (compressedSize === 0 ||
        uncompressedSize / compressedSize > AI_FILE_LIMITS.MAX_ZIP_COMPRESSION_RATIO)
    ) {
      throw new BadRequestError('DOCX archive exceeds safe compression ratio limits.');
    }
  }

  if (options.requiredEntry && !seenEntries.has(options.requiredEntry)) {
    throw new BadRequestError(`Invalid DOCX file: missing ${options.requiredEntry}.`);
  }

  return {
    entryCount: seenEntries.size,
    totalDeclaredUncompressedBytes,
    entryNames: Array.from(seenEntries),
  };
}
