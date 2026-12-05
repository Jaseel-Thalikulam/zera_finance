import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { AssetService } from '@/services/asset-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const asset = await AssetService.getAsset(user._id, id);
    return ApiResponseHandler.success({ asset });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    const body = await request.json();
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    const asset = await AssetService.updateAsset(user._id, id, body, { ipAddress, userAgent });
    return ApiResponseHandler.success({ asset });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    const asset = await AssetService.archiveAsset(user._id, id, { ipAddress, userAgent });
    return ApiResponseHandler.success({ id: asset.id, status: asset.status });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}
