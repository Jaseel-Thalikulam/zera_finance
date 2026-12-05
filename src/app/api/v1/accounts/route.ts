/**
 * WealthOS - Accounts API Route
 * GET /api/v1/accounts - List user accounts with computed ledger balances and financial summaries
 * POST /api/v1/accounts - Create a new account
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { CreateAccountSchema } from '@/lib/validators';
import { BalanceService } from '@/services/balance-service';
import { AuditService } from '@/services/audit-service';
import { connectToDatabase } from '@/lib/mongodb';
import { Account } from '@/models';
import { ConflictError } from '@/lib/errors/app-error';
import { HttpStatus } from '@/lib/constants/http-status';
import { ResponseMessages } from '@/lib/constants/messages';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { MoneyUtil } from '@/lib/utils/money';
import { AccountType, AuditAction, AuditEntityType } from '@/types/enums';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const searchParams = request.nextUrl.searchParams;
    const accountType = searchParams.get('accountType') as AccountType | null;
    const includeArchived = searchParams.get('includeArchived') === 'true';

    const result = await BalanceService.getUserAccountsWithBalances(user._id, {
      accountType: accountType || undefined,
      includeArchived,
    });

    return ApiResponseHandler.success(result);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json();
    const validated = CreateAccountSchema.parse(body);

    await connectToDatabase();

    // Check duplicate account name for active accounts of this user
    const existing = await Account.findOne({
      userId: user._id,
      name: { $regex: new RegExp(`^${validated.name.trim()}$`, 'i') },
      isArchived: false,
    }).lean();

    if (existing) {
      throw new ConflictError(ResponseMessages.ACCOUNT_NAME_DUPLICATE);
    }

    const openingDecimal128 = MoneyUtil.toDecimal128(validated.openingBalance);

    const account = await Account.create({
      userId: user._id,
      name: validated.name.trim(),
      accountType: validated.accountType,
      currency: validated.currency,
      openingBalance: openingDecimal128,
      currentBalance: openingDecimal128,
      institutionName: validated.institutionName?.trim(),
      accountNumberLast4: validated.accountNumberLast4?.trim(),
      description: validated.description?.trim(),
      color: validated.color || '#10B981',
      icon: validated.icon || 'landmark',
      isActive: true,
      isArchived: false,
      ...(validated.accountType === AccountType.CREDIT_CARD && validated.creditCardDetails
        ? {
            creditCardDetails: {
              creditLimit: validated.creditCardDetails.creditLimit
                ? MoneyUtil.toDecimal128(validated.creditCardDetails.creditLimit)
                : null,
              statementDayOfMonth: validated.creditCardDetails.statementDayOfMonth ?? null,
              paymentDueDayOfMonth: validated.creditCardDetails.paymentDueDayOfMonth ?? null,
              latestStatementBalance: validated.creditCardDetails.latestStatementBalance
                ? MoneyUtil.toDecimal128(validated.creditCardDetails.latestStatementBalance)
                : null,
              minimumAmountDue: validated.creditCardDetails.minimumAmountDue
                ? MoneyUtil.toDecimal128(validated.creditCardDetails.minimumAmountDue)
                : null,
            },
          }
        : {}),
    });

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    await AuditService.log({
      userId: user._id,
      entityType: AuditEntityType.ACCOUNT,
      entityId: account._id,
      action: AuditAction.CREATE,
      newValues: {
        name: account.name,
        accountType: account.accountType,
        openingBalance: validated.openingBalance,
      },
      ipAddress,
      userAgent,
    });

    const accountJson = account.toJSON();

    return ApiResponseHandler.success(accountJson, HttpStatus.CREATED);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}
