/**
 * WealthOS - Audit Logging Service
 * Records immutable audit entries for state modifications, transfers, and imports.
 */

import mongoose from 'mongoose';
import { AuditAction, AuditEntityType } from '@/types/enums';
import { AuditLog } from '@/models';
import { Logger } from '@/lib/utils/logger';

export interface AuditLogOptions {
  userId: string | mongoose.Types.ObjectId;
  entityType: AuditEntityType;
  entityId: string | mongoose.Types.ObjectId;
  action: AuditAction;
  previousValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
  session?: mongoose.ClientSession;
}

export class AuditService {
  /**
   * Logs an audit record asynchronously without blocking non-critical execution paths.
   */
  public static async log(options: AuditLogOptions): Promise<void> {
    try {
      await AuditLog.create(
        [
          {
            userId: new mongoose.Types.ObjectId(options.userId.toString()),
            entityType: options.entityType,
            entityId: new mongoose.Types.ObjectId(options.entityId.toString()),
            action: options.action,
            previousValues: options.previousValues,
            newValues: options.newValues,
            ipAddress: options.ipAddress,
            userAgent: options.userAgent,
            createdAt: new Date(),
          },
        ],
        { session: options.session }
      );
    } catch (error) {
      // Audit log creation failure should be logged with high priority
      Logger.error('Failed to write audit log entry', error, {
        entityType: options.entityType,
        entityId: options.entityId.toString(),
        action: options.action,
      });
    }
  }
}
