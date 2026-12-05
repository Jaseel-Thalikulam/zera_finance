/**
 * WealthOS - Internal AI Maintenance & Reconciliation Endpoint (Phase 8.17.1)
 * GET / POST /api/v1/internal/cron/ai-maintenance
 *
 * Protected by server-side CRON_SECRET Bearer token using constant-time comparison
 * and an ownership-fenced atomic DB lease lock.
 */

import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { ConflictError, UnauthorizedError } from '@/lib/errors/app-error';
import { Logger } from '@/lib/utils/logger';
import { config } from '@/config';
import { extractCronAuthHeader, verifyCronSecret } from '@/lib/cron-auth';
import { AIFileService } from '@/modules/ai/files/ai-file-service';
import { DocumentIndexingService } from '@/modules/ai/rag/document-indexing-service';
import { RealtimeSessionManager } from '@/modules/ai/realtime/realtime-session-manager';
import { defaultTempAudioStorage } from '@/modules/ai/voice/temp-audio-storage';
import { AIProviderFactory } from '@/modules/ai/providers/provider-factory';
import {
  acquireMaintenanceLease,
  releaseMaintenanceLease,
} from '@/modules/ai/maintenance/cron-lease';

const MAINTENANCE_LOCK_KEY = 'cron:ai-maintenance:lock';

  async function executeMaintenanceCron(request: NextRequest) {
    const requestId = crypto.randomUUID();
    let lockAcquired = false;

    try {
      const authHeader = extractCronAuthHeader(request);
      if (!verifyCronSecret(authHeader, config.cron.secret)) {
        throw new UnauthorizedError('Invalid or missing internal scheduler authorization.');
      }

      await connectToDatabase();

      lockAcquired = await acquireMaintenanceLease(MAINTENANCE_LOCK_KEY, requestId);
      if (!lockAcquired) {
        throw new ConflictError('AI maintenance job is already running.');
      }

      const [
        fileReconciliation,
        indexingReconciliation,
        realtimeReconciliation,
        tempAudioCleaned,
      ] = await Promise.all([
        AIFileService.reconcileOrphanedAndExpiredFiles(),
        DocumentIndexingService.reconcileInterruptedIndexing(),
        RealtimeSessionManager.reconcileExpiredSessions(),
        defaultTempAudioStorage.reconcileStaleFiles().catch(() => 0),
      ]);

      Logger.info('AI maintenance reconciliation completed', {
        requestId,
        filesCleaned: fileReconciliation.cleanedCount,
        indexingCleaned: indexingReconciliation.cleanedCount,
        realtimeExpired: realtimeReconciliation.expiredCount,
        tempAudioCleaned,
      });

      return ApiResponseHandler.success({
        requestId,
        executedAt: new Date().toISOString(),
        files: fileReconciliation,
        indexing: indexingReconciliation,
        realtime: realtimeReconciliation,
        tempAudio: { cleanedCount: tempAudioCleaned },
        diagnostics: AIProviderFactory.getDiagnostics(),
      });
    } catch (error) {
      Logger.error('AI maintenance reconciliation failed', error, { requestId });
      return ApiResponseHandler.error(error);
    } finally {
      if (lockAcquired) {
        await releaseMaintenanceLease(MAINTENANCE_LOCK_KEY, requestId).catch(() => undefined);
      }
    }
  }

  export async function GET(request: NextRequest) {
    return executeMaintenanceCron(request);
  }

  export async function POST(request: NextRequest) {
    return executeMaintenanceCron(request);
  }
