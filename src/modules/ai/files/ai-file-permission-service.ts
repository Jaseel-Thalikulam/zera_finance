/**
 * WealthOS - AI File Ownership & Permission Service (Phase 8.7 / 8.7.1)
 */

import mongoose from 'mongoose';
import { NotFoundError, ValidationError } from '@/lib/errors/app-error';
import { AIFile, AIFileDocument } from './ai-file.model';
import {
  AIMalwareScanStatus,
  READABLE_FILE_STATUSES,
  resolveFileSecurityPolicy,
} from './ai-file-validator';

export interface AIFilePermissionOptions {
  requireMalwareScan?: boolean;
}

export class AIFilePermissionService {
  private static buildAllowedScanFilter(
    options?: AIFilePermissionOptions
  ): AIMalwareScanStatus | { $in: AIMalwareScanStatus[] } {
    const policy = resolveFileSecurityPolicy(options);
    return policy.requireMalwareScan
      ? 'CLEAN'
      : { $in: ['CLEAN', 'NOT_CONFIGURED'] as AIMalwareScanStatus[] };
  }

  public static async assertOwnership(
    userId: string | mongoose.Types.ObjectId,
    fileId: string,
    options?: AIFilePermissionOptions
  ): Promise<AIFileDocument> {
    if (!mongoose.Types.ObjectId.isValid(fileId)) {
      throw new ValidationError('Invalid file ID.');
    }

    const now = new Date();
    const doc = await AIFile.findOne({
      _id: fileId,
      userId,
      status: { $in: [...READABLE_FILE_STATUSES] },
      scanStatus: this.buildAllowedScanFilter(options),
      retentionExpiresAt: { $gt: now },
    });
    if (!doc) {
      throw new NotFoundError('AI file attachment not found, expired, or access denied.');
    }
    return doc;
  }

  public static async getOwnedFiles(
    userId: string | mongoose.Types.ObjectId,
    fileIds: string[],
    options?: AIFilePermissionOptions
  ): Promise<AIFileDocument[]> {
    if (fileIds.length === 0) return [];
    const uniqueIds = Array.from(new Set(fileIds));
    for (const id of uniqueIds) {
      if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new ValidationError(`Invalid file ID: ${id}`);
      }
    }

    const now = new Date();
    const docs = await AIFile.find({
      _id: { $in: uniqueIds },
      userId,
      status: { $in: [...READABLE_FILE_STATUSES] },
      scanStatus: this.buildAllowedScanFilter(options),
      retentionExpiresAt: { $gt: now },
    });

    if (docs.length !== uniqueIds.length) {
      throw new NotFoundError(
        'One or more attached files were not found, expired, or access denied.'
      );
    }

    return docs;
  }
}
