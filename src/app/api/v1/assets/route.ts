import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { AssetService } from '@/services/asset-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const includeArchived = request.nextUrl.searchParams.get('includeArchived') === 'true';
    const assets = await AssetService.listAssets(user._id, includeArchived);
    return ApiResponseHandler.success({ assets });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json();
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    const asset = await AssetService.createAsset(user._id, body, { ipAddress, userAgent });
    return ApiResponseHandler.created({ asset });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}
