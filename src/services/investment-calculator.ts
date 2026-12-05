/**
 * WealthOS - Investment Cost Basis, Fixed Income Accrual & XIRR Calculator
 * Deterministic financial arithmetic using Decimal.js (precision 28, ROUND_HALF_UP).
 */

import Decimal from 'decimal.js';
import {
  CompoundingFrequency,
  CostBasisMethod,
  InvestmentTransactionType,
} from '@/types/enums';

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export interface CostBasisEvent {
  transactionType: InvestmentTransactionType;
  transactionDate: Date;
  quantity: Decimal;
  unitPrice: Decimal;
  grossAmount: Decimal;
  fees: Decimal;
  taxes: Decimal;
  splitRatio?: Decimal | null;
}

export interface ComputedHoldingLedgerState {
  quantity: Decimal;
  totalCostBasis: Decimal;
  averageCost: Decimal;
  realizedGainLoss: Decimal;
  totalDividendAndInterest: Decimal;
  perTransactionRealizedGains: Decimal[];
}

interface FifoLot {
  qty: Decimal;
  unitCost: Decimal;
}

export class InvestmentCalculator {
  /**
   * Replays an ordered list of active investment transactions under WEIGHTED_AVERAGE or FIFO
   * and produces exact remaining quantity, cost basis, average cost, and per-event realized gain/loss.
   */
  public static replayHoldingTransactions(
    method: CostBasisMethod,
    events: CostBasisEvent[]
  ): ComputedHoldingLedgerState {
    let quantity = new Decimal(0);
    let totalCostBasis = new Decimal(0);
    let realizedGainLoss = new Decimal(0);
    let totalDividendAndInterest = new Decimal(0);
    const lots: FifoLot[] = [];
    const perTransactionRealizedGains: Decimal[] = [];

    for (const ev of events) {
      let txRealized = new Decimal(0);

      switch (ev.transactionType) {
        case InvestmentTransactionType.BUY:
        case InvestmentTransactionType.CONTRIBUTION:
        case InvestmentTransactionType.TRANSFER_IN: {
          const baseGross = ev.grossAmount.greaterThan(0)
            ? ev.grossAmount
            : ev.quantity.times(ev.unitPrice);
          const totalAcquisitionCost = baseGross.plus(ev.fees).plus(ev.taxes);
          const effectiveQty = ev.quantity.greaterThan(0)
            ? ev.quantity
            : ev.unitPrice.greaterThan(0)
              ? baseGross.dividedBy(ev.unitPrice)
              : new Decimal(1);

          quantity = quantity.plus(effectiveQty);
          totalCostBasis = totalCostBasis.plus(totalAcquisitionCost);

          if (method === CostBasisMethod.FIFO) {
            lots.push({
              qty: effectiveQty,
              unitCost: effectiveQty.greaterThan(0)
                ? totalAcquisitionCost.dividedBy(effectiveQty)
                : new Decimal(0),
            });
          }
          break;
        }

        case InvestmentTransactionType.SELL:
        case InvestmentTransactionType.WITHDRAWAL:
        case InvestmentTransactionType.TRANSFER_OUT: {
          const sellQty = ev.quantity;
          if (sellQty.greaterThan(quantity)) {
            throw new Error(
              `Insufficient holding units: attempted to sell ${sellQty.toString()}, available ${quantity.toString()}`
            );
          }

          const baseProceeds = ev.grossAmount.greaterThan(0)
            ? ev.grossAmount
            : sellQty.times(ev.unitPrice);
          const netProceeds = baseProceeds.minus(ev.fees).minus(ev.taxes);

          let costOfSold = new Decimal(0);

          if (method === CostBasisMethod.FIFO) {
            let remainingToSell = sellQty;
            while (remainingToSell.greaterThan(0) && lots.length > 0) {
              const head = lots[0];
              const take = Decimal.min(remainingToSell, head.qty);
              costOfSold = costOfSold.plus(take.times(head.unitCost));
              head.qty = head.qty.minus(take);
              remainingToSell = remainingToSell.minus(take);
              if (head.qty.lte(0)) {
                lots.shift();
              }
            }
          } else {
            const avg = quantity.greaterThan(0)
              ? totalCostBasis.dividedBy(quantity)
              : new Decimal(0);
            costOfSold = sellQty.times(avg);
          }

          costOfSold = Decimal.min(totalCostBasis, costOfSold).toDecimalPlaces(
            2,
            Decimal.ROUND_HALF_UP
          );

          quantity = quantity.minus(sellQty);
          totalCostBasis = quantity.isZero()
            ? new Decimal(0)
            : Decimal.max(0, totalCostBasis.minus(costOfSold));

          if (ev.transactionType !== InvestmentTransactionType.TRANSFER_OUT) {
            txRealized = netProceeds.minus(costOfSold).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
            realizedGainLoss = realizedGainLoss.plus(txRealized);
          }
          break;
        }

        case InvestmentTransactionType.BONUS: {
          // Bonus shares/units add quantity at 0 cost, reducing average cost
          quantity = quantity.plus(ev.quantity);
          if (method === CostBasisMethod.FIFO) {
            lots.push({ qty: ev.quantity, unitCost: new Decimal(0) });
          }
          break;
        }

        case InvestmentTransactionType.SPLIT: {
          const ratio = ev.splitRatio && ev.splitRatio.greaterThan(0) ? ev.splitRatio : new Decimal(1);
          quantity = quantity.times(ratio);
          if (method === CostBasisMethod.FIFO) {
            for (const lot of lots) {
              lot.qty = lot.qty.times(ratio);
              lot.unitCost = lot.unitCost.dividedBy(ratio);
            }
          }
          break;
        }

        case InvestmentTransactionType.DIVIDEND:
        case InvestmentTransactionType.INTEREST: {
          const netInc = ev.grossAmount.minus(ev.fees).minus(ev.taxes);
          totalDividendAndInterest = totalDividendAndInterest.plus(Decimal.max(0, netInc));
          break;
        }

        case InvestmentTransactionType.ADJUSTMENT: {
          quantity = quantity.plus(ev.quantity);
          totalCostBasis = Decimal.max(0, totalCostBasis.plus(ev.grossAmount));
          if (method === CostBasisMethod.FIFO && ev.quantity.greaterThan(0)) {
            lots.push({
              qty: ev.quantity,
              unitCost: ev.grossAmount.dividedBy(ev.quantity),
            });
          }
          break;
        }
      }

      perTransactionRealizedGains.push(txRealized);
    }

    const averageCost = quantity.greaterThan(0)
      ? totalCostBasis.dividedBy(quantity).toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
      : new Decimal(0);

    return {
      quantity,
      totalCostBasis: totalCostBasis.toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
      averageCost,
      realizedGainLoss: realizedGainLoss.toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
      totalDividendAndInterest: totalDividendAndInterest.toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
      perTransactionRealizedGains,
    };
  }

  /**
   * Estimates accrued interest on a Fixed Deposit up to `asOfDate`.
   * Explicitly an estimate separate from actual credited interest transactions.
   */
  public static estimateFixedDepositAccruedInterest(params: {
    principal: Decimal | string;
    annualRatePercent: Decimal | string;
    compoundingFrequency: CompoundingFrequency;
    startDate: Date;
    asOfDate: Date;
  }): { accruedInterest: Decimal; estimatedValue: Decimal } {
    const p = params.principal instanceof Decimal ? params.principal : new Decimal(params.principal);
    const r =
      (params.annualRatePercent instanceof Decimal
        ? params.annualRatePercent
        : new Decimal(params.annualRatePercent)
      ).dividedBy(100);

    if (p.lte(0) || r.lte(0) || params.asOfDate.getTime() <= params.startDate.getTime()) {
      return { accruedInterest: new Decimal(0), estimatedValue: p };
    }

    const elapsedYears = new Decimal(
      params.asOfDate.getTime() - params.startDate.getTime()
    ).dividedBy(365 * 24 * 60 * 60 * 1000);

    let totalValue: Decimal;

    if (params.compoundingFrequency === CompoundingFrequency.SIMPLE) {
      totalValue = p.times(new Decimal(1).plus(r.times(elapsedYears)));
    } else {
      const n =
        params.compoundingFrequency === CompoundingFrequency.MONTHLY
          ? 12
          : params.compoundingFrequency === CompoundingFrequency.QUARTERLY
            ? 4
            : params.compoundingFrequency === CompoundingFrequency.SEMI_ANNUAL
              ? 2
              : 1;
      const base = new Decimal(1).plus(r.dividedBy(n));
      const exponent = elapsedYears.times(n).toNumber();
      totalValue = p.times(new Decimal(Math.pow(base.toNumber(), exponent)));
    }

    const roundedVal = totalValue.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    return {
      accruedInterest: Decimal.max(0, roundedVal.minus(p)),
      estimatedValue: roundedVal,
    };
  }

  /**
   * Computes annualized XIRR (%) using Newton-Raphson on dated cash flows.
   * Returns null when cash flows are insufficient (fewer than 2 flows, same sign, or < 1 day span).
   */
  public static calculateXIRR(
    cashFlows: Array<{ date: Date; amount: number }>
  ): number | null {
    if (cashFlows.length < 2) return null;

    const hasNegative = cashFlows.some((c) => c.amount < 0);
    const hasPositive = cashFlows.some((c) => c.amount > 0);
    if (!hasNegative || !hasPositive) return null;

    const sorted = [...cashFlows].sort((a, b) => a.date.getTime() - b.date.getTime());
    const t0 = sorted[0].date.getTime();
    const totalDays = (sorted[sorted.length - 1].date.getTime() - t0) / (24 * 60 * 60 * 1000);
    if (totalDays < 1) return null;

    const flows = sorted.map((cf) => ({
      amount: cf.amount,
      years: (cf.date.getTime() - t0) / (365 * 24 * 60 * 60 * 1000),
    }));

    let rate = 0.1; // 10% initial guess
    for (let iter = 0; iter < 50; iter++) {
      let npv = 0;
      let dNpv = 0;

      for (const f of flows) {
        const base = 1 + rate;
        if (base <= 0) return null;
        const factor = Math.pow(base, -f.years);
        npv += f.amount * factor;
        dNpv -= f.years * f.amount * factor / base;
      }

      if (Math.abs(npv) < 1e-6) {
        return Number((rate * 100).toFixed(2));
      }
      if (Math.abs(dNpv) < 1e-10) break;

      const nextRate = rate - npv / dNpv;
      if (nextRate <= -0.9999 || !Number.isFinite(nextRate)) break;
      rate = nextRate;
    }

    return null;
  }
}
