/**
 * WealthOS - Recurring Transactions Service
 * Manages recurring rules, concurrency-safe occurrence execution, bounded catch-up,
 * failure recovery, and upcoming/overdue occurrence queues.
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import {
  AuditAction,
  AuditEntityType,
  CategoryType,
  Currency,
  OccurrenceStatus,
  RecurrenceExecutionMode,
  RecurrenceMissedPolicy,
  RecurringStatus,
  SubscriptionStatus,
  TransactionSource,
  TransactionStatus,
  TransactionType,
} from '@/types/enums';
import {
  DashboardRecurringSummary,
  RecurringOccurrenceItem,
  RecurringTransactionItem,
} from '@/types/recurring';
import {
  Account,
  Category,
  RecurringOccurrence,
  RecurringOccurrenceDocument,
  RecurringTransaction,
  RecurringTransactionDocument,
  Subscription,
} from '@/models';
import { MoneyUtil } from '@/lib/utils/money';
import { withTransaction } from '@/lib/mongodb';
import { AuditService } from './audit-service';
import { TransactionService } from './transaction-service';
import { RecurrenceScheduler } from './recurrence-scheduler';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import {
  CreateRecurringTransactionInput,
  CreateRecurringTransactionSchema,
  ExecuteOccurrenceInput,
  ExecuteOccurrenceSchema,
  RecurringListQuerySchema,
  SkipOccurrenceInput,
  SkipOccurrenceSchema,
  UpdateRecurringTransactionInput,
  UpdateRecurringTransactionSchema,
} from '@/lib/validators/recurring.validator';

const MAX_CATCHUP_OCCURRENCES = 12;

interface AuditContext {
  ipAddress?: string;
  userAgent?: string;
}

export class RecurringService {
  /**
   * Validates account(s) and category ownership & compatibility for a recurring rule.
   */
  private static async validateRuleTargets(
    userId: string | mongoose.Types.ObjectId,
    type: TransactionType,
    accountId: string,
    destinationAccountId?: string | null,
    categoryId?: string | null
  ): Promise<{ currency: Currency }> {
    const account = await Account.findOne({ _id: accountId, userId }).lean();
    if (!account) {
      throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
    }
    if (account.isArchived || !account.isActive) {
      throw new BadRequestError('Source account must be active and not archived.');
    }

    if (type === TransactionType.TRANSFER) {
      if (!destinationAccountId || destinationAccountId === accountId) {
        throw new BadRequestError(ResponseMessages.TRANSACTION_TRANSFER_REQUIRES_DISTINCT_ACCOUNTS);
      }
      const dest = await Account.findOne({ _id: destinationAccountId, userId }).lean();
      if (!dest) {
        throw new NotFoundError('Destination account not found or access denied.');
      }
      if (dest.isArchived || !dest.isActive) {
        throw new BadRequestError('Destination account must be active and not archived.');
      }
      if (dest.currency !== account.currency) {
        throw new BadRequestError('Cross-currency recurring transfers are not supported.');
      }
    } else if (categoryId) {
      const cat = await Category.findOne({
        _id: categoryId,
        $or: [{ userId }, { isDefault: true, userId: null }],
        isActive: true,
      }).lean();
      if (!cat) {
        throw new NotFoundError(ResponseMessages.CATEGORY_NOT_FOUND);
      }
      if (type === TransactionType.EXPENSE && cat.type !== CategoryType.EXPENSE) {
        throw new BadRequestError('Expense recurring rule requires an expense category.');
      }
      if (type === TransactionType.INCOME && cat.type !== CategoryType.INCOME) {
        throw new BadRequestError('Income recurring rule requires an income category.');
      }
    }

    return { currency: account.currency };
  }

  /**
   * Creates a new recurring transaction rule and materializes its initial upcoming occurrence.
   */
  public static async createRecurring(
    userId: string | mongoose.Types.ObjectId,
    rawInput: CreateRecurringTransactionInput,
    auditContext?: AuditContext,
    externalSession?: mongoose.ClientSession
  ): Promise<RecurringTransactionDocument> {
    const parsed = CreateRecurringTransactionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    if (input.idempotencyKey) {
      const existing = await RecurringTransaction.findOne({
        userId,
        idempotencyKey: input.idempotencyKey,
      });
      if (existing) {
        return existing;
      }
    }

    const { currency: accountCurrency } = await this.validateRuleTargets(
      userId,
      input.type,
      input.accountId,
      input.destinationAccountId,
      input.categoryId
    );

    const normalizedStart = RecurrenceScheduler.normalizeToISTDate(input.startDate);
    const normalizedEnd = input.endDate ? RecurrenceScheduler.normalizeToISTDate(input.endDate) : null;
    const { day: anchorDayOfMonth } = RecurrenceScheduler.getISTDateParts(normalizedStart);

    const persist = async (session?: mongoose.ClientSession) => {
      const [created] = await RecurringTransaction.create(
        [
          {
            userId: new mongoose.Types.ObjectId(userId.toString()),
            name: input.name,
            description: input.description,
            type: input.type,
            amount: MoneyUtil.toDecimal128(input.amount),
            currency: input.currency || accountCurrency,
            accountId: new mongoose.Types.ObjectId(input.accountId),
            destinationAccountId: input.destinationAccountId
              ? new mongoose.Types.ObjectId(input.destinationAccountId)
              : null,
            categoryId: input.categoryId ? new mongoose.Types.ObjectId(input.categoryId) : null,
            holdingId: input.holdingId ? new mongoose.Types.ObjectId(input.holdingId) : null,
            frequency: input.frequency,
            interval: input.interval,
            anchorDayOfMonth,
            startDate: normalizedStart,
            endDate: normalizedEnd,
            nextOccurrenceDate: normalizedStart,
            executionMode: input.executionMode,
            missedPolicy: input.missedPolicy,
            reminderConfig: input.reminderConfig,
            ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
            status: RecurringStatus.ACTIVE,
            version: 1,
          },
        ],
        { session }
      );

      // Materialize first occurrence record
      const todayEnd = RecurrenceScheduler.getISTEndOfDay(new Date());
      const initialStatus =
        normalizedStart.getTime() <= todayEnd.getTime()
          ? OccurrenceStatus.DUE
          : OccurrenceStatus.UPCOMING;

      await RecurringOccurrence.create(
        [
          {
            recurringTransactionId: created._id,
            userId: created.userId,
            scheduledDate: normalizedStart,
            amount: created.amount,
            status: initialStatus,
          },
        ],
        { session }
      );

      await AuditService.log({
        userId,
        entityType: AuditEntityType.RECURRING_TRANSACTION,
        entityId: created._id,
        action: AuditAction.CREATE,
        newValues: {
          name: created.name,
          type: created.type,
          amount: MoneyUtil.toDecimal(created.amount).toFixed(2),
          frequency: created.frequency,
          executionMode: created.executionMode,
        },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return created;
    };

    try {
      if (externalSession) {
        return await persist(externalSession);
      }
      return await withTransaction((session) => persist(session));
    } catch (err: unknown) {
      const isDuplicateKey =
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code?: number }).code === 11000;
      if (isDuplicateKey && input.idempotencyKey) {
        const existing = await RecurringTransaction.findOne({
          userId,
          idempotencyKey: input.idempotencyKey,
        });
        if (existing) {
          return existing;
        }
      }
      throw err;
    }
  }

  /**
   * Updates an active or paused recurring transaction rule.
   */
  public static async updateRecurring(
    userId: string | mongoose.Types.ObjectId,
    recurringId: string,
    rawInput: UpdateRecurringTransactionInput,
    auditContext?: AuditContext
  ): Promise<RecurringTransactionDocument> {
    if (!mongoose.Types.ObjectId.isValid(recurringId)) {
      throw new ValidationError('Invalid recurring transaction ID.');
    }
    const parsed = UpdateRecurringTransactionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const existing = await RecurringTransaction.findOne({ _id: recurringId, userId });
    if (!existing) {
      throw new NotFoundError(ResponseMessages.RECURRING_NOT_FOUND);
    }
    if (existing.status === RecurringStatus.CANCELLED) {
      throw new BadRequestError('Cancelled recurring rules cannot be updated.');
    }

    const nextType = input.type ?? existing.type;
    const nextAccountId = input.accountId ?? existing.accountId.toString();
    const nextDestId =
    nextType === TransactionType.TRANSFER
      ? input.destinationAccountId !== undefined
        ? input.destinationAccountId
        : existing.destinationAccountId?.toString() || null
      : null;
    const nextCategoryId =
    nextType !== TransactionType.TRANSFER
      ? input.categoryId !== undefined
        ? input.categoryId
        : existing.categoryId?.toString() || null
      : null;

    await this.validateRuleTargets(userId, nextType, nextAccountId, nextDestId, nextCategoryId);

    if (input.name !== undefined) existing.name = input.name;
    if (input.description !== undefined) existing.description = input.description;
    if (input.type !== undefined) {
      existing.type = nextType;
      if (nextType !== TransactionType.TRANSFER) {
        existing.destinationAccountId = null;
      } else {
        existing.categoryId = null;
      }
    }
    if (input.amount !== undefined) existing.amount = MoneyUtil.toDecimal128(input.amount);
    if (input.accountId !== undefined) existing.accountId = new mongoose.Types.ObjectId(input.accountId);
      if (input.destinationAccountId !== undefined && nextType === TransactionType.TRANSFER) {
        existing.destinationAccountId = input.destinationAccountId
          ? new mongoose.Types.ObjectId(input.destinationAccountId)
          : null;
      }
        if (input.categoryId !== undefined && nextType !== TransactionType.TRANSFER) {
          existing.categoryId = input.categoryId ? new mongoose.Types.ObjectId(input.categoryId) : null;
        }

        const scheduleChanged =
          input.frequency !== undefined ||
          input.interval !== undefined ||
          input.startDate !== undefined ||
          input.nextOccurrenceDate !== undefined ||
          input.endDate !== undefined;

        if (input.frequency !== undefined) existing.frequency = input.frequency;
        if (input.interval !== undefined) existing.interval = input.interval;
        if (input.startDate !== undefined) {
          const normalizedStart = RecurrenceScheduler.normalizeToISTDate(input.startDate);
          existing.startDate = normalizedStart;
          existing.anchorDayOfMonth = RecurrenceScheduler.getISTDateParts(normalizedStart).day;
        }
        if (input.endDate !== undefined) {
          existing.endDate = input.endDate ? RecurrenceScheduler.normalizeToISTDate(input.endDate) : null;
        }

        if (existing.endDate && existing.endDate.getTime() < existing.startDate.getTime()) {
          throw new ValidationError('End date cannot be earlier than start date.');
        }

        if (input.nextOccurrenceDate !== undefined) {
          existing.nextOccurrenceDate = input.nextOccurrenceDate
            ? RecurrenceScheduler.normalizeToISTDate(input.nextOccurrenceDate)
            : null;
        } else if (
          input.frequency !== undefined ||
          input.interval !== undefined ||
          input.startDate !== undefined
        ) {
          existing.nextOccurrenceDate = existing.lastExecutedDate
            ? RecurrenceScheduler.computeNextOccurrenceDate(
              existing.lastExecutedDate,
              existing.frequency,
              existing.interval,
              existing.anchorDayOfMonth,
              existing.endDate
            )
            : existing.startDate;
        }

        if (
          existing.endDate &&
          existing.nextOccurrenceDate &&
          existing.nextOccurrenceDate.getTime() > existing.endDate.getTime()
        ) {
          throw new ValidationError('Next occurrence date cannot be after end date.');
        }

        if (input.status !== undefined) existing.status = input.status;
        if (input.executionMode !== undefined) existing.executionMode = input.executionMode;
        if (input.missedPolicy !== undefined) existing.missedPolicy = input.missedPolicy;
        if (input.reminderConfig !== undefined) existing.reminderConfig = input.reminderConfig;
        existing.version += 1;

        await existing.save();

        // Update unexecuted UPCOMING/DUE occurrence amounts and next scheduled date without mutating past ledger history
        if (input.amount !== undefined) {
          await RecurringOccurrence.updateMany(
            {
              recurringTransactionId: existing._id,
              userId,
              status: { $in: [OccurrenceStatus.UPCOMING, OccurrenceStatus.DUE] },
            },
            { $set: { amount: existing.amount } }
          );
        }

        if (scheduleChanged && existing.nextOccurrenceDate) {
          const todayEnd = RecurrenceScheduler.getISTEndOfDay(new Date());
          const nextOccStatus =
            existing.nextOccurrenceDate.getTime() <= todayEnd.getTime()
              ? OccurrenceStatus.DUE
              : OccurrenceStatus.UPCOMING;

          const latestPendingOcc = await RecurringOccurrence.findOne({
            recurringTransactionId: existing._id,
            userId,
            status: { $in: [OccurrenceStatus.UPCOMING, OccurrenceStatus.DUE] },
          }).sort({ scheduledDate: -1 });

          if (latestPendingOcc) {
            latestPendingOcc.scheduledDate = existing.nextOccurrenceDate;
            latestPendingOcc.status = nextOccStatus;
            latestPendingOcc.amount = existing.amount;
            await latestPendingOcc.save();
          }
        }

        await AuditService.log({
          userId,
          entityType: AuditEntityType.RECURRING_TRANSACTION,
          entityId: existing._id,
          action: AuditAction.UPDATE,
          newValues: { version: existing.version, amount: MoneyUtil.toDecimal(existing.amount).toFixed(2) },
          ipAddress: auditContext?.ipAddress,
          userAgent: auditContext?.userAgent,
        });

        return existing;
      }

  /**
   * Pauses an active recurring rule (blocks automatic execution until resumed).
   */
  public static async pauseRecurring(
        userId: string | mongoose.Types.ObjectId,
        recurringId: string,
        auditContext?: AuditContext
      ): Promise<RecurringTransactionDocument> {
    if (!mongoose.Types.ObjectId.isValid(recurringId)) {
      throw new ValidationError('Invalid recurring transaction ID.');
    }

    const existing = await RecurringTransaction.findOne({ _id: recurringId, userId });
    if (!existing) throw new NotFoundError(ResponseMessages.RECURRING_NOT_FOUND);
    if (existing.status === RecurringStatus.CANCELLED) {
      throw new BadRequestError('Cannot pause a cancelled recurring rule.');
    }

    existing.status = RecurringStatus.PAUSED;
    existing.version += 1;
    await existing.save();

    await AuditService.log({
      userId,
      entityType: AuditEntityType.RECURRING_TRANSACTION,
      entityId: existing._id,
      action: AuditAction.UPDATE,
      newValues: { status: RecurringStatus.PAUSED },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return existing;
  }

  /**
   * Resumes a paused recurring rule, advancing nextOccurrenceDate if needed.
   */
  public static async resumeRecurring(
    userId: string | mongoose.Types.ObjectId,
    recurringId: string,
    auditContext?: AuditContext
  ): Promise<RecurringTransactionDocument> {
    if (!mongoose.Types.ObjectId.isValid(recurringId)) {
      throw new ValidationError('Invalid recurring transaction ID.');
    }

    const existing = await RecurringTransaction.findOne({ _id: recurringId, userId });
    if (!existing) throw new NotFoundError(ResponseMessages.RECURRING_NOT_FOUND);
    if (existing.status === RecurringStatus.CANCELLED) {
      throw new BadRequestError('Cannot resume a cancelled recurring rule.');
    }

    existing.status = RecurringStatus.ACTIVE;
    existing.version += 1;
    await existing.save();

    await AuditService.log({
      userId,
      entityType: AuditEntityType.RECURRING_TRANSACTION,
      entityId: existing._id,
      action: AuditAction.UPDATE,
      newValues: { status: RecurringStatus.ACTIVE },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return existing;
  }

  /**
   * Cancels a recurring rule and marks unexecuted occurrences as SKIPPED.
   */
  public static async cancelRecurring(
    userId: string | mongoose.Types.ObjectId,
    recurringId: string,
    auditContext?: AuditContext
  ): Promise<RecurringTransactionDocument> {
    if (!mongoose.Types.ObjectId.isValid(recurringId)) {
      throw new ValidationError('Invalid recurring transaction ID.');
    }

    return withTransaction(async (session) => {
      const existing = await RecurringTransaction.findOne({ _id: recurringId, userId }).session(session);
      if (!existing) throw new NotFoundError(ResponseMessages.RECURRING_NOT_FOUND);

      existing.status = RecurringStatus.CANCELLED;
      existing.nextOccurrenceDate = null;
      existing.version += 1;
      await existing.save({ session });

      await RecurringOccurrence.updateMany(
        {
          recurringTransactionId: existing._id,
          userId,
          status: { $in: [OccurrenceStatus.UPCOMING, OccurrenceStatus.DUE] },
        },
        { $set: { status: OccurrenceStatus.SKIPPED, errorMessage: 'Cancelled by user' } },
        { session }
      );

      await AuditService.log({
        userId,
        entityType: AuditEntityType.RECURRING_TRANSACTION,
        entityId: existing._id,
        action: AuditAction.DELETE,
        newValues: { status: RecurringStatus.CANCELLED },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return existing;
    });
  }

  /**
   * Ensures an occurrence record exists for (recurringTransactionId, scheduledDate) safely
   * under concurrent calls using upsert + E11000 fallback.
   */
  private static async ensureOccurrenceRecord(
    rule: RecurringTransactionDocument,
    scheduledDate: Date,
    initialStatus: OccurrenceStatus
  ): Promise<RecurringOccurrenceDocument> {
    const normalized = RecurrenceScheduler.normalizeToISTDate(scheduledDate);

    try {
      const doc = await RecurringOccurrence.findOneAndUpdate(
        {
          recurringTransactionId: rule._id,
          scheduledDate: normalized,
        },
        {
          $setOnInsert: {
            recurringTransactionId: rule._id,
            userId: rule.userId,
            scheduledDate: normalized,
            amount: rule.amount,
            status: initialStatus,
          },
        },
        { upsert: true, returnDocument: 'after' }
      );
      return doc!;
    } catch (err: unknown) {
      // Handle race on unique index
      if ((err as { code?: number })?.code === 11000) {
        const existing = await RecurringOccurrence.findOne({
          recurringTransactionId: rule._id,
          scheduledDate: normalized,
        });
        if (existing) return existing;
      }
      throw err;
    }
  }

  /**
   * Concurrency-safe execution of a scheduled occurrence.
   * Uses atomic status claim (`PROCESSING`) + TransactionService idempotency keys.
   * On failure, marks occurrence `FAILED` without advancing the schedule.
   */
  public static async executeOccurrence(
    userId: string | mongoose.Types.ObjectId,
    recurringId: string,
    rawInput: ExecuteOccurrenceInput = {},
    auditContext?: AuditContext
  ): Promise<{
    occurrence: RecurringOccurrenceDocument;
    alreadyProcessed: boolean;
  }> {
    if (!mongoose.Types.ObjectId.isValid(recurringId)) {
      throw new ValidationError('Invalid recurring transaction ID.');
    }

    const parsed = ExecuteOccurrenceSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const rule = await RecurringTransaction.findOne({ _id: recurringId, userId });
    if (!rule) {
      throw new NotFoundError(ResponseMessages.RECURRING_NOT_FOUND);
    }

    if (rule.status === RecurringStatus.CANCELLED) {
      throw new BadRequestError('Cannot execute a cancelled recurring transaction.');
    }
    if (rule.status === RecurringStatus.PAUSED) {
      throw new BadRequestError('Cannot execute a paused recurring transaction. Resume it first.');
    }

    // Locate or materialize target occurrence
    let targetOcc: RecurringOccurrenceDocument | null = null;
    if (input.occurrenceId) {
      targetOcc = await RecurringOccurrence.findOne({
        _id: input.occurrenceId,
        recurringTransactionId: rule._id,
        userId,
      });
      if (!targetOcc) throw new NotFoundError(ResponseMessages.OCCURRENCE_NOT_FOUND);
    } else {
      const targetDate = input.scheduledDate
        ? RecurrenceScheduler.normalizeToISTDate(input.scheduledDate)
        : rule.nextOccurrenceDate;

      if (!targetDate) {
        throw new BadRequestError('No scheduled occurrence available to execute.');
      }

      if (rule.endDate && targetDate.getTime() > RecurrenceScheduler.normalizeToISTDate(rule.endDate).getTime()) {
        throw new BadRequestError('Scheduled date is past the configured end date.');
      }

      targetOcc = await this.ensureOccurrenceRecord(rule, targetDate, OccurrenceStatus.DUE);
    }

    // Fast-path idempotency if already generated
    if (targetOcc.status === OccurrenceStatus.GENERATED) {
      return { occurrence: targetOcc, alreadyProcessed: true };
    }
    if (targetOcc.status === OccurrenceStatus.SKIPPED) {
      throw new ConflictError('This occurrence was skipped and cannot be executed.');
    }

    // Atomic concurrency lock: claim occurrence for PROCESSING
    const claimed = await RecurringOccurrence.findOneAndUpdate(
      {
        _id: targetOcc._id,
        userId,
        status: {
          $in: [OccurrenceStatus.UPCOMING, OccurrenceStatus.DUE, OccurrenceStatus.FAILED],
        },
      },
      {
        $set: {
          status: OccurrenceStatus.PROCESSING,
          ...(input.overrideAmount
            ? { amount: MoneyUtil.toDecimal128(input.overrideAmount) }
            : {}),
        },
      },
      { returnDocument: 'after' }
    );

    if (!claimed) {
      // Another concurrent worker claimed or completed it
      const latest = await RecurringOccurrence.findById(targetOcc._id);
      if (latest?.status === OccurrenceStatus.GENERATED) {
        return { occurrence: latest, alreadyProcessed: true };
      }
      throw new ConflictError(ResponseMessages.OCCURRENCE_ALREADY_PROCESSED);
    }

    const effectiveAmount = input.overrideAmount
      ? MoneyUtil.toDecimal(input.overrideAmount).toFixed(2)
      : MoneyUtil.toDecimal(claimed.amount).toFixed(2);
    const idempotencyKey = `rec_${claimed._id.toString()}`;

    try {
      await this.validateRuleTargets(
        userId,
        rule.type,
        rule.accountId.toString(),
        rule.destinationAccountId?.toString() || null,
        rule.categoryId?.toString() || null
      );

      let generatedTransactionId: mongoose.Types.ObjectId | null = null;
      let generatedTransferGroupId: mongoose.Types.ObjectId | null = null;

      if (rule.holdingId) {
        // Delegate SIP / recurring investment contribution to InvestmentService
        const { InvestmentService } = await import('./investment-service');
        const { InvestmentHolding } = await import('@/models');
        const { InvestmentTransactionType } = await import('@/types/enums');
        const holding = await InvestmentHolding.findById(rule.holdingId)
          .select('currentPrice')
          .lean();
        const curPrice = holding?.currentPrice
          ? new Decimal(holding.currentPrice.toString())
          : new Decimal(0);
        const effDec = new Decimal(effectiveAmount);
        const qty = curPrice.greaterThan(0)
          ? effDec.dividedBy(curPrice).toFixed(6)
          : '1';
        const unitPrice = curPrice.greaterThan(0) ? curPrice.toFixed(4) : effectiveAmount;

        const invTx = await InvestmentService.recordTransaction(
          userId,
          {
            holdingId: rule.holdingId.toString(),
            accountId: rule.accountId.toString(),
            transactionType: InvestmentTransactionType.CONTRIBUTION,
            transactionDate: claimed.scheduledDate.toISOString(),
            quantity: qty,
            unitPrice,
            grossAmount: effectiveAmount,
            idempotencyKey,
            notes: `Recurring SIP: ${rule.name}`,
          },
          auditContext,
          TransactionSource.RECURRING
        );
        generatedTransactionId =
          (invTx.linkedLedgerTransactionId as mongoose.Types.ObjectId) || null;
      } else if (rule.loanId) {
        // Delegate EMI execution to LoanService so principal & interest split accurately
        const { LoanService } = await import('./loan-service');
        const repayment = await LoanService.recordEmiPayment(
          userId,
          rule.loanId.toString(),
          {
            paymentAccountId: rule.accountId.toString(),
            amount: input.overrideAmount,
            paymentDate: claimed.scheduledDate.toISOString(),
            idempotencyKey,
          },
          auditContext
        );
        generatedTransactionId =
          (repayment.principalTransactionId as mongoose.Types.ObjectId) ||
          (repayment.interestTransactionId as mongoose.Types.ObjectId) ||
          null;
      } else if (rule.type === TransactionType.TRANSFER) {
        const transferRes = await TransactionService.createTransfer(
          userId,
          {
            sourceAccountId: rule.accountId.toString(),
            destinationAccountId: rule.destinationAccountId!.toString(),
            amount: effectiveAmount,
            currency: rule.currency,
            description: rule.description,
            transactionDate: claimed.scheduledDate.toISOString(),
            idempotencyKey,
          } as Parameters<typeof TransactionService.createTransfer>[1],
          { ip: auditContext?.ipAddress, userAgent: auditContext?.userAgent }
        );
        generatedTransferGroupId = transferRes.transferGroup._id as mongoose.Types.ObjectId;
        if (transferRes.sourceTransaction) {
          generatedTransactionId = transferRes.sourceTransaction._id as mongoose.Types.ObjectId;
        }
      } else {
        const createdTx = await TransactionService.createTransaction(
          userId,
          {
            accountId: rule.accountId.toString(),
            categoryId: rule.categoryId ? rule.categoryId.toString() : undefined,
            type: rule.type,
            amount: effectiveAmount,
            currency: rule.currency,
            description: rule.description,
            transactionDate: claimed.scheduledDate.toISOString(),
            source: TransactionSource.RECURRING,
            status: TransactionStatus.POSTED,
            metadata: {
              idempotencyKey,
              recurringTransactionId: rule._id.toString(),
              recurringOccurrenceId: claimed._id.toString(),
            },
          },
          { ip: auditContext?.ipAddress, userAgent: auditContext?.userAgent }
        );
        generatedTransactionId = createdTx!._id as mongoose.Types.ObjectId;
      }

      // Mark occurrence GENERATED
      const completedOcc = await RecurringOccurrence.findByIdAndUpdate(
        claimed._id,
        {
          $set: {
            status: OccurrenceStatus.GENERATED,
            generatedTransactionId,
            generatedTransferGroupId,
            executedAt: new Date(),
            errorMessage: null,
          },
        },
        { returnDocument: 'after' }
      );

      // Advance schedule if this occurrence corresponds to current/later nextOccurrenceDate
      await this.advanceScheduleAfterResolution(rule, claimed.scheduledDate);

      await AuditService.log({
        userId,
        entityType: AuditEntityType.RECURRING_OCCURRENCE,
        entityId: claimed._id,
        action: AuditAction.CREATE,
        newValues: {
          recurringTransactionId: rule._id.toString(),
          scheduledDate: claimed.scheduledDate.toISOString(),
          amount: effectiveAmount,
          generatedTransactionId: generatedTransactionId?.toString(),
        },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
      });

      return { occurrence: completedOcc!, alreadyProcessed: false };
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : 'Execution failed';
      // Preserve failure state without advancing schedule
      await RecurringOccurrence.findByIdAndUpdate(claimed._id, {
        $set: {
          status: OccurrenceStatus.FAILED,
          errorMessage: errMsg.slice(0, 950),
        },
        $inc: { retryCount: 1 },
      });
      throw error;
    }
  }

  /**
   * Skips a due/upcoming/failed occurrence and advances the schedule if appropriate.
   */
  public static async skipOccurrence(
    userId: string | mongoose.Types.ObjectId,
    recurringId: string,
    rawInput: SkipOccurrenceInput = {},
    auditContext?: AuditContext
  ): Promise<RecurringOccurrenceDocument> {
    if (!mongoose.Types.ObjectId.isValid(recurringId)) {
      throw new ValidationError('Invalid recurring transaction ID.');
    }
    const parsed = SkipOccurrenceSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const rule = await RecurringTransaction.findOne({ _id: recurringId, userId });
    if (!rule) throw new NotFoundError(ResponseMessages.RECURRING_NOT_FOUND);

    let occ: RecurringOccurrenceDocument | null = null;
    if (input.occurrenceId) {
      occ = await RecurringOccurrence.findOne({
        _id: input.occurrenceId,
        recurringTransactionId: rule._id,
        userId,
      });
    } else if (input.scheduledDate || rule.nextOccurrenceDate) {
      const targetDate = input.scheduledDate
        ? RecurrenceScheduler.normalizeToISTDate(input.scheduledDate)
        : rule.nextOccurrenceDate!;
      occ = await this.ensureOccurrenceRecord(rule, targetDate, OccurrenceStatus.DUE);
    }

    if (!occ) throw new NotFoundError(ResponseMessages.OCCURRENCE_NOT_FOUND);
    if (occ.status === OccurrenceStatus.GENERATED) {
      throw new ConflictError('Cannot skip an occurrence that has already generated a transaction.');
    }

    occ.status = OccurrenceStatus.SKIPPED;
    if (input.reason) occ.errorMessage = `Skipped: ${input.reason}`;
    await occ.save();

    await this.advanceScheduleAfterResolution(rule, occ.scheduledDate, false);

    await AuditService.log({
      userId,
      entityType: AuditEntityType.RECURRING_OCCURRENCE,
      entityId: occ._id,
      action: AuditAction.UPDATE,
      newValues: { status: OccurrenceStatus.SKIPPED, scheduledDate: occ.scheduledDate.toISOString() },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return occ;
  }

  /**
   * Advances `nextOccurrenceDate` (and linked Subscription `nextBillingDate`) after execution or skip.
   */
  private static async advanceScheduleAfterResolution(
    rule: RecurringTransactionDocument,
    resolvedDate: Date,
    updateLastExecuted: boolean = true
  ): Promise<void> {
    const normalizedResolved = RecurrenceScheduler.normalizeToISTDate(resolvedDate);
    const currentNext = rule.nextOccurrenceDate
      ? RecurrenceScheduler.normalizeToISTDate(rule.nextOccurrenceDate)
      : null;

    if (updateLastExecuted) {
      if (!rule.lastExecutedDate || normalizedResolved.getTime() > rule.lastExecutedDate.getTime()) {
        rule.lastExecutedDate = normalizedResolved;
      }
    }

    if (!currentNext || normalizedResolved.getTime() >= currentNext.getTime()) {
      const nextDate = RecurrenceScheduler.computeNextOccurrenceDate(
        normalizedResolved,
        rule.frequency,
        rule.interval,
        rule.anchorDayOfMonth,
        rule.endDate
      );

      rule.nextOccurrenceDate = nextDate;
      if (!nextDate) {
        rule.status = RecurringStatus.COMPLETED;
      }
    }

    rule.version += 1;
    await rule.save();

    // Keep linked subscription synchronized
    if (rule.subscriptionId) {
      const subUpdate: Record<string, unknown> = {
        nextBillingDate: rule.nextOccurrenceDate,
      };
      if (rule.status === RecurringStatus.COMPLETED) {
        subUpdate.status = SubscriptionStatus.EXPIRED;
      }
      await Subscription.findByIdAndUpdate(rule.subscriptionId, { $set: subUpdate });
    }
  }

  /**
   * Scheduler-independent bounded batch processor for due recurring transactions.
   * Safe for cron jobs, serverless triggers, or manual user sync.
   */
  public static async processDueRecurrences(options: {
    userId?: string | mongoose.Types.ObjectId;
    maxBatchSize?: number;
    referenceDate?: Date;
  } = {}): Promise<{
    processedRules: number;
    generatedCount: number;
    skippedCount: number;
    queuedManualCount: number;
    failedCount: number;
  }> {
    const referenceDate = options.referenceDate || new Date();
    const todayStart = RecurrenceScheduler.normalizeToISTDate(referenceDate);
    const todayEnd = RecurrenceScheduler.getISTEndOfDay(referenceDate);
    const batchLimit = Math.min(200, Math.max(1, options.maxBatchSize || 50));

    const query: Record<string, unknown> = {
      status: RecurringStatus.ACTIVE,
      nextOccurrenceDate: { $ne: null, $lte: todayEnd },
    };
    if (options.userId) {
      query.userId = options.userId;
    }

    const dueRules = await RecurringTransaction.find(query)
      .sort({ nextOccurrenceDate: 1 })
      .limit(batchLimit);

    let generatedCount = 0;
    let skippedCount = 0;
    let queuedManualCount = 0;
    let failedCount = 0;

    for (const rule of dueRules) {
      let catchupSteps = 0;

      while (
        rule.status === RecurringStatus.ACTIVE &&
        rule.nextOccurrenceDate &&
        rule.nextOccurrenceDate.getTime() <= todayEnd.getTime() &&
        catchupSteps < MAX_CATCHUP_OCCURRENCES
      ) {
        catchupSteps += 1;
        const scheduledDate = RecurrenceScheduler.normalizeToISTDate(rule.nextOccurrenceDate);
        const isOverdue = scheduledDate.getTime() < todayStart.getTime();

        if (rule.executionMode === RecurrenceExecutionMode.MANUAL) {
          await this.ensureOccurrenceRecord(rule, scheduledDate, OccurrenceStatus.DUE);
          queuedManualCount += 1;
          break; // Wait for manual user confirmation rather than advancing past unconfirmed due date
        }

        // AUTOMATIC mode with overdue missed policy handling
        if (isOverdue && rule.missedPolicy === RecurrenceMissedPolicy.SKIP_MISSED) {
          await this.skipOccurrence(rule.userId, rule._id.toString(), {
            scheduledDate: scheduledDate.toISOString(),
            reason: 'Auto-skipped overdue occurrence per policy',
          });
          skippedCount += 1;
          const refreshed = await RecurringTransaction.findById(rule._id);
          if (!refreshed) break;
          rule.nextOccurrenceDate = refreshed.nextOccurrenceDate;
          rule.status = refreshed.status;
          continue;
        }

        if (isOverdue && rule.missedPolicy === RecurrenceMissedPolicy.REQUIRE_MANUAL_CONFIRMATION) {
          await this.ensureOccurrenceRecord(rule, scheduledDate, OccurrenceStatus.DUE);
          queuedManualCount += 1;
          break;
        }

        try {
          const res = await this.executeOccurrence(rule.userId, rule._id.toString(), {
            scheduledDate: scheduledDate.toISOString(),
          });
          if (!res.alreadyProcessed) generatedCount += 1;

          const refreshed = await RecurringTransaction.findById(rule._id);
          if (!refreshed) break;
          rule.nextOccurrenceDate = refreshed.nextOccurrenceDate;
          rule.status = refreshed.status;
        } catch {
          failedCount += 1;
          break; // Stop advancing this rule on failure so user/retry can recover it
        }
      }
    }

    return {
      processedRules: dueRules.length,
      generatedCount,
      skippedCount,
      queuedManualCount,
      failedCount,
    };
  }

  /**
   * Lists recurring configurations for the authenticated user.
   */
  public static async listRecurring(
    userId: string | mongoose.Types.ObjectId,
    rawQuery: Record<string, unknown> = {}
  ): Promise<{
    rules: RecurringTransactionItem[];
    dueOccurrences: RecurringOccurrenceItem[];
  }> {
    const parsed = RecurringListQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const query = parsed.data;

    const filter: Record<string, unknown> = { userId };
    if (query.status) filter.status = query.status;
    if (query.type) filter.type = query.type;
    if (query.executionMode) filter.executionMode = query.executionMode;

    const [docs, dueDocs] = await Promise.all([
      RecurringTransaction.find(filter)
        .populate('accountId', 'name')
        .populate('destinationAccountId', 'name')
        .populate('categoryId', 'name')
        .sort({ status: 1, nextOccurrenceDate: 1, createdAt: -1 })
        .lean(),
      RecurringOccurrence.find({
        userId,
        status: { $in: [OccurrenceStatus.DUE, OccurrenceStatus.FAILED, OccurrenceStatus.UPCOMING] },
      })
        .populate('recurringTransactionId', 'name type currency accountId categoryId')
        .sort({ scheduledDate: 1 })
        .limit(50)
        .lean(),
    ]);

    const rules: RecurringTransactionItem[] = docs.map((d) => {
      const acc = d.accountId as unknown as { _id: mongoose.Types.ObjectId; name?: string } | null;
      const dest = d.destinationAccountId as unknown as {
        _id: mongoose.Types.ObjectId;
        name?: string;
      } | null;
      const cat = d.categoryId as unknown as { _id: mongoose.Types.ObjectId; name?: string } | null;

      return {
        id: d._id.toString(),
        name: d.name,
        description: d.description,
        type: d.type,
        amount: MoneyUtil.toDecimal(d.amount).toFixed(2),
        currency: d.currency,
        accountId: acc?._id ? acc._id.toString() : d.accountId.toString(),
        accountName: acc?.name,
        destinationAccountId: dest?._id ? dest._id.toString() : null,
        destinationAccountName: dest?.name,
        categoryId: cat?._id ? cat._id.toString() : null,
        categoryName: cat?.name,
        frequency: d.frequency,
        interval: d.interval,
        anchorDayOfMonth: d.anchorDayOfMonth,
        startDate: d.startDate.toISOString(),
        endDate: d.endDate ? d.endDate.toISOString() : null,
        nextOccurrenceDate: d.nextOccurrenceDate ? d.nextOccurrenceDate.toISOString() : null,
        lastExecutedDate: d.lastExecutedDate ? d.lastExecutedDate.toISOString() : null,
        executionMode: d.executionMode,
        missedPolicy: d.missedPolicy,
        reminderConfig: d.reminderConfig,
        status: d.status,
        subscriptionId: d.subscriptionId ? d.subscriptionId.toString() : null,
        createdAt: d.createdAt.toISOString(),
        updatedAt: d.updatedAt.toISOString(),
      };
    });

    const dueOccurrences: RecurringOccurrenceItem[] = dueDocs.map((o) => {
      const rule = o.recurringTransactionId as unknown as {
        _id?: mongoose.Types.ObjectId;
        name?: string;
        type?: TransactionType;
        currency?: Currency;
      } | null;

      return {
        id: o._id.toString(),
        recurringTransactionId: rule?._id ? rule._id.toString() : o.recurringTransactionId.toString(),
        recurringName: rule?.name,
        type: rule?.type,
        currency: rule?.currency,
        scheduledDate: o.scheduledDate.toISOString(),
        amount: MoneyUtil.toDecimal(o.amount).toFixed(2),
        status: o.status,
        generatedTransactionId: o.generatedTransactionId ? o.generatedTransactionId.toString() : null,
        generatedTransferGroupId: o.generatedTransferGroupId
          ? o.generatedTransferGroupId.toString()
          : null,
        executedAt: o.executedAt ? o.executedAt.toISOString() : null,
        errorMessage: o.errorMessage || null,
        retryCount: o.retryCount,
      };
    });

    return { rules, dueOccurrences };
  }

  /**
   * Retrieves a single recurring rule and its occurrence history.
   */
  public static async getRecurringDetail(
    userId: string | mongoose.Types.ObjectId,
    recurringId: string
  ): Promise<{
    rule: RecurringTransactionItem;
    occurrences: RecurringOccurrenceItem[];
  }> {
    if (!mongoose.Types.ObjectId.isValid(recurringId)) {
      throw new ValidationError('Invalid recurring transaction ID.');
    }

    const doc = await RecurringTransaction.findOne({ _id: recurringId, userId })
      .populate('accountId', 'name')
      .populate('destinationAccountId', 'name')
      .populate('categoryId', 'name')
      .lean();

    if (!doc) throw new NotFoundError(ResponseMessages.RECURRING_NOT_FOUND);

    const occDocs = await RecurringOccurrence.find({
      recurringTransactionId: doc._id,
      userId,
    })
      .sort({ scheduledDate: -1 })
      .limit(50)
      .lean();

    const acc = doc.accountId as unknown as { _id: mongoose.Types.ObjectId; name?: string } | null;
    const dest = doc.destinationAccountId as unknown as {
      _id: mongoose.Types.ObjectId;
      name?: string;
    } | null;
    const cat = doc.categoryId as unknown as { _id: mongoose.Types.ObjectId; name?: string } | null;

    return {
      rule: {
        id: doc._id.toString(),
        name: doc.name,
        description: doc.description,
        type: doc.type,
        amount: MoneyUtil.toDecimal(doc.amount).toFixed(2),
        currency: doc.currency,
        accountId: acc?._id ? acc._id.toString() : doc.accountId.toString(),
        accountName: acc?.name,
        destinationAccountId: dest?._id ? dest._id.toString() : null,
        destinationAccountName: dest?.name,
        categoryId: cat?._id ? cat._id.toString() : null,
        categoryName: cat?.name,
        frequency: doc.frequency,
        interval: doc.interval,
        anchorDayOfMonth: doc.anchorDayOfMonth,
        startDate: doc.startDate.toISOString(),
        endDate: doc.endDate ? doc.endDate.toISOString() : null,
        nextOccurrenceDate: doc.nextOccurrenceDate ? doc.nextOccurrenceDate.toISOString() : null,
        lastExecutedDate: doc.lastExecutedDate ? doc.lastExecutedDate.toISOString() : null,
        executionMode: doc.executionMode,
        missedPolicy: doc.missedPolicy,
        reminderConfig: doc.reminderConfig,
        status: doc.status,
        subscriptionId: doc.subscriptionId ? doc.subscriptionId.toString() : null,
        createdAt: doc.createdAt.toISOString(),
        updatedAt: doc.updatedAt.toISOString(),
      },
      occurrences: occDocs.map((o) => ({
        id: o._id.toString(),
        recurringTransactionId: o.recurringTransactionId.toString(),
        scheduledDate: o.scheduledDate.toISOString(),
        amount: MoneyUtil.toDecimal(o.amount).toFixed(2),
        status: o.status,
        generatedTransactionId: o.generatedTransactionId ? o.generatedTransactionId.toString() : null,
        generatedTransferGroupId: o.generatedTransferGroupId
          ? o.generatedTransferGroupId.toString()
          : null,
        executedAt: o.executedAt ? o.executedAt.toISOString() : null,
        errorMessage: o.errorMessage || null,
        retryCount: o.retryCount,
      })),
    };
  }

  /**
   * Computes upcoming recurring commitments in a date range for Budget & Dashboard integration.
   * Excludes already-generated occurrences so posted transactions are never double-counted.
   */
  public static async getUpcomingCommitmentsInRange(
    userId: string | mongoose.Types.ObjectId,
    currency: Currency,
    rangeStart: Date,
    rangeEnd: Date
  ): Promise<{
    totalExpenseCommitment: Decimal;
    totalIncomeCommitment: Decimal;
    expenseByCategory: Map<string, Decimal>;
    upcomingItems: Array<{
      id: string;
      name: string;
      type: TransactionType;
      amount: string;
      currency: Currency;
      scheduledDate: string;
      categoryId?: string;
    }>;
  }> {
    const activeRules = await RecurringTransaction.find({
      userId,
      currency,
      status: RecurringStatus.ACTIVE,
      nextOccurrenceDate: { $ne: null },
    })
      .select('name type amount currency categoryId frequency interval anchorDayOfMonth endDate nextOccurrenceDate')
      .lean();

    // Fetch already-resolved occurrences inside the range to prevent double-counting
    const resolvedOccurrences = await RecurringOccurrence.find({
      userId,
      scheduledDate: { $gte: rangeStart, $lte: rangeEnd },
      status: { $in: [OccurrenceStatus.GENERATED, OccurrenceStatus.SKIPPED] },
    })
      .select('recurringTransactionId scheduledDate')
      .lean();

    const resolvedKeySet = new Set(
      resolvedOccurrences.map(
        (o) =>
          `${o.recurringTransactionId.toString()}_${RecurrenceScheduler.normalizeToISTDate(o.scheduledDate).toISOString()}`
      )
    );

    let totalExpenseCommitment = new Decimal(0);
    let totalIncomeCommitment = new Decimal(0);
    const expenseByCategory = new Map<string, Decimal>();
    const upcomingItems: Array<{
      id: string;
      name: string;
      type: TransactionType;
      amount: string;
      currency: Currency;
      scheduledDate: string;
      categoryId?: string;
    }> = [];

    for (const rule of activeRules) {
      const dates = RecurrenceScheduler.projectOccurrencesInRange(
        rule.nextOccurrenceDate,
        rangeStart,
        rangeEnd,
        rule.frequency,
        rule.interval,
        rule.anchorDayOfMonth,
        rule.endDate
      );

      const amt = MoneyUtil.toDecimal(rule.amount);

      for (const dt of dates) {
        const key = `${rule._id.toString()}_${dt.toISOString()}`;
        if (resolvedKeySet.has(key)) continue;

        if (rule.type === TransactionType.EXPENSE) {
          totalExpenseCommitment = totalExpenseCommitment.plus(amt);
          const catId = rule.categoryId ? rule.categoryId.toString() : 'uncategorized';
          expenseByCategory.set(catId, (expenseByCategory.get(catId) || new Decimal(0)).plus(amt));
        } else if (rule.type === TransactionType.INCOME) {
          totalIncomeCommitment = totalIncomeCommitment.plus(amt);
        }

        upcomingItems.push({
          id: rule._id.toString(),
          name: rule.name,
          type: rule.type,
          amount: amt.toFixed(2),
          currency: rule.currency,
          scheduledDate: dt.toISOString(),
          categoryId: rule.categoryId ? rule.categoryId.toString() : undefined,
        });
      }
    }

    upcomingItems.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));

    return {
      totalExpenseCommitment,
      totalIncomeCommitment,
      expenseByCategory,
      upcomingItems,
    };
  }

  /**
   * Generates a compact recurring & subscription summary for the main Dashboard.
   */
  public static async getDashboardRecurringSummary(
    userId: string | mongoose.Types.ObjectId,
    primaryCurrency: Currency = Currency.INR,
    referenceDate: Date = new Date()
  ): Promise<DashboardRecurringSummary> {
    const start = RecurrenceScheduler.normalizeToISTDate(referenceDate);
    const end = RecurrenceScheduler.addDaysIST(start, 30);

    const [commitments, activeRecurringCount, activeSubs, dueCount] = await Promise.all([
      this.getUpcomingCommitmentsInRange(userId, primaryCurrency, start, end),
      RecurringTransaction.countDocuments({ userId, status: RecurringStatus.ACTIVE }),
      Subscription.find({ userId, status: SubscriptionStatus.ACTIVE, currency: primaryCurrency })
        .select('amount billingFrequency interval')
        .lean(),
      RecurringOccurrence.countDocuments({
        userId,
        status: { $in: [OccurrenceStatus.DUE, OccurrenceStatus.FAILED] },
      }),
    ]);

    // Monthly commitment across active recurring expenses
    const activeExpenseRules = await RecurringTransaction.find({
      userId,
      currency: primaryCurrency,
      status: RecurringStatus.ACTIVE,
      type: TransactionType.EXPENSE,
    })
      .select('amount frequency interval')
      .lean();

    let monthlyCommitment = new Decimal(0);
    for (const r of activeExpenseRules) {
      monthlyCommitment = monthlyCommitment.plus(
        RecurrenceScheduler.computeMonthlyEquivalent(
          MoneyUtil.toDecimal(r.amount),
          r.frequency,
          r.interval
        )
      );
    }

    const nextPayment =
      commitments.upcomingItems.find((i) => i.type === TransactionType.EXPENSE) ||
      commitments.upcomingItems[0] ||
      null;

    return {
      isEstimate: true,
      currency: primaryCurrency,
      activeRecurringCount,
      activeSubscriptionCount: activeSubs.length,
      monthlyRecurringCommitments: monthlyCommitment.toFixed(2),
      upcomingExpenses30Days: commitments.totalExpenseCommitment.toFixed(2),
      upcomingIncome30Days: commitments.totalIncomeCommitment.toFixed(2),
      dueForConfirmationCount: dueCount,
      nextUpcomingPayment: nextPayment
        ? {
          id: nextPayment.id,
          name: nextPayment.name,
          amount: nextPayment.amount,
          currency: nextPayment.currency,
          scheduledDate: nextPayment.scheduledDate,
          type: nextPayment.type,
        }
        : null,
    };
  }
}
