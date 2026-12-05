/**
 * WealthOS - Internal Scheduler Execution Endpoint
 * GET / POST /api/v1/internal/cron/recurring
 *
 * Protected by server-side CRON_SECRET Bearer token using constant-time comparison.
 * Supports Vercel Cron (GET) and external schedulers (POST).
 */

import { NextRequest } from 'next/server';
import { connectToDatabase } from '@/lib/mongodb';
import { RecurringService } from '@/services/recurring-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { UnauthorizedError } from '@/lib/errors/app-error';
import { config } from '@/config';
import { extractCronAuthHeader, verifyCronSecret } from '@/lib/cron-auth';

    async function executeRecurringCron(request: NextRequest, maxBatchSize: number) {
      const authHeader = extractCronAuthHeader(request);
      if (!verifyCronSecret(authHeader, config.cron.secret)) {
        throw new UnauthorizedError('Invalid or missing internal scheduler authorization.');
      }

        await connectToDatabase();
        const summary = await RecurringService.processDueRecurrences({ maxBatchSize });

        return ApiResponseHandler.success({
          executedAt: new Date().toISOString(),
          ...summary,
        });
      }

      export async function GET(request: NextRequest) {
        try {
          const param = request.nextUrl.searchParams.get('maxBatchSize');
          const parsed = param ? Number(param) : 50;
          const maxBatchSize = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 200) : 50;
          return await executeRecurringCron(request, maxBatchSize);
        } catch (error) {
          return ApiResponseHandler.error(error);
        }
      }

      export async function POST(request: NextRequest) {
        try {
          const body = await request.json().catch(() => ({}));
          const maxBatchSize = typeof body?.maxBatchSize === 'number' ? body.maxBatchSize : 50;
          return await executeRecurringCron(request, maxBatchSize);
        } catch (error) {
          return ApiResponseHandler.error(error);
        }
      }
