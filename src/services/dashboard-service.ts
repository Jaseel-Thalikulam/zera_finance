/**
 * WealthOS - Dashboard & Financial Analytics Service
 * High-performance domain engine for personal wealth overview, cash flow trends,
 * split-aware category expense breakdowns, and deterministic ledger analytics.
 * Strictly adheres to Decimal.js financial precision and Indian FinTech conventions.
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import { AccountType, Currency, TransactionStatus, TransactionType } from '@/types/enums';
import { Account, Category, Transaction, User } from '@/models';
import { BalanceService } from './balance-service';
import { BudgetService } from './budget-service';
import { RecurringService } from './recurring-service';
import { LoanService } from './loan-service';
import { InvestmentService } from './investment-service';
import { AssetService } from './asset-service';
import { GoalPlanningService } from './goal-planning-service';
import { DashboardBudgetCompactSummary } from '@/types/budget';
import { DashboardRecurringSummary } from '@/types/recurring';
import { DashboardLiabilitySummary } from '@/types/loan';
import { DashboardNetWorthSummary } from '@/types/investment';
import { DashboardGoalsSummary } from '@/types/goal';
import { MoneyUtil } from '@/lib/utils/money';
import { DashboardOverviewQueryInput, DashboardOverviewQuerySchema, DashboardPeriod } from '@/lib/validators/dashboard.validator';

export interface FinancialSummary {
  totalLiquidAssets: string;
  totalCreditCardDebt: string;
  netLiquidPosition: string;
  periodIncome: string;
  periodExpenses: string;
  periodNetCashFlow: string;
  savingsRatePercentage: number;
  currency: string;
  hasMixedCurrencies: boolean;
  nonPrimaryCurrencies: string[];
}

export interface MonthlyCashFlowTrend {
  monthKey: string;
  monthLabel: string;
  income: string;
  expenses: string;
  netCashFlow: string;
  liquidAssetBalance: string;
}

export interface CategoryExpenseBreakdownItem {
  categoryId: string;
  categoryName: string;
  parentCategoryId?: string;
  parentCategoryName?: string;
  color?: string;
  icon?: string;
  netAmount: string;
  percentage: number;
}

export interface DashboardAccountItem {
  id: string;
  name: string;
  accountType: AccountType;
  institutionName?: string;
  accountNumberMasked?: string;
  currency: string;
  currentBalance: string;
  color?: string;
  icon?: string;
  isLiability: boolean;
}

export interface RecentTransactionItem {
  id: string;
  description: string;
  amount: string;
  currency: string;
  type: TransactionType;
  transactionDate: string;
  account: {
    id: string;
    name: string;
    accountType: string;
    color?: string;
    icon?: string;
  };
  category?: {
    id: string;
    name: string;
    color?: string;
    icon?: string;
  };
}

export interface DashboardOverviewData {
  period: {
    key: string;
    label: string;
    startDate: string;
    endDate: string;
  };
  financialSummary: FinancialSummary;
  cashFlowTrends: MonthlyCashFlowTrend[];
  categoryBreakdown: {
    items: CategoryExpenseBreakdownItem[];
    totalExpenses: string;
    view: 'monthly' | 'yearly';
  };
  accounts: DashboardAccountItem[];
  recentTransactions: RecentTransactionItem[];
  budgetSummary?: DashboardBudgetCompactSummary;
  recurringSummary?: DashboardRecurringSummary;
  liabilitySummary?: DashboardLiabilitySummary;
  netWorthSummary?: DashboardNetWorthSummary;
  goalsSummary?: DashboardGoalsSummary;
}

export class DashboardService {
  /**
   * Generates the complete Dashboard overview response for an authenticated user.
   */
  public static async getDashboardOverview(
    userId: string | mongoose.Types.ObjectId,
    rawQuery: DashboardOverviewQueryInput = {}
  ): Promise<DashboardOverviewData> {
    const query = DashboardOverviewQuerySchema.parse(rawQuery);
    const user = await User.findById(userId).select('currency timezone').lean();
    const primaryCurrency = user?.currency || 'INR';

    // 1. Resolve Period Date Range
    const { startDate, endDate, label, periodKey } = this.resolvePeriodDates(
      query.period,
      query.startDate,
      query.endDate
    );

    // 2. Fetch Accounts & Balances (using BalanceService)
    const { accounts: enrichedAccounts } =
      await BalanceService.getUserAccountsWithBalances(userId, { includeArchived: false });

    // Multi-currency safety verification
    const nonPrimaryCurrencies = Array.from(
      new Set(
        enrichedAccounts
          .map((a) => a.currency)
          .filter((c) => Boolean(c) && c !== primaryCurrency)
      )
    );
    const hasMixedCurrencies = nonPrimaryCurrencies.length > 0;

    // Filter accounts matching primary currency for summary metrics
    let totalLiquidAssets = new Decimal(0);
    let totalCreditCardDebt = new Decimal(0);

    const formattedAccounts: DashboardAccountItem[] = enrichedAccounts.map((acc) => {
      const balDecimal = MoneyUtil.toDecimal(acc.currentBalance);
      const isCard = acc.accountType === AccountType.CREDIT_CARD;

      // Only aggregate accounts matching primary currency to prevent currency corruption
      if (acc.currency === primaryCurrency) {
        if (isCard) {
          totalCreditCardDebt = totalCreditCardDebt.plus(balDecimal);
        } else {
          totalLiquidAssets = totalLiquidAssets.plus(balDecimal);
        }
      }

      return {
        id: acc._id.toString(),
        name: acc.name,
        accountType: acc.accountType,
        institutionName: acc.institutionName,
        accountNumberMasked: acc.accountNumberLast4 ? `••••${acc.accountNumberLast4}` : undefined,
        currency: acc.currency,
        currentBalance: acc.currentBalance,
        color: acc.color,
        icon: acc.icon,
        isLiability: isCard,
      };
    });

    const netLiquidPosition = totalLiquidAssets.minus(totalCreditCardDebt);

    // 3. Compute Period Cash Flow (Income, Expenses, Refunds as Contra-Expenses)
    // Exclude TRANSFERS completely from income and expenses!
    const periodTransactions = await Transaction.find({
      userId,
      status: { $in: [TransactionStatus.POSTED, TransactionStatus.CLEARED] },
      type: { $in: [TransactionType.INCOME, TransactionType.EXPENSE, TransactionType.REFUND] },
      transactionDate: { $gte: startDate, $lte: endDate },
    })
      .select('type amount transactionDate')
      .lean();

    let periodIncome = new Decimal(0);
    let periodExpenses = new Decimal(0);

    for (const tx of periodTransactions) {
      const amt = MoneyUtil.toDecimal(tx.amount);
      if (tx.type === TransactionType.INCOME) {
        periodIncome = periodIncome.plus(amt);
      } else if (tx.type === TransactionType.EXPENSE) {
        periodExpenses = periodExpenses.plus(amt);
      } else if (tx.type === TransactionType.REFUND) {
        // Contra-expense: refunds reduce total expenses, rather than inflating income
        periodExpenses = periodExpenses.minus(amt);
      }
    }

    // Ensure expenses do not become negative in edge cases where refunds > expenses in a tiny window
    if (periodExpenses.lessThan(0)) {
      periodExpenses = new Decimal(0);
    }

    const periodNetCashFlow = periodIncome.minus(periodExpenses);

    let savingsRatePercentage = 0;
    if (periodIncome.greaterThan(0)) {
      savingsRatePercentage = periodNetCashFlow
        .dividedBy(periodIncome)
        .times(100)
        .toDecimalPlaces(1)
        .toNumber();
    }

    // 4. Compute Historical Cash Flow & Liquid Trends (Trailing N Months)
    const trendMonthsCount = query.trendMonths || 6;
    const cashFlowTrends = await this.computeCashFlowTrends(
      userId,
      totalLiquidAssets,
      trendMonthsCount,
      primaryCurrency
    );

    // 5. Compute Category Expense Breakdown
    // Handle monthly vs yearly toggle
    const categoryView = query.categoryView || 'monthly';
    let catStartDate = startDate;
    let catEndDate = endDate;

    if (categoryView === 'yearly') {
      const fyRange = this.getCurrentFinancialYearRange();
      catStartDate = fyRange.startDate;
      catEndDate = fyRange.endDate;
    }

    const categoryBreakdown = await this.computeCategoryExpenseBreakdown(
      userId,
      catStartDate,
      catEndDate,
      categoryView
    );

    // 6. Fetch Recent 10 Transactions
    const recentTransactionsRaw = await Transaction.find({ userId })
      .sort({ transactionDate: -1, createdAt: -1 })
      .limit(10)
      .populate('accountId', 'name accountType color icon')
      .populate('categoryId', 'name color icon')
      .lean();

    const recentTransactions: RecentTransactionItem[] = recentTransactionsRaw.map((tx) => {
      const acc = tx.accountId as unknown as {
        _id: mongoose.Types.ObjectId;
        name: string;
        accountType: string;
        color?: string;
        icon?: string;
      };
      const cat = tx.categoryId as unknown as {
        _id: mongoose.Types.ObjectId;
        name: string;
        color?: string;
        icon?: string;
      } | null;

      return {
        id: tx._id.toString(),
        description: tx.description,
        amount: new Decimal(tx.amount.toString()).toFixed(2),
        currency: tx.currency,
        type: tx.type,
        transactionDate: new Date(tx.transactionDate).toISOString().split('T')[0],
        account: {
          id: acc?._id ? acc._id.toString() : '',
          name: acc?.name || 'Unknown Account',
          accountType: acc?.accountType || 'BANK_ACCOUNT',
          color: acc?.color,
          icon: acc?.icon,
        },
        category: cat?._id
          ? {
            id: cat._id.toString(),
            name: cat.name,
            color: cat.color,
            icon: cat.icon,
          }
          : undefined,
      };
    });

    const [budgetSummary, recurringSummary, liabilitySummary, portfolioData, assetItems, goalsSummary] =
      await Promise.all([
        BudgetService.getCurrentMonthDashboardSummary(userId),
        RecurringService.getDashboardRecurringSummary(userId, primaryCurrency as Currency),
        LoanService.getDashboardLiabilitySummary(userId, primaryCurrency as Currency),
        InvestmentService.getPortfolioAndHoldings(userId, primaryCurrency as Currency),
        AssetService.listAssets(userId),
        GoalPlanningService.getDashboardGoalsSummary(userId, primaryCurrency as Currency),
      ]);

    const nonPrimaryNetWorthCurrencies = new Set<string>(nonPrimaryCurrencies);
    for (const c of portfolioData.analytics.nonPrimaryCurrencies) {
      nonPrimaryNetWorthCurrencies.add(c);
    }

    let totalTrackedAssetsValue = new Decimal(0);
    for (const asset of assetItems) {
      if (asset.currency !== primaryCurrency) {
        nonPrimaryNetWorthCurrencies.add(asset.currency);
        continue;
      }
      totalTrackedAssetsValue = totalTrackedAssetsValue.plus(
        MoneyUtil.toDecimal(asset.currentValuation)
      );
    }

    const totalInvestmentValue = MoneyUtil.toDecimal(
      portfolioData.analytics.totalCurrentValue
    );
    const totalAssets = totalLiquidAssets
      .plus(totalInvestmentValue)
      .plus(totalTrackedAssetsValue);
    const totalLoanPrincipal = MoneyUtil.toDecimal(
      liabilitySummary.totalOutstandingLoanPrincipal
    );
    const totalLiabilities = totalCreditCardDebt.plus(totalLoanPrincipal);
    const netWorth = totalAssets.minus(totalLiabilities);

    const netWorthSummary: DashboardNetWorthSummary = {
      currency: primaryCurrency as Currency,
      hasMixedCurrencies: nonPrimaryNetWorthCurrencies.size > 0,
      nonPrimaryCurrencies: Array.from(nonPrimaryNetWorthCurrencies),
      totalLiquidAssets: totalLiquidAssets.toFixed(2),
      totalInvestmentValue: totalInvestmentValue.toFixed(2),
      totalTrackedAssetsValue: totalTrackedAssetsValue.toFixed(2),
      totalAssets: totalAssets.toFixed(2),
      totalCreditCardDebt: totalCreditCardDebt.toFixed(2),
      totalLoanPrincipal: totalLoanPrincipal.toFixed(2),
      totalLiabilities: totalLiabilities.toFixed(2),
      netWorth: netWorth.toFixed(2),
    };

    return {
      period: {
        key: periodKey,
        label,
        startDate: startDate.toISOString().split('T')[0],
        endDate: endDate.toISOString().split('T')[0],
      },
      financialSummary: {
        totalLiquidAssets: totalLiquidAssets.toFixed(2),
        totalCreditCardDebt: totalCreditCardDebt.toFixed(2),
        netLiquidPosition: netLiquidPosition.toFixed(2),
        periodIncome: periodIncome.toFixed(2),
        periodExpenses: periodExpenses.toFixed(2),
        periodNetCashFlow: periodNetCashFlow.toFixed(2),
        savingsRatePercentage,
        currency: primaryCurrency,
        hasMixedCurrencies,
        nonPrimaryCurrencies,
      },
      cashFlowTrends,
      categoryBreakdown,
      accounts: formattedAccounts,
      recentTransactions,
      budgetSummary,
      recurringSummary,
      liabilitySummary,
      netWorthSummary,
      goalsSummary,
    };
  }

  /**
   * Resolves date boundaries based on DashboardPeriod preset or custom range.
   */
  public static resolvePeriodDates(
    period: DashboardPeriod,
    customStart?: string,
    customEnd?: string
  ): { startDate: Date; endDate: Date; label: string; periodKey: string } {
    const now = new Date();

    if (period === DashboardPeriod.CUSTOM && customStart && customEnd) {
      const s = new Date(customStart);
      s.setHours(0, 0, 0, 0);
      const e = new Date(customEnd);
      e.setHours(23, 59, 59, 999);

      return {
        startDate: s,
        endDate: e,
        label: `${customStart} to ${customEnd}`,
        periodKey: 'custom',
      };
    }

    if (period === DashboardPeriod.PREVIOUS_MONTH) {
      const prevMonthYear = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
      const prevMonthIdx = now.getMonth() === 0 ? 11 : now.getMonth() - 1;
      const s = new Date(Date.UTC(prevMonthYear, prevMonthIdx, 1, 0, 0, 0, 0));
      const e = new Date(Date.UTC(prevMonthYear, prevMonthIdx + 1, 0, 23, 59, 59, 999));
      const monthName = s.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });

      return {
        startDate: s,
        endDate: e,
        label: `Previous Month (${monthName} ${prevMonthYear})`,
        periodKey: 'previous-month',
      };
    }

    if (period === DashboardPeriod.LAST_3_MONTHS) {
      const s = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 2, 1, 0, 0, 0, 0));
      const e = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999));

      return {
        startDate: s,
        endDate: e,
        label: 'Last 3 Months',
        periodKey: 'last-3-months',
      };
    }

    if (period === DashboardPeriod.LAST_6_MONTHS) {
      const s = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 5, 1, 0, 0, 0, 0));
      const e = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999));

      return {
        startDate: s,
        endDate: e,
        label: 'Last 6 Months',
        periodKey: 'last-6-months',
      };
    }

    if (period === DashboardPeriod.LAST_12_MONTHS) {
      const s = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 11, 1, 0, 0, 0, 0));
      const e = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999));

      return {
        startDate: s,
        endDate: e,
        label: 'Last 12 Months',
        periodKey: 'last-12-months',
      };
    }

    // Default: CURRENT_MONTH
    const s = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0));
    const e = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999));
    const curMonthName = s.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });

    return {
      startDate: s,
      endDate: e,
      label: `Current Month (${curMonthName} ${now.getFullYear()})`,
      periodKey: 'current-month',
    };
  }

  /**
   * Helper to resolve the current Indian Financial Year (April 1 to March 31).
   */
  public static getCurrentFinancialYearRange(): { startDate: Date; endDate: Date } {
    const now = new Date();
    const currentMonth = now.getMonth(); // 0 = Jan, 3 = April
    const currentYear = now.getFullYear();

    const fyStartYear = currentMonth >= 3 ? currentYear : currentYear - 1;
    const fyEndYear = fyStartYear + 1;

    const startDate = new Date(Date.UTC(fyStartYear, 3, 1, 0, 0, 0, 0)); // April 1
    const endDate = new Date(Date.UTC(fyEndYear, 2, 31, 23, 59, 59, 999)); // March 31

    return { startDate, endDate };
  }

  /**
   * Computes trailing monthly cash flow metrics (Income, Expense, Net Flow)
   * and reconstructs historical end-of-month liquid asset balances from actual ledger movements.
   */
  public static async computeCashFlowTrends(
    userId: string | mongoose.Types.ObjectId,
    currentTotalLiquidAssets: Decimal,
    monthsCount = 6,
    primaryCurrency = 'INR'
  ): Promise<MonthlyCashFlowTrend[]> {
    const now = new Date();
    const monthBuckets: Array<{
      monthKey: string;
      monthLabel: string;
      start: Date;
      end: Date;
    }> = [];

    for (let i = monthsCount - 1; i >= 0; i--) {
      const year = now.getFullYear();
      const month = now.getMonth() - i;
      const start = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
      const end = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59, 999));
      const monthKey = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
      const monthLabel = start.toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

      monthBuckets.push({ monthKey, monthLabel, start, end });
    }

    const overallStart = monthBuckets[0].start;

    // Fetch all liquid accounts for the user in primary currency
    const liquidAccounts = await Account.find({
      userId,
      accountType: { $ne: AccountType.CREDIT_CARD },
      currency: primaryCurrency as Currency,
      isArchived: false,
    }).lean();

    const liquidAccountIds = new Set(liquidAccounts.map((a) => a._id.toString()));

    // Fetch all transactions from overallStart to now
    const transactions = await Transaction.find({
      userId,
      status: { $in: [TransactionStatus.POSTED, TransactionStatus.CLEARED] },
      transactionDate: { $gte: overallStart },
    })
      .select('accountId type amount transactionDate transferGroupId')
      .lean();

    // Group transactions by month bucket
    const trends: MonthlyCashFlowTrend[] = [];

    for (const b of monthBuckets) {
      let income = new Decimal(0);
      let expenses = new Decimal(0);

      // Transactions belonging to this month
      const bucketTxs = transactions.filter(
        (t) => t.transactionDate >= b.start && t.transactionDate <= b.end
      );

      for (const tx of bucketTxs) {
        const amt = MoneyUtil.toDecimal(tx.amount);
        if (tx.type === TransactionType.INCOME) {
          income = income.plus(amt);
        } else if (tx.type === TransactionType.EXPENSE) {
          expenses = expenses.plus(amt);
        } else if (tx.type === TransactionType.REFUND) {
          // Contra-expense: refunds reduce monthly expenses
          expenses = expenses.minus(amt);
        }
      }

      if (expenses.lessThan(0)) {
        expenses = new Decimal(0);
      }

      const netCashFlow = income.minus(expenses);

      // Deterministic liquid balance at end of this month:
      // Current balance minus subsequent net changes in liquid accounts after b.end
      const subsequentTxs = transactions.filter(
        (t) => t.transactionDate > b.end && liquidAccountIds.has(t.accountId.toString())
      );

      let subsequentNetLiquidChange = new Decimal(0);
      for (const st of subsequentTxs) {
        const sAmt = MoneyUtil.toDecimal(st.amount);
        if (st.type === TransactionType.INCOME || st.type === TransactionType.REFUND) {
          subsequentNetLiquidChange = subsequentNetLiquidChange.plus(sAmt);
        } else if (st.type === TransactionType.EXPENSE) {
          subsequentNetLiquidChange = subsequentNetLiquidChange.minus(sAmt);
        } else if (st.type === TransactionType.TRANSFER) {
          // For transfer legs on liquid accounts:
          // Inflow increases, outflow decreases
          // We can check if isSourceAccount or check TransferGroup
          // If metadata indicates or standard leg:
          const isSource = (st.metadata as Record<string, unknown> | undefined)?.isTransferLeg === 'SOURCE';
          if (isSource) {
            subsequentNetLiquidChange = subsequentNetLiquidChange.minus(sAmt);
          } else {
            subsequentNetLiquidChange = subsequentNetLiquidChange.plus(sAmt);
          }
        }
      }

      const historicalLiquidBalance = currentTotalLiquidAssets.minus(subsequentNetLiquidChange);

      trends.push({
        monthKey: b.monthKey,
        monthLabel: b.monthLabel,
        income: income.toFixed(2),
        expenses: expenses.toFixed(2),
        netCashFlow: netCashFlow.toFixed(2),
        liquidAssetBalance: historicalLiquidBalance.toFixed(2),
      });
    }

    return trends;
  }

  /**
   * Computes category expense breakdown:
   * - Unwinds split transactions to respective split categories (zero parent double-counting)
   * - Deducts refunds from category totals (contra-expenses)
   * - Preserves parent and child category relationships
   * - Excludes internal transfers
   */
  public static async computeCategoryExpenseBreakdown(
    userId: string | mongoose.Types.ObjectId,
    startDate: Date,
    endDate: Date,
    view: 'monthly' | 'yearly' = 'monthly'
  ): Promise<{
    items: CategoryExpenseBreakdownItem[];
    totalExpenses: string;
    view: 'monthly' | 'yearly';
  }> {
    const transactions = await Transaction.find({
      userId,
      status: { $in: [TransactionStatus.POSTED, TransactionStatus.CLEARED] },
      type: { $in: [TransactionType.EXPENSE, TransactionType.REFUND] },
      transactionDate: { $gte: startDate, $lte: endDate },
    })
      .populate('categoryId', 'name color icon parentId')
      .populate('splits.categoryId', 'name color icon parentId')
      .lean();

    // Map of Category ID -> Decimal total
    const categoryTotals = new Map<
      string,
      {
        id: string;
        name: string;
        parentId?: string;
        color?: string;
        icon?: string;
        netTotal: Decimal;
      }
    >();

    // Pre-fetch parent categories map to enrich parent details
    const allCategories = await Category.find({
      $or: [{ userId }, { isDefault: true }],
    })
      .select('_id name')
      .lean();

    const categoryNameMap = new Map<string, string>();
    for (const c of allCategories) {
      categoryNameMap.set(c._id.toString(), c.name);
    }

    for (const tx of transactions) {
      const isRefund = tx.type === TransactionType.REFUND;

      if (tx.splits && tx.splits.length > 0) {
        // Process each split individually
        for (const split of tx.splits) {
          const splitAmt = MoneyUtil.toDecimal(split.amount);
          const cat = split.categoryId as unknown as {
            _id?: mongoose.Types.ObjectId;
            name?: string;
            parentId?: mongoose.Types.ObjectId;
            color?: string;
            icon?: string;
          } | null;

          const catId = cat?._id ? cat._id.toString() : 'uncategorized';
          const catName = cat?.name || 'Uncategorized';
          const parentId = cat?.parentId ? cat.parentId.toString() : undefined;

          const existing = categoryTotals.get(catId) || {
            id: catId,
            name: catName,
            parentId,
            color: cat?.color || '#94A3B8',
            icon: cat?.icon,
            netTotal: new Decimal(0),
          };

          existing.netTotal = isRefund
            ? existing.netTotal.minus(splitAmt)
            : existing.netTotal.plus(splitAmt);

          categoryTotals.set(catId, existing);
        }
      } else {
        // Standard un-split transaction
        const txAmt = MoneyUtil.toDecimal(tx.amount);
        const cat = tx.categoryId as unknown as {
          _id?: mongoose.Types.ObjectId;
          name?: string;
          parentId?: mongoose.Types.ObjectId;
          color?: string;
          icon?: string;
        } | null;

        const catId = cat?._id ? cat._id.toString() : 'uncategorized';
        const catName = cat?.name || 'Uncategorized';
        const parentId = cat?.parentId ? cat.parentId.toString() : undefined;

        const existing = categoryTotals.get(catId) || {
          id: catId,
          name: catName,
          parentId,
          color: cat?.color || '#94A3B8',
          icon: cat?.icon,
          netTotal: new Decimal(0),
        };

        existing.netTotal = isRefund
          ? existing.netTotal.minus(txAmt)
          : existing.netTotal.plus(txAmt);

        categoryTotals.set(catId, existing);
      }
    }

    // Filter out categories with <= 0 net spending (e.g. fully refunded)
    let totalExpenseSum = new Decimal(0);
    const positiveCategories = Array.from(categoryTotals.values()).filter((c) =>
      c.netTotal.greaterThan(0)
    );

    for (const c of positiveCategories) {
      totalExpenseSum = totalExpenseSum.plus(c.netTotal);
    }

    // Sort descending by amount
    positiveCategories.sort((a, b) => (b.netTotal.greaterThan(a.netTotal) ? 1 : -1));

    const items: CategoryExpenseBreakdownItem[] = positiveCategories.map((c) => {
      const percentage = totalExpenseSum.greaterThan(0)
        ? c.netTotal
          .dividedBy(totalExpenseSum)
          .times(100)
          .toDecimalPlaces(1)
          .toNumber()
        : 0;

      return {
        categoryId: c.id,
        categoryName: c.name,
        parentCategoryId: c.parentId,
        parentCategoryName: c.parentId ? categoryNameMap.get(c.parentId) : undefined,
        color: c.color,
        icon: c.icon,
        netAmount: c.netTotal.toFixed(2),
        percentage,
      };
    });

    return {
      items,
      totalExpenses: totalExpenseSum.toFixed(2),
      view,
    };
  }
}
