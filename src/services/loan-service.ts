/**
 * WealthOS - Loan, EMI & Liability Management Service
 * Authoritative domain engine for loan creation, amortization schedules, atomic EMI & prepayment
 * processing, payment reversals, portfolio analytics, and dashboard liability aggregation.
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import {
  AccountType,
  AuditAction,
  AuditEntityType,
  CategoryType,
  Currency,
  LoanInstallmentStatus,
  LoanPaymentType,
  LoanRepaymentStatus,
  LoanStatus,
  PrepaymentStrategy,
  RecurrenceMissedPolicy,
  RecurringStatus,
  TransactionSource,
  TransactionStatus,
  TransactionType,
} from '@/types/enums';
import {
  DashboardLiabilitySummary,
  LoanDetailSummary,
  LoanInstallmentItem,
  LoanItem,
  LoanPortfolioAnalytics,
  LoanRepaymentItem,
} from '@/types/loan';
import {
  Account,
  Category,
  Loan,
  LoanDocument,
  LoanInstallment,
  LoanRepayment,
  LoanRepaymentDocument,
  RecurringTransaction,
  Transaction,
} from '@/models';
import { MoneyUtil } from '@/lib/utils/money';
import { withTransaction } from '@/lib/mongodb';
import { AuditService } from './audit-service';
import { BalanceService } from './balance-service';
import { LoanCalculator } from './loan-calculator';
import { RecurrenceScheduler } from './recurrence-scheduler';
import { RecurringService } from './recurring-service';
import {
  BadRequestError,
  ConflictError,
  FinancialIntegrityError,
  NotFoundError,
  ValidationError,
} from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import {
  CreateLoanInput,
  CreateLoanSchema,
  LoanPrepaymentInput,
  LoanPrepaymentSchema,
  RecordLoanPaymentInput,
  RecordLoanPaymentSchema,
  UpdateLoanInput,
  UpdateLoanSchema,
} from '@/lib/validators/loan.validator';

interface AuditContext {
  ipAddress?: string;
  userAgent?: string;
}

export class LoanService {
  private static async validatePaymentAccount(
    userId: string | mongoose.Types.ObjectId,
    accountId: string
  ) {
    const account = await Account.findOne({ _id: accountId, userId }).lean();
    if (!account) {
      throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
    }
    if (account.isArchived || !account.isActive) {
      throw new BadRequestError('Payment account must be active and not archived.');
    }
    return account;
  }

  private static async validateInterestCategory(
    userId: string | mongoose.Types.ObjectId,
    categoryId?: string | null
  ): Promise<mongoose.Types.ObjectId | null> {
    if (!categoryId) return null;
    const cat = await Category.findOne({
      _id: categoryId,
      $or: [{ userId }, { isDefault: true, userId: null }],
      isActive: true,
    }).lean();
    if (!cat) {
      throw new NotFoundError(ResponseMessages.CATEGORY_NOT_FOUND);
    }
    if (cat.type !== CategoryType.EXPENSE) {
      throw new BadRequestError('Interest category must be an expense category.');
    }
    return cat._id as mongoose.Types.ObjectId;
  }

  /**
   * Creates a new loan, generates its authoritative amortization schedule,
   * and optionally links a RecurringTransaction for EMI automation.
   */
  public static async createLoan(
    userId: string | mongoose.Types.ObjectId,
    rawInput: CreateLoanInput,
    auditContext?: AuditContext
  ): Promise<LoanDocument> {
    const parsed = CreateLoanSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const paymentAccount = await this.validatePaymentAccount(userId, input.paymentAccountId);
    const interestCategoryId = await this.validateInterestCategory(userId, input.interestCategoryId);
    const currency = input.currency || paymentAccount.currency;

    const startDate = RecurrenceScheduler.normalizeToISTDate(input.startDate);
    const firstPaymentDate = RecurrenceScheduler.normalizeToISTDate(input.firstPaymentDate);
    const anchorDay = RecurrenceScheduler.getISTDateParts(firstPaymentDate).day;

    const schedule = LoanCalculator.generateAmortizationSchedule({
      openingPrincipal: input.originalPrincipal,
      annualInterestRate: input.annualInterestRate,
      tenureInstallments: input.tenureInstallments,
      method: input.interestMethod,
      frequency: input.paymentFrequency,
      firstDueDate: firstPaymentDate,
      anchorDayOfMonth: anchorDay,
    });

    return withTransaction(async (session) => {
      const [loan] = await Loan.create(
        [
          {
            userId: new mongoose.Types.ObjectId(userId.toString()),
            name: input.name,
            lenderName: input.lenderName,
            loanType: input.loanType,
            originalPrincipal: MoneyUtil.toDecimal128(input.originalPrincipal),
            outstandingPrincipal: MoneyUtil.toDecimal128(input.originalPrincipal),
            currency,
            annualInterestRate: MoneyUtil.toDecimal128(input.annualInterestRate),
            interestMethod: input.interestMethod,
            startDate,
            firstPaymentDate,
            maturityDate: schedule.maturityDate,
            nextDueDate: firstPaymentDate,
            tenureInstallments: schedule.rows.length,
            emiAmount: MoneyUtil.toDecimal128(schedule.emiAmount),
            paymentFrequency: input.paymentFrequency,
            paymentAccountId: new mongoose.Types.ObjectId(input.paymentAccountId),
            interestCategoryId,
            status: LoanStatus.ACTIVE,
            notes: input.notes,
            version: 1,
          },
        ],
        { session }
      );

      // Persist authoritative amortization installments
      const todayEnd = RecurrenceScheduler.getISTEndOfDay(new Date());
      await LoanInstallment.insertMany(
        schedule.rows.map((row) => ({
          loanId: loan._id,
          userId: loan.userId,
          installmentNumber: row.installmentNumber,
          dueDate: row.dueDate,
          openingPrincipal: MoneyUtil.toDecimal128(row.openingPrincipal),
          emiAmount: MoneyUtil.toDecimal128(row.emiAmount),
          principalComponent: MoneyUtil.toDecimal128(row.principalComponent),
          interestComponent: MoneyUtil.toDecimal128(row.interestComponent),
          closingPrincipal: MoneyUtil.toDecimal128(row.closingPrincipal),
          paidAmount: MoneyUtil.toDecimal128('0.00'),
          paidPrincipal: MoneyUtil.toDecimal128('0.00'),
          paidInterest: MoneyUtil.toDecimal128('0.00'),
          status:
            row.dueDate.getTime() <= todayEnd.getTime()
              ? LoanInstallmentStatus.DUE
              : LoanInstallmentStatus.PENDING,
        })),
        { session }
      );

      // Optional 1-to-1 RecurringTransaction integration (single authoritative schedule)
      if (input.autoCreateRecurring) {
        const recurring = await RecurringService.createRecurring(
          userId,
          {
            name: `${input.name} EMI`,
            description: `${input.lenderName} Loan EMI`,
            type: TransactionType.EXPENSE,
            amount: schedule.emiAmount.toFixed(2),
            currency,
            accountId: input.paymentAccountId,
            categoryId: interestCategoryId ? interestCategoryId.toString() : null,
            frequency: input.paymentFrequency,
            interval: 1,
            startDate: firstPaymentDate.toISOString(),
            endDate: schedule.maturityDate.toISOString(),
            executionMode: input.recurringExecutionMode,
            missedPolicy: RecurrenceMissedPolicy.REQUIRE_MANUAL_CONFIRMATION,
          },
          auditContext,
          session
        );

        await RecurringTransaction.findByIdAndUpdate(
          recurring._id,
          { $set: { loanId: loan._id } },
          { session }
        );
        loan.recurringTransactionId = recurring._id as mongoose.Types.ObjectId;
        await loan.save({ session });
      }

      await AuditService.log({
        userId,
        entityType: AuditEntityType.LOAN,
        entityId: loan._id,
        action: AuditAction.CREATE,
        newValues: {
          name: loan.name,
          loanType: loan.loanType,
          originalPrincipal: MoneyUtil.toDecimal(loan.originalPrincipal).toFixed(2),
          emiAmount: schedule.emiAmount.toFixed(2),
          tenureInstallments: schedule.rows.length,
        },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return loan;
    });
  }

  /**
   * Updates loan metadata, payment account, or pause/active state.
   */
  public static async updateLoan(
    userId: string | mongoose.Types.ObjectId,
    loanId: string,
    rawInput: UpdateLoanInput,
    auditContext?: AuditContext
  ): Promise<LoanDocument> {
    if (!mongoose.Types.ObjectId.isValid(loanId)) {
      throw new ValidationError('Invalid loan ID.');
    }
    const parsed = UpdateLoanSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    if (input.paymentAccountId) {
      await this.validatePaymentAccount(userId, input.paymentAccountId);
    }
    if (input.interestCategoryId !== undefined) {
      await this.validateInterestCategory(userId, input.interestCategoryId);
    }

    const loan = await Loan.findOne({ _id: loanId, userId });
    if (!loan) throw new NotFoundError(ResponseMessages.LOAN_NOT_FOUND);
    if (loan.status === LoanStatus.ARCHIVED) {
      throw new BadRequestError('Archived loans cannot be modified.');
    }
    if (input.expectedVersion !== undefined && loan.version !== input.expectedVersion) {
      throw new ConflictError('Loan was modified concurrently. Please refresh and try again.');
    }

    if (input.name !== undefined) loan.name = input.name;
    if (input.lenderName !== undefined) loan.lenderName = input.lenderName;
    if (input.paymentAccountId !== undefined) {
      loan.paymentAccountId = new mongoose.Types.ObjectId(input.paymentAccountId);
    }
    if (input.interestCategoryId !== undefined) {
      loan.interestCategoryId = input.interestCategoryId
        ? new mongoose.Types.ObjectId(input.interestCategoryId)
        : null;
    }
    if (input.notes !== undefined) loan.notes = input.notes;
    if (input.status !== undefined && loan.status !== LoanStatus.PAID_OFF) {
      loan.status = input.status;
    }
    loan.version += 1;
    await loan.save();

    if (loan.recurringTransactionId && input.status !== undefined) {
      await RecurringTransaction.findByIdAndUpdate(loan.recurringTransactionId, {
        $set: {
          status:
            input.status === LoanStatus.PAUSED
              ? RecurringStatus.PAUSED
              : RecurringStatus.ACTIVE,
        },
      });
    }

    await AuditService.log({
      userId,
      entityType: AuditEntityType.LOAN,
      entityId: loan._id,
      action: AuditAction.UPDATE,
      newValues: { version: loan.version, status: loan.status },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return loan;
  }

  /**
   * Archives a loan (non-destructive) and cancels any linked recurring schedule.
   */
  public static async archiveLoan(
    userId: string | mongoose.Types.ObjectId,
    loanId: string,
    auditContext?: AuditContext
  ): Promise<LoanDocument> {
    if (!mongoose.Types.ObjectId.isValid(loanId)) {
      throw new ValidationError('Invalid loan ID.');
    }

    return withTransaction(async (session) => {
      const loan = await Loan.findOne({ _id: loanId, userId }).session(session);
      if (!loan) throw new NotFoundError(ResponseMessages.LOAN_NOT_FOUND);

      loan.status = LoanStatus.ARCHIVED;
      loan.version += 1;
      await loan.save({ session });

      if (loan.recurringTransactionId) {
        await RecurringTransaction.findByIdAndUpdate(
          loan.recurringTransactionId,
          { $set: { status: RecurringStatus.CANCELLED, nextOccurrenceDate: null } },
          { session }
        );
      }

      await AuditService.log({
        userId,
        entityType: AuditEntityType.LOAN,
        entityId: loan._id,
        action: AuditAction.ARCHIVE,
        newValues: { status: LoanStatus.ARCHIVED },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return loan;
    });
  }

  /**
   * Records an EMI payment (full, partial, or early closure) atomically:
   * - Interest component -> EXPENSE Transaction (recognized as expense)
   * - Principal component -> ADJUSTMENT outflow Transaction (debits payment account, does NOT count as expense)
   * - Late fee (if any) -> EXPENSE Transaction
   * - Reduces loan.outstandingPrincipal strictly by principalComponent
   */
  public static async recordEmiPayment(
    userId: string | mongoose.Types.ObjectId,
    loanId: string,
    rawInput: RecordLoanPaymentInput = {},
    auditContext?: AuditContext
  ): Promise<LoanRepaymentDocument> {
    if (!mongoose.Types.ObjectId.isValid(loanId)) {
      throw new ValidationError('Invalid loan ID.');
    }
    const parsed = RecordLoanPaymentSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    // Fast idempotency check
    if (input.idempotencyKey) {
      const existingRepayment = await LoanRepayment.findOne({
        userId,
        idempotencyKey: input.idempotencyKey,
      });
      if (existingRepayment) return existingRepayment;
    }

    try {
      return await withTransaction(async (session) => {
        const loan = await Loan.findOne({ _id: loanId, userId }).session(session);
        if (!loan) throw new NotFoundError(ResponseMessages.LOAN_NOT_FOUND);
        if (loan.status === LoanStatus.ARCHIVED) {
          throw new BadRequestError('Cannot record payments on an archived loan.');
        }

        const currentOutstanding = MoneyUtil.toDecimal(loan.outstandingPrincipal);
        if (currentOutstanding.isZero() || loan.status === LoanStatus.PAID_OFF) {
          throw new ConflictError(ResponseMessages.LOAN_ALREADY_PAID_OFF);
        }

        const accountId = input.paymentAccountId || loan.paymentAccountId.toString();
        await this.validatePaymentAccount(userId, accountId);

        const paymentDate = input.paymentDate ? new Date(input.paymentDate) : new Date();
        const lateFee = MoneyUtil.toDecimal(input.lateFeeAmount || '0.00');

        // Locate target installment
        const installment = input.installmentId
          ? await LoanInstallment.findOne({
            _id: input.installmentId,
            loanId: loan._id,
            userId,
          }).session(session)
          : await LoanInstallment.findOne({
            loanId: loan._id,
            userId,
            status: {
              $in: [
                LoanInstallmentStatus.OVERDUE,
                LoanInstallmentStatus.DUE,
                LoanInstallmentStatus.PARTIAL,
                LoanInstallmentStatus.PENDING,
              ],
            },
          })
            .sort({ installmentNumber: 1 })
            .session(session);

        let principalComponent: Decimal;
        let interestComponent: Decimal;
        let paymentType = LoanPaymentType.EMI;

        if (input.isClosure) {
          paymentType = LoanPaymentType.CLOSURE;
          principalComponent = currentOutstanding;
          interestComponent = installment
            ? Decimal.max(
              0,
              MoneyUtil.toDecimal(installment.interestComponent).minus(
                MoneyUtil.toDecimal(installment.paidInterest)
              )
            )
            : new Decimal(0);
        } else if (installment) {
          const remInt = Decimal.max(
            0,
            MoneyUtil.toDecimal(installment.interestComponent).minus(
              MoneyUtil.toDecimal(installment.paidInterest)
            )
          );
          const remPrin = Decimal.min(
            currentOutstanding,
            Decimal.max(
              0,
              MoneyUtil.toDecimal(installment.principalComponent).minus(
                MoneyUtil.toDecimal(installment.paidPrincipal)
              )
            )
          );

          if (!input.amount) {
            // Standard full installment payment
            interestComponent = remInt;
            principalComponent = remPrin;
          } else {
            const supplied = MoneyUtil.toDecimal(input.amount);
            const maxAllowed = remInt.plus(currentOutstanding);
            if (supplied.greaterThan(maxAllowed)) {
              throw new FinancialIntegrityError(ResponseMessages.LOAN_EXCEEDS_OUTSTANDING);
            }
            // Allocate supplied amount to remaining interest first, then principal
            interestComponent = Decimal.min(supplied, remInt);
            principalComponent = Decimal.min(
              currentOutstanding,
              supplied.minus(interestComponent)
            );
            if (principalComponent.lessThan(remPrin) || interestComponent.lessThan(remInt)) {
              paymentType = LoanPaymentType.PARTIAL_EMI;
            }
          }
        } else {
          // No unpaid installment row exists; treat supplied amount as principal reduction
          const supplied = input.amount
            ? MoneyUtil.toDecimal(input.amount)
            : currentOutstanding;
          if (supplied.greaterThan(currentOutstanding)) {
            throw new FinancialIntegrityError(ResponseMessages.LOAN_EXCEEDS_OUTSTANDING);
          }
          interestComponent = new Decimal(0);
          principalComponent = supplied;
        }

        if (principalComponent.greaterThan(currentOutstanding)) {
          throw new FinancialIntegrityError(ResponseMessages.LOAN_EXCEEDS_OUTSTANDING);
        }

        const totalPaid = principalComponent.plus(interestComponent).plus(lateFee);
        if (totalPaid.lte(0)) {
          throw new ValidationError('Total payment amount must be greater than zero.');
        }

        // Create atomic ledger transactions on paymentAccountId
        let interestTxId: mongoose.Types.ObjectId | null = null;
        let principalTxId: mongoose.Types.ObjectId | null = null;
        let lateFeeTxId: mongoose.Types.ObjectId | null = null;

        const instLabel = installment ? ` #${installment.installmentNumber}` : '';

        if (interestComponent.greaterThan(0)) {
          const [intTx] = await Transaction.create(
            [
              {
                userId: loan.userId,
                accountId: new mongoose.Types.ObjectId(accountId),
                categoryId: loan.interestCategoryId || null,
                type: TransactionType.EXPENSE,
                amount: MoneyUtil.toDecimal128(interestComponent),
                currency: loan.currency,
                description: `${loan.name} EMI${instLabel} - Interest`,
                transactionDate: paymentDate,
                source: loan.recurringTransactionId
                  ? TransactionSource.RECURRING
                  : TransactionSource.SYSTEM,
                status: TransactionStatus.POSTED,
                metadata: {
                  loanId: loan._id.toString(),
                  component: 'INTEREST_EXPENSE',
                },
              },
            ],
            { session }
          );
          interestTxId = intTx._id as mongoose.Types.ObjectId;
        }

        if (principalComponent.greaterThan(0)) {
          const [prinTx] = await Transaction.create(
            [
              {
                userId: loan.userId,
                accountId: new mongoose.Types.ObjectId(accountId),
                categoryId: null,
                type: TransactionType.ADJUSTMENT,
                amount: MoneyUtil.toDecimal128(principalComponent),
                currency: loan.currency,
                description: `${loan.name} EMI${instLabel} - Principal Repayment`,
                transactionDate: paymentDate,
                source: loan.recurringTransactionId
                  ? TransactionSource.RECURRING
                  : TransactionSource.SYSTEM,
                status: TransactionStatus.POSTED,
                metadata: {
                  isOutflow: true,
                  loanId: loan._id.toString(),
                  component: 'PRINCIPAL_REPAYMENT',
                },
              },
            ],
            { session }
          );
          principalTxId = prinTx._id as mongoose.Types.ObjectId;
        }

        if (lateFee.greaterThan(0)) {
          const [feeTx] = await Transaction.create(
            [
              {
                userId: loan.userId,
                accountId: new mongoose.Types.ObjectId(accountId),
                categoryId: loan.interestCategoryId || null,
                type: TransactionType.EXPENSE,
                amount: MoneyUtil.toDecimal128(lateFee),
                currency: loan.currency,
                description: `${loan.name} - Late Payment Fee`,
                transactionDate: paymentDate,
                source: TransactionSource.SYSTEM,
                status: TransactionStatus.POSTED,
                metadata: {
                  loanId: loan._id.toString(),
                  component: 'LATE_FEE',
                },
              },
            ],
            { session }
          );
          lateFeeTxId = feeTx._id as mongoose.Types.ObjectId;
        }

        const [repayment] = await LoanRepayment.create(
          [
            {
              loanId: loan._id,
              userId: loan.userId,
              installmentId: installment?._id || null,
              paymentAccountId: new mongoose.Types.ObjectId(accountId),
              paymentType,
              totalAmount: MoneyUtil.toDecimal128(totalPaid),
              principalComponent: MoneyUtil.toDecimal128(principalComponent),
              interestComponent: MoneyUtil.toDecimal128(interestComponent),
              lateFeeComponent: MoneyUtil.toDecimal128(lateFee),
              paymentDate,
              principalTransactionId: principalTxId,
              interestTransactionId: interestTxId,
              lateFeeTransactionId: lateFeeTxId,
              status: LoanRepaymentStatus.COMPLETED,
              idempotencyKey: input.idempotencyKey || null,
              notes: input.notes,
            },
          ],
          { session }
        );

        // Update installment(s)
        if (input.isClosure) {
          await LoanInstallment.updateMany(
            {
              loanId: loan._id,
              userId: loan.userId,
              status: { $ne: LoanInstallmentStatus.PAID },
            },
            {
              $set: {
                status: LoanInstallmentStatus.PAID,
                actualPaymentDate: paymentDate,
                linkedRepaymentId: repayment._id,
              },
            },
            { session }
          );
        } else if (installment) {
          const newPaidInt = MoneyUtil.toDecimal(installment.paidInterest).plus(interestComponent);
          const newPaidPrin = MoneyUtil.toDecimal(installment.paidPrincipal).plus(principalComponent);
          const newPaidTotal = newPaidInt.plus(newPaidPrin);

          const isComplete =
            newPaidInt.gte(MoneyUtil.toDecimal(installment.interestComponent)) &&
            newPaidPrin.gte(MoneyUtil.toDecimal(installment.principalComponent));

          installment.paidInterest = MoneyUtil.toDecimal128(newPaidInt);
          installment.paidPrincipal = MoneyUtil.toDecimal128(newPaidPrin);
          installment.paidAmount = MoneyUtil.toDecimal128(newPaidTotal);
          installment.status = isComplete
            ? LoanInstallmentStatus.PAID
            : LoanInstallmentStatus.PARTIAL;
          installment.actualPaymentDate = paymentDate;
          installment.linkedRepaymentId = repayment._id as mongoose.Types.ObjectId;
          await installment.save({ session });
        }

        // Update loan principal & status
        const nextOutstanding = Decimal.max(0, currentOutstanding.minus(principalComponent));
        loan.outstandingPrincipal = MoneyUtil.toDecimal128(nextOutstanding);

        if (nextOutstanding.isZero()) {
          loan.status = LoanStatus.PAID_OFF;
          loan.nextDueDate = null;
          if (loan.recurringTransactionId) {
            await RecurringTransaction.findByIdAndUpdate(
              loan.recurringTransactionId,
              { $set: { status: RecurringStatus.COMPLETED, nextOccurrenceDate: null } },
              { session }
            );
          }
        } else {
          const nextUnpaid = await LoanInstallment.findOne({
            loanId: loan._id,
            userId: loan.userId,
            status: { $ne: LoanInstallmentStatus.PAID },
          })
            .sort({ installmentNumber: 1 })
            .session(session);
          loan.nextDueDate = nextUnpaid ? nextUnpaid.dueDate : null;
          loan.status = LoanStatus.ACTIVE;
        }

        loan.version += 1;
        await loan.save({ session });

        await BalanceService.reconcileAccountBalance(userId, accountId, session);

        await AuditService.log({
          userId,
          entityType: AuditEntityType.LOAN_REPAYMENT,
          entityId: repayment._id,
          action: AuditAction.CREATE,
          newValues: {
            loanId: loan._id.toString(),
            paymentType,
            totalAmount: totalPaid.toFixed(2),
            principalComponent: principalComponent.toFixed(2),
            interestComponent: interestComponent.toFixed(2),
            remainingPrincipal: nextOutstanding.toFixed(2),
          },
          ipAddress: auditContext?.ipAddress,
          userAgent: auditContext?.userAgent,
          session,
        });

        return repayment;
      });
    } catch (err: unknown) {
      if ((err as { code?: number })?.code === 11000 && input.idempotencyKey) {
        const existing = await LoanRepayment.findOne({
          userId,
          idempotencyKey: input.idempotencyKey,
        });
        if (existing) return existing;
      }
      throw err;
    }
  }

  /**
   * Processes an additional principal prepayment and recalculates future unpaid installments
   * according to REDUCE_TENURE or REDUCE_EMI while preserving all paid installments.
   */
  public static async recordPrepayment(
    userId: string | mongoose.Types.ObjectId,
    loanId: string,
    rawInput: LoanPrepaymentInput,
    auditContext?: AuditContext
  ): Promise<LoanRepaymentDocument> {
    if (!mongoose.Types.ObjectId.isValid(loanId)) {
      throw new ValidationError('Invalid loan ID.');
    }
    const parsed = LoanPrepaymentSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    if (input.idempotencyKey) {
      const existing = await LoanRepayment.findOne({
        userId,
        idempotencyKey: input.idempotencyKey,
      });
      if (existing) return existing;
    }

    return withTransaction(async (session) => {
      const loan = await Loan.findOne({ _id: loanId, userId }).session(session);
      if (!loan) throw new NotFoundError(ResponseMessages.LOAN_NOT_FOUND);
      if (loan.status === LoanStatus.ARCHIVED || loan.status === LoanStatus.PAID_OFF) {
        throw new BadRequestError('Cannot prepay an archived or paid-off loan.');
      }

      const currentOutstanding = MoneyUtil.toDecimal(loan.outstandingPrincipal);
      const prepayAmount = MoneyUtil.toDecimal(input.amount);

      if (prepayAmount.greaterThan(currentOutstanding)) {
        throw new FinancialIntegrityError(ResponseMessages.LOAN_EXCEEDS_OUTSTANDING);
      }

      const accountId = input.paymentAccountId || loan.paymentAccountId.toString();
      await this.validatePaymentAccount(userId, accountId);

      const paymentDate = input.paymentDate ? new Date(input.paymentDate) : new Date();
      const newOutstanding = Decimal.max(0, currentOutstanding.minus(prepayAmount));

      // Post principal outflow ledger entry
      const [prinTx] = await Transaction.create(
        [
          {
            userId: loan.userId,
            accountId: new mongoose.Types.ObjectId(accountId),
            categoryId: null,
            type: TransactionType.ADJUSTMENT,
            amount: MoneyUtil.toDecimal128(prepayAmount),
            currency: loan.currency,
            description: `${loan.name} - Additional Principal Prepayment`,
            transactionDate: paymentDate,
            source: TransactionSource.SYSTEM,
            status: TransactionStatus.POSTED,
            metadata: {
              isOutflow: true,
              loanId: loan._id.toString(),
              component: 'PRINCIPAL_PREPAYMENT',
            },
          },
        ],
        { session }
      );

      // Compute prior remaining scheduled interest across future unpaid installments
      const futureUnpaid = await LoanInstallment.find({
        loanId: loan._id,
        userId: loan.userId,
        status: { $in: [LoanInstallmentStatus.PENDING, LoanInstallmentStatus.DUE, LoanInstallmentStatus.OVERDUE] },
      })
        .sort({ installmentNumber: 1 })
        .session(session);

      const oldRemainingInterest = futureUnpaid.reduce(
        (acc, row) => acc.plus(MoneyUtil.toDecimal(row.interestComponent)),
        new Decimal(0)
      );

      let estimatedInterestSaved = oldRemainingInterest;

      // Remove future strictly-unpaid installments (never touch PAID or PARTIAL historical rows)
      if (futureUnpaid.length > 0) {
        await LoanInstallment.deleteMany(
          {
            _id: { $in: futureUnpaid.map((r) => r._id) },
          },
          { session }
        );
      }

      if (newOutstanding.greaterThan(0) && futureUnpaid.length > 0) {
        const firstRemaining = futureUnpaid[0];
        const anchorDay = RecurrenceScheduler.getISTDateParts(loan.firstPaymentDate).day;

        const recalculated = LoanCalculator.generateAmortizationSchedule({
          openingPrincipal: newOutstanding,
          annualInterestRate: MoneyUtil.toDecimal(loan.annualInterestRate),
          tenureInstallments: futureUnpaid.length,
          method: loan.interestMethod,
          frequency: loan.paymentFrequency,
          firstDueDate: firstRemaining.dueDate,
          anchorDayOfMonth: anchorDay,
          startInstallmentNumber: firstRemaining.installmentNumber,
          fixedEmiOverride:
            input.strategy === PrepaymentStrategy.REDUCE_TENURE
              ? MoneyUtil.toDecimal(loan.emiAmount)
              : undefined,
        });

        estimatedInterestSaved = Decimal.max(
          0,
          oldRemainingInterest.minus(recalculated.totalInterest)
        );

        const todayEnd = RecurrenceScheduler.getISTEndOfDay(new Date());
        await LoanInstallment.insertMany(
          recalculated.rows.map((row) => ({
            loanId: loan._id,
            userId: loan.userId,
            installmentNumber: row.installmentNumber,
            dueDate: row.dueDate,
            openingPrincipal: MoneyUtil.toDecimal128(row.openingPrincipal),
            emiAmount: MoneyUtil.toDecimal128(row.emiAmount),
            principalComponent: MoneyUtil.toDecimal128(row.principalComponent),
            interestComponent: MoneyUtil.toDecimal128(row.interestComponent),
            closingPrincipal: MoneyUtil.toDecimal128(row.closingPrincipal),
            paidAmount: MoneyUtil.toDecimal128('0.00'),
            paidPrincipal: MoneyUtil.toDecimal128('0.00'),
            paidInterest: MoneyUtil.toDecimal128('0.00'),
            status:
              row.dueDate.getTime() <= todayEnd.getTime()
                ? LoanInstallmentStatus.DUE
                : LoanInstallmentStatus.PENDING,
          })),
          { session }
        );

        loan.emiAmount = MoneyUtil.toDecimal128(recalculated.emiAmount);
        loan.maturityDate = recalculated.maturityDate;
        loan.nextDueDate = recalculated.rows[0]?.dueDate || null;

        if (loan.recurringTransactionId) {
          await RecurringTransaction.findByIdAndUpdate(
            loan.recurringTransactionId,
            {
              $set: {
                amount: MoneyUtil.toDecimal128(recalculated.emiAmount),
                endDate: recalculated.maturityDate,
              },
            },
            { session }
          );
        }
      } else if (newOutstanding.isZero()) {
        loan.status = LoanStatus.PAID_OFF;
        loan.nextDueDate = null;
        if (loan.recurringTransactionId) {
          await RecurringTransaction.findByIdAndUpdate(
            loan.recurringTransactionId,
            { $set: { status: RecurringStatus.COMPLETED, nextOccurrenceDate: null } },
            { session }
          );
        }
      }

      loan.outstandingPrincipal = MoneyUtil.toDecimal128(newOutstanding);
      loan.version += 1;
      await loan.save({ session });

      const [repayment] = await LoanRepayment.create(
        [
          {
            loanId: loan._id,
            userId: loan.userId,
            paymentAccountId: new mongoose.Types.ObjectId(accountId),
            paymentType: LoanPaymentType.PREPAYMENT,
            totalAmount: MoneyUtil.toDecimal128(prepayAmount),
            principalComponent: MoneyUtil.toDecimal128(prepayAmount),
            interestComponent: MoneyUtil.toDecimal128('0.00'),
            lateFeeComponent: MoneyUtil.toDecimal128('0.00'),
            paymentDate,
            prepaymentStrategy: input.strategy,
            estimatedInterestSaved: MoneyUtil.toDecimal128(estimatedInterestSaved),
            principalTransactionId: prinTx._id as mongoose.Types.ObjectId,
            status: LoanRepaymentStatus.COMPLETED,
            idempotencyKey: input.idempotencyKey || null,
            notes: input.notes,
          },
        ],
        { session }
      );

      await BalanceService.reconcileAccountBalance(userId, accountId, session);

      await AuditService.log({
        userId,
        entityType: AuditEntityType.LOAN_REPAYMENT,
        entityId: repayment._id,
        action: AuditAction.CREATE,
        newValues: {
          paymentType: LoanPaymentType.PREPAYMENT,
          strategy: input.strategy,
          prepayAmount: prepayAmount.toFixed(2),
          estimatedInterestSaved: estimatedInterestSaved.toFixed(2),
          newOutstanding: newOutstanding.toFixed(2),
        },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return repayment;
    });
  }

  /**
   * Reverses a completed LoanRepayment, cancelling linked ledger transactions,
   * restoring loan outstanding principal, and reverting installment state.
   */
  public static async reverseRepayment(
    userId: string | mongoose.Types.ObjectId,
    loanId: string,
    repaymentId: string,
    auditContext?: AuditContext
  ): Promise<LoanRepaymentDocument> {
    if (!mongoose.Types.ObjectId.isValid(loanId) || !mongoose.Types.ObjectId.isValid(repaymentId)) {
      throw new ValidationError('Invalid loan or repayment ID.');
    }

    return withTransaction(async (session) => {
      const repayment = await LoanRepayment.findOne({
        _id: repaymentId,
        loanId,
        userId,
      }).session(session);
      if (!repayment) throw new NotFoundError(ResponseMessages.LOAN_REPAYMENT_NOT_FOUND);
      if (repayment.status === LoanRepaymentStatus.REVERSED) {
        return repayment;
      }

      const loan = await Loan.findOne({ _id: loanId, userId }).session(session);
      if (!loan) throw new NotFoundError(ResponseMessages.LOAN_NOT_FOUND);

      const txIds = [
        repayment.principalTransactionId,
        repayment.interestTransactionId,
        repayment.lateFeeTransactionId,
      ].filter(Boolean) as mongoose.Types.ObjectId[];

      if (txIds.length > 0) {
        await Transaction.updateMany(
          { _id: { $in: txIds }, userId },
          { $set: { status: TransactionStatus.CANCELLED } },
          { session }
        );
      }

      const principalReversed = MoneyUtil.toDecimal(repayment.principalComponent);
      const restoredOutstanding = MoneyUtil.toDecimal(loan.outstandingPrincipal).plus(
        principalReversed
      );

      loan.outstandingPrincipal = MoneyUtil.toDecimal128(restoredOutstanding);
      if (loan.status === LoanStatus.PAID_OFF && restoredOutstanding.greaterThan(0)) {
        loan.status = LoanStatus.ACTIVE;
      }

      if (repayment.installmentId) {
        const inst = await LoanInstallment.findById(repayment.installmentId).session(session);
        if (inst) {
          const newPrin = Decimal.max(
            0,
            MoneyUtil.toDecimal(inst.paidPrincipal).minus(principalReversed)
          );
          const newInt = Decimal.max(
            0,
            MoneyUtil.toDecimal(inst.paidInterest).minus(
              MoneyUtil.toDecimal(repayment.interestComponent)
            )
          );
          inst.paidPrincipal = MoneyUtil.toDecimal128(newPrin);
          inst.paidInterest = MoneyUtil.toDecimal128(newInt);
          inst.paidAmount = MoneyUtil.toDecimal128(newPrin.plus(newInt));
          inst.status = newPrin.plus(newInt).greaterThan(0)
            ? LoanInstallmentStatus.PARTIAL
            : LoanInstallmentStatus.DUE;
          inst.actualPaymentDate = null;
          inst.linkedRepaymentId = null;
          await inst.save({ session });
          loan.nextDueDate = inst.dueDate;
        }
      }

      loan.version += 1;
      await loan.save({ session });

      repayment.status = LoanRepaymentStatus.REVERSED;
      await repayment.save({ session });

      await BalanceService.reconcileAccountBalance(
        userId,
        repayment.paymentAccountId,
        session
      );

      await AuditService.log({
        userId,
        entityType: AuditEntityType.LOAN_REPAYMENT,
        entityId: repayment._id,
        action: AuditAction.REVERSE,
        newValues: {
          restoredPrincipal: principalReversed.toFixed(2),
          newOutstanding: restoredOutstanding.toFixed(2),
        },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return repayment;
    });
  }

  /**
   * Recalculates future unpaid installments from current outstanding principal.
   */
  public static async recalculateSchedule(
    userId: string | mongoose.Types.ObjectId,
    loanId: string
  ): Promise<LoanDetailSummary> {
    if (!mongoose.Types.ObjectId.isValid(loanId)) {
      throw new ValidationError('Invalid loan ID.');
    }

    await withTransaction(async (session) => {
      const loan = await Loan.findOne({ _id: loanId, userId }).session(session);
      if (!loan) throw new NotFoundError(ResponseMessages.LOAN_NOT_FOUND);

      const outstanding = MoneyUtil.toDecimal(loan.outstandingPrincipal);
      if (outstanding.isZero()) return;

      const unpaid = await LoanInstallment.find({
        loanId: loan._id,
        userId: loan.userId,
        status: { $in: [LoanInstallmentStatus.PENDING, LoanInstallmentStatus.DUE, LoanInstallmentStatus.OVERDUE] },
      })
        .sort({ installmentNumber: 1 })
        .session(session);

      if (unpaid.length === 0) return;

      await LoanInstallment.deleteMany({ _id: { $in: unpaid.map((u) => u._id) } }, { session });

      const anchorDay = RecurrenceScheduler.getISTDateParts(loan.firstPaymentDate).day;
      const recalculated = LoanCalculator.generateAmortizationSchedule({
        openingPrincipal: outstanding,
        annualInterestRate: MoneyUtil.toDecimal(loan.annualInterestRate),
        tenureInstallments: unpaid.length,
        method: loan.interestMethod,
        frequency: loan.paymentFrequency,
        firstDueDate: unpaid[0].dueDate,
        anchorDayOfMonth: anchorDay,
        startInstallmentNumber: unpaid[0].installmentNumber,
      });

      const todayEnd = RecurrenceScheduler.getISTEndOfDay(new Date());
      await LoanInstallment.insertMany(
        recalculated.rows.map((row) => ({
          loanId: loan._id,
          userId: loan.userId,
          installmentNumber: row.installmentNumber,
          dueDate: row.dueDate,
          openingPrincipal: MoneyUtil.toDecimal128(row.openingPrincipal),
          emiAmount: MoneyUtil.toDecimal128(row.emiAmount),
          principalComponent: MoneyUtil.toDecimal128(row.principalComponent),
          interestComponent: MoneyUtil.toDecimal128(row.interestComponent),
          closingPrincipal: MoneyUtil.toDecimal128(row.closingPrincipal),
          paidAmount: MoneyUtil.toDecimal128('0.00'),
          paidPrincipal: MoneyUtil.toDecimal128('0.00'),
          paidInterest: MoneyUtil.toDecimal128('0.00'),
          status:
            row.dueDate.getTime() <= todayEnd.getTime()
              ? LoanInstallmentStatus.DUE
              : LoanInstallmentStatus.PENDING,
        })),
        { session }
      );

      loan.emiAmount = MoneyUtil.toDecimal128(recalculated.emiAmount);
      loan.maturityDate = recalculated.maturityDate;
      loan.nextDueDate = recalculated.rows[0]?.dueDate || null;
      loan.version += 1;
      await loan.save({ session });
    });

    return this.getLoanDetail(userId, loanId);
  }

  /**
   * Returns complete loan details, amortization schedule, and repayment history.
   */
  public static async getLoanDetail(
    userId: string | mongoose.Types.ObjectId,
    loanId: string,
    referenceDate: Date = new Date()
  ): Promise<LoanDetailSummary> {
    if (!mongoose.Types.ObjectId.isValid(loanId)) {
      throw new ValidationError('Invalid loan ID.');
    }

    const loanDoc = await Loan.findOne({ _id: loanId, userId })
      .populate('paymentAccountId', 'name')
      .lean();
    if (!loanDoc) throw new NotFoundError(ResponseMessages.LOAN_NOT_FOUND);

    const [installmentDocs, repaymentDocs] = await Promise.all([
      LoanInstallment.find({ loanId: loanDoc._id, userId })
        .sort({ installmentNumber: 1 })
        .lean(),
      LoanRepayment.find({ loanId: loanDoc._id, userId })
        .populate('paymentAccountId', 'name')
        .sort({ paymentDate: -1, createdAt: -1 })
        .lean(),
    ]);

    const todayStart = RecurrenceScheduler.normalizeToISTDate(referenceDate);

    let totalInterestPaid = new Decimal(0);
    let totalLateFeesPaid = new Decimal(0);
    let totalAmountPaid = new Decimal(0);
    let estimatedInterestSaved = new Decimal(0);

    const repayments: LoanRepaymentItem[] = repaymentDocs.map((r) => {
      const acc = r.paymentAccountId as unknown as {
        _id: mongoose.Types.ObjectId;
        name?: string;
      } | null;

      if (r.status === LoanRepaymentStatus.COMPLETED) {
        totalInterestPaid = totalInterestPaid.plus(MoneyUtil.toDecimal(r.interestComponent));
        totalLateFeesPaid = totalLateFeesPaid.plus(MoneyUtil.toDecimal(r.lateFeeComponent));
        totalAmountPaid = totalAmountPaid.plus(MoneyUtil.toDecimal(r.totalAmount));
        if (r.estimatedInterestSaved) {
          estimatedInterestSaved = estimatedInterestSaved.plus(
            MoneyUtil.toDecimal(r.estimatedInterestSaved)
          );
        }
      }

      return {
        id: r._id.toString(),
        loanId: r.loanId.toString(),
        installmentId: r.installmentId ? r.installmentId.toString() : null,
        paymentAccountId: acc?._id ? acc._id.toString() : r.paymentAccountId.toString(),
        paymentAccountName: acc?.name,
        paymentType: r.paymentType,
        totalAmount: MoneyUtil.toDecimal(r.totalAmount).toFixed(2),
        principalComponent: MoneyUtil.toDecimal(r.principalComponent).toFixed(2),
        interestComponent: MoneyUtil.toDecimal(r.interestComponent).toFixed(2),
        lateFeeComponent: MoneyUtil.toDecimal(r.lateFeeComponent).toFixed(2),
        paymentDate: r.paymentDate.toISOString(),
        prepaymentStrategy: r.prepaymentStrategy || null,
        estimatedInterestSaved: r.estimatedInterestSaved
          ? MoneyUtil.toDecimal(r.estimatedInterestSaved).toFixed(2)
          : null,
        principalTransactionId: r.principalTransactionId
          ? r.principalTransactionId.toString()
          : null,
        interestTransactionId: r.interestTransactionId
          ? r.interestTransactionId.toString()
          : null,
        lateFeeTransactionId: r.lateFeeTransactionId
          ? r.lateFeeTransactionId.toString()
          : null,
        status: r.status,
        notes: r.notes,
        createdAt: r.createdAt.toISOString(),
      };
    });

    let totalRemainingScheduledInterest = new Decimal(0);
    let overdueAmount = new Decimal(0);
    let overdueInstallmentCount = 0;
    let remainingInstallments = 0;

    const installments: LoanInstallmentItem[] = installmentDocs.map((inst) => {
      let effectiveStatus = inst.status;
      if (
        (inst.status === LoanInstallmentStatus.PENDING ||
          inst.status === LoanInstallmentStatus.DUE ||
          inst.status === LoanInstallmentStatus.PARTIAL) &&
        inst.dueDate.getTime() < todayStart.getTime()
      ) {
        effectiveStatus = LoanInstallmentStatus.OVERDUE;
      }

      if (effectiveStatus !== LoanInstallmentStatus.PAID && effectiveStatus !== LoanInstallmentStatus.SKIPPED) {
        remainingInstallments += 1;
        const remInt = Decimal.max(
          0,
          MoneyUtil.toDecimal(inst.interestComponent).minus(MoneyUtil.toDecimal(inst.paidInterest))
        );
        totalRemainingScheduledInterest = totalRemainingScheduledInterest.plus(remInt);

        if (effectiveStatus === LoanInstallmentStatus.OVERDUE) {
          overdueInstallmentCount += 1;
          const remEmi = Decimal.max(
            0,
            MoneyUtil.toDecimal(inst.emiAmount).minus(MoneyUtil.toDecimal(inst.paidAmount))
          );
          overdueAmount = overdueAmount.plus(remEmi);
        }
      }

      return {
        id: inst._id.toString(),
        loanId: inst.loanId.toString(),
        installmentNumber: inst.installmentNumber,
        dueDate: inst.dueDate.toISOString(),
        openingPrincipal: MoneyUtil.toDecimal(inst.openingPrincipal).toFixed(2),
        emiAmount: MoneyUtil.toDecimal(inst.emiAmount).toFixed(2),
        principalComponent: MoneyUtil.toDecimal(inst.principalComponent).toFixed(2),
        interestComponent: MoneyUtil.toDecimal(inst.interestComponent).toFixed(2),
        closingPrincipal: MoneyUtil.toDecimal(inst.closingPrincipal).toFixed(2),
        paidAmount: MoneyUtil.toDecimal(inst.paidAmount).toFixed(2),
        paidPrincipal: MoneyUtil.toDecimal(inst.paidPrincipal).toFixed(2),
        paidInterest: MoneyUtil.toDecimal(inst.paidInterest).toFixed(2),
        status: effectiveStatus,
        actualPaymentDate: inst.actualPaymentDate ? inst.actualPaymentDate.toISOString() : null,
        linkedRepaymentId: inst.linkedRepaymentId ? inst.linkedRepaymentId.toString() : null,
      };
    });

    const orig = MoneyUtil.toDecimal(loanDoc.originalPrincipal);
    const out = MoneyUtil.toDecimal(loanDoc.outstandingPrincipal);
    const repaid = Decimal.max(0, orig.minus(out));
    const progressPct = orig.greaterThan(0)
      ? repaid.dividedBy(orig).times(100).toDecimalPlaces(1).toNumber()
      : 0;

    const payAcc = loanDoc.paymentAccountId as unknown as {
      _id: mongoose.Types.ObjectId;
      name?: string;
    } | null;

    const derivedStatus =
      loanDoc.status === LoanStatus.ACTIVE && overdueInstallmentCount > 0
        ? LoanStatus.OVERDUE
        : loanDoc.status;

    const loanItem: LoanItem = {
      id: loanDoc._id.toString(),
      name: loanDoc.name,
      lenderName: loanDoc.lenderName,
      loanType: loanDoc.loanType,
      originalPrincipal: orig.toFixed(2),
      outstandingPrincipal: out.toFixed(2),
      principalRepaid: repaid.toFixed(2),
      repaymentProgressPercentage: progressPct,
      currency: loanDoc.currency,
      annualInterestRate: MoneyUtil.toDecimal(loanDoc.annualInterestRate).toFixed(2),
      interestMethod: loanDoc.interestMethod,
      startDate: loanDoc.startDate.toISOString(),
      firstPaymentDate: loanDoc.firstPaymentDate.toISOString(),
      maturityDate: loanDoc.maturityDate.toISOString(),
      nextDueDate: loanDoc.nextDueDate ? loanDoc.nextDueDate.toISOString() : null,
      tenureInstallments: loanDoc.tenureInstallments,
      remainingInstallments,
      emiAmount: MoneyUtil.toDecimal(loanDoc.emiAmount).toFixed(2),
      paymentFrequency: loanDoc.paymentFrequency,
      paymentAccountId: payAcc?._id ? payAcc._id.toString() : loanDoc.paymentAccountId.toString(),
      paymentAccountName: payAcc?.name,
      interestCategoryId: loanDoc.interestCategoryId
        ? loanDoc.interestCategoryId.toString()
        : null,
      recurringTransactionId: loanDoc.recurringTransactionId
        ? loanDoc.recurringTransactionId.toString()
        : null,
      status: derivedStatus,
      notes: loanDoc.notes,
      version: loanDoc.version,
      createdAt: loanDoc.createdAt.toISOString(),
      updatedAt: loanDoc.updatedAt.toISOString(),
    };

    return {
      loan: loanItem,
      totalInterestPaid: totalInterestPaid.toFixed(2),
      totalLateFeesPaid: totalLateFeesPaid.toFixed(2),
      totalAmountPaid: totalAmountPaid.toFixed(2),
      totalRemainingScheduledInterest: totalRemainingScheduledInterest.toFixed(2),
      estimatedInterestSaved: estimatedInterestSaved.toFixed(2),
      overdueAmount: overdueAmount.toFixed(2),
      overdueInstallmentCount,
      installments,
      repayments,
    };
  }

  /**
   * Lists user's loans and computes portfolio-wide loan analytics (single-currency safe).
   */
  public static async listLoansAndAnalytics(
    userId: string | mongoose.Types.ObjectId,
    primaryCurrency: Currency = Currency.INR,
    includeArchived: boolean = false,
    referenceDate: Date = new Date()
  ): Promise<{
    loans: LoanItem[];
    analytics: LoanPortfolioAnalytics;
  }> {
    const filter: Record<string, unknown> = { userId };
    if (!includeArchived) {
      filter.status = { $ne: LoanStatus.ARCHIVED };
    }

    const loanDocs = await Loan.find(filter)
      .populate('paymentAccountId', 'name')
      .sort({ status: 1, nextDueDate: 1, createdAt: -1 })
      .lean();

    const loanIds = loanDocs.map((l) => l._id);
    const [unpaidInstallments, completedRepayments] = await Promise.all([
      loanIds.length > 0
        ? LoanInstallment.find({
          loanId: { $in: loanIds },
          userId,
          status: { $ne: LoanInstallmentStatus.PAID },
        })
          .sort({ dueDate: 1 })
          .lean()
        : [],
      loanIds.length > 0
        ? LoanRepayment.find({
          loanId: { $in: loanIds },
          userId,
          status: LoanRepaymentStatus.COMPLETED,
        })
          .select('loanId interestComponent')
          .lean()
        : [],
    ]);

    const todayStart = RecurrenceScheduler.normalizeToISTDate(referenceDate);
    const thirtyDaysEnd = RecurrenceScheduler.addDaysIST(todayStart, 30);

    const unpaidByLoan = new Map<string, typeof unpaidInstallments>();
    for (const inst of unpaidInstallments) {
      const k = inst.loanId.toString();
      const arr = unpaidByLoan.get(k) || [];
      arr.push(inst);
      unpaidByLoan.set(k, arr);
    }

    let totalOriginal = new Decimal(0);
    let totalOutstanding = new Decimal(0);
    let totalInterestPaid = new Decimal(0);
    let totalMonthlyEmi = new Decimal(0);
    let totalRemainingInterest = new Decimal(0);
    let overdueEmiAmount = new Decimal(0);

    let activeCount = 0;
    let paidOffCount = 0;
    let overdueCount = 0;
    let earliestDue: Date | null = null;
    const upcomingEmis: LoanPortfolioAnalytics['upcomingEmis'] = [];

    for (const r of completedRepayments) {
      totalInterestPaid = totalInterestPaid.plus(MoneyUtil.toDecimal(r.interestComponent));
    }

    const loans: LoanItem[] = loanDocs.map((doc) => {
      const orig = MoneyUtil.toDecimal(doc.originalPrincipal);
      const out = MoneyUtil.toDecimal(doc.outstandingPrincipal);
      const repaid = Decimal.max(0, orig.minus(out));
      const emi = MoneyUtil.toDecimal(doc.emiAmount);
      const unpaidList = unpaidByLoan.get(doc._id.toString()) || [];

      let loanHasOverdue = false;
      for (const u of unpaidList) {
        if (doc.currency === primaryCurrency) {
          totalRemainingInterest = totalRemainingInterest.plus(
            Decimal.max(
              0,
              MoneyUtil.toDecimal(u.interestComponent).minus(MoneyUtil.toDecimal(u.paidInterest))
            )
          );
        }
        if (u.dueDate.getTime() < todayStart.getTime()) {
          loanHasOverdue = true;
          if (doc.currency === primaryCurrency) {
            overdueEmiAmount = overdueEmiAmount.plus(
              Decimal.max(0, MoneyUtil.toDecimal(u.emiAmount).minus(MoneyUtil.toDecimal(u.paidAmount)))
            );
          }
        }
        if (u.dueDate.getTime() <= thirtyDaysEnd.getTime()) {
          upcomingEmis.push({
            loanId: doc._id.toString(),
            loanName: doc.name,
            lenderName: doc.lenderName,
            installmentNumber: u.installmentNumber,
            dueDate: u.dueDate.toISOString(),
            emiAmount: MoneyUtil.toDecimal(u.emiAmount).toFixed(2),
            currency: doc.currency,
            status:
              u.dueDate.getTime() < todayStart.getTime()
                ? LoanInstallmentStatus.OVERDUE
                : u.status,
          });
        }
      }

      const derivedStatus =
        doc.status === LoanStatus.ACTIVE && loanHasOverdue ? LoanStatus.OVERDUE : doc.status;

      if (derivedStatus === LoanStatus.PAID_OFF) {
        paidOffCount += 1;
      } else if (derivedStatus === LoanStatus.OVERDUE) {
        overdueCount += 1;
        activeCount += 1;
      } else if (derivedStatus === LoanStatus.ACTIVE) {
        activeCount += 1;
      }

      if (
        doc.currency === primaryCurrency &&
        (derivedStatus === LoanStatus.ACTIVE || derivedStatus === LoanStatus.OVERDUE)
      ) {
        totalOriginal = totalOriginal.plus(orig);
        totalOutstanding = totalOutstanding.plus(out);
        totalMonthlyEmi = totalMonthlyEmi.plus(
          RecurrenceScheduler.computeMonthlyEquivalent(emi, doc.paymentFrequency, 1)
        );
        if (doc.nextDueDate && (!earliestDue || doc.nextDueDate.getTime() < earliestDue.getTime())) {
          earliestDue = doc.nextDueDate;
        }
      } else if (doc.currency === primaryCurrency && derivedStatus === LoanStatus.PAID_OFF) {
        totalOriginal = totalOriginal.plus(orig);
      }

      const payAcc = doc.paymentAccountId as unknown as {
        _id: mongoose.Types.ObjectId;
        name?: string;
      } | null;

      return {
        id: doc._id.toString(),
        name: doc.name,
        lenderName: doc.lenderName,
        loanType: doc.loanType,
        originalPrincipal: orig.toFixed(2),
        outstandingPrincipal: out.toFixed(2),
        principalRepaid: repaid.toFixed(2),
        repaymentProgressPercentage: orig.greaterThan(0)
          ? repaid.dividedBy(orig).times(100).toDecimalPlaces(1).toNumber()
          : 0,
        currency: doc.currency,
        annualInterestRate: MoneyUtil.toDecimal(doc.annualInterestRate).toFixed(2),
        interestMethod: doc.interestMethod,
        startDate: doc.startDate.toISOString(),
        firstPaymentDate: doc.firstPaymentDate.toISOString(),
        maturityDate: doc.maturityDate.toISOString(),
        nextDueDate: doc.nextDueDate ? doc.nextDueDate.toISOString() : null,
        tenureInstallments: doc.tenureInstallments,
        remainingInstallments: unpaidList.length,
        emiAmount: emi.toFixed(2),
        paymentFrequency: doc.paymentFrequency,
        paymentAccountId: payAcc?._id ? payAcc._id.toString() : doc.paymentAccountId.toString(),
        paymentAccountName: payAcc?.name,
        interestCategoryId: doc.interestCategoryId ? doc.interestCategoryId.toString() : null,
        recurringTransactionId: doc.recurringTransactionId
          ? doc.recurringTransactionId.toString()
          : null,
        status: derivedStatus,
        notes: doc.notes,
        version: doc.version,
        createdAt: doc.createdAt.toISOString(),
        updatedAt: doc.updatedAt.toISOString(),
      };
    });

    upcomingEmis.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    return {
      loans,
      analytics: {
        currency: primaryCurrency,
        activeLoanCount: activeCount,
        paidOffLoanCount: paidOffCount,
        overdueLoanCount: overdueCount,
        totalOriginalPrincipal: totalOriginal.toFixed(2),
        totalOutstandingPrincipal: totalOutstanding.toFixed(2),
        totalPrincipalRepaid: Decimal.max(0, totalOriginal.minus(totalOutstanding)).toFixed(2),
        totalInterestPaid: totalInterestPaid.toFixed(2),
        totalMonthlyEmiCommitments: totalMonthlyEmi.toFixed(2),
        totalRemainingScheduledInterest: totalRemainingInterest.toFixed(2),
        overdueEmiAmount: overdueEmiAmount.toFixed(2),
        nextEmiDueDate: earliestDue ? (earliestDue as Date).toISOString() : null,
        upcomingEmis: upcomingEmis.slice(0, 10),
      },
    };
  }

  /**
   * Computes consolidated Dashboard liability summary (Loans + Credit Card utilization).
   */
  public static async getDashboardLiabilitySummary(
    userId: string | mongoose.Types.ObjectId,
    primaryCurrency: Currency = Currency.INR,
    referenceDate: Date = new Date()
  ): Promise<DashboardLiabilitySummary> {
    const [{ analytics }, { accounts }] = await Promise.all([
      this.listLoansAndAnalytics(userId, primaryCurrency, false, referenceDate),
      BalanceService.getUserAccountsWithBalances(userId, {
        accountType: AccountType.CREDIT_CARD,
        includeArchived: false,
      }),
    ]);

    let ccOutstanding = new Decimal(0);
    let ccLimitTotal = new Decimal(0);

    for (const acc of accounts) {
      if (acc.currency !== primaryCurrency) continue;
      ccOutstanding = ccOutstanding.plus(MoneyUtil.toDecimal(acc.currentBalance));
      const limitVal = (
        acc as unknown as {
          creditCardDetails?: { creditLimit?: mongoose.Types.Decimal128 | string | null };
        }
      ).creditCardDetails?.creditLimit;
      if (limitVal) {
        ccLimitTotal = ccLimitTotal.plus(MoneyUtil.toDecimal(limitVal.toString()));
      }
    }

    const ccUtilization = ccLimitTotal.greaterThan(0)
      ? ccOutstanding.dividedBy(ccLimitTotal).times(100).toDecimalPlaces(1).toNumber()
      : 0;

    const overdueCount = analytics.upcomingEmis.filter(
      (e) => e.status === LoanInstallmentStatus.OVERDUE
    ).length;
    const upcomingCount = analytics.upcomingEmis.filter(
      (e) => e.status !== LoanInstallmentStatus.OVERDUE
    ).length;
    const upcomingTotal = analytics.upcomingEmis
      .filter((e) => e.status !== LoanInstallmentStatus.OVERDUE)
      .reduce((acc, e) => acc.plus(MoneyUtil.toDecimal(e.emiAmount)), new Decimal(0));

    const totalLiabilities = MoneyUtil.toDecimal(analytics.totalOutstandingPrincipal).plus(
      ccOutstanding
    );

    return {
      currency: primaryCurrency,
      totalOutstandingLoanPrincipal: analytics.totalOutstandingPrincipal,
      monthlyEmiCommitments: analytics.totalMonthlyEmiCommitments,
      upcomingEmiCount30Days: upcomingCount,
      upcomingEmiTotal30Days: upcomingTotal.toFixed(2),
      overdueLoanInstallmentCount: overdueCount,
      overdueLoanAmount: analytics.overdueEmiAmount,
      creditCardOutstanding: ccOutstanding.toFixed(2),
      creditCardLimitTotal: ccLimitTotal.toFixed(2),
      creditCardUtilizationPercentage: ccUtilization,
      totalLiabilities: totalLiabilities.toFixed(2),
    };
  }
}
