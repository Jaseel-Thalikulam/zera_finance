/**
 * WealthOS - Investment Holdings, Ledger Transactions, Valuations & Portfolio Analytics Service
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import {
  AuditAction,
  AuditEntityType,
  Currency,
  InvestmentAssetClass,
  InvestmentHoldingStatus,
  InvestmentTransactionStatus,
  InvestmentTransactionType,
  TransactionSource,
  TransactionStatus,
  TransactionType,
} from '@/types/enums';
import {
  InvestmentHoldingItem,
  InvestmentTransactionItem,
  InvestmentValuationItem,
  PortfolioAllocationItem,
  PortfolioAnalyticsData,
} from '@/types/investment';
import {
  Account,
  Category,
  InvestmentHolding,
  InvestmentInstrument,
  InvestmentTransaction,
  InvestmentTransactionDocument,
  InvestmentValuation,
  Transaction,
} from '@/models';
import { MoneyUtil } from '@/lib/utils/money';
import { withTransaction } from '@/lib/mongodb';
import { AuditService } from './audit-service';
import { BalanceService } from './balance-service';
import { CostBasisEvent, InvestmentCalculator } from './investment-calculator';
import {
  BadRequestError,
  ConflictError,
  FinancialIntegrityError,
  NotFoundError,
  ValidationError,
} from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import {
  CreateInvestmentHoldingInput,
  CreateInvestmentHoldingSchema,
  RecordHoldingValuationInput,
  RecordHoldingValuationSchema,
  RecordInvestmentTransactionInput,
  RecordInvestmentTransactionSchema,
  UpdateInvestmentHoldingInput,
  UpdateInvestmentHoldingSchema,
} from '@/lib/validators/investment.validator';

interface AuditContext {
  ipAddress?: string;
  userAgent?: string;
}

const ASSET_CLASS_LABELS: Record<InvestmentAssetClass, string> = {
  [InvestmentAssetClass.EQUITY]: 'Equity & ETFs',
  [InvestmentAssetClass.MUTUAL_FUND]: 'Mutual Funds',
  [InvestmentAssetClass.FIXED_INCOME]: 'Fixed Income',
  [InvestmentAssetClass.RETIREMENT]: 'Retirement Assets',
  [InvestmentAssetClass.PHYSICAL_ALTERNATIVE]: 'Physical & Alternatives',
};

export class InvestmentService {
  /**
   * Creates a reusable InvestmentInstrument (if needed) and an InvestmentHolding.
   */
  public static async createHolding(
    userId: string | mongoose.Types.ObjectId,
    rawInput: CreateInvestmentHoldingInput,
    auditContext?: AuditContext
  ) {
    const parsed = CreateInvestmentHoldingSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    if (input.accountId) {
      const acc = await Account.findOne({ _id: input.accountId, userId }).lean();
      if (!acc) throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
      if (acc.isArchived || !acc.isActive) {
        throw new BadRequestError('Settlement account must be active and not archived.');
      }
    }

    return withTransaction(async (session) => {
      const [instrument] = await InvestmentInstrument.create(
        [
          {
            userId: new mongoose.Types.ObjectId(userId.toString()),
            name: input.investmentName,
            assetClass: input.assetClass,
            instrumentType: input.instrumentType,
            symbol: input.symbol,
            exchange: input.exchange,
            isin: input.isin,
            schemeCode: input.schemeCode,
            currency: input.currency,
            externalProvider: 'MANUAL',
          },
        ],
        { session }
      );

      const folioMasked = input.folioNumberLast4
        ? `••••${input.folioNumberLast4.slice(-4)}`
        : undefined;

      const fd = input.fixedDepositDetails;

      const [holding] = await InvestmentHolding.create(
        [
          {
            userId: new mongoose.Types.ObjectId(userId.toString()),
            instrumentId: instrument._id,
            accountId: input.accountId ? new mongoose.Types.ObjectId(input.accountId) : null,
            assetClass: input.assetClass,
            investmentName: input.investmentName,
            folioNumberMasked: folioMasked,
            costBasisMethod: input.costBasisMethod,
            quantity: MoneyUtil.toDecimal128('0'),
            averageCost: MoneyUtil.toDecimal128('0.00'),
            totalCostBasis: MoneyUtil.toDecimal128('0.00'),
            realizedGainLoss: MoneyUtil.toDecimal128('0.00'),
            currentPrice: mongoose.Types.Decimal128.fromString(
              new Decimal(input.currentPrice).toFixed(4)
            ),
            currentValue: MoneyUtil.toDecimal128('0.00'),
            currency: input.currency,
            acquisitionDate: new Date(input.acquisitionDate),
            lastValuationDate: new Date(input.acquisitionDate),
            ...(fd
              ? {
                  fixedDepositDetails: {
                    institutionName: fd.institutionName,
                    principal: fd.principal ? MoneyUtil.toDecimal128(fd.principal) : undefined,
                    interestRate: fd.interestRate
                      ? MoneyUtil.toDecimal128(fd.interestRate)
                      : undefined,
                    compoundingFrequency: fd.compoundingFrequency,
                    startDate: fd.startDate ? new Date(fd.startDate) : undefined,
                    maturityDate: fd.maturityDate ? new Date(fd.maturityDate) : undefined,
                    expectedMaturityValue: fd.expectedMaturityValue
                      ? MoneyUtil.toDecimal128(fd.expectedMaturityValue)
                      : undefined,
                    prematurePenaltyRate: fd.prematurePenaltyRate
                      ? MoneyUtil.toDecimal128(fd.prematurePenaltyRate)
                      : undefined,
                  },
                }
              : {}),
            status: InvestmentHoldingStatus.ACTIVE,
            version: 1,
          },
        ],
        { session }
      );

      await AuditService.log({
        userId,
        entityType: AuditEntityType.INVESTMENT_HOLDING,
        entityId: holding._id,
        action: AuditAction.CREATE,
        newValues: {
          investmentName: holding.investmentName,
          assetClass: holding.assetClass,
          costBasisMethod: holding.costBasisMethod,
        },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return holding;
    });
  }

  /**
   * Updates holding metadata (never silently mutates costBasisMethod once transactions exist).
   */
  public static async updateHolding(
    userId: string | mongoose.Types.ObjectId,
    holdingId: string,
    rawInput: UpdateInvestmentHoldingInput,
    auditContext?: AuditContext
  ) {
    if (!mongoose.Types.ObjectId.isValid(holdingId)) {
      throw new ValidationError('Invalid holding ID.');
    }
    const parsed = UpdateInvestmentHoldingSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    const holding = await InvestmentHolding.findOne({ _id: holdingId, userId });
    if (!holding) throw new NotFoundError(ResponseMessages.HOLDING_NOT_FOUND);

    if (input.accountId) {
      const acc = await Account.findOne({ _id: input.accountId, userId }).lean();
      if (!acc) throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
    }

    if (input.investmentName !== undefined) holding.investmentName = input.investmentName;
    if (input.accountId !== undefined) {
      holding.accountId = input.accountId ? new mongoose.Types.ObjectId(input.accountId) : null;
    }
    if (input.folioNumberLast4 !== undefined) {
      holding.folioNumberMasked = input.folioNumberLast4
        ? `••••${input.folioNumberLast4.slice(-4)}`
        : undefined;
    }
    if (input.status !== undefined) holding.status = input.status;
    holding.version += 1;
    await holding.save();

    await AuditService.log({
      userId,
      entityType: AuditEntityType.INVESTMENT_HOLDING,
      entityId: holding._id,
      action: AuditAction.UPDATE,
      newValues: { status: holding.status, version: holding.version },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return holding;
  }

  public static async archiveHolding(
    userId: string | mongoose.Types.ObjectId,
    holdingId: string,
    auditContext?: AuditContext
  ) {
    return this.updateHolding(
      userId,
      holdingId,
      { status: InvestmentHoldingStatus.ARCHIVED },
      auditContext
    );
  }

  /**
   * Records an investment transaction (BUY, SELL, CONTRIBUTION, WITHDRAWAL, DIVIDEND,
   * INTEREST, BONUS, SPLIT, TRANSFER_IN, TRANSFER_OUT, ADJUSTMENT) atomically inside
   * a MongoDB ACID transaction with optimistic version locking and idempotency.
   */
  public static async recordTransaction(
    userId: string | mongoose.Types.ObjectId,
    rawInput: RecordInvestmentTransactionInput,
    auditContext?: AuditContext,
    sourceOverride: TransactionSource = TransactionSource.SYSTEM
  ): Promise<InvestmentTransactionDocument> {
    const parsed = RecordInvestmentTransactionSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    if (input.idempotencyKey) {
      const existing = await InvestmentTransaction.findOne({
        userId,
        idempotencyKey: input.idempotencyKey,
      });
      if (existing) return existing;
    }

    try {
      return await withTransaction(async (session) => {
        const holding = await InvestmentHolding.findOne({
          _id: input.holdingId,
          userId,
        }).session(session);
        if (!holding) throw new NotFoundError(ResponseMessages.HOLDING_NOT_FOUND);
        if (holding.status === InvestmentHoldingStatus.ARCHIVED) {
          throw new BadRequestError('Cannot record transactions on an archived holding.');
        }

        const settlementAccountId = input.accountId ?? holding.accountId?.toString() ?? null;

        const isCashAcquisition =
          input.transactionType === InvestmentTransactionType.BUY ||
          input.transactionType === InvestmentTransactionType.CONTRIBUTION;
        const isCashProceeds =
          input.transactionType === InvestmentTransactionType.SELL ||
          input.transactionType === InvestmentTransactionType.WITHDRAWAL;
        const isCashIncome =
          input.transactionType === InvestmentTransactionType.DIVIDEND ||
          input.transactionType === InvestmentTransactionType.INTEREST;

        if ((isCashAcquisition || isCashProceeds || isCashIncome) && settlementAccountId) {
          const acc = await Account.findOne({ _id: settlementAccountId, userId }).session(session);
          if (!acc) throw new NotFoundError(ResponseMessages.ACCOUNT_NOT_FOUND);
          if (acc.isArchived || !acc.isActive) {
            throw new BadRequestError('Settlement account must be active and not archived.');
          }
          if (acc.currency !== holding.currency) {
            throw new BadRequestError(
              `Settlement account currency (${acc.currency}) must match holding currency (${holding.currency}).`
            );
          }
        }

        const qty = new Decimal(input.quantity || '0');
        const unitPrice = new Decimal(input.unitPrice || '0');
        const fees = new Decimal(input.fees || '0');
        const taxes = new Decimal(input.taxes || '0');
        const gross = input.grossAmount
          ? new Decimal(input.grossAmount)
          : qty.times(unitPrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

        const netAmount = isCashAcquisition
          ? gross.plus(fees).plus(taxes)
          : isCashProceeds || isCashIncome
            ? Decimal.max(0, gross.minus(fees).minus(taxes))
            : gross;

        // Fetch existing active transactions in chronological order to compute exact cost basis
        const existingTxs = await InvestmentTransaction.find({
          holdingId: holding._id,
          userId,
          status: InvestmentTransactionStatus.COMPLETED,
        })
          .sort({ transactionDate: 1, createdAt: 1 })
          .session(session);

        const newTxDate = new Date(input.transactionDate);
        const events: CostBasisEvent[] = [
          ...existingTxs.map((t) => ({
            transactionType: t.transactionType,
            transactionDate: t.transactionDate,
            quantity: new Decimal(t.quantity.toString()),
            unitPrice: new Decimal(t.unitPrice.toString()),
            grossAmount: new Decimal(t.grossAmount.toString()),
            fees: new Decimal(t.fees.toString()),
            taxes: new Decimal(t.taxes.toString()),
            splitRatio: t.splitRatio ? new Decimal(t.splitRatio.toString()) : null,
          })),
          {
            transactionType: input.transactionType,
            transactionDate: newTxDate,
            quantity: qty,
            unitPrice,
            grossAmount: gross,
            fees,
            taxes,
            splitRatio: input.splitRatio ? new Decimal(input.splitRatio) : null,
          },
        ];

        // Sort chronologically so backdated entries recalculate accurately
        events.sort((a, b) => a.transactionDate.getTime() - b.transactionDate.getTime());

        let replayed;
        try {
          replayed = InvestmentCalculator.replayHoldingTransactions(holding.costBasisMethod, events);
        } catch (err: unknown) {
          throw new FinancialIntegrityError(
            err instanceof Error ? err.message : ResponseMessages.INSUFFICIENT_HOLDING_UNITS
          );
        }

        const realizedForThisTx =
          replayed.perTransactionRealizedGains[replayed.perTransactionRealizedGains.length - 1] ||
          new Decimal(0);

        // Create linked bank ledger Transaction ONLY for cash-affecting events
        let linkedLedgerTxId: mongoose.Types.ObjectId | null = null;

        if (settlementAccountId && netAmount.greaterThan(0)) {
          if (isCashAcquisition) {
            const [ledgerTx] = await Transaction.create(
              [
                {
                  userId: holding.userId,
                  accountId: new mongoose.Types.ObjectId(settlementAccountId),
                  categoryId: null,
                  type: TransactionType.ADJUSTMENT,
                  amount: MoneyUtil.toDecimal128(netAmount),
                  currency: holding.currency,
                  description: `${holding.investmentName} - ${input.transactionType}`,
                  transactionDate: newTxDate,
                  source: sourceOverride,
                  status: TransactionStatus.POSTED,
                  metadata: {
                    isOutflow: true,
                    component: 'INVESTMENT_ACQUISITION',
                    holdingId: holding._id.toString(),
                  },
                },
              ],
              { session }
            );
            linkedLedgerTxId = ledgerTx._id as mongoose.Types.ObjectId;
          } else if (isCashProceeds) {
            const [ledgerTx] = await Transaction.create(
              [
                {
                  userId: holding.userId,
                  accountId: new mongoose.Types.ObjectId(settlementAccountId),
                  categoryId: null,
                  type: TransactionType.ADJUSTMENT,
                  amount: MoneyUtil.toDecimal128(netAmount),
                  currency: holding.currency,
                  description: `${holding.investmentName} - ${input.transactionType} Proceeds`,
                  transactionDate: newTxDate,
                  source: sourceOverride,
                  status: TransactionStatus.POSTED,
                  metadata: {
                    isOutflow: false,
                    component: 'INVESTMENT_PROCEEDS',
                    holdingId: holding._id.toString(),
                    realizedGainLoss: realizedForThisTx.toFixed(2),
                  },
                },
              ],
              { session }
            );
            linkedLedgerTxId = ledgerTx._id as mongoose.Types.ObjectId;
          } else if (isCashIncome) {
            let validIncomeCatId: mongoose.Types.ObjectId | null = null;
            if (input.incomeCategoryId) {
              const cat = await Category.findOne({
                _id: input.incomeCategoryId,
                $or: [{ userId }, { isDefault: true, userId: null }],
              }).session(session);
              if (cat) validIncomeCatId = cat._id as mongoose.Types.ObjectId;
            }
            const [ledgerTx] = await Transaction.create(
              [
                {
                  userId: holding.userId,
                  accountId: new mongoose.Types.ObjectId(settlementAccountId),
                  categoryId: validIncomeCatId,
                  type: TransactionType.INCOME,
                  amount: MoneyUtil.toDecimal128(netAmount),
                  currency: holding.currency,
                  description: `${holding.investmentName} - ${input.transactionType}`,
                  transactionDate: newTxDate,
                  source: sourceOverride,
                  status: TransactionStatus.POSTED,
                  metadata: {
                    component: 'INVESTMENT_INCOME',
                    holdingId: holding._id.toString(),
                  },
                },
              ],
              { session }
            );
            linkedLedgerTxId = ledgerTx._id as mongoose.Types.ObjectId;
          }
        }

        const [invTx] = await InvestmentTransaction.create(
          [
            {
              userId: holding.userId,
              holdingId: holding._id,
              instrumentId: holding.instrumentId,
              accountId: settlementAccountId
                ? new mongoose.Types.ObjectId(settlementAccountId)
                : null,
              transactionType: input.transactionType,
              transactionDate: newTxDate,
              quantity: mongoose.Types.Decimal128.fromString(qty.toFixed(6)),
              unitPrice: mongoose.Types.Decimal128.fromString(unitPrice.toFixed(4)),
              grossAmount: MoneyUtil.toDecimal128(gross),
              fees: MoneyUtil.toDecimal128(fees),
              taxes: MoneyUtil.toDecimal128(taxes),
              netAmount: MoneyUtil.toDecimal128(netAmount),
              realizedGainLoss: MoneyUtil.toDecimal128(realizedForThisTx),
              splitRatio: input.splitRatio
                ? mongoose.Types.Decimal128.fromString(new Decimal(input.splitRatio).toFixed(4))
                : null,
              currency: holding.currency,
              linkedLedgerTransactionId: linkedLedgerTxId,
              status: InvestmentTransactionStatus.COMPLETED,
              idempotencyKey: input.idempotencyKey || null,
              notes: input.notes,
            },
          ],
          { session }
        );

        // Update currentPrice if purchase/sale supplied a new unitPrice (or adjust on split)
        let nextCurrentPrice = new Decimal(holding.currentPrice.toString());
        if (input.transactionType === InvestmentTransactionType.SPLIT && input.splitRatio) {
          nextCurrentPrice = nextCurrentPrice.dividedBy(new Decimal(input.splitRatio));
        } else if (unitPrice.greaterThan(0) && !isCashIncome) {
          nextCurrentPrice = unitPrice;
        } else if (nextCurrentPrice.isZero() && replayed.averageCost.greaterThan(0)) {
          nextCurrentPrice = replayed.averageCost;
        }

        const nextCurrentValue = replayed.quantity
          .times(nextCurrentPrice)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

        const nextStatus = replayed.quantity.isZero()
          ? InvestmentHoldingStatus.CLOSED
          : InvestmentHoldingStatus.ACTIVE;

        const updatedHolding = await InvestmentHolding.findOneAndUpdate(
          { _id: holding._id, userId, version: holding.version },
          {
            $set: {
              quantity: mongoose.Types.Decimal128.fromString(replayed.quantity.toFixed(6)),
              averageCost: mongoose.Types.Decimal128.fromString(replayed.averageCost.toFixed(4)),
              totalCostBasis: MoneyUtil.toDecimal128(replayed.totalCostBasis),
              realizedGainLoss: MoneyUtil.toDecimal128(replayed.realizedGainLoss),
              currentPrice: mongoose.Types.Decimal128.fromString(nextCurrentPrice.toFixed(4)),
              currentValue: MoneyUtil.toDecimal128(nextCurrentValue),
              status: nextStatus,
            },
            $inc: { version: 1 },
          },
          { returnDocument: 'after', session }
        );

        if (!updatedHolding) {
          throw new ConflictError('Holding was modified concurrently. Please retry.');
        }

        if (linkedLedgerTxId && settlementAccountId) {
          await BalanceService.reconcileAccountBalance(userId, settlementAccountId, session);
        }

        await AuditService.log({
          userId,
          entityType: AuditEntityType.INVESTMENT_TRANSACTION,
          entityId: invTx._id,
          action: AuditAction.CREATE,
          newValues: {
            holdingId: holding._id.toString(),
            transactionType: input.transactionType,
            quantity: qty.toFixed(6),
            netAmount: netAmount.toFixed(2),
            realizedGainLoss: realizedForThisTx.toFixed(2),
          },
          ipAddress: auditContext?.ipAddress,
          userAgent: auditContext?.userAgent,
          session,
        });

        return invTx;
      });
    } catch (err: unknown) {
      if ((err as { code?: number })?.code === 11000 && input.idempotencyKey) {
        const existing = await InvestmentTransaction.findOne({
          userId,
          idempotencyKey: input.idempotencyKey,
        });
        if (existing) return existing;
      }
      throw err;
    }
  }

  /**
   * Reverses a completed InvestmentTransaction atomically, cancelling its linked ledger
   * transaction and replaying remaining active transactions on the holding.
   */
  public static async reverseTransaction(
    userId: string | mongoose.Types.ObjectId,
    transactionId: string,
    auditContext?: AuditContext
  ): Promise<InvestmentTransactionDocument> {
    if (!mongoose.Types.ObjectId.isValid(transactionId)) {
      throw new ValidationError('Invalid investment transaction ID.');
    }

    return withTransaction(async (session) => {
      const invTx = await InvestmentTransaction.findOne({ _id: transactionId, userId }).session(
        session
      );
      if (!invTx) throw new NotFoundError(ResponseMessages.INVESTMENT_TX_NOT_FOUND);
      if (invTx.status === InvestmentTransactionStatus.REVERSED) {
        return invTx;
      }

      const holding = await InvestmentHolding.findOne({ _id: invTx.holdingId, userId }).session(
        session
      );
      if (!holding) throw new NotFoundError(ResponseMessages.HOLDING_NOT_FOUND);

      invTx.status = InvestmentTransactionStatus.REVERSED;
      await invTx.save({ session });

      if (invTx.linkedLedgerTransactionId) {
        await Transaction.findOneAndUpdate(
          { _id: invTx.linkedLedgerTransactionId, userId },
          { $set: { status: TransactionStatus.CANCELLED } },
          { session }
        );
        if (invTx.accountId) {
          await BalanceService.reconcileAccountBalance(userId, invTx.accountId, session);
        }
      }

      const remainingTxs = await InvestmentTransaction.find({
        holdingId: holding._id,
        userId,
        status: InvestmentTransactionStatus.COMPLETED,
      })
        .sort({ transactionDate: 1, createdAt: 1 })
        .session(session);

      const replayed = InvestmentCalculator.replayHoldingTransactions(
        holding.costBasisMethod,
        remainingTxs.map((t) => ({
          transactionType: t.transactionType,
          transactionDate: t.transactionDate,
          quantity: new Decimal(t.quantity.toString()),
          unitPrice: new Decimal(t.unitPrice.toString()),
          grossAmount: new Decimal(t.grossAmount.toString()),
          fees: new Decimal(t.fees.toString()),
          taxes: new Decimal(t.taxes.toString()),
          splitRatio: t.splitRatio ? new Decimal(t.splitRatio.toString()) : null,
        }))
      );

      const currentPrice = new Decimal(holding.currentPrice.toString());
      const nextVal = replayed.quantity
        .times(currentPrice)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

      holding.quantity = mongoose.Types.Decimal128.fromString(replayed.quantity.toFixed(6));
      holding.averageCost = mongoose.Types.Decimal128.fromString(replayed.averageCost.toFixed(4));
      holding.totalCostBasis = MoneyUtil.toDecimal128(replayed.totalCostBasis);
      holding.realizedGainLoss = MoneyUtil.toDecimal128(replayed.realizedGainLoss);
      holding.currentValue = MoneyUtil.toDecimal128(nextVal);
      holding.status = replayed.quantity.isZero()
        ? InvestmentHoldingStatus.CLOSED
        : InvestmentHoldingStatus.ACTIVE;
      holding.version += 1;
      await holding.save({ session });

      await AuditService.log({
        userId,
        entityType: AuditEntityType.INVESTMENT_TRANSACTION,
        entityId: invTx._id,
        action: AuditAction.REVERSE,
        newValues: {
          holdingId: holding._id.toString(),
          remainingQty: replayed.quantity.toFixed(6),
        },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return invTx;
    });
  }

  /**
   * Records a new valuation snapshot without overwriting historical valuations
   * and without creating artificial bank transactions.
   */
  public static async recordValuation(
    userId: string | mongoose.Types.ObjectId,
    holdingId: string,
    rawInput: RecordHoldingValuationInput,
    auditContext?: AuditContext
  ) {
    if (!mongoose.Types.ObjectId.isValid(holdingId)) {
      throw new ValidationError('Invalid holding ID.');
    }
    const parsed = RecordHoldingValuationSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;

    return withTransaction(async (session) => {
      const holding = await InvestmentHolding.findOne({ _id: holdingId, userId }).session(session);
      if (!holding) throw new NotFoundError(ResponseMessages.HOLDING_NOT_FOUND);

      const qty = new Decimal(holding.quantity.toString());
      const price = new Decimal(input.unitPrice);
      const marketValue = qty.times(price).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      const costBasis = new Decimal(holding.totalCostBasis.toString());
      const unrealized = marketValue.minus(costBasis).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      const valDate = input.valuationDate ? new Date(input.valuationDate) : new Date();

      const [snapshot] = await InvestmentValuation.create(
        [
          {
            userId: holding.userId,
            holdingId: holding._id,
            valuationDate: valDate,
            quantity: holding.quantity,
            unitPrice: mongoose.Types.Decimal128.fromString(price.toFixed(4)),
            marketValue: MoneyUtil.toDecimal128(marketValue),
            costBasis: MoneyUtil.toDecimal128(costBasis),
            unrealizedGainLoss: MoneyUtil.toDecimal128(unrealized),
            currency: holding.currency,
            valuationSource: input.valuationSource,
            isManual: input.valuationSource === 'MANUAL',
            notes: input.notes,
          },
        ],
        { session }
      );

      holding.currentPrice = mongoose.Types.Decimal128.fromString(price.toFixed(4));
      holding.currentValue = MoneyUtil.toDecimal128(marketValue);
      holding.lastValuationDate = valDate;
      holding.version += 1;
      await holding.save({ session });

      await AuditService.log({
        userId,
        entityType: AuditEntityType.INVESTMENT_VALUATION,
        entityId: snapshot._id,
        action: AuditAction.CREATE,
        newValues: {
          holdingId: holding._id.toString(),
          unitPrice: price.toFixed(4),
          marketValue: marketValue.toFixed(2),
        },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
        session,
      });

      return snapshot;
    });
  }

  /**
   * Lists holdings and computes full portfolio analytics (multi-currency safe).
   */
  public static async getPortfolioAndHoldings(
    userId: string | mongoose.Types.ObjectId,
    primaryCurrency: Currency = Currency.INR,
    includeArchived: boolean = false
  ): Promise<{
    holdings: InvestmentHoldingItem[];
    analytics: PortfolioAnalyticsData;
    recentTransactions: InvestmentTransactionItem[];
  }> {
    const filter: Record<string, unknown> = { userId };
    if (!includeArchived) {
      filter.status = { $ne: InvestmentHoldingStatus.ARCHIVED };
    }

    const [holdingDocs, txDocs, valDocs] = await Promise.all([
      InvestmentHolding.find(filter)
        .populate('instrumentId')
        .populate('accountId', 'name')
        .sort({ currentValue: -1, createdAt: -1 })
        .lean(),
      InvestmentTransaction.find({ userId, status: InvestmentTransactionStatus.COMPLETED })
        .populate('holdingId', 'investmentName')
        .populate('accountId', 'name')
        .sort({ transactionDate: -1, createdAt: -1 })
        .limit(50)
        .lean(),
      InvestmentValuation.find({ userId })
        .sort({ valuationDate: 1 })
        .limit(200)
        .lean(),
    ]);

    // Sum dividend & interest income per holding
    const incomeByHolding = new Map<string, Decimal>();
    for (const tx of txDocs) {
      if (
        tx.transactionType === InvestmentTransactionType.DIVIDEND ||
        tx.transactionType === InvestmentTransactionType.INTEREST
      ) {
        const hId =
          (tx.holdingId as unknown as { _id?: mongoose.Types.ObjectId })?._id?.toString() ||
          tx.holdingId.toString();
        incomeByHolding.set(
          hId,
          (incomeByHolding.get(hId) || new Decimal(0)).plus(
            MoneyUtil.toDecimal(tx.netAmount)
          )
        );
      }
    }

    const nonPrimaryCurrencies = new Set<string>();
    let totalInvested = new Decimal(0);
    let totalCurrentValue = new Decimal(0);
    let totalRealized = new Decimal(0);
    let totalIncome = new Decimal(0);

    const allocMap = new Map<
      InvestmentAssetClass,
      { marketValue: Decimal; costBasis: Decimal; count: number }
    >();

    const holdings: InvestmentHoldingItem[] = holdingDocs.map((h) => {
      const inst = h.instrumentId as unknown as {
        _id: mongoose.Types.ObjectId;
        instrumentType?: string;
        symbol?: string;
        exchange?: string;
        isin?: string;
        schemeCode?: string;
      };
      const acc = h.accountId as unknown as { _id: mongoose.Types.ObjectId; name?: string } | null;

      const qty = new Decimal(h.quantity.toString());
      const avg = new Decimal(h.averageCost.toString());
      const costBasis = new Decimal(h.totalCostBasis.toString());
      const realized = new Decimal(h.realizedGainLoss.toString());
      const curPrice = new Decimal(h.currentPrice.toString());
      const curVal = new Decimal(h.currentValue.toString());
      const unrealized = curVal.minus(costBasis).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      const unrealizedPct = costBasis.greaterThan(0)
        ? unrealized.dividedBy(costBasis).times(100).toDecimalPlaces(2).toNumber()
        : 0;
      const divIncome = incomeByHolding.get(h._id.toString()) || new Decimal(0);
      const totalRet = unrealized.plus(realized).plus(divIncome);

      let estimatedAccruedInterest: string | undefined = undefined;
      if (
        h.fixedDepositDetails?.principal &&
        h.fixedDepositDetails?.interestRate &&
        h.fixedDepositDetails?.startDate &&
        h.fixedDepositDetails?.compoundingFrequency
      ) {
        const est = InvestmentCalculator.estimateFixedDepositAccruedInterest({
          principal: h.fixedDepositDetails.principal.toString(),
          annualRatePercent: h.fixedDepositDetails.interestRate.toString(),
          compoundingFrequency: h.fixedDepositDetails.compoundingFrequency,
          startDate: h.fixedDepositDetails.startDate,
          asOfDate: new Date(),
        });
        estimatedAccruedInterest = est.accruedInterest.toFixed(2);
      }

      if (h.currency !== primaryCurrency) {
        nonPrimaryCurrencies.add(h.currency);
      } else if (h.status !== InvestmentHoldingStatus.ARCHIVED) {
        totalInvested = totalInvested.plus(costBasis);
        totalCurrentValue = totalCurrentValue.plus(curVal);
        totalRealized = totalRealized.plus(realized);
        totalIncome = totalIncome.plus(divIncome);

        const bucket = allocMap.get(h.assetClass) || {
          marketValue: new Decimal(0),
          costBasis: new Decimal(0),
          count: 0,
        };
        bucket.marketValue = bucket.marketValue.plus(curVal);
        bucket.costBasis = bucket.costBasis.plus(costBasis);
        bucket.count += 1;
        allocMap.set(h.assetClass, bucket);
      }

      return {
        id: h._id.toString(),
        instrumentId: inst?._id ? inst._id.toString() : h.instrumentId.toString(),
        investmentName: h.investmentName,
        assetClass: h.assetClass,
        instrumentType: (inst?.instrumentType || 'OTHER') as InvestmentHoldingItem['instrumentType'],
        symbol: inst?.symbol,
        exchange: inst?.exchange,
        isin: inst?.isin,
        schemeCode: inst?.schemeCode,
        folioNumberMasked: h.folioNumberMasked,
        accountId: acc?._id ? acc._id.toString() : null,
        accountName: acc?.name,
        costBasisMethod: h.costBasisMethod,
        quantity: qty.toFixed(4),
        averageCost: avg.toFixed(2),
        totalCostBasis: costBasis.toFixed(2),
        realizedGainLoss: realized.toFixed(2),
        currentPrice: curPrice.toFixed(2),
        currentValue: curVal.toFixed(2),
        unrealizedGainLoss: unrealized.toFixed(2),
        unrealizedReturnPercentage: unrealizedPct,
        dividendAndInterestIncome: divIncome.toFixed(2),
        totalReturn: totalRet.toFixed(2),
        currency: h.currency,
        acquisitionDate: h.acquisitionDate.toISOString(),
        lastValuationDate: h.lastValuationDate ? h.lastValuationDate.toISOString() : null,
        ...(h.fixedDepositDetails
          ? {
              fixedDepositDetails: {
                institutionName: h.fixedDepositDetails.institutionName,
                principal: h.fixedDepositDetails.principal?.toString(),
                interestRate: h.fixedDepositDetails.interestRate?.toString(),
                compoundingFrequency: h.fixedDepositDetails.compoundingFrequency,
                startDate: h.fixedDepositDetails.startDate?.toISOString(),
                maturityDate: h.fixedDepositDetails.maturityDate?.toISOString(),
                expectedMaturityValue: h.fixedDepositDetails.expectedMaturityValue?.toString(),
                estimatedAccruedInterest,
              },
            }
          : {}),
        status: h.status,
        version: h.version,
      };
    });

    const totalUnrealized = totalCurrentValue
      .minus(totalInvested)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const totalUnrealizedPct = totalInvested.greaterThan(0)
      ? totalUnrealized.dividedBy(totalInvested).times(100).toDecimalPlaces(2).toNumber()
      : 0;

    const allocations: PortfolioAllocationItem[] = Array.from(allocMap.entries())
      .map(([assetClass, data]) => ({
        assetClass,
        label: ASSET_CLASS_LABELS[assetClass] || assetClass,
        marketValue: data.marketValue.toFixed(2),
        costBasis: data.costBasis.toFixed(2),
        percentage: totalCurrentValue.greaterThan(0)
          ? data.marketValue.dividedBy(totalCurrentValue).times(100).toDecimalPlaces(1).toNumber()
          : 0,
        holdingCount: data.count,
      }))
      .sort((a, b) => Number(b.marketValue) - Number(a.marketValue));

    const primaryActiveHoldings = holdings.filter(
      (h) => h.currency === primaryCurrency && h.status === InvestmentHoldingStatus.ACTIVE
    );
    const sortedByReturn = [...primaryActiveHoldings].sort(
      (a, b) => b.unrealizedReturnPercentage - a.unrealizedReturnPercentage
    );

    const perfByDate = new Map<string, { mv: Decimal; cb: Decimal }>();
    for (const v of valDocs) {
      if (v.currency !== primaryCurrency) continue;
      const dKey = v.valuationDate.toISOString().split('T')[0];
      const cur = perfByDate.get(dKey) || { mv: new Decimal(0), cb: new Decimal(0) };
      cur.mv = cur.mv.plus(MoneyUtil.toDecimal(v.marketValue));
      cur.cb = cur.cb.plus(MoneyUtil.toDecimal(v.costBasis));
      perfByDate.set(dKey, cur);
    }

    const recentTransactions: InvestmentTransactionItem[] = txDocs.map((t) => {
      const h = t.holdingId as unknown as {
        _id?: mongoose.Types.ObjectId;
        investmentName?: string;
      } | null;
      const acc = t.accountId as unknown as { _id?: mongoose.Types.ObjectId; name?: string } | null;

      return {
        id: t._id.toString(),
        holdingId: h?._id ? h._id.toString() : t.holdingId.toString(),
        holdingName: h?.investmentName,
        accountId: acc?._id ? acc._id.toString() : null,
        accountName: acc?.name,
        transactionType: t.transactionType,
        transactionDate: t.transactionDate.toISOString(),
        quantity: t.quantity.toString(),
        unitPrice: t.unitPrice.toString(),
        grossAmount: t.grossAmount.toString(),
        fees: t.fees.toString(),
        taxes: t.taxes.toString(),
        netAmount: t.netAmount.toString(),
        realizedGainLoss: t.realizedGainLoss.toString(),
        splitRatio: t.splitRatio ? t.splitRatio.toString() : null,
        currency: t.currency,
        linkedLedgerTransactionId: t.linkedLedgerTransactionId
          ? t.linkedLedgerTransactionId.toString()
          : null,
        status: t.status,
        notes: t.notes,
        createdAt: t.createdAt.toISOString(),
      };
    });

    return {
      holdings,
      analytics: {
        currency: primaryCurrency,
        hasMixedCurrencies: nonPrimaryCurrencies.size > 0,
        nonPrimaryCurrencies: Array.from(nonPrimaryCurrencies),
        totalInvestedCostBasis: totalInvested.toFixed(2),
        totalCurrentValue: totalCurrentValue.toFixed(2),
        totalUnrealizedGainLoss: totalUnrealized.toFixed(2),
        totalUnrealizedReturnPercentage: totalUnrealizedPct,
        totalRealizedGainLoss: totalRealized.toFixed(2),
        totalInvestmentIncome: totalIncome.toFixed(2),
        totalInvestmentReturn: totalUnrealized.plus(totalRealized).plus(totalIncome).toFixed(2),
        allocations,
        topPerformers: sortedByReturn.slice(0, 3),
        underperformers: sortedByReturn.slice(-3).reverse(),
        performanceHistory: Array.from(perfByDate.entries()).map(([date, val]) => ({
          date,
          marketValue: val.mv.toFixed(2),
          costBasis: val.cb.toFixed(2),
        })),
      },
      recentTransactions,
    };
  }

  /**
   * Returns holding details, valuation history, and transaction history (including XIRR if computable).
   */
  public static async getHoldingDetail(
    userId: string | mongoose.Types.ObjectId,
    holdingId: string
  ): Promise<{
    holding: InvestmentHoldingItem;
    transactions: InvestmentTransactionItem[];
    valuations: InvestmentValuationItem[];
  }> {
    if (!mongoose.Types.ObjectId.isValid(holdingId)) {
      throw new ValidationError('Invalid holding ID.');
    }

    const { holdings } = await this.getPortfolioAndHoldings(userId, Currency.INR, true);
    const holding = holdings.find((h) => h.id === holdingId);
    if (!holding) throw new NotFoundError(ResponseMessages.HOLDING_NOT_FOUND);

    const [txDocs, valDocs] = await Promise.all([
      InvestmentTransaction.find({ holdingId, userId })
        .populate('accountId', 'name')
        .sort({ transactionDate: -1, createdAt: -1 })
        .lean(),
      InvestmentValuation.find({ holdingId, userId })
        .sort({ valuationDate: -1, createdAt: -1 })
        .lean(),
    ]);

    // Compute XIRR from completed cash flows + current valuation
    const xirrFlows: Array<{ date: Date; amount: number }> = [];
    for (const t of txDocs) {
      if (t.status !== InvestmentTransactionStatus.COMPLETED) continue;
      const net = Number(t.netAmount.toString());
      if (
        t.transactionType === InvestmentTransactionType.BUY ||
        t.transactionType === InvestmentTransactionType.CONTRIBUTION
      ) {
        xirrFlows.push({ date: t.transactionDate, amount: -net });
      } else if (
        t.transactionType === InvestmentTransactionType.SELL ||
        t.transactionType === InvestmentTransactionType.WITHDRAWAL ||
        t.transactionType === InvestmentTransactionType.DIVIDEND ||
        t.transactionType === InvestmentTransactionType.INTEREST
      ) {
        xirrFlows.push({ date: t.transactionDate, amount: net });
      }
    }
    const curValNum = Number(holding.currentValue);
    if (curValNum > 0) {
      xirrFlows.push({ date: new Date(), amount: curValNum });
    }
    holding.xirrPercentage = InvestmentCalculator.calculateXIRR(xirrFlows);

    return {
      holding,
      transactions: txDocs.map((t) => {
        const acc = t.accountId as unknown as {
          _id?: mongoose.Types.ObjectId;
          name?: string;
        } | null;
        return {
          id: t._id.toString(),
          holdingId: t.holdingId.toString(),
          holdingName: holding.investmentName,
          accountId: acc?._id ? acc._id.toString() : null,
          accountName: acc?.name,
          transactionType: t.transactionType,
          transactionDate: t.transactionDate.toISOString(),
          quantity: t.quantity.toString(),
          unitPrice: t.unitPrice.toString(),
          grossAmount: t.grossAmount.toString(),
          fees: t.fees.toString(),
          taxes: t.taxes.toString(),
          netAmount: t.netAmount.toString(),
          realizedGainLoss: t.realizedGainLoss.toString(),
          splitRatio: t.splitRatio ? t.splitRatio.toString() : null,
          currency: t.currency,
          linkedLedgerTransactionId: t.linkedLedgerTransactionId
            ? t.linkedLedgerTransactionId.toString()
            : null,
          status: t.status,
          notes: t.notes,
          createdAt: t.createdAt.toISOString(),
        };
      }),
      valuations: valDocs.map((v) => ({
        id: v._id.toString(),
        holdingId: v.holdingId.toString(),
        valuationDate: v.valuationDate.toISOString(),
        quantity: v.quantity.toString(),
        unitPrice: v.unitPrice.toString(),
        marketValue: v.marketValue.toString(),
        costBasis: v.costBasis.toString(),
        unrealizedGainLoss: v.unrealizedGainLoss.toString(),
        currency: v.currency,
        valuationSource: v.valuationSource,
        isManual: v.isManual,
        notes: v.notes,
      })),
    };
  }
}
