/**
 * WealthOS - Financial Calculator Engine
 * Deterministic financial calculations using Decimal.js.
 * Handles ledger balance computation, cash flow, credit card semantics, and net worth analysis.
 */

import Decimal from 'decimal.js';
import { AccountType, TransactionType } from '@/types/enums';
import { MoneyUtil } from '@/lib/utils/money';

export interface LedgerItem {
  type: TransactionType;
  amount: string | Decimal;
  isSourceAccount?: boolean; // For transfers: true if outflow, false if inflow
  isOutflow?: boolean; // For adjustments or custom flows: true if negative/outflow adjustment
}

export interface CashFlowSummary {
  totalIncome: string;
  totalExpenses: string;
  netCashFlow: string;
  savingsRatePercentage: number;
}

export class FinancialCalculator {
  /**
   * Computes current balance from ledger entries and opening balance.
   *
   * For standard deposit accounts (Bank, Cash, Digital Wallet):
   * Balance = OpeningBalance + Income - Expense + (InflowTransfers - OutflowTransfers) + Adjustments
   *
   * For Credit Card accounts:
   * Balance reflects net liability / current balance owed.
   * Charges increase balance owed; Payments (transfers from bank) decrease balance owed.
   */
  public static calculateLedgerBalance(
    accountType: AccountType,
    openingBalance: string | Decimal,
    entries: LedgerItem[]
  ): string {
    let balance = MoneyUtil.toDecimal(openingBalance);

    for (const item of entries) {
      const amount = MoneyUtil.toDecimal(item.amount);

      switch (item.type) {
        case TransactionType.INCOME:
        case TransactionType.REFUND:
          if (accountType === AccountType.CREDIT_CARD) {
            // Refund on credit card reduces card liability
            balance = balance.minus(amount);
          } else {
            balance = balance.plus(amount);
          }
          break;

        case TransactionType.EXPENSE:
          if (accountType === AccountType.CREDIT_CARD) {
            // Expense on credit card increases liability/owed balance
            balance = balance.plus(amount);
          } else {
            balance = balance.minus(amount);
          }
          break;

        case TransactionType.TRANSFER:
          if (item.isSourceAccount) {
            // Outflow transfer: reduces standard account balance
            balance = balance.minus(amount);
          } else {
            // Inflow transfer:
            if (accountType === AccountType.CREDIT_CARD) {
              // Paying a credit card bill reduces liability
              balance = balance.minus(amount);
            } else {
              balance = balance.plus(amount);
            }
          }
          break;

        case TransactionType.ADJUSTMENT:
          if (item.isSourceAccount || item.isOutflow) {
            balance = balance.minus(amount);
          } else {
            balance = balance.plus(amount);
          }
          break;
      }
    }

    return balance.toFixed(2);
  }

  /**
   * Computes cash flow metrics across income and expenses.
   */
  public static computeCashFlow(
    incomeAmounts: (string | Decimal)[],
    expenseAmounts: (string | Decimal)[]
  ): CashFlowSummary {
    const totalIncome = incomeAmounts.reduce<Decimal>(
      (acc, val) => acc.plus(MoneyUtil.toDecimal(val)),
      new Decimal(0)
    );

    const totalExpenses = expenseAmounts.reduce<Decimal>(
      (acc, val) => acc.plus(MoneyUtil.toDecimal(val)),
      new Decimal(0)
    );

    const netCashFlow = totalIncome.minus(totalExpenses);

    let savingsRatePercentage = 0;
    if (totalIncome.greaterThan(0)) {
      savingsRatePercentage = netCashFlow
        .dividedBy(totalIncome)
        .times(100)
        .toDecimalPlaces(2)
        .toNumber();
    }

    return {
      totalIncome: totalIncome.toFixed(2),
      totalExpenses: totalExpenses.toFixed(2),
      netCashFlow: netCashFlow.toFixed(2),
      savingsRatePercentage: Math.max(-100, Math.min(100, savingsRatePercentage)),
    };
  }

  /**
   * Calculates net worth from asset accounts and liability accounts.
   * Net Worth = Total Assets - Total Liabilities
   */
  public static calculateNetWorth(
    assetBalances: (string | Decimal)[],
    liabilityBalances: (string | Decimal)[]
  ): { totalAssets: string; totalLiabilities: string; netWorth: string } {
    const totalAssets = assetBalances.reduce<Decimal>(
      (acc, val) => acc.plus(MoneyUtil.toDecimal(val)),
      new Decimal(0)
    );

    const totalLiabilities = liabilityBalances.reduce<Decimal>(
      (acc, val) => acc.plus(MoneyUtil.toDecimal(val)),
      new Decimal(0)
    );

    const netWorth = totalAssets.minus(totalLiabilities);

    return {
      totalAssets: totalAssets.toFixed(2),
      totalLiabilities: totalLiabilities.toFixed(2),
      netWorth: netWorth.toFixed(2),
    };
  }
}
