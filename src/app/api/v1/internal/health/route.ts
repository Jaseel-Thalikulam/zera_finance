/**
 * WealthOS - Operational Liveness & Dependency Readiness Endpoint (Phase 8.17)
 * GET /api/v1/internal/health
 *
 * - `?mode=liveness`: Fast zero-dependency process liveness probe.
 * - Default readiness: Verifies MongoDB connectivity cleanly.
 * - Authenticated (`Authorization: Bearer $CRON_SECRET`): Includes safe AI, storage,
 *   malware scanner, scheduler, and production environment audit diagnostics (zero secrets).
 */

import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { HttpStatus } from '@/lib/constants/http-status';
import { config, validateProductionEnvironment } from '@/config';
import { verifyCronSecret } from '@/lib/cron-auth';
import { AIProviderFactory } from '@/modules/ai/providers/provider-factory';

export async function GET(request: NextRequest) {
  const requestId = crypto.randomUUID();
  const mode = request.nextUrl.searchParams.get('mode');

  if (mode === 'liveness') {
    return ApiResponseHandler.success({
      requestId,
      status: 'alive',
      timestamp: new Date().toISOString(),
    });
  }

  const startedAt = Date.now();
  let dbConnected = false;
  let dbLatencyMs: number | null = null;

  try {
    await connectToDatabase();
    if (mongoose.connection.db) {
      await mongoose.connection.db.admin().ping();
      dbConnected = true;
      dbLatencyMs = Date.now() - startedAt;
    }
  } catch {
    dbConnected = false;
  }

  const authHeader = request.headers.get('authorization');
  const authorized = verifyCronSecret(authHeader, config.cron.secret);

  const readinessStatus = dbConnected
    ? HttpStatus.OK
    : HttpStatus.SERVICE_UNAVAILABLE;

  if (!authorized) {
    return ApiResponseHandler.success(
      {
        requestId,
        status: dbConnected ? 'healthy' : 'degraded',
        database: dbConnected ? 'connected' : 'disconnected',
        timestamp: new Date().toISOString(),
      },
      readinessStatus
    );
  }

  const envAudit = validateProductionEnvironment();

  return ApiResponseHandler.success(
    {
      requestId,
      status: dbConnected ? 'healthy' : 'degraded',
      database: {
        connected: dbConnected,
        latencyMs: dbLatencyMs,
      },
      diagnostics: AIProviderFactory.getDiagnostics(),
      scheduler: {
        cronSecretConfigured: Boolean(config.cron.secret),
      },
      productionEnvAudit: {
        valid: envAudit.valid,
        errorCount: envAudit.errors.length,
        warningCount: envAudit.warnings.length,
        checks: envAudit.checks,
      },
      timestamp: new Date().toISOString(),
    },
    readinessStatus
  );
}
