/**
 * WealthOS - AI Action Payload Integrity & Versioning (Phase 8.4)
 * Guarantees proposal payload immutability between proposal creation, user approval, and execution.
 */

import crypto from 'node:crypto';
import { AIActionType } from '@/types/enums';
import { ConflictError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const val = record[key];
      if (val !== undefined) {
        sorted[key] = canonicalize(val);
      }
    }
    return sorted;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return value;
}

export class ActionIntegrity {
  static computePayloadHash(params: {
    actionType: AIActionType;
    version: number;
    payload: Record<string, unknown>;
  }): string {
    const canonical = JSON.stringify(
      canonicalize({
        actionType: params.actionType,
        version: params.version,
        payload: params.payload,
      })
    );
    return crypto.createHash('sha256').update(canonical).digest('hex');
  }

  static assertIntegrity(params: {
    actionType: AIActionType;
    version: number;
    expectedVersion?: number;
    payload: Record<string, unknown>;
    storedHash: string;
  }): void {
    if (
      typeof params.expectedVersion === 'number' &&
      params.version !== params.expectedVersion
    ) {
      throw new ConflictError(ResponseMessages.AI_ACTION_INTEGRITY_MISMATCH);
    }

    const computed = this.computePayloadHash({
      actionType: params.actionType,
      version: params.version,
      payload: params.payload,
    });

    if (computed !== params.storedHash) {
      throw new ConflictError(ResponseMessages.AI_ACTION_INTEGRITY_MISMATCH);
    }
  }
}
