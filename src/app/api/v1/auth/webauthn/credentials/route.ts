/**
 * WealthOS - WebAuthn Credentials Management
 * GET / DELETE /api/v1/auth/webauthn/credentials
 */

import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { WebAuthnCredential } from '@/models';
import { AuditService } from '@/services/audit-service';
import { AuditAction, AuditEntityType } from '@/types/enums';
import { BadRequestError, NotFoundError } from '@/lib/errors/app-error';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function GET() {
  try {
    const auth = await AuthService.requireAuth();
    await connectToDatabase();

    const credentials = await WebAuthnCredential.find({ userId: auth.user._id })
      .sort({ createdAt: -1 })
      .exec();

    return ApiResponseHandler.success({
      credentials: credentials.map((c) => c.toJSON()),
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await AuthService.requireAuth();
    await connectToDatabase();

    let id = request.nextUrl.searchParams.get('id');
    if (!id) {
      try {
        const body = await request.json();
        if (typeof body?.id === 'string') id = body.id;
      } catch {
        // Ignore empty body
      }
    }

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      throw new BadRequestError('Valid credential ID is required.');
    }

    const deleted = await WebAuthnCredential.findOneAndDelete({
      _id: new mongoose.Types.ObjectId(id),
      userId: auth.user._id,
    });

    if (!deleted) {
      throw new NotFoundError('Biometric credential not found.');
    }

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    await AuditService.log({
      userId: auth.user._id,
      entityType: AuditEntityType.USER,
      entityId: auth.user._id,
      action: AuditAction.DELETE,
      ipAddress,
      userAgent,
      newValues: {
        event: 'WEBAUTHN_CREDENTIAL_REVOKED',
        deviceName: deleted.deviceName,
      },
    });

    return ApiResponseHandler.success({
      deleted: true,
      id,
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}
