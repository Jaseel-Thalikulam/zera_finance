/**
 * WealthOS - Subscription Management & Analytics Service
 * Built directly atop the RecurringTransaction infrastructure (1-to-1 link, zero duplicate schedules).
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import {
  AuditAction,
  AuditEntityType,
  CategoryType,
  Currency,
  RecurrenceMissedPolicy,
  RecurringStatus,
  SubscriptionStatus,
  TransactionType,
} from '@/types/enums';
import { SubscriptionAnalyticsData, SubscriptionItem } from '@/types/recurring';
import {
  Account,
  Category,
  RecurringTransaction,
  Subscription,
  SubscriptionDocument,
} from '@/models';
import { MoneyUtil } from '@/lib/utils/money';
import { withTransaction } from '@/lib/mongodb';
import { AuditService } from './audit-service';
import { RecurringService } from './recurring-service';
import { RecurrenceScheduler } from './recurrence-scheduler';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import {
  ConvertRecurringToSubscriptionInput,
  ConvertRecurringToSubscriptionSchema,
  CreateSubscriptionInput,
  CreateSubscriptionSchema,
  UpdateSubscriptionInput,
  UpdateSubscriptionSchema,
} from '@/lib/validators/recurring.validator';

interface AuditContext {
  ipAddress?: string;
  userAgent?: string;
}

export class SubscriptionService {
  /**
   * Creates a subscription and its linked 1-to-1 RecurringTransaction rule atomically.
   */
  public static async createSubscription(
    userId: string | mongoose.Types.ObjectId,
    rawInput: CreateSubscriptionInput,
    auditContext?: AuditContext
  ): Promise<SubscriptionDocument> {
    const parsed = CreateSubscriptionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const [account, category] = await Promise.all([
      Account.findOne({ _id: input.accountId, userId }).lean(),
      Category.findOne({
        _id: input.categoryId,
        $or: [{ userId }, { isDefault: true, userId: null }],
        isActive: true,
      }).lean(),
    ]);

    if (!account) throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
    if (account.isArchived || !account.isActive) {
      throw new BadRequestError('Account must be active and not archived.');
    }
    if (!category) throw new NotFoundError(ResponseMessages.CATEGORY_NOT_FOUND);
    if (category.type !== CategoryType.EXPENSE) {
      throw new BadRequestError('Subscriptions must use an expense category.');
    }

    return withTransaction(async (session) => {
      const recurring = await RecurringService.createRecurring(
        userId,
        {
          name: input.name,
          description: `${input.merchantName} Subscription`,
          type: TransactionType.EXPENSE,
          amount: input.amount,
          currency: input.currency || account.currency,
          accountId: input.accountId,
          categoryId: input.categoryId,
          frequency: input.billingFrequency,
          interval: input.interval,
          startDate: input.startDate,
          endDate: input.endDate,
          executionMode: input.executionMode,
          missedPolicy: RecurrenceMissedPolicy.REQUIRE_MANUAL_CONFIRMATION,
        },
        auditContext,
        session
      );

      const [subscription] = await Subscription.create(
        [
          {
            userId: new mongoose.Types.ObjectId(userId.toString()),
            name: input.name,
            merchantName: input.merchantName,
            amount: MoneyUtil.toDecimal128(input.amount),
            currency: input.currency || account.currency,
            billingFrequency: input.billingFrequency,
            interval: input.interval,
            nextBillingDate: recurring.nextOccurrenceDate,
            accountId: new mongoose.Types.ObjectId(input.accountId),
            categoryId: new mongoose.Types.ObjectId(input.categoryId),
            startDate: recurring.startDate,
            endDate: recurring.endDate,
            status: SubscriptionStatus.ACTIVE,
            notes: input.notes,
            recurringTransactionId: recurring._id,
          },
        ],
        { session }
      );

      await RecurringTransaction.findByIdAndUpdate(
        recurring._id,
        { $set: { subscriptionId: subscription._id } },
        { session }
      );

      await AuditService.log({
        userId,
        entityType: AuditEntityType.SUBSCRIPTION,
        entityId: subscription._id,
        action: AuditAction.CREATE,
        newValues: {
          name: subscription.name,
          merchantName: subscription.merchantName,
          amount: MoneyUtil.toDecimal(subscription.amount).toFixed(2),
          billingFrequency: subscription.billingFrequency,
        },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return subscription;
    });
  }

  /**
   * Converts an existing recurring EXPENSE rule into a Subscription without duplicating schedules.
   */
  public static async convertFromRecurring(
    userId: string | mongoose.Types.ObjectId,
    recurringId: string,
    rawInput: ConvertRecurringToSubscriptionInput,
    auditContext?: AuditContext
  ): Promise<SubscriptionDocument> {
    if (!mongoose.Types.ObjectId.isValid(recurringId)) {
      throw new ValidationError('Invalid recurring transaction ID.');
    }
    const parsed = ConvertRecurringToSubscriptionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    return withTransaction(async (session) => {
      const recurring = await RecurringTransaction.findOne({ _id: recurringId, userId }).session(
        session
      );
      if (!recurring) throw new NotFoundError(ResponseMessages.RECURRING_NOT_FOUND);
      if (recurring.type !== TransactionType.EXPENSE) {
        throw new BadRequestError('Only recurring expense rules can be converted to subscriptions.');
      }
      if (recurring.subscriptionId) {
        throw new ConflictError('This recurring transaction is already linked to a subscription.');
      }
      if (!recurring.categoryId) {
        throw new BadRequestError('Recurring rule must have an expense category before conversion.');
      }

      const mappedStatus =
        recurring.status === RecurringStatus.PAUSED
          ? SubscriptionStatus.PAUSED
          : recurring.status === RecurringStatus.CANCELLED
            ? SubscriptionStatus.CANCELLED
            : recurring.status === RecurringStatus.COMPLETED
              ? SubscriptionStatus.EXPIRED
              : SubscriptionStatus.ACTIVE;

      const [subscription] = await Subscription.create(
        [
          {
            userId: recurring.userId,
            name: input.name || recurring.name,
            merchantName: input.merchantName,
            amount: recurring.amount,
            currency: recurring.currency,
            billingFrequency: recurring.frequency,
            interval: recurring.interval,
            nextBillingDate: recurring.nextOccurrenceDate,
            accountId: recurring.accountId,
            categoryId: recurring.categoryId,
            startDate: recurring.startDate,
            endDate: recurring.endDate,
            status: mappedStatus,
            notes: input.notes,
            recurringTransactionId: recurring._id,
          },
        ],
        { session }
      );

      recurring.subscriptionId = subscription._id as mongoose.Types.ObjectId;
      await recurring.save({ session });

      await AuditService.log({
        userId,
        entityType: AuditEntityType.SUBSCRIPTION,
        entityId: subscription._id,
        action: AuditAction.CREATE,
        newValues: { convertedFromRecurringId: recurring._id.toString() },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return subscription;
    });
  }

  /**
   * Updates subscription details and synchronizes the linked RecurringTransaction.
   */
  public static async updateSubscription(
    userId: string | mongoose.Types.ObjectId,
    subscriptionId: string,
    rawInput: UpdateSubscriptionInput,
    auditContext?: AuditContext
  ): Promise<SubscriptionDocument> {
    if (!mongoose.Types.ObjectId.isValid(subscriptionId)) {
      throw new ValidationError('Invalid subscription ID.');
    }
    const parsed = UpdateSubscriptionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const existing = await Subscription.findOne({ _id: subscriptionId, userId });
    if (!existing) throw new NotFoundError(ResponseMessages.SUBSCRIPTION_NOT_FOUND);
    if (existing.status === SubscriptionStatus.CANCELLED) {
      throw new BadRequestError('Cancelled subscriptions cannot be modified.');
    }

    if (input.name !== undefined) existing.name = input.name;
    if (input.merchantName !== undefined) existing.merchantName = input.merchantName;
    if (input.amount !== undefined) existing.amount = MoneyUtil.toDecimal128(input.amount);
    if (input.billingFrequency !== undefined) existing.billingFrequency = input.billingFrequency;
    if (input.interval !== undefined) existing.interval = input.interval;
    if (input.accountId !== undefined) existing.accountId = new mongoose.Types.ObjectId(input.accountId);
    if (input.categoryId !== undefined) {
      existing.categoryId = new mongoose.Types.ObjectId(input.categoryId);
    }
    if (input.endDate !== undefined) {
      existing.endDate = input.endDate ? RecurrenceScheduler.normalizeToISTDate(input.endDate) : null;
    }
    if (input.notes !== undefined) existing.notes = input.notes;
    await existing.save();

    // Sync linked recurring rule
    await RecurringService.updateRecurring(
      userId,
      existing.recurringTransactionId.toString(),
      {
        name: existing.name,
        description: `${existing.merchantName} Subscription`,
        amount: input.amount,
        accountId: input.accountId,
        categoryId: input.categoryId,
        frequency: input.billingFrequency,
        interval: input.interval,
        endDate: input.endDate,
      },
      auditContext
    );

    if (input.status === SubscriptionStatus.PAUSED) {
      return this.pauseSubscription(userId, subscriptionId, auditContext);
    }
    if (input.status === SubscriptionStatus.ACTIVE && existing.status === SubscriptionStatus.PAUSED) {
      return this.resumeSubscription(userId, subscriptionId, auditContext);
    }

    return existing;
  }

  public static async pauseSubscription(
    userId: string | mongoose.Types.ObjectId,
    subscriptionId: string,
    auditContext?: AuditContext
  ): Promise<SubscriptionDocument> {
    if (!mongoose.Types.ObjectId.isValid(subscriptionId)) {
      throw new ValidationError('Invalid subscription ID.');
    }
    const existing = await Subscription.findOne({ _id: subscriptionId, userId });
    if (!existing) throw new NotFoundError(ResponseMessages.SUBSCRIPTION_NOT_FOUND);
    if (existing.status === SubscriptionStatus.CANCELLED) {
      throw new BadRequestError('Cannot pause a cancelled subscription.');
    }

    existing.status = SubscriptionStatus.PAUSED;
    await existing.save();

    await RecurringService.pauseRecurring(
      userId,
      existing.recurringTransactionId.toString(),
      auditContext
    );

    return existing;
  }

  public static async resumeSubscription(
    userId: string | mongoose.Types.ObjectId,
    subscriptionId: string,
    auditContext?: AuditContext
  ): Promise<SubscriptionDocument> {
    if (!mongoose.Types.ObjectId.isValid(subscriptionId)) {
      throw new ValidationError('Invalid subscription ID.');
    }
    const existing = await Subscription.findOne({ _id: subscriptionId, userId });
    if (!existing) throw new NotFoundError(ResponseMessages.SUBSCRIPTION_NOT_FOUND);
    if (existing.status === SubscriptionStatus.CANCELLED) {
      throw new BadRequestError('Cannot resume a cancelled subscription.');
    }

    existing.status = SubscriptionStatus.ACTIVE;
    await existing.save();

    await RecurringService.resumeRecurring(
      userId,
      existing.recurringTransactionId.toString(),
      auditContext
    );

    return existing;
  }

  public static async cancelSubscription(
    userId: string | mongoose.Types.ObjectId,
    subscriptionId: string,
    auditContext?: AuditContext
  ): Promise<SubscriptionDocument> {
    if (!mongoose.Types.ObjectId.isValid(subscriptionId)) {
      throw new ValidationError('Invalid subscription ID.');
    }
    const existing = await Subscription.findOne({ _id: subscriptionId, userId });
    if (!existing) throw new NotFoundError(ResponseMessages.SUBSCRIPTION_NOT_FOUND);

    existing.status = SubscriptionStatus.CANCELLED;
    existing.cancellationDate = new Date();
    existing.nextBillingDate = null;
    await existing.save();

    await RecurringService.cancelRecurring(
      userId,
      existing.recurringTransactionId.toString(),
      auditContext
    );

    await AuditService.log({
      userId,
      entityType: AuditEntityType.SUBSCRIPTION,
      entityId: existing._id,
      action: AuditAction.DELETE,
      newValues: { status: SubscriptionStatus.CANCELLED },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return existing;
  }

  /**
   * Lists subscriptions and computes analytics (monthly/annual normalized cost, breakdowns, renewal calendar).
   */
  public static async listAndAnalyze(
    userId: string | mongoose.Types.ObjectId,
    primaryCurrency: Currency = Currency.INR,
    referenceDate: Date = new Date()
  ): Promise<{
    subscriptions: SubscriptionItem[];
    analytics: SubscriptionAnalyticsData;
  }> {
    const docs = await Subscription.find({ userId })
      .populate('accountId', 'name')
      .populate('categoryId', 'name')
      .populate('recurringTransactionId', 'executionMode nextOccurrenceDate')
      .sort({ status: 1, nextBillingDate: 1, createdAt: -1 })
      .lean();

    const subscriptions: SubscriptionItem[] = [];
    let activeCount = 0;
    let pausedCount = 0;
    let cancelledCount = 0;
    let monthlyTotal = new Decimal(0);

    const catMap = new Map<
      string,
      { categoryId: string; categoryName: string; monthly: Decimal; count: number }
    >();
    const merchantMap = new Map<
      string,
      { merchantName: string; monthly: Decimal; count: number }
    >();
    const upcomingRenewals: SubscriptionAnalyticsData['upcomingRenewals'] = [];

    const todayStart = RecurrenceScheduler.normalizeToISTDate(referenceDate);
    const thirtyDaysEnd = RecurrenceScheduler.addDaysIST(todayStart, 30);

    for (const doc of docs) {
      const acc = doc.accountId as unknown as { _id: mongoose.Types.ObjectId; name?: string } | null;
      const cat = doc.categoryId as unknown as { _id: mongoose.Types.ObjectId; name?: string } | null;
      const rec = doc.recurringTransactionId as unknown as {
        _id: mongoose.Types.ObjectId;
        executionMode?: string;
        nextOccurrenceDate?: Date | null;
      } | null;

      const amt = MoneyUtil.toDecimal(doc.amount);
      const monthlyEq = RecurrenceScheduler.computeMonthlyEquivalent(
        amt,
        doc.billingFrequency,
        doc.interval
      );
      const annualEq = monthlyEq.times(12);

      const nextBilling = rec?.nextOccurrenceDate ?? doc.nextBillingDate;

      subscriptions.push({
        id: doc._id.toString(),
        name: doc.name,
        merchantName: doc.merchantName,
        amount: amt.toFixed(2),
        monthlyEquivalent: monthlyEq.toFixed(2),
        annualEquivalent: annualEq.toFixed(2),
        currency: doc.currency,
        billingFrequency: doc.billingFrequency,
        interval: doc.interval,
        nextBillingDate: nextBilling ? nextBilling.toISOString() : null,
        accountId: acc?._id ? acc._id.toString() : doc.accountId.toString(),
        accountName: acc?.name,
        categoryId: cat?._id ? cat._id.toString() : doc.categoryId.toString(),
        categoryName: cat?.name,
        startDate: doc.startDate.toISOString(),
        endDate: doc.endDate ? doc.endDate.toISOString() : null,
        cancellationDate: doc.cancellationDate ? doc.cancellationDate.toISOString() : null,
        status: doc.status,
        notes: doc.notes,
        recurringTransactionId: rec?._id
          ? rec._id.toString()
          : doc.recurringTransactionId.toString(),
        executionMode: rec?.executionMode as SubscriptionItem['executionMode'],
        createdAt: doc.createdAt.toISOString(),
        updatedAt: doc.updatedAt.toISOString(),
      });

      if (doc.status === SubscriptionStatus.ACTIVE) {
        activeCount += 1;

        if (doc.currency === primaryCurrency) {
          monthlyTotal = monthlyTotal.plus(monthlyEq);

          const cId = cat?._id ? cat._id.toString() : doc.categoryId.toString();
          const cName = cat?.name || 'Uncategorized';
          const cEntry = catMap.get(cId) || {
            categoryId: cId,
            categoryName: cName,
            monthly: new Decimal(0),
            count: 0,
          };
          cEntry.monthly = cEntry.monthly.plus(monthlyEq);
          cEntry.count += 1;
          catMap.set(cId, cEntry);

          const mKey = doc.merchantName.trim().toLowerCase();
          const mEntry = merchantMap.get(mKey) || {
            merchantName: doc.merchantName,
            monthly: new Decimal(0),
            count: 0,
          };
          mEntry.monthly = mEntry.monthly.plus(monthlyEq);
          mEntry.count += 1;
          merchantMap.set(mKey, mEntry);
        }

        if (
          nextBilling &&
          nextBilling.getTime() >= todayStart.getTime() &&
          nextBilling.getTime() <= thirtyDaysEnd.getTime()
        ) {
          const daysUntil = Math.round(
            (RecurrenceScheduler.normalizeToISTDate(nextBilling).getTime() - todayStart.getTime()) /
              (24 * 60 * 60 * 1000)
          );
          upcomingRenewals.push({
            subscriptionId: doc._id.toString(),
            name: doc.name,
            merchantName: doc.merchantName,
            amount: amt.toFixed(2),
            currency: doc.currency,
            renewalDate: nextBilling.toISOString(),
            daysUntilRenewal: Math.max(0, daysUntil),
          });
        }
      } else if (doc.status === SubscriptionStatus.PAUSED) {
        pausedCount += 1;
      } else if (doc.status === SubscriptionStatus.CANCELLED) {
        cancelledCount += 1;
      }
    }

    upcomingRenewals.sort((a, b) => a.daysUntilRenewal - b.daysUntilRenewal);

    return {
      subscriptions,
      analytics: {
        isEstimate: true,
        currency: primaryCurrency,
        activeCount,
        pausedCount,
        cancelledCount,
        monthlyRecurringTotal: monthlyTotal.toFixed(2),
        annualRecurringTotal: monthlyTotal.times(12).toFixed(2),
        byCategory: Array.from(catMap.values())
          .map((c) => ({
            categoryId: c.categoryId,
            categoryName: c.categoryName,
            monthlyEquivalent: c.monthly.toFixed(2),
            annualEquivalent: c.monthly.times(12).toFixed(2),
            count: c.count,
          }))
          .sort((a, b) => Number(b.monthlyEquivalent) - Number(a.monthlyEquivalent)),
        byMerchant: Array.from(merchantMap.values())
          .map((m) => ({
            merchantName: m.merchantName,
            monthlyEquivalent: m.monthly.toFixed(2),
            annualEquivalent: m.monthly.times(12).toFixed(2),
            count: m.count,
          }))
          .sort((a, b) => Number(b.monthlyEquivalent) - Number(a.monthlyEquivalent)),
        upcomingRenewals,
      },
    };
  }
}
