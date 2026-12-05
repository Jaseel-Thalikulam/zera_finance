import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { AIOrchestratorService } from '@/services/ai-orchestrator-service';
import { AIProviderFactory } from '@/modules/ai/providers/provider-factory';
import { AIModelCatalog } from '@/modules/ai/providers/model-catalog';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function GET() {
  try {
    await AuthService.requireAuth();
    const status = AIProviderFactory.getStatus();
    const catalog = AIModelCatalog.getCatalog();
    const diagnostics = AIProviderFactory.getDiagnostics();
    return ApiResponseHandler.success({ status, catalog, diagnostics });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json();
    await connectToDatabase();

    const response = await AIOrchestratorService.chat(user._id, body);
    return ApiResponseHandler.success(response);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}
