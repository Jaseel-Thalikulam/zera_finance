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
import { connectToDatabase, withTransaction } from '@/lib/mongodb';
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

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

      const { account, currentBalance } = await withTransaction(async (session) => {
        const accountDoc = await Account.findOne({ _id: id, userId: user._id }, null, { session });
        if (!accountDoc) {
          throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
        }

          const previousValues = {
            name: accountDoc.name,
            accountType: accountDoc.accountType,
            institutionName: accountDoc.institutionName,
            accountNumberLast4: accountDoc.accountNumberLast4,
            isArchived: accountDoc.isArchived,
            isActive: accountDoc.isActive,
          };

          // Check duplicate name if changing name
          if (validated.name && validated.name.trim().toLowerCase() !== accountDoc.name.toLowerCase()) {
            const duplicate = await Account.findOne(
              {
                userId: user._id,
                name: { $regex: new RegExp(`^${validated.name.trim()}$`, 'i') },
                _id: { $ne: id },
                isArchived: false,
              },
              null,
              { session }
            ).lean();

            if (duplicate) {
              throw new ConflictError(ResponseMessages.ACCOUNT_NAME_DUPLICATE);
            }
            accountDoc.name = validated.name.trim();
          }

        if (validated.institutionName !== undefined) {
          accountDoc.institutionName = validated.institutionName?.trim() || undefined;
        }

        if (validated.accountNumberLast4 !== undefined) {
          accountDoc.accountNumberLast4 = validated.accountNumberLast4?.trim() || undefined;
        }

        if (validated.description !== undefined) {
          accountDoc.description = validated.description?.trim() || undefined;
        }

        if (validated.color !== undefined) {
          accountDoc.color = validated.color;
        }

        if (validated.icon !== undefined) {
          accountDoc.icon = validated.icon;
        }

        if (validated.accountType !== undefined && validated.accountType !== accountDoc.accountType) {
          const wasCreditCard = accountDoc.accountType === AccountType.CREDIT_CARD;
          const isNowCreditCard = validated.accountType === AccountType.CREDIT_CARD;
          accountDoc.accountType = validated.accountType;

          if (wasCreditCard !== isNowCreditCard) {
            if (validated.invertBalanceSign !== false) {
              const openingDec = MoneyUtil.toDecimal(
                accountDoc.openingBalance ? accountDoc.openingBalance.toString() : '0.00'
              );
              if (!openingDec.isZero()) {
                accountDoc.openingBalance = MoneyUtil.toDecimal128(openingDec.negated());
              }
            }

            if (!isNowCreditCard) {
              accountDoc.creditCardDetails = undefined;
            }
          }
        }

        if (
          accountDoc.accountType === AccountType.CREDIT_CARD &&
          validated.creditCardDetails !== undefined
        ) {
          const cc = validated.creditCardDetails;
          accountDoc.creditCardDetails = {
            creditLimit:
              cc.creditLimit !== undefined
                ? cc.creditLimit
                  ? MoneyUtil.toDecimal128(cc.creditLimit)
                  : null
                : accountDoc.creditCardDetails?.creditLimit ?? null,
            statementDayOfMonth:
              cc.statementDayOfMonth !== undefined
                ? cc.statementDayOfMonth
                : accountDoc.creditCardDetails?.statementDayOfMonth ?? null,
            paymentDueDayOfMonth:
              cc.paymentDueDayOfMonth !== undefined
                ? cc.paymentDueDayOfMonth
                : accountDoc.creditCardDetails?.paymentDueDayOfMonth ?? null,
            latestStatementBalance:
              cc.latestStatementBalance !== undefined
                ? cc.latestStatementBalance
                  ? MoneyUtil.toDecimal128(cc.latestStatementBalance)
                  : null
                : accountDoc.creditCardDetails?.latestStatementBalance ?? null,
            minimumAmountDue:
              cc.minimumAmountDue !== undefined
                ? cc.minimumAmountDue
                  ? MoneyUtil.toDecimal128(cc.minimumAmountDue)
                  : null
                : accountDoc.creditCardDetails?.minimumAmountDue ?? null,
            statementGeneratedAt: accountDoc.creditCardDetails?.statementGeneratedAt ?? null,
          };
        }

        let auditAction = AuditAction.UPDATE;

        if (validated.isArchived !== undefined) {
          accountDoc.isArchived = validated.isArchived;
          accountDoc.isActive = !validated.isArchived;
          auditAction = validated.isArchived ? AuditAction.ARCHIVE : AuditAction.UPDATE;
        } else if (validated.isActive !== undefined) {
          accountDoc.isActive = validated.isActive;
        }

          await accountDoc.save({ session });

          const reconciledBalance = await BalanceService.reconcileAccountBalance(
            user._id,
            accountDoc._id,
            session
          );

          await AuditService.log({
            userId: user._id,
            entityType: AuditEntityType.ACCOUNT,
            entityId: accountDoc._id,
            action: auditAction,
            previousValues,
            newValues: {
              name: accountDoc.name,
              accountType: accountDoc.accountType,
              isArchived: accountDoc.isArchived,
              isActive: accountDoc.isActive,
            },
            ipAddress,
            userAgent,
            session,
          });

          return { account: accountDoc, currentBalance: reconciledBalance };
        });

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
