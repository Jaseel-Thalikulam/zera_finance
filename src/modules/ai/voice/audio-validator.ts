/**
 * WealthOS - Audio Upload Validator (Phase 8.8)
 * Validates audio MIME types, magic-byte container signatures, size, and duration limits.
 */

import path from 'node:path';
import { BadRequestError } from '@/lib/errors/app-error';

export const AI_VOICE_LIMITS = {
  MAX_AUDIO_BYTES: 10 * 1024 * 1024, // 10 MB
  MAX_RECORDING_DURATION_SECONDS: 120, // 2 minutes
  MAX_TTS_TEXT_CHARS: 4000,
  MAX_VOICE_REQUESTS_PER_MINUTE: 15,
  MAX_CONCURRENT_VOICE_REQUESTS_PER_USER: 2,
  PROVIDER_TIMEOUT_MS: 25000,
  TTS_DEDUPE_TTL_MS: 60 * 1000, // 1 minute
} as const;

export const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/flac',
]);

export interface ValidatedAudioInput {
  normalizedMime: string;
  safeFilename: string;
  extension: string;
  sizeBytes: number;
  durationSeconds?: number;
}

function hasEbmlMagic(buf: Buffer): boolean {
  return (
    buf.length >= 4 &&
    buf[0] === 0x1a &&
    buf[1] === 0x45 &&
    buf[2] === 0xdf &&
    buf[3] === 0xa3
  );
}

function hasOggMagic(buf: Buffer): boolean {
  return buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS';
}

function hasWavMagic(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  );
}

function hasMp3Magic(buf: Buffer): boolean {
  if (buf.length < 3) return false;
  const isId3 = buf.subarray(0, 3).toString('ascii') === 'ID3';
  const isFrameSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
  return isId3 || isFrameSync;
}

function hasMp4Magic(buf: Buffer): boolean {
  return buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
}

function hasFlacMagic(buf: Buffer): boolean {
  return buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'fLaC';
}

export class AudioValidator {
  public static sanitizeFilename(rawName: string): string {
    const base = path
      .basename(String(rawName || 'recording.webm'))
      .replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, '_')
      .trim();
    return (base || 'recording.webm').slice(0, 120);
  }

  public static normalizeMime(rawMime?: string): string {
    return (rawMime || '').split(';')[0].trim().toLowerCase();
  }

  public static validateAudioUpload(params: {
    buffer: Buffer;
    mimeType?: string;
    fileName?: string;
    durationSeconds?: number;
  }): ValidatedAudioInput {
    const { buffer, mimeType, fileName, durationSeconds } = params;

    if (!buffer || buffer.length === 0) {
      throw new BadRequestError('Audio recording is empty.');
    }

    if (buffer.length > AI_VOICE_LIMITS.MAX_AUDIO_BYTES) {
      throw new BadRequestError(
        `Audio recording exceeds maximum allowed size of ${Math.round(
          AI_VOICE_LIMITS.MAX_AUDIO_BYTES / (1024 * 1024)
        )}MB.`
      );
    }

    if (durationSeconds !== undefined) {
      if (
        !Number.isFinite(durationSeconds) ||
        durationSeconds <= 0 ||
        durationSeconds > AI_VOICE_LIMITS.MAX_RECORDING_DURATION_SECONDS
      ) {
        throw new BadRequestError(
          `Recording duration must be between 1 and ${AI_VOICE_LIMITS.MAX_RECORDING_DURATION_SECONDS} seconds.`
        );
      }
    }

    const normalizedMime = this.normalizeMime(mimeType);
    if (!normalizedMime || !ALLOWED_AUDIO_MIMES.has(normalizedMime)) {
      throw new BadRequestError(
        `Unsupported audio MIME type "${normalizedMime || 'unknown'}".`
      );
    }

    const safeFilename = this.sanitizeFilename(fileName || 'recording.webm');

    let signatureOk = false;
    let extension = 'bin';
    if (normalizedMime === 'audio/webm') {
      signatureOk = hasEbmlMagic(buffer);
      extension = 'webm';
    } else if (normalizedMime === 'audio/ogg') {
      signatureOk = hasOggMagic(buffer);
      extension = 'ogg';
    } else if (normalizedMime === 'audio/wav' || normalizedMime === 'audio/x-wav') {
      signatureOk = hasWavMagic(buffer);
      extension = 'wav';
    } else if (normalizedMime === 'audio/mpeg' || normalizedMime === 'audio/mp3') {
      signatureOk = hasMp3Magic(buffer);
      extension = 'mp3';
    } else if (
      normalizedMime === 'audio/mp4' ||
      normalizedMime === 'audio/m4a' ||
      normalizedMime === 'audio/x-m4a'
    ) {
      signatureOk = hasMp4Magic(buffer);
      extension = 'm4a';
    } else if (normalizedMime === 'audio/flac') {
      signatureOk = hasFlacMagic(buffer);
      extension = 'flac';
    }

    if (!signatureOk) {
      throw new BadRequestError(
        `Invalid audio file signature for declared type "${normalizedMime}".`
      );
    }

    return {
      normalizedMime,
      safeFilename,
      extension,
      sizeBytes: buffer.length,
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    };
  }
}
