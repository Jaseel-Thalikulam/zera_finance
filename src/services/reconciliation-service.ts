/**
 * WealthOS - Statement Reconciliation Service
 * Verifies statement mathematical consistency, running balances, opening/closing balances,
 * calculates discrepancies against calculated ledger balance, and ensures no silent overwrites.
 */

import Decimal from 'decimal.js';
import { AccountType, TransactionType } from '@/types/enums';
import { NormalizedImportRow } from './statement-parser';

export interface StatementReconciliationReport {
  statementOpeningBalance?: string;
  statementClosingBalance?: string;
  totalDebitAmount: string;
  totalCreditAmount: string;
  netStatementChange: string;
  currentLedgerBalance: string;
  projectedLedgerBalance: string;
  expectedClosingBalance?: string;
  discrepancyAmount?: string;
  hasDiscrepancy: boolean;
  runningBalanceContinuityBroken: boolean;
  discrepantRowNumbers: number[];
  reconciliationNotes: string[];
}

export class ReconciliationService {
  /**
   * Performs financial statement reconciliation against ledger records and statement running balances.
   */
  public static reconcileStatement(params: {
    accountType: AccountType;
    currentLedgerBalance: string;
    rows: NormalizedImportRow[];
    userSpecifiedOpeningBalance?: string;
    userSpecifiedClosingBalance?: string;
  }): StatementReconciliationReport {
    const {
      accountType,
      currentLedgerBalance,
      rows,
      userSpecifiedOpeningBalance,
      userSpecifiedClosingBalance,
    } = params;

    let totalDebit = new Decimal(0);
    let totalCredit = new Decimal(0);
    const validRowsWithBalance: Array<{
      rowNumber: number;
      amount: Decimal;
      isDebit: boolean;
      runningBalance: Decimal;
    }> = [];

    const notes: string[] = [];

    for (const r of rows) {
      if (!r.isValid) continue;

      const amt = new Decimal(r.amount);
      const isDebit = r.type === TransactionType.EXPENSE;

      if (isDebit) {
        totalDebit = totalDebit.plus(amt);
      } else {
        totalCredit = totalCredit.plus(amt);
      }

      if (r.runningBalance) {
        try {
          const bal = new Decimal(r.runningBalance);
          validRowsWithBalance.push({
            rowNumber: r.rowNumber,
            amount: amt,
            isDebit,
            runningBalance: bal,
          });
        } catch {
          // Ignore invalid balance formats
        }
      }
    }

    // 1. Calculate Net Statement Change
    // Deposit accounts: Inflows (Credit) - Outflows (Debit)
    // Credit card accounts: Charges (Debit) - Payments (Credit)
    const netStatementChange =
      accountType === AccountType.CREDIT_CARD
        ? totalDebit.minus(totalCredit)
        : totalCredit.minus(totalDebit);

    // 2. Determine Statement Opening & Closing Balance
    let detectedOpening: Decimal | null = null;
    let detectedClosing: Decimal | null = null;

    if (userSpecifiedOpeningBalance) {
      try {
        detectedOpening = new Decimal(userSpecifiedOpeningBalance);
      } catch {
        // Ignore
      }
    }

    if (userSpecifiedClosingBalance) {
      try {
        detectedClosing = new Decimal(userSpecifiedClosingBalance);
      } catch {
        // Ignore
      }
    }

    // Infer from running balance column if not explicitly supplied
    if (validRowsWithBalance.length > 0) {
      const lastRow = validRowsWithBalance[validRowsWithBalance.length - 1];
      if (!detectedClosing) {
        detectedClosing = lastRow.runningBalance;
      }

      if (!detectedOpening) {
        const firstRow = validRowsWithBalance[0];
        if (accountType === AccountType.CREDIT_CARD) {
          detectedOpening = firstRow.isDebit
            ? firstRow.runningBalance.minus(firstRow.amount)
            : firstRow.runningBalance.plus(firstRow.amount);
        } else {
          detectedOpening = firstRow.isDebit
            ? firstRow.runningBalance.plus(firstRow.amount)
            : firstRow.runningBalance.minus(firstRow.amount);
        }
      }
    }

    // 3. Verify Running Balance Continuity
    let runningBalanceContinuityBroken = false;
    const discrepantRowNumbers: number[] = [];

    if (validRowsWithBalance.length >= 2) {
      for (let i = 0; i < validRowsWithBalance.length - 1; i++) {
        const curr = validRowsWithBalance[i];
        const next = validRowsWithBalance[i + 1];

        let expectedNextBal: Decimal;
        if (accountType === AccountType.CREDIT_CARD) {
          expectedNextBal = next.isDebit
            ? curr.runningBalance.plus(next.amount)
            : curr.runningBalance.minus(next.amount);
        } else {
          expectedNextBal = next.isDebit
            ? curr.runningBalance.minus(next.amount)
            : curr.runningBalance.plus(next.amount);
        }

        const diff = expectedNextBal.minus(next.runningBalance).abs();
        if (diff.greaterThan(0.01)) {
          runningBalanceContinuityBroken = true;
          discrepantRowNumbers.push(next.rowNumber);
        }
      }
    }

    if (runningBalanceContinuityBroken) {
      notes.push(
        `Statement running balance continuity gap detected at row(s): ${discrepantRowNumbers.join(', ')}. Some intermediate transactions may be missing or reversed in the bank statement.`
      );
    }

    // 4. Projected Ledger Balance
    const currentLedger = new Decimal(currentLedgerBalance || '0.00');
    const projectedLedger = currentLedger.plus(netStatementChange);

    // 5. Compare Expected Statement Closing vs Projected Ledger
    let hasDiscrepancy = false;
    let discrepancyAmount: Decimal | null = null;

    if (detectedClosing) {
      const expectedFromStatement = detectedOpening
        ? detectedOpening.plus(netStatementChange)
        : detectedClosing;

      // Check if statement internal math is consistent
      if (detectedOpening) {
        const internalStatementDiff = expectedFromStatement.minus(detectedClosing).abs();
        if (internalStatementDiff.greaterThan(0.01)) {
          notes.push(
            `Statement internal discrepancy: Opening (₹${detectedOpening.toFixed(2)}) + Net Change (₹${netStatementChange.toFixed(2)}) does not equal Closing (₹${detectedClosing.toFixed(2)}). Difference: ₹${internalStatementDiff.toFixed(2)}.`
          );
        }
      }

      // Check discrepancy between statement closing and projected ledger balance
      const ledgerDiff = detectedClosing.minus(projectedLedger);
      if (ledgerDiff.abs().greaterThan(0.01)) {
        hasDiscrepancy = true;
        discrepancyAmount = ledgerDiff;
        notes.push(
          `Reconciliation discrepancy: Statement closing balance (₹${detectedClosing.toFixed(2)}) differs from projected ledger balance (₹${projectedLedger.toFixed(2)}) by ₹${ledgerDiff.abs().toFixed(2)}.`
        );
      } else {
        notes.push('Projected ledger balance matches statement closing balance perfectly.');
      }
    } else {
      notes.push('No statement closing balance column found. Reconciliation performed on ledger transactions only.');
    }

    return {
      statementOpeningBalance: detectedOpening?.toFixed(2),
      statementClosingBalance: detectedClosing?.toFixed(2),
      totalDebitAmount: totalDebit.toFixed(2),
      totalCreditAmount: totalCredit.toFixed(2),
      netStatementChange: netStatementChange.toFixed(2),
      currentLedgerBalance: currentLedger.toFixed(2),
      projectedLedgerBalance: projectedLedger.toFixed(2),
      expectedClosingBalance: detectedClosing?.toFixed(2),
      discrepancyAmount: discrepancyAmount ? discrepancyAmount.toFixed(2) : '0.00',
      hasDiscrepancy,
      runningBalanceContinuityBroken,
      discrepantRowNumbers,
      reconciliationNotes: notes,
    };
  }
}
