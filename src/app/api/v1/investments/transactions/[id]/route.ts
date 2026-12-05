import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { InvestmentTransaction } from '@/models';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { NotFoundError, ValidationError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new ValidationError('Invalid investment transaction ID.');
    }
    await connectToDatabase();

    const tx = await InvestmentTransaction.findOne({ _id: id, userId: user._id })
      .populate('holdingId', 'investmentName')
      .lean();
    if (!tx) throw new NotFoundError(ResponseMessages.INVESTMENT_TX_NOT_FOUND);

    return ApiResponseHandler.success({ transaction: tx });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}
