/**
 * WealthOS - Account Detail, Update & Delete API Route
 * GET /api/v1/accounts/[id]
 * PATCH /api/v1/accounts/[id]
 * DELETE /api/v1/accounts/[id]
 */

import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { AuthService } from '@/lib/auth';
import { UpdateAccountSchema } from '@/lib/validators';
import { BalanceService } from '@/services/balance-service';
import { AuditService } from '@/services/audit-service';
import { connectToDatabase } from '@/lib/mongodb';
import { Account, Transaction } from '@/models';
import {
  ConflictError,
  FinancialIntegrityError,
  NotFoundError,
} from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { MoneyUtil } from '@/lib/utils/money';
import { AccountType, AuditAction, AuditEntityType } from '@/types/enums';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
    }

    await connectToDatabase();

    const account = await Account.findOne({ _id: id, userId: user._id }).lean();
    if (!account) {
      throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
    }

    const currentBalance = await BalanceService.calculateAccountLedgerBalance(user._id, account._id);

    // Retrieve recent transactions for this account
    const recentTransactions = await Transaction.find({
      accountId: id,
      userId: user._id,
    })
      .sort({ transactionDate: -1, createdAt: -1 })
      .limit(20)
      .lean();

    return ApiResponseHandler.success({
      account: {
        ...account,
        currentBalance,
        openingBalance: account.openingBalance ? account.openingBalance.toString() : '0.00',
      },
      recentTransactions,
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
    }

    const body = await request.json();
    const validated = UpdateAccountSchema.parse(body);

    await connectToDatabase();

    const account = await Account.findOne({ _id: id, userId: user._id });
    if (!account) {
      throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
    }

    // Check duplicate name if changing name
    if (validated.name && validated.name.trim().toLowerCase() !== account.name.toLowerCase()) {
      const duplicate = await Account.findOne({
        userId: user._id,
        name: { $regex: new RegExp(`^${validated.name.trim()}$`, 'i') },
        _id: { $ne: id },
        isArchived: false,
      }).lean();

      if (duplicate) {
        throw new ConflictError(ResponseMessages.ACCOUNT_NAME_DUPLICATE);
      }
      account.name = validated.name.trim();
    }

    const previousValues = {
      name: account.name,
      institutionName: account.institutionName,
      accountNumberLast4: account.accountNumberLast4,
      isArchived: account.isArchived,
      isActive: account.isActive,
    };

    if (validated.institutionName !== undefined) {
      account.institutionName = validated.institutionName?.trim() || undefined;
    }

    if (validated.accountNumberLast4 !== undefined) {
      account.accountNumberLast4 = validated.accountNumberLast4?.trim() || undefined;
    }

    if (validated.description !== undefined) {
      account.description = validated.description?.trim() || undefined;
    }

    if (validated.color !== undefined) {
      account.color = validated.color;
    }

    if (validated.icon !== undefined) {
      account.icon = validated.icon;
    }

    if (
      account.accountType === AccountType.CREDIT_CARD &&
      validated.creditCardDetails !== undefined
    ) {
      const cc = validated.creditCardDetails;
      account.creditCardDetails = {
        creditLimit:
          cc.creditLimit !== undefined
            ? cc.creditLimit
              ? MoneyUtil.toDecimal128(cc.creditLimit)
              : null
            : account.creditCardDetails?.creditLimit ?? null,
        statementDayOfMonth:
          cc.statementDayOfMonth !== undefined
            ? cc.statementDayOfMonth
            : account.creditCardDetails?.statementDayOfMonth ?? null,
        paymentDueDayOfMonth:
          cc.paymentDueDayOfMonth !== undefined
            ? cc.paymentDueDayOfMonth
            : account.creditCardDetails?.paymentDueDayOfMonth ?? null,
        latestStatementBalance:
          cc.latestStatementBalance !== undefined
            ? cc.latestStatementBalance
              ? MoneyUtil.toDecimal128(cc.latestStatementBalance)
              : null
            : account.creditCardDetails?.latestStatementBalance ?? null,
        minimumAmountDue:
          cc.minimumAmountDue !== undefined
            ? cc.minimumAmountDue
              ? MoneyUtil.toDecimal128(cc.minimumAmountDue)
              : null
            : account.creditCardDetails?.minimumAmountDue ?? null,
        statementGeneratedAt: account.creditCardDetails?.statementGeneratedAt ?? null,
      };
    }

    let auditAction = AuditAction.UPDATE;

    if (validated.isArchived !== undefined) {
      account.isArchived = validated.isArchived;
      account.isActive = !validated.isArchived;
      auditAction = validated.isArchived ? AuditAction.ARCHIVE : AuditAction.UPDATE;
    } else if (validated.isActive !== undefined) {
      account.isActive = validated.isActive;
    }

    await account.save();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    await AuditService.log({
      userId: user._id,
      entityType: AuditEntityType.ACCOUNT,
      entityId: account._id,
      action: auditAction,
      previousValues,
      newValues: {
        name: account.name,
        isArchived: account.isArchived,
        isActive: account.isActive,
      },
      ipAddress,
      userAgent,
    });

    const currentBalance = await BalanceService.calculateAccountLedgerBalance(user._id, account._id);

    return ApiResponseHandler.success({
      ...account.toJSON(),
      currentBalance,
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
    }

    await connectToDatabase();

    const account = await Account.findOne({ _id: id, userId: user._id });
    if (!account) {
      throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
    }

    // Verify if any transactions exist on this account
    const transactionCount = await Transaction.countDocuments({
      accountId: id,
      userId: user._id,
    });

    if (transactionCount > 0) {
      throw new FinancialIntegrityError(ResponseMessages.ACCOUNT_HAS_TRANSACTIONS, {
        transactionCount,
      });
    }

    await Account.deleteOne({ _id: id, userId: user._id });

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    await AuditService.log({
      userId: user._id,
      entityType: AuditEntityType.ACCOUNT,
      entityId: new mongoose.Types.ObjectId(id),
      action: AuditAction.DELETE,
      previousValues: { name: account.name, accountType: account.accountType },
      ipAddress,
      userAgent,
    });

    return ApiResponseHandler.success({
      message: ResponseMessages.DELETED,
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}
