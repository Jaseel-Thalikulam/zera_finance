/**
 * WealthOS - Balance Reconciliation Service
 * Resolves account balances directly from the transaction ledger and verifies consistency.
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import { AccountType, TransactionStatus, TransactionType } from '@/types/enums';
import { Account, Transaction, TransferGroup } from '@/models';
import { FinancialCalculator, LedgerItem } from './financial-calculator';
import { MoneyUtil } from '@/lib/utils/money';
import { NotFoundError } from '@/lib/errors/app-error';

export interface AccountBalanceSummary {
  totalAssets: string;
  totalLiabilities: string;
  netLiquidBalance: string;
  accountCount: number;
  byType: Record<AccountType, { count: number; totalBalance: string }>;
}

export class BalanceService {
  /**
   * Computes the exact balance of an account by aggregating all historical ledger transactions.
   */
  public static async calculateAccountLedgerBalance(
    userId: string | mongoose.Types.ObjectId,
    accountId: string | mongoose.Types.ObjectId,
    session?: mongoose.ClientSession
  ): Promise<string> {
    const account = await Account.findOne(
      {
        _id: accountId,
        userId,
      },
      null,
      { session }
    ).lean();

    if (!account) {
      throw new NotFoundError('Account not found');
    }

    // Retrieve all posted and cleared transactions affecting this account
    const transactions = await Transaction.find(
      {
        userId,
        accountId,
        status: { $in: [TransactionStatus.POSTED, TransactionStatus.CLEARED] },
      },
      null,
      { session }
    )
      .select('type amount transferGroupId metadata')
      .lean();

    // Map transferGroupIds to determine source vs destination for transfers
    const transferGroupIds: mongoose.Types.ObjectId[] = [];
    for (const t of transactions) {
      if (t.type === TransactionType.TRANSFER && t.transferGroupId) {
        transferGroupIds.push(t.transferGroupId as mongoose.Types.ObjectId);
      }
    }

    const transferGroups =
      transferGroupIds.length > 0
        ? ((await TransferGroup.find({ _id: { $in: transferGroupIds } }, null, { session }).lean()) as unknown as Array<{
          _id: mongoose.Types.ObjectId;
          sourceAccountId: mongoose.Types.ObjectId;
        }>)
          : [];

    const transferGroupMap = new Map<string, { sourceAccountId: mongoose.Types.ObjectId }>();
    for (const tg of transferGroups) {
      transferGroupMap.set(tg._id.toString(), tg);
    }

    const ledgerItems: LedgerItem[] = transactions.map((t) => {
      let isSourceAccount: boolean | undefined = undefined;
      if (t.type === TransactionType.TRANSFER && t.transferGroupId) {
        const tg = transferGroupMap.get(t.transferGroupId.toString());
        if (tg) {
          isSourceAccount = tg.sourceAccountId.toString() === accountId.toString();
        }
      }

      let isOutflow: boolean | undefined = undefined;
      if (t.type === TransactionType.ADJUSTMENT && t.metadata) {
        const meta = t.metadata as Record<string, unknown>;
        if (meta.direction === 'OUTFLOW' || meta.isNegative === true || meta.isOutflow === true) {
          isOutflow = true;
        }
      }

      return {
        type: t.type,
        amount: t.amount.toString(),
        isSourceAccount,
        isOutflow,
      };
    });

    const openingBalance = account.openingBalance ? account.openingBalance.toString() : '0.00';
    return FinancialCalculator.calculateLedgerBalance(
      account.accountType,
      openingBalance,
      ledgerItems
    );
  }

  /**
   * Reconciles and updates the cached currentBalance field on the account document.
   */
  public static async reconcileAccountBalance(
    userId: string | mongoose.Types.ObjectId,
    accountId: string | mongoose.Types.ObjectId,
    session?: mongoose.ClientSession
  ): Promise<string> {
    const ledgerBalance = await this.calculateAccountLedgerBalance(userId, accountId, session);
    const decimal128Balance = MoneyUtil.toDecimal128(ledgerBalance);

    await Account.updateOne(
      { _id: accountId, userId },
      { $set: { currentBalance: decimal128Balance } },
      { session }
    );

    return ledgerBalance;
  }

  /**
   * Calculates balances for all active/archived accounts of a user and produces a financial summary.
   */
  public static async getUserAccountsWithBalances(
    userId: string | mongoose.Types.ObjectId,
    options: { accountType?: AccountType; includeArchived?: boolean } = {}
  ) {
    const filter: Record<string, unknown> = { userId };

    if (options.accountType) {
      filter.accountType = options.accountType;
    }

    if (!options.includeArchived) {
      filter.isArchived = false;
    }

    const accounts = await Account.find(filter).sort({ createdAt: -1 }).lean();

    let totalAssets = new Decimal(0);
    let totalLiabilities = new Decimal(0);

    const byTypeMap: Record<AccountType, { count: number; total: Decimal }> = {
      [AccountType.BANK_ACCOUNT]: { count: 0, total: new Decimal(0) },
      [AccountType.CASH]: { count: 0, total: new Decimal(0) },
      [AccountType.DIGITAL_WALLET]: { count: 0, total: new Decimal(0) },
      [AccountType.CREDIT_CARD]: { count: 0, total: new Decimal(0) },
    };

    const enrichedAccounts = await Promise.all(
      accounts.map(async (acc) => {
        const ledgerBalance = await this.calculateAccountLedgerBalance(userId, acc._id);
        const balDecimal = MoneyUtil.toDecimal(ledgerBalance);

        if (acc.accountType === AccountType.CREDIT_CARD) {
          // Credit card balance is a liability (amount owed)
          totalLiabilities = totalLiabilities.plus(balDecimal);
        } else {
          // Standard deposit accounts contribute to assets
          totalAssets = totalAssets.plus(balDecimal);
        }

        const typeStat = byTypeMap[acc.accountType];
        if (typeStat) {
          typeStat.count += 1;
          typeStat.total = typeStat.total.plus(balDecimal);
        }

        let creditCardSummary:
          | {
            creditLimit: string | null;
            outstandingBalance: string;
            availableCredit: string | null;
            utilizationPercentage: number | null;
            statementBalance: string | null;
            minimumAmountDue: string | null;
            statementDayOfMonth: number | null;
            paymentDueDayOfMonth: number | null;
          }
          | undefined = undefined;

        if (acc.accountType === AccountType.CREDIT_CARD) {
          const ccDetails = acc.creditCardDetails;
          const limitDec = ccDetails?.creditLimit
            ? MoneyUtil.toDecimal(ccDetails.creditLimit.toString())
            : null;
          const availableDec = limitDec ? Decimal.max(0, limitDec.minus(balDecimal)) : null;
          const utilPct =
            limitDec && limitDec.greaterThan(0)
              ? balDecimal.dividedBy(limitDec).times(100).toDecimalPlaces(1).toNumber()
              : null;

          creditCardSummary = {
            creditLimit: limitDec ? limitDec.toFixed(2) : null,
            outstandingBalance: ledgerBalance,
            availableCredit: availableDec ? availableDec.toFixed(2) : null,
            utilizationPercentage: utilPct,
            statementBalance: ccDetails?.latestStatementBalance
              ? MoneyUtil.toDecimal(ccDetails.latestStatementBalance.toString()).toFixed(2)
              : null,
            minimumAmountDue: ccDetails?.minimumAmountDue
              ? MoneyUtil.toDecimal(ccDetails.minimumAmountDue.toString()).toFixed(2)
              : null,
            statementDayOfMonth: ccDetails?.statementDayOfMonth ?? null,
            paymentDueDayOfMonth: ccDetails?.paymentDueDayOfMonth ?? null,
          };
        }

        return {
          ...acc,
          currentBalance: ledgerBalance,
          openingBalance: acc.openingBalance ? acc.openingBalance.toString() : '0.00',
          ...(creditCardSummary ? { creditCardSummary } : {}),
        };
      })
    );

    const netLiquidBalance = totalAssets.minus(totalLiabilities);

    const byTypeSummary: Record<AccountType, { count: number; totalBalance: string }> = {
      [AccountType.BANK_ACCOUNT]: {
        count: byTypeMap[AccountType.BANK_ACCOUNT].count,
        totalBalance: byTypeMap[AccountType.BANK_ACCOUNT].total.toFixed(2),
      },
      [AccountType.CASH]: {
        count: byTypeMap[AccountType.CASH].count,
        totalBalance: byTypeMap[AccountType.CASH].total.toFixed(2),
      },
      [AccountType.DIGITAL_WALLET]: {
        count: byTypeMap[AccountType.DIGITAL_WALLET].count,
        totalBalance: byTypeMap[AccountType.DIGITAL_WALLET].total.toFixed(2),
      },
      [AccountType.CREDIT_CARD]: {
        count: byTypeMap[AccountType.CREDIT_CARD].count,
        totalBalance: byTypeMap[AccountType.CREDIT_CARD].total.toFixed(2),
      },
    };

    const summary: AccountBalanceSummary = {
      totalAssets: totalAssets.toFixed(2),
      totalLiabilities: totalLiabilities.toFixed(2),
      netLiquidBalance: netLiquidBalance.toFixed(2),
      accountCount: enrichedAccounts.length,
      byType: byTypeSummary,
    };

    return {
      accounts: enrichedAccounts,
      summary,
    };
  }
}
