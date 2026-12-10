/**
 * WealthOS - Financial Transaction Service
 * Core business engine for single-entry and double-entry ledger transactions,
 * split allocations, atomic inter-account transfers, and audit logs.
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import {
  AuditAction,
  AuditEntityType,
  CategoryType,
  Currency,
  TransactionSource,
  TransactionStatus,
  TransactionType,
  TransferStatus,
} from '@/types/enums';
import { Account, Category, Transaction, TransactionDocument, TransferGroup } from '@/models';
import { CreateTransactionInput, CreateTransferInput, TransactionFilterInput, UpdateTransactionInput } from '@/lib/validators';
import { BadRequestError, NotFoundError } from '@/lib/errors/app-error';
import { AuditService } from './audit-service';
import { BalanceService } from './balance-service';
import { MoneyUtil } from '@/lib/utils/money';

function serializeDecimalValue(value: unknown): string {
  if (value === null || value === undefined) return '0.00';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value.toString() : '0.00';
  if (typeof value === 'object') {
    const obj = value as { $numberDecimal?: unknown; toString?: () => string };
    if (typeof obj.$numberDecimal === 'string') {
      return obj.$numberDecimal;
    }
    if (typeof obj.toString === 'function') {
      const str = obj.toString();
      if (str && str !== '[object Object]') return str;
    }
  }
  return '0.00';
}

function serializeTransactionDto<T extends object>(tx: T): T {
  const source = tx as Record<string, unknown>;
  const result: Record<string, unknown> = {
    ...source,
    amount: serializeDecimalValue(source.amount),
  };

  if (source.convertedAmount !== undefined && source.convertedAmount !== null) {
    result.convertedAmount = serializeDecimalValue(source.convertedAmount);
  }

  if (Array.isArray(source.splits)) {
    result.splits = source.splits.map((split) => {
      if (split && typeof split === 'object') {
        const s = split as Record<string, unknown>;
        return {
          ...s,
          amount: serializeDecimalValue(s.amount),
        };
      }
      return split;
    });
  }

  if (source.originalTransactionId && typeof source.originalTransactionId === 'object') {
    const orig = source.originalTransactionId as Record<string, unknown>;
    if ('amount' in orig) {
      result.originalTransactionId = {
        ...orig,
        amount: serializeDecimalValue(orig.amount),
      };
    }
  }

  return result as T;
}

export interface TransactionSummaryStats {
  totalIncome: string;
  totalExpenses: string;
  netCashFlow: string;
  totalCount: number;
}

export interface PaginatedTransactionsResult {
  transactions: Array<Record<string, unknown>>;
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
  summary: TransactionSummaryStats;
}

export class TransactionService {
  /**
   * Helper to run an operation inside a MongoDB transaction session with automatic
   * retry on TransientTransactionError/WriteConflict, otherwise falling back
   * to direct execution for standalone/memory-server environments.
   */
  private static async executeWithSessionOrDirect<T>(
    callback: (session?: mongoose.ClientSession) => Promise<T>,
    maxRetries: number = 3
  ): Promise<T> {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      let session: mongoose.ClientSession | undefined = undefined;
      try {
        session = await mongoose.startSession();
        session.startTransaction();
        const result = await callback(session);
        await session.commitTransaction();
        return result;
      } catch (err: unknown) {
        if (session && session.inTransaction()) {
          try {
            await session.abortTransaction();
          } catch {
            // Ignore abort failures on uninitialized replica sets
          }
        }

        const msg = err instanceof Error ? err.message : String(err);
        const errorLabels = (err as { errorLabels?: string[] })?.errorLabels || [];
        const isTransient =
          errorLabels.includes('TransientTransactionError') ||
          (err as { code?: number })?.code === 112 ||
          (err as { codeName?: string })?.codeName === 'WriteConflict' ||
          msg.includes('catalog changes') ||
          msg.includes('WriteConflict');

        if (isTransient && attempt < maxRetries) {
          if (session) {
            try {
              await session.endSession();
            } catch {
              // Ignore endSession failures
            }
            session = undefined;
          }
          await new Promise((res) => setTimeout(res, 50 * attempt));
          continue;
        }

        // If error is due to standalone MongoDB not supporting transactions/replica set operations, retry directly
        const isStandaloneReplicaError =
          msg.includes('Transaction numbers are only allowed') ||
          msg.includes('does not support retryable writes') ||
          msg.includes('does not support transactions') ||
          msg.includes('retryWrites=false') ||
          (err as { code?: number })?.code === 20 ||
          (err as { codeName?: string })?.codeName === 'IllegalOperation';

        if (isStandaloneReplicaError) {
          if (session) {
            try {
              await session.endSession();
            } catch {
              // Ignore endSession failures
            }
            session = undefined;
          }
          return await callback(undefined);
        }
        throw err;
      } finally {
        if (session) {
          try {
            await session.endSession();
          } catch {
            // Ignore endSession failures
          }
        }
      }
    }
    throw new Error('Transaction execution failed after maximum retries');
  }

  /**
   * Records an Income, Expense, Refund, or Adjustment transaction.
   * Transfers must be executed via `createTransfer` for double-entry integrity.
   */
  public static async createTransaction(
    userId: string | mongoose.Types.ObjectId,
    input: CreateTransactionInput,
    reqInfo?: { ip?: string; userAgent?: string }
  ) {
    if (input.type === TransactionType.TRANSFER) {
      throw new BadRequestError('Inter-account transfers must be created via the /api/v1/transfers endpoint');
    }

    // 0. Idempotency Check
    const idempotencyKey = (input.metadata as Record<string, unknown> | undefined)?.idempotencyKey;
    if (idempotencyKey) {
      const existing = await Transaction.findOne({
        userId,
        'metadata.idempotencyKey': idempotencyKey,
      })
        .populate('accountId', 'name accountType color icon institutionName')
        .populate('categoryId', 'name type color icon')
        .populate('splits.categoryId', 'name type color icon')
        .lean();
      if (existing) {
        return existing;
      }
    }

    // 1. Validate Account ownership and active status
    const account = await Account.findOne({
      _id: input.accountId,
      userId,
    }).lean();

    if (!account) {
      throw new NotFoundError('Account not found or access denied');
    }

    if (account.isArchived) {
      throw new BadRequestError('Cannot post transactions to an archived account');
    }

    if (!account.isActive) {
      throw new BadRequestError('Cannot post transactions to an inactive account');
    }

    // 2. Validate Category if provided and enforce compatibility
    let resolvedCategoryId: mongoose.Types.ObjectId | null = null;
    if (input.categoryId) {
      const category = await Category.findOne({
        _id: input.categoryId,
        $or: [{ userId }, { isDefault: true }],
      }).lean();

      if (!category) {
        throw new NotFoundError('Category not found or access denied');
      }

      // Enforce transaction-category type compatibility
      if (input.type === TransactionType.EXPENSE && category.type !== CategoryType.EXPENSE) {
        throw new BadRequestError(`Cannot assign income category '${category.name}' to an expense transaction`);
      }
      if (input.type === TransactionType.INCOME && category.type !== CategoryType.INCOME) {
        throw new BadRequestError(`Cannot assign expense category '${category.name}' to an income transaction`);
      }
      if (input.type === TransactionType.REFUND && category.type !== CategoryType.EXPENSE) {
        throw new BadRequestError(`Refund category must be an expense category, got '${category.name}'`);
      }

      resolvedCategoryId = new mongoose.Types.ObjectId(input.categoryId);
    }

    // 3. Validate Split Categories if provided
    const splitsToPersist = [];
    if (input.splits && input.splits.length > 0) {
      const categoryIds = input.splits.map((s) => s.categoryId);
      const categoriesFound = await Category.find({
        _id: { $in: categoryIds },
        $or: [{ userId }, { isDefault: true }],
      }).lean();

      if (categoriesFound.length !== new Set(categoryIds).size) {
        throw new BadRequestError('One or more categories specified in splits could not be found or are inaccessible');
      }

      // Check category compatibility for all split rows
      for (const cat of categoriesFound) {
        if (input.type === TransactionType.EXPENSE && cat.type !== CategoryType.EXPENSE) {
          throw new BadRequestError(`Split category '${cat.name}' is an income category and cannot be used in an expense split`);
        }
        if (input.type === TransactionType.INCOME && cat.type !== CategoryType.INCOME) {
          throw new BadRequestError(`Split category '${cat.name}' is an expense category and cannot be used in an income split`);
        }
      }

      // Check sum of splits with Decimal.js
      const splitSum = input.splits.reduce(
        (acc, s) => acc.plus(MoneyUtil.toDecimal(s.amount)),
        new Decimal(0)
      );
      const totalAmount = MoneyUtil.toDecimal(input.amount);

      if (!splitSum.equals(totalAmount)) {
        throw new BadRequestError(`Split total (${splitSum.toFixed(2)}) must exactly equal transaction amount (${totalAmount.toFixed(2)})`);
      }

      for (const s of input.splits) {
        const splitAmt = MoneyUtil.toDecimal(s.amount);
        if (splitAmt.lessThanOrEqualTo(0)) {
          throw new BadRequestError('Split amounts must be strictly positive');
        }
        splitsToPersist.push({
          categoryId: new mongoose.Types.ObjectId(s.categoryId),
          amount: mongoose.Types.Decimal128.fromString(s.amount),
          description: s.description || undefined,
        });
      }
    }

    // 4. Validate Refund against Original Expense
    let resolvedOriginalTxId: mongoose.Types.ObjectId | null = null;
    if (input.type === TransactionType.REFUND && input.originalTransactionId) {
      const originalTx = await Transaction.findOne({
        _id: input.originalTransactionId,
        userId,
      }).lean();

      if (!originalTx) {
        throw new NotFoundError('Original expense transaction for refund was not found or access denied');
      }

      if (originalTx.type !== TransactionType.EXPENSE) {
        throw new BadRequestError('Refunds can only reference an original expense transaction');
      }

      // Find existing active refunds referencing this expense
      const priorRefunds = await Transaction.find({
        originalTransactionId: originalTx._id,
        status: { $ne: TransactionStatus.CANCELLED },
      }).select('amount').lean();

      const alreadyRefunded = priorRefunds.reduce(
        (acc, r) => acc.plus(MoneyUtil.toDecimal(r.amount)),
        new Decimal(0)
      );

      const originalTotal = MoneyUtil.toDecimal(originalTx.amount);
      const remainingRefundable = originalTotal.minus(alreadyRefunded);
      const requestedRefund = MoneyUtil.toDecimal(input.amount);

      if (requestedRefund.greaterThan(remainingRefundable)) {
        throw new BadRequestError(
          `Refund amount of ₹${requestedRefund.toFixed(2)} exceeds remaining refundable balance of ₹${remainingRefundable.toFixed(2)} for this expense (Original: ₹${originalTotal.toFixed(2)}, Already Refunded: ₹${alreadyRefunded.toFixed(2)})`
        );
      }

      resolvedOriginalTxId = new mongoose.Types.ObjectId(input.originalTransactionId);

      // Inherit category from original expense if not explicitly provided
      if (!resolvedCategoryId && originalTx.categoryId) {
        resolvedCategoryId = new mongoose.Types.ObjectId(originalTx.categoryId.toString());
      }
    }

    // 5. Create Transaction
    const transaction = await Transaction.create({
      userId: new mongoose.Types.ObjectId(userId.toString()),
      accountId: new mongoose.Types.ObjectId(input.accountId),
      categoryId: resolvedCategoryId,
      type: input.type,
      amount: mongoose.Types.Decimal128.fromString(input.amount),
      currency: input.currency || account.currency,
      description: input.description,
      transactionDate: new Date(input.transactionDate),
      source: input.source || TransactionSource.MANUAL,
      status: input.status || TransactionStatus.POSTED,
      originalTransactionId: resolvedOriginalTxId,
      importBatchId: input.importBatchId ? new mongoose.Types.ObjectId(input.importBatchId) : null,
      payee: input.payee,
      notes: input.notes,
      tags: input.tags || [],
      splits: splitsToPersist,
      metadata: input.metadata || {},
    });

    // 6. Audit Logging
    await AuditService.log({
      userId,
      entityType: AuditEntityType.TRANSACTION,
      entityId: transaction._id,
      action: AuditAction.CREATE,
      newValues: {
        accountId: input.accountId,
        type: input.type,
        amount: input.amount,
        description: input.description,
        originalTransactionId: input.originalTransactionId,
      },
      ipAddress: reqInfo?.ip,
      userAgent: reqInfo?.userAgent,
    });

    // 7. Update cached balance
    await BalanceService.reconcileAccountBalance(userId, input.accountId);

    // 8. Return fully populated transaction
    const createdTx = await Transaction.findById(transaction._id)
      .populate('accountId', 'name accountType color icon institutionName')
      .populate('categoryId', 'name type color icon')
      .populate('splits.categoryId', 'name type color icon')
      .populate('originalTransactionId', 'description amount transactionDate type')
      .lean();

    return createdTx ? serializeTransactionDto(createdTx) : createdTx;
  }

  /**
   * Executes an atomic double-entry transfer between two accounts.
   * Creates a TransferGroup and two linked Transactions (Debit & Credit legs).
   */
  public static async createTransfer(
    userId: string | mongoose.Types.ObjectId,
    input: CreateTransferInput,
    reqInfo?: { ip?: string; userAgent?: string }
  ) {
    if (input.sourceAccountId === input.destinationAccountId) {
      throw new BadRequestError('Source and destination accounts must be distinct');
    }

    // 0. Idempotency Check
    const idempotencyKey = (input as { idempotencyKey?: string }).idempotencyKey;
    if (idempotencyKey) {
      const existingGroup = await TransferGroup.findOne({
        userId,
        'metadata.idempotencyKey': idempotencyKey,
      });
      if (existingGroup) {
        const [sourceTx, destinationTx] = await Promise.all([
          Transaction.findById(existingGroup.sourceTransactionId),
          Transaction.findById(existingGroup.destinationTransactionId),
        ]);
        return {
          transferGroup: existingGroup,
          sourceTransaction: sourceTx,
          destinationTransaction: destinationTx,
        };
      }
    }

    // 1. Verify accounts ownership and status
    const [sourceAccount, destinationAccount] = await Promise.all([
      Account.findOne({ _id: input.sourceAccountId, userId }).lean(),
      Account.findOne({ _id: input.destinationAccountId, userId }).lean(),
    ]);

    if (!sourceAccount) {
      throw new NotFoundError('Source account not found or access denied');
    }
    if (!destinationAccount) {
      throw new NotFoundError('Destination account not found or access denied');
    }

    if (sourceAccount.isArchived || destinationAccount.isArchived) {
      throw new BadRequestError('Cannot execute transfers involving an archived account');
    }

    if (!sourceAccount.isActive || !destinationAccount.isActive) {
      throw new BadRequestError('Cannot execute transfers involving an inactive account');
    }

    if (sourceAccount.currency !== destinationAccount.currency) {
      throw new BadRequestError(
        `Transfers between different currencies (${sourceAccount.currency} to ${destinationAccount.currency}) are not supported yet`
      );
    }

    // 2. Perform Atomic Double-Entry Creation
    return await this.executeWithSessionOrDirect(async (session) => {
      // Create TransferGroup
      const [transferGroup] = await TransferGroup.create(
        [
          {
            userId: new mongoose.Types.ObjectId(userId.toString()),
            sourceAccountId: new mongoose.Types.ObjectId(input.sourceAccountId),
            destinationAccountId: new mongoose.Types.ObjectId(input.destinationAccountId),
            amount: mongoose.Types.Decimal128.fromString(input.amount),
            currency: input.currency || sourceAccount.currency,
            transactionDate: new Date(input.transactionDate),
            description: input.description,
            status: TransferStatus.COMPLETED,
          },
        ],
        { session }
      );

      // Create Source Leg (Outflow)
      const [sourceTx] = await Transaction.create(
        [
          {
            userId: new mongoose.Types.ObjectId(userId.toString()),
            accountId: new mongoose.Types.ObjectId(input.sourceAccountId),
            type: TransactionType.TRANSFER,
            amount: mongoose.Types.Decimal128.fromString(input.amount),
            currency: input.currency || sourceAccount.currency,
            description: `Transfer to ${destinationAccount.name}: ${input.description}`,
            transactionDate: new Date(input.transactionDate),
            source: TransactionSource.MANUAL,
            status: TransactionStatus.POSTED,
            transferGroupId: transferGroup._id,
            metadata: {
              isOutflow: true,
              transferRole: 'SOURCE',
              counterpartAccountId: destinationAccount._id.toString(),
              counterpartAccountName: destinationAccount.name,
            },
          },
        ],
        { session }
      );

      // Create Destination Leg (Inflow)
      const [destinationTx] = await Transaction.create(
        [
          {
            userId: new mongoose.Types.ObjectId(userId.toString()),
            accountId: new mongoose.Types.ObjectId(input.destinationAccountId),
            type: TransactionType.TRANSFER,
            amount: mongoose.Types.Decimal128.fromString(input.amount),
            currency: input.currency || destinationAccount.currency,
            description: `Transfer from ${sourceAccount.name}: ${input.description}`,
            transactionDate: new Date(input.transactionDate),
            source: TransactionSource.MANUAL,
            status: TransactionStatus.POSTED,
            transferGroupId: transferGroup._id,
            metadata: {
              isOutflow: false,
              transferRole: 'DESTINATION',
              counterpartAccountId: sourceAccount._id.toString(),
              counterpartAccountName: sourceAccount.name,
            },
          },
        ],
        { session }
      );

      // Update TransferGroup with Transaction IDs
      await TransferGroup.updateOne(
        { _id: transferGroup._id },
        {
          sourceTransactionId: sourceTx._id,
          destinationTransactionId: destinationTx._id,
        },
        { session }
      );

      // Audit Log
      await AuditService.log({
        userId,
        entityType: AuditEntityType.TRANSFER_GROUP,
        entityId: transferGroup._id,
        action: AuditAction.CREATE,
        newValues: {
          sourceAccountId: input.sourceAccountId,
          destinationAccountId: input.destinationAccountId,
          amount: input.amount,
        },
        ipAddress: reqInfo?.ip,
        userAgent: reqInfo?.userAgent,
        session,
      });

      // Recalculate both balances
      await BalanceService.reconcileAccountBalance(userId, sourceAccount._id, session);
      await BalanceService.reconcileAccountBalance(userId, destinationAccount._id, session);

      return {
        transferGroup,
        sourceTransaction: sourceTx,
        destinationTransaction: destinationTx,
      };
    });
  }

  /**
   * Retrieves a paginated list of transactions with server-side filtering, sorting,
   * search, and financial summary calculation.
   */
  public static async getTransactions(
    userId: string | mongoose.Types.ObjectId,
    filters: TransactionFilterInput
  ): Promise<PaginatedTransactionsResult> {
    const query: Record<string, unknown> = {
      userId: new mongoose.Types.ObjectId(userId.toString()),
    };

    if (filters.accountId) {
      query.accountId = new mongoose.Types.ObjectId(filters.accountId);
    }

    if (filters.categoryId) {
      const catId = new mongoose.Types.ObjectId(filters.categoryId);
      query.$or = [{ categoryId: catId }, { 'splits.categoryId': catId }];
    }

    if (filters.type) {
      query.type = filters.type;
    }

    if (filters.status) {
      query.status = filters.status;
    }

    // Date Range
    if (filters.startDate || filters.endDate) {
      const dateFilter: Record<string, Date> = {};
      if (filters.startDate) {
        dateFilter.$gte = new Date(filters.startDate);
      }
      if (filters.endDate) {
        const end = new Date(filters.endDate);
        // Include the entire end day if it was provided as a string without time
        if (typeof filters.endDate === 'string' && filters.endDate.length <= 10) {
          end.setHours(23, 59, 59, 999);
        }
        dateFilter.$lte = end;
      }
      query.transactionDate = dateFilter;
    }

    // Search in Description or Payee
    if (filters.search) {
      const searchRegex = new RegExp(filters.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      if (query.$or) {
        query.$and = [
          { $or: query.$or },
          { $or: [{ description: searchRegex }, { payee: searchRegex }] },
        ];
        delete query.$or;
      } else {
        query.$or = [{ description: searchRegex }, { payee: searchRegex }];
      }
    }

    // Amount Range
    if (filters.minAmount || filters.maxAmount) {
      const amountFilter: Record<string, mongoose.Types.Decimal128> = {};
      if (filters.minAmount) {
        amountFilter.$gte = mongoose.Types.Decimal128.fromString(filters.minAmount);
      }
      if (filters.maxAmount) {
        amountFilter.$lte = mongoose.Types.Decimal128.fromString(filters.maxAmount);
      }
      query.amount = amountFilter;
    }

    // Pagination
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
    const skip = (page - 1) * limit;

    // Sorting
    const sortField = (filters.sortBy || 'transactionDate') as string;
    const sortDirection = filters.sortOrder === 'asc' ? 1 : -1;
    const sortOptions: Record<string, 1 | -1> = { [sortField]: sortDirection };
    if (sortField !== '_id') {
      sortOptions._id = -1; // deterministic secondary sort
    }

    // Execute query, count, and summary aggregation in parallel
    const [total, transactions, aggregationStats] = await Promise.all([
      Transaction.countDocuments(query),
      Transaction.find(query)
        .sort(sortOptions)
        .skip(skip)
        .limit(limit)
        .populate('accountId', 'name accountType color icon institutionName')
        .populate('categoryId', 'name type color icon')
        .populate('splits.categoryId', 'name type color icon')
        .populate('transferGroupId', 'sourceAccountId destinationAccountId')
        .lean(),
      Transaction.aggregate([
        { $match: query },
        {
          $group: {
            _id: '$type',
            totalAmount: { $sum: '$amount' },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    // Compute cash flow metrics for the current filtered slice:
    // Refunds reduce net expenses (contra-expense accounting) rather than inflating income.
    let totalIncome = new Decimal(0);
    let grossExpenses = new Decimal(0);
    let totalRefunds = new Decimal(0);

    for (const stat of aggregationStats) {
      const amount = MoneyUtil.toDecimal(stat.totalAmount || 0);
      if (stat._id === TransactionType.INCOME) {
        totalIncome = totalIncome.plus(amount);
      } else if (stat._id === TransactionType.EXPENSE) {
        grossExpenses = grossExpenses.plus(amount);
      } else if (stat._id === TransactionType.REFUND) {
        totalRefunds = totalRefunds.plus(amount);
      }
    }

    const netExpenses = grossExpenses.minus(totalRefunds);
    const netCashFlow = totalIncome.minus(netExpenses);

    return {
      transactions: transactions.map((tx) =>
        serializeTransactionDto(tx as unknown as Record<string, unknown>)
      ),
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
      summary: {
        totalIncome: totalIncome.toFixed(2),
        totalExpenses: netExpenses.toFixed(2),
        netCashFlow: netCashFlow.toFixed(2),
        totalCount: total,
      },
    };
  }

  /**
   * Generates a category-level spending breakdown, accurately allocating split transactions
   * to their respective split categories and deducting refunds (contra-expenses) without double-counting.
   */
  public static async getCategorySpendingSummary(
    userId: string | mongoose.Types.ObjectId,
    filters: {
      startDate?: string | Date;
      endDate?: string | Date;
      accountId?: string | mongoose.Types.ObjectId;
      currency?: Currency;
    } = {}
  ): Promise<{
    breakdown: Array<{
      categoryId: string;
      categoryName: string;
      color?: string;
      icon?: string;
      netAmount: string;
      percentage: number;
    }>;
    totalSpending: string;
  }> {
    const query: Record<string, unknown> = {
      userId: new mongoose.Types.ObjectId(userId.toString()),
      type: { $in: [TransactionType.EXPENSE, TransactionType.REFUND] },
      status: { $in: [TransactionStatus.POSTED, TransactionStatus.CLEARED] },
    };

    if (filters.currency) {
      query.currency = filters.currency;
    }

    if (filters.accountId) {
      query.accountId = new mongoose.Types.ObjectId(filters.accountId);
    }

    if (filters.startDate || filters.endDate) {
      const dateFilter: Record<string, Date> = {};
      if (filters.startDate) dateFilter.$gte = new Date(filters.startDate);
      if (filters.endDate) {
        const end = new Date(filters.endDate);
        if (typeof filters.endDate === 'string' && filters.endDate.length <= 10) {
          end.setHours(23, 59, 59, 999);
        }
        dateFilter.$lte = end;
      }
      query.transactionDate = dateFilter;
    }

    const transactions = await Transaction.find(query)
      .populate('categoryId', 'name color icon type')
      .populate('splits.categoryId', 'name color icon type')
      .lean();

    const categoryMap = new Map<
      string,
      {
        id: string;
        name: string;
        color?: string;
        icon?: string;
        total: Decimal;
      }
    >();

    for (const tx of transactions) {
      const isRefund = tx.type === TransactionType.REFUND;
      const txAmount = MoneyUtil.toDecimal(tx.amount);

      if (tx.splits && tx.splits.length > 0) {
        for (const split of tx.splits) {
          const splitAmount = MoneyUtil.toDecimal(split.amount);
          const cat = split.categoryId as unknown as { _id?: mongoose.Types.ObjectId; name?: string; color?: string; icon?: string };
          const catId = cat?._id ? cat._id.toString() : 'uncategorized';
          const catName = cat?.name || 'Uncategorized';

          const existing = categoryMap.get(catId) || {
            id: catId,
            name: catName,
            color: cat?.color,
            icon: cat?.icon,
            total: new Decimal(0),
          };

          existing.total = isRefund ? existing.total.minus(splitAmount) : existing.total.plus(splitAmount);
          categoryMap.set(catId, existing);
        }
      } else {
        const cat = tx.categoryId as unknown as { _id?: mongoose.Types.ObjectId; name?: string; color?: string; icon?: string };
        const catId = cat?._id ? cat._id.toString() : 'uncategorized';
        const catName = cat?.name || 'Uncategorized';

        const existing = categoryMap.get(catId) || {
          id: catId,
          name: catName,
          color: cat?.color,
          icon: cat?.icon,
          total: new Decimal(0),
        };

        existing.total = isRefund ? existing.total.minus(txAmount) : existing.total.plus(txAmount);
        categoryMap.set(catId, existing);
      }
    }

    let overallTotal = new Decimal(0);
    for (const item of categoryMap.values()) {
      overallTotal = overallTotal.plus(item.total);
    }

    const breakdownList = [];
    for (const item of categoryMap.values()) {
      const netAmountStr = item.total.toFixed(2);
      const pct = overallTotal.greaterThan(0)
        ? Math.round(item.total.dividedBy(overallTotal).toNumber() * 10000) / 100
        : 0;

      breakdownList.push({
        categoryId: item.id,
        categoryName: item.name,
        color: item.color,
        icon: item.icon,
        netAmount: netAmountStr,
        percentage: Math.max(0, pct),
      });
    }

    breakdownList.sort((a, b) => parseFloat(b.netAmount) - parseFloat(a.netAmount));

    return {
      breakdown: breakdownList,
      totalSpending: overallTotal.toFixed(2),
    };
  }

  /**
   * Retrieves single transaction by ID.
   */
  public static async getTransactionById(
    userId: string | mongoose.Types.ObjectId,
    transactionId: string | mongoose.Types.ObjectId
  ) {
    const transaction = await Transaction.findOne({
      _id: transactionId,
      userId,
    })
      .populate('accountId', 'name accountType color icon institutionName')
      .populate('categoryId', 'name type color icon')
      .populate('splits.categoryId', 'name type color icon')
      .populate({
        path: 'transferGroupId',
        populate: [
          { path: 'sourceAccountId', select: 'name accountType color icon' },
          { path: 'destinationAccountId', select: 'name accountType color icon' },
        ],
      })
      .lean();

    if (!transaction) {
      throw new NotFoundError('Transaction not found or access denied');
    }

    return serializeTransactionDto(transaction);
  }

  /**
   * Updates an existing transaction.
   * If the transaction is part of a transfer and amount is modified, updates both legs atomically.
   */
  public static async updateTransaction(
    userId: string | mongoose.Types.ObjectId,
    transactionId: string | mongoose.Types.ObjectId,
    input: UpdateTransactionInput,
    reqInfo?: { ip?: string; userAgent?: string }
  ) {
    const existing = await Transaction.findOne({
      _id: transactionId,
      userId,
    });

    if (!existing) {
      throw new NotFoundError('Transaction not found or access denied');
    }

    // 1. If it is part of a TransferGroup
    if (existing.type === TransactionType.TRANSFER && existing.transferGroupId) {
      return await this.updateTransferTransaction(userId, existing, input, reqInfo);
    }

    // 2. Validate category if modified
    if (input.categoryId !== undefined) {
      if (input.categoryId) {
        const category = await Category.findOne({
          _id: input.categoryId,
          $or: [{ userId }, { isDefault: true }],
        }).lean();

        if (!category) {
          throw new NotFoundError('Category not found or access denied');
        }

        if (existing.type === TransactionType.EXPENSE && category.type !== CategoryType.EXPENSE) {
          throw new BadRequestError(`Cannot assign income category '${category.name}' to an expense transaction`);
        }
        if (existing.type === TransactionType.INCOME && category.type !== CategoryType.INCOME) {
          throw new BadRequestError(`Cannot assign expense category '${category.name}' to an income transaction`);
        }
        if (existing.type === TransactionType.REFUND && category.type !== CategoryType.EXPENSE) {
          throw new BadRequestError(`Refund category must be an expense category, got '${category.name}'`);
        }

        existing.categoryId = new mongoose.Types.ObjectId(input.categoryId);
      } else {
        existing.categoryId = null;
      }
    }

    // 3. Handle splits if updated
    if (input.splits !== undefined) {
      if (input.splits.length > 0) {
        const targetAmountStr = input.amount || existing.amount.toString();
        const splitSum = input.splits.reduce(
          (acc, s) => acc.plus(MoneyUtil.toDecimal(s.amount)),
          new Decimal(0)
        );
        const totalAmount = MoneyUtil.toDecimal(targetAmountStr);

        if (!splitSum.equals(totalAmount)) {
          throw new BadRequestError(`Split total (${splitSum.toFixed(2)}) must exactly equal transaction amount (${totalAmount.toFixed(2)})`);
        }

        // Validate split categories compatibility
        const catIds = input.splits.map((s) => s.categoryId);
        const cats = await Category.find({
          _id: { $in: catIds },
          $or: [{ userId }, { isDefault: true }],
        }).lean();

        for (const c of cats) {
          if (existing.type === TransactionType.EXPENSE && c.type !== CategoryType.EXPENSE) {
            throw new BadRequestError(`Split category '${c.name}' is an income category and cannot be used in an expense split`);
          }
          if (existing.type === TransactionType.INCOME && c.type !== CategoryType.INCOME) {
            throw new BadRequestError(`Split category '${c.name}' is an expense category and cannot be used in an income split`);
          }
        }

        const splitsToPersist = input.splits.map((s) => ({
          categoryId: new mongoose.Types.ObjectId(s.categoryId),
          amount: mongoose.Types.Decimal128.fromString(s.amount),
          description: s.description || undefined,
        }));

        existing.splits = splitsToPersist as unknown as typeof existing.splits;
      } else {
        existing.splits = [];
      }
    }

    // 4. Update amount with refund constraints
    if (input.amount) {
      const newAmount = MoneyUtil.toDecimal(input.amount);

      // 4a. If reducing an expense, ensure it does not drop below existing refunds
      if (existing.type === TransactionType.EXPENSE) {
        const existingRefunds = await Transaction.find({
          originalTransactionId: existing._id,
          status: { $ne: TransactionStatus.CANCELLED },
        }).select('amount').lean();

        const totalRefunded = existingRefunds.reduce(
          (acc, r) => acc.plus(MoneyUtil.toDecimal(r.amount)),
          new Decimal(0)
        );

        if (newAmount.lessThan(totalRefunded)) {
          throw new BadRequestError(
            `Cannot reduce expense amount to ₹${newAmount.toFixed(2)} because ₹${totalRefunded.toFixed(2)} in refunds already exists for it`
          );
        }
      }

      // 4b. If editing a refund, ensure it does not exceed original expense remaining balance
      if (existing.type === TransactionType.REFUND && existing.originalTransactionId) {
        const origExpense = await Transaction.findById(existing.originalTransactionId).lean();
        if (origExpense) {
          const otherRefunds = await Transaction.find({
            originalTransactionId: existing.originalTransactionId,
            _id: { $ne: existing._id },
            status: { $ne: TransactionStatus.CANCELLED },
          }).select('amount').lean();

          const otherRefundsTotal = otherRefunds.reduce(
            (acc, r) => acc.plus(MoneyUtil.toDecimal(r.amount)),
            new Decimal(0)
          );

          const remaining = MoneyUtil.toDecimal(origExpense.amount).minus(otherRefundsTotal);
          if (newAmount.greaterThan(remaining)) {
            throw new BadRequestError(
              `Updated refund amount ₹${newAmount.toFixed(2)} exceeds remaining refundable balance ₹${remaining.toFixed(2)} for the original expense`
            );
          }
        }
      }

      existing.amount = mongoose.Types.Decimal128.fromString(input.amount);
    }
    if (input.description) {
      existing.description = input.description;
    }
    if (input.transactionDate) {
      existing.transactionDate = new Date(input.transactionDate);
    }
    if (input.status) {
      existing.status = input.status;
    }
    if (input.payee !== undefined) {
      existing.payee = input.payee;
    }
    if (input.notes !== undefined) {
      existing.notes = input.notes;
    }
    if (input.tags) {
      existing.tags = input.tags;
    }
    if (input.metadata) {
      existing.metadata = { ...existing.metadata, ...input.metadata };
    }

    await existing.save();

    // 5. Audit Logging
    await AuditService.log({
      userId,
      entityType: AuditEntityType.TRANSACTION,
      entityId: existing._id,
      action: AuditAction.UPDATE,
      newValues: {
        amount: input.amount,
        description: input.description,
        status: input.status,
      },
      ipAddress: reqInfo?.ip,
      userAgent: reqInfo?.userAgent,
    });

    // 6. Reconcile balance
    await BalanceService.reconcileAccountBalance(userId, existing.accountId);

    return await this.getTransactionById(userId, existing._id);
  }

  /**
   * Helper to update a transfer-linked transaction while keeping both legs synchronized.
   */
  private static async updateTransferTransaction(
    userId: string | mongoose.Types.ObjectId,
    tx: TransactionDocument,
    input: UpdateTransactionInput,
    reqInfo?: { ip?: string; userAgent?: string }
  ) {
    if (!tx.transferGroupId) {
      throw new NotFoundError('Associated TransferGroup record not found');
    }

    const transferGroup = await TransferGroup.findOne({
      _id: tx.transferGroupId,
      userId,
    });

    if (!transferGroup) {
      throw new NotFoundError('Associated TransferGroup record not found');
    }

    // Find counterpart transaction
    const counterpart = await Transaction.findOne({
      transferGroupId: tx.transferGroupId,
      _id: { $ne: tx._id },
      userId,
    });

    return await this.executeWithSessionOrDirect(async (session) => {
      const updateData: Record<string, unknown> = {};
      if (input.transactionDate) {
        updateData.transactionDate = new Date(input.transactionDate);
        transferGroup.transactionDate = new Date(input.transactionDate);
      }
      if (input.amount) {
        updateData.amount = mongoose.Types.Decimal128.fromString(input.amount);
        transferGroup.amount = mongoose.Types.Decimal128.fromString(input.amount);
      }
      if (input.status) {
        updateData.status = input.status;
      }
      if (input.description) {
        updateData.description = input.description;
        transferGroup.description = input.description;
      }

      // Update current leg
      await Transaction.updateOne({ _id: tx._id }, { $set: updateData }, { session });

      // Update counterpart leg with the same amount and date
      if (counterpart) {
        const counterpartUpdates: Record<string, unknown> = {};
        if (input.amount) counterpartUpdates.amount = updateData.amount;
        if (input.transactionDate) counterpartUpdates.transactionDate = updateData.transactionDate;
        if (input.status) counterpartUpdates.status = updateData.status;

        await Transaction.updateOne({ _id: counterpart._id }, { $set: counterpartUpdates }, { session });
      }

      await transferGroup.save({ session });

      // Recalculate both balances if amount changed
      if (input.amount) {
        await BalanceService.reconcileAccountBalance(userId, tx.accountId, session);
        if (counterpart) {
          await BalanceService.reconcileAccountBalance(userId, counterpart.accountId, session);
        }
      }

      // Audit Log
      await AuditService.log({
        userId,
        entityType: AuditEntityType.TRANSACTION,
        entityId: tx._id,
        action: AuditAction.UPDATE,
        newValues: { amount: input.amount, description: input.description },
        ipAddress: reqInfo?.ip,
        userAgent: reqInfo?.userAgent,
        session,
      });

      return await Transaction.findById(tx._id)
        .populate('accountId', 'name accountType color icon institutionName')
        .populate('transferGroupId')
        .lean();
    });
  }

  /**
   * Deletes a transaction from the ledger.
   * If it is a transfer transaction, atomically cleans up both legs and the TransferGroup.
   */
  public static async deleteTransaction(
    userId: string | mongoose.Types.ObjectId,
    transactionId: string | mongoose.Types.ObjectId,
    reqInfo?: { ip?: string; userAgent?: string }
  ) {
    const transaction = await Transaction.findOne({
      _id: transactionId,
      userId,
    });

    if (!transaction) {
      throw new NotFoundError('Transaction not found or access denied');
    }

    // 1. If it is part of a TransferGroup, delete both legs and the transfer group
    if (transaction.type === TransactionType.TRANSFER && transaction.transferGroupId) {
      const transferGroup = await TransferGroup.findOne({
        _id: transaction.transferGroupId,
        userId,
      });

      const pairedTransactions = await Transaction.find({
        transferGroupId: transaction.transferGroupId,
        userId,
      });

      await this.executeWithSessionOrDirect(async (session) => {
        // Delete all transactions linked to this transfer
        await Transaction.deleteMany(
          { transferGroupId: transaction.transferGroupId, userId },
          { session }
        );

        // Delete the TransferGroup record
        if (transferGroup) {
          await TransferGroup.deleteOne({ _id: transferGroup._id }, { session });
        }

        // Reconcile balances for all affected accounts
        for (const pt of pairedTransactions) {
          await BalanceService.reconcileAccountBalance(userId, pt.accountId, session);
        }

        // Audit Log
        if (transaction.transferGroupId) {
          await AuditService.log({
            userId,
            entityType: AuditEntityType.TRANSFER_GROUP,
            entityId: transaction.transferGroupId as mongoose.Types.ObjectId,
            action: AuditAction.DELETE,
            previousValues: {
              transactionId: transaction._id.toString(),
              transferGroupId: transaction.transferGroupId.toString(),
            },
            ipAddress: reqInfo?.ip,
            userAgent: reqInfo?.userAgent,
            session,
          });
        }
      });

      return {
        success: true,
        message: 'Transfer and its linked ledger transactions deleted successfully',
      };
    }

    // 2. Standard Transaction Deletion
    const accountId = transaction.accountId;
    await Transaction.deleteOne({ _id: transaction._id });

    // Reconcile balance
    await BalanceService.reconcileAccountBalance(userId, accountId);

    // Audit Log
    await AuditService.log({
      userId,
      entityType: AuditEntityType.TRANSACTION,
      entityId: transaction._id,
      action: AuditAction.DELETE,
      previousValues: {
        accountId: accountId.toString(),
        type: transaction.type,
        amount: transaction.amount.toString(),
        description: transaction.description,
      },
      ipAddress: reqInfo?.ip,
      userAgent: reqInfo?.userAgent,
    });

    return {
      success: true,
      message: 'Transaction deleted successfully',
    };
  }
}
