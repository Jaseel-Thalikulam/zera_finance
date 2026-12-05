/**
 * WealthOS - User-Scoped AI Usage & Operational Readiness Endpoint (Phase 8.15)
 * GET /api/v1/ai/usage
 *
 * Returns authenticated user's own token consumption, estimated costs, rate-limit status,
 * recent failure classifications, and safe provider/realtime/embedding readiness.
 * Never exposes API keys, raw headers, or cross-user usage data.
 */

import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { AIUsageService } from '@/services/ai-usage-service';
import { AIProviderFactory } from '@/modules/ai/providers/provider-factory';
import { AIModelCatalog } from '@/modules/ai/providers/model-catalog';

export async function GET() {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const [usageSummary, diagnostics] = await Promise.all([
      AIUsageService.getUserUsageSummary(user._id),
      Promise.resolve(AIProviderFactory.getDiagnostics()),
    ]);

    const catalog = AIModelCatalog.getCatalog();
    const realtimeReady = catalog.some(
      (c) => c.configured && c.realtimeCapabilities.supportsRealtime
    );
    const embeddingReady = catalog.some(
      (c) => c.configured && c.embeddingCapabilities.supportsEmbeddings
    );

    return ApiResponseHandler.success({
      usage: usageSummary,
      readiness: {
        ...diagnostics,
        realtimeReady,
        embeddingReady,
      },
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}
