/**
 * WealthOS - Duplicate Detection Service
 * Heuristic and deterministic engine to identify exact and possible transaction duplicates.
 * Distinguishes bank reference matches, exact ledger collisions, internal transfers, and near-date candidates.
 * Preserves legitimate repeated purchases and flags internal transfer signals between user accounts.
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import { DuplicateStatus, StatementClassification, TransactionType } from '@/types/enums';
import { Account, Transaction } from '@/models';
import { NormalizedImportRow } from './statement-parser';

export interface DuplicateMatchInfo {
  status: DuplicateStatus;
  reason?: string;
  matchedTransactionId?: string;
  matchedDate?: string;
  matchedDescription?: string;
  matchedAmount?: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';
  defaultAction: 'SKIP' | 'IMPORT';
}

export interface EvaluatedImportRow extends NormalizedImportRow {
  duplicateInfo: DuplicateMatchInfo;
  selectedAction: 'IMPORT' | 'SKIP';
  suggestedCategoryId?: string;
  resolvedPayee?: string;
}

export interface DuplicateDetectionSummary {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  exactDuplicates: number;
  possibleDuplicates: number;
  uniqueRows: number;
  potentialTransfersCount: number;
  reviewRequiredCount: number;
  totalDebitAmount: string;
  totalCreditAmount: string;
}

export class DuplicateDetector {
  /**
   * Evaluates normalized statement rows against existing ledger records in MongoDB,
   * detects potential internal transfers across user accounts, and safely handles repeated purchases.
   */
  public static async evaluateDuplicates(
    userId: string | mongoose.Types.ObjectId,
    accountId: string | mongoose.Types.ObjectId,
    rows: NormalizedImportRow[]
  ): Promise<{ evaluatedRows: EvaluatedImportRow[]; summary: DuplicateDetectionSummary }> {
    // 1. Gather date range from valid rows to bound database search
    const validRows = rows.filter((r) => r.isValid && r.date !== null);

    let minDate: Date | null = null;
    let maxDate: Date | null = null;

    for (const row of validRows) {
      if (!row.date) continue;
      if (!minDate || row.date < minDate) minDate = row.date;
      if (!maxDate || row.date > maxDate) maxDate = row.date;
    }

    // Expand search window by ±3 days to catch possible duplicates and transfers across posting delays
    const windowStart = minDate ? new Date(minDate.getTime() - 3 * 86400000) : new Date(0);
    const windowEnd = maxDate ? new Date(maxDate.getTime() + 3 * 86400000) : new Date();

    // 2. Fetch existing transactions in this account and other accounts of this user
    const [existingCurrentAccountTxs, userOtherAccounts] = await Promise.all([
      Transaction.find({
        userId,
        accountId,
        transactionDate: { $gte: windowStart, $lte: windowEnd },
      })
        .select('_id transactionDate description amount type metadata payee categoryId')
        .lean(),
      Account.find({
        userId,
        _id: { $ne: accountId },
        isArchived: false,
      })
        .select('_id name accountType institutionName accountNumberLast4 currency')
        .lean(),
    ]);

      // Fetch transactions in other user accounts for transfer matching
      const otherAccountIds = userOtherAccounts.map((a) => a._id);
      const existingOtherAccountsTxs =
        otherAccountIds.length > 0
          ? await Transaction.find({
            userId,
            accountId: { $in: otherAccountIds },
            transactionDate: { $gte: windowStart, $lte: windowEnd },
          })
            .select('_id accountId transactionDate description amount type metadata')
            .lean()
          : [];

      // Index current account transactions
      // a. By Bank Reference
      const refMap = new Map<string, (typeof existingCurrentAccountTxs)[0]>();
      for (const tx of existingCurrentAccountTxs) {
        const ref = (tx.metadata as Record<string, unknown> | undefined)?.bankReference as string | undefined;
        if (ref && String(ref).trim()) {
          refMap.set(String(ref).trim().toLowerCase(), tx);
        }
      }

        // b. By exact composite key: Date + Amount + Type + Normalized Description
        const exactContentMap = new Map<string, (typeof existingCurrentAccountTxs)[0]>();
        for (const tx of existingCurrentAccountTxs) {
          const dateStr = new Date(tx.transactionDate).toISOString().split('T')[0];
          const amtStr = new Decimal(tx.amount.toString()).toFixed(2);
          const descNorm = this.normalizeDescription(tx.description);
          const key = `${dateStr}_${amtStr}_${tx.type}_${descNorm}`;
          exactContentMap.set(key, tx);
        }

        // Track intra-batch occurrences
        // Map from key to array of { rowNumber, bankReference }
        const intraBatchTracker = new Map<
          string,
          Array<{ rowNumber: number; bankReference?: string }>
        >();

        const evaluatedRows: EvaluatedImportRow[] = [];
        let exactCount = 0;
        let possibleCount = 0;
        let uniqueCount = 0;
        let validCount = 0;
        let invalidCount = 0;
        let potentialTransfersCount = 0;
        let reviewRequiredCount = 0;
        let totalDebit = new Decimal(0);
        let totalCredit = new Decimal(0);

        for (const row of rows) {
          if (!row.isValid || !row.date) {
            invalidCount++;
            evaluatedRows.push({
              ...row,
              duplicateInfo: {
                status: DuplicateStatus.INVALID,
                reason: row.validationError || 'Invalid row data',
                confidence: 'NONE',
                defaultAction: 'SKIP',
              },
              selectedAction: 'SKIP',
            });
            continue;
          }

          validCount++;
          const amtDecimal = new Decimal(row.amount);
          if (row.type === TransactionType.EXPENSE) {
            totalDebit = totalDebit.plus(amtDecimal);
          } else {
            totalCredit = totalCredit.plus(amtDecimal);
          }

          const dateStr = row.date.toISOString().split('T')[0];
          const amtStr = amtDecimal.toFixed(2);
          const descNorm = this.normalizeDescription(row.description);
          const compositeKey = `${dateStr}_${amtStr}_${row.type}_${descNorm}`;

          // Check for internal transfer indicators with other user accounts
          const transferSignal = this.detectInternalTransferSignal(
            row,
            userOtherAccounts,
            existingOtherAccountsTxs
          );
          if (transferSignal) {
            row.potentialTransfer = transferSignal;
            row.classification = StatementClassification.INTERNAL_TRANSFER;
            potentialTransfersCount++;
          }

          if (row.requiresReview) {
            reviewRequiredCount++;
          }

          // Check 1: Bank Reference match in ledger (Strongest deterministic matching signal)
          if (row.bankReference && row.bankReference.trim()) {
            const refMatch = refMap.get(row.bankReference.trim().toLowerCase());
            if (refMatch) {
              exactCount++;
              evaluatedRows.push({
                ...row,
                duplicateInfo: {
                  status: DuplicateStatus.EXACT_DUPLICATE,
                  reason: `Matched bank reference '${row.bankReference}' in existing ledger transaction`,
                  matchedTransactionId: refMatch._id.toString(),
                  matchedDate: new Date(refMatch.transactionDate).toISOString().split('T')[0],
                  matchedDescription: refMatch.description,
                  matchedAmount: new Decimal(refMatch.amount.toString()).toFixed(2),
                  confidence: 'HIGH',
                  defaultAction: 'SKIP',
                },
                selectedAction: 'SKIP',
              });
              continue;
            }
          }

            // Check 2: Intra-batch Duplicate Handling (preserving legitimate repeated purchases)
            const existingIntraRows = intraBatchTracker.get(compositeKey);
            if (existingIntraRows && existingIntraRows.length > 0) {
              // If both rows share the same non-empty bank reference -> Exact duplicate within batch
              const matchingRefRow = existingIntraRows.find(
                (r) =>
                  row.bankReference &&
                  r.bankReference &&
                  row.bankReference.trim().toLowerCase() === r.bankReference.trim().toLowerCase()
              );

              if (matchingRefRow) {
                exactCount++;
                evaluatedRows.push({
                  ...row,
                  duplicateInfo: {
                    status: DuplicateStatus.EXACT_DUPLICATE,
                    reason: `Exact duplicate in this statement: identical reference '${row.bankReference}' matches row #${matchingRefRow.rowNumber}`,
                    confidence: 'HIGH',
                    defaultAction: 'SKIP',
                  },
                  selectedAction: 'SKIP',
                });
                continue;
              }

              // If reference is absent or different, this could be a legitimate repeated purchase
              // (e.g. two metro rides or coffees on the same day). Keep visible for review, default to IMPORT.
              possibleCount++;
              evaluatedRows.push({
                ...row,
                duplicateInfo: {
                  status: DuplicateStatus.POSSIBLE_DUPLICATE,
                  reason: `Repeated entry matching row #${existingIntraRows[0].rowNumber} on same date. Kept for manual review to preserve legitimate repeated purchases.`,
                  confidence: 'MEDIUM',
                  defaultAction: 'IMPORT',
                },
                selectedAction: 'IMPORT',
              });
              existingIntraRows.push({ rowNumber: row.rowNumber, bankReference: row.bankReference });
              continue;
            }

              // Record first occurrence in intra-batch tracker
              intraBatchTracker.set(compositeKey, [
                { rowNumber: row.rowNumber, bankReference: row.bankReference },
              ]);

              // Check 3: Ledger match with identical Date, Amount, Type, and Description (without unique ref)
              const exactContentMatch = exactContentMap.get(compositeKey);
              if (exactContentMatch) {
                // If neither had a unique reference number, do NOT automatically discard.
                // Keep visible for manual review as POSSIBLE_DUPLICATE to preserve legitimate repeated transactions.
                possibleCount++;
                evaluatedRows.push({
                  ...row,
                  duplicateInfo: {
                    status: DuplicateStatus.POSSIBLE_DUPLICATE,
                    reason: `Identical date, amount, and description found in ledger ('${exactContentMatch.description}'). Review to confirm if repeated purchase or duplicate.`,
                    matchedTransactionId: exactContentMatch._id.toString(),
                    matchedDate: new Date(exactContentMatch.transactionDate).toISOString().split('T')[0],
                    matchedDescription: exactContentMatch.description,
                    matchedAmount: new Decimal(exactContentMatch.amount.toString()).toFixed(2),
                    confidence: 'MEDIUM',
                    defaultAction: 'IMPORT',
                  },
                  selectedAction: 'IMPORT',
                });
                continue;
              }

                // Check 4: Nearby Date (±2 days) with identical amount (POSSIBLE_DUPLICATE)
                // Do not automatically match unrelated transactions solely because their amounts are identical.
                // Require some textual similarity or transfer signal.
                const nearbyMatch = existingCurrentAccountTxs.find((tx) => {
                  if (tx.type !== row.type) return false;
                  const txAmt = new Decimal(tx.amount.toString()).toFixed(2);
                  if (txAmt !== amtStr) return false;

                  const txTime = new Date(tx.transactionDate).getTime();
                  const rowTime = row.date!.getTime();
                  const dayDiff = Math.abs(txTime - rowTime) / 86400000;
                  if (dayDiff > 2.5) return false;

                  // Check if there is some textual similarity or matching reference
                  const txDesc = tx.description.toLowerCase();
                  const rowDesc = row.description.toLowerCase();
                  const txTokens = txDesc.split(/[^a-z0-9]+/).filter((t) => t.length >= 4);
                  const rowTokens = rowDesc.split(/[^a-z0-9]+/).filter((t) => t.length >= 4);
                  const hasSharedToken = txTokens.some((t) => rowTokens.includes(t));
                  const hasTextMatch =
                    hasSharedToken ||
                    txDesc.includes(rowDesc.substring(0, 8)) ||
                    rowDesc.includes(txDesc.substring(0, 8)) ||
                    descNorm === this.normalizeDescription(tx.description);

                  return hasTextMatch;
                });

                  if (nearbyMatch) {
                    possibleCount++;
                    evaluatedRows.push({
                      ...row,
                      duplicateInfo: {
                        status: DuplicateStatus.POSSIBLE_DUPLICATE,
                        reason: `Similar transaction of ₹${amtStr} found on ${new Date(nearbyMatch.transactionDate).toISOString().split('T')[0]} ('${nearbyMatch.description.substring(0, 30)}')`,
                        matchedTransactionId: nearbyMatch._id.toString(),
                        matchedDate: new Date(nearbyMatch.transactionDate).toISOString().split('T')[0],
                        matchedDescription: nearbyMatch.description,
                        matchedAmount: new Decimal(nearbyMatch.amount.toString()).toFixed(2),
                        confidence: 'MEDIUM',
                        defaultAction: 'IMPORT',
                      },
                      selectedAction: 'IMPORT',
                    });
                    continue;
                  }

                  // Unique Row
                  uniqueCount++;
                  evaluatedRows.push({
                    ...row,
                    duplicateInfo: {
                      status: DuplicateStatus.UNIQUE,
                      confidence: 'NONE',
                      defaultAction: 'IMPORT',
                    },
                    selectedAction: 'IMPORT',
                  });
                }

                return {
                  evaluatedRows,
                  summary: {
                    totalRows: rows.length,
                    validRows: validCount,
                    invalidRows: invalidCount,
                    exactDuplicates: exactCount,
                    possibleDuplicates: possibleCount,
                    uniqueRows: uniqueCount,
                    potentialTransfersCount,
                    reviewRequiredCount,
                    totalDebitAmount: totalDebit.toFixed(2),
                    totalCreditAmount: totalCredit.toFixed(2),
                  },
                };
              }

  /**
   * Detects potential internal transfers between user's accounts.
   * Matches account names, institutions, last 4 digits, transfer keywords,
   * or opposing transactions in the user's other accounts.
   */
  private static detectInternalTransferSignal(
                row: NormalizedImportRow,
                userOtherAccounts: Array<{
                  _id: mongoose.Types.ObjectId;
                  name: string;
                  accountType: string;
                  institutionName?: string;
                  accountNumberLast4?: string;
                }>,
                existingOtherAccountsTxs: Array<{
                  _id: mongoose.Types.ObjectId;
                  accountId: mongoose.Types.ObjectId;
                  transactionDate: Date;
                  description: string;
                  amount: mongoose.Types.Decimal128;
                  type: TransactionType;
                  metadata?: Record<string, unknown>;
                }>
              ) {
                if(!row.description || userOtherAccounts.length === 0) return undefined;
              const descLower = row.description.toLowerCase();

              // 1. Check description against other user accounts (name, institution, last 4 digits)
              for (const acc of userOtherAccounts) {
                const nameMatch = acc.name && acc.name.length > 3 && descLower.includes(acc.name.toLowerCase());
                const instMatch =
                  acc.institutionName &&
                  acc.institutionName.length > 3 &&
                  descLower.includes(acc.institutionName.toLowerCase());
                const last4Match =
                  acc.accountNumberLast4 &&
                  acc.accountNumberLast4.length === 4 &&
                  descLower.includes(acc.accountNumberLast4);

                if (last4Match || (nameMatch && instMatch)) {
                  return {
                    isPotentialTransfer: true,
                    matchedAccountId: acc._id.toString(),
                    matchedAccountName: acc.name,
                    confidence: 'HIGH' as const,
                    reason: `Narration references your account '${acc.name}'${acc.accountNumberLast4 ? ` (ending in ${acc.accountNumberLast4})` : ''
                      }`,
                  };
                }

                if (nameMatch || instMatch) {
                  // Also check if transfer terms appear
                  const hasTransferKeyword = /(?:transfer|self|own\s*a\/?c|neft|rtgs|imps|autopay|cc\s*pay|card\s*payment)/i.test(
                    descLower
                  );
                  if (hasTransferKeyword) {
                    return {
                      isPotentialTransfer: true,
                      matchedAccountId: acc._id.toString(),
                      matchedAccountName: acc.name,
                      confidence: 'HIGH' as const,
                      reason: `Transfer narration matches your account '${acc.name}'`,
                    };
                  }
                }
              }

              // 2. Check opposing transaction in another account (opposing sign, same amount, within ±2 days)
              if (row.date && existingOtherAccountsTxs.length > 0) {
                const amtStr = new Decimal(row.amount).toFixed(2);
                const rowTime = row.date.getTime();

                const opposingTx = existingOtherAccountsTxs.find((tx) => {
                  const txAmtStr = new Decimal(tx.amount.toString()).toFixed(2);
                  if (txAmtStr !== amtStr) return false;

                  // Opposing type: Outflow matches Inflow or CC Payment
                  const isCurrentDebit = row.type === TransactionType.EXPENSE;
                  const isOtherCredit =
                    tx.type === TransactionType.INCOME || tx.type === TransactionType.REFUND;
                  const isOpposing = isCurrentDebit ? isOtherCredit : tx.type === TransactionType.EXPENSE;
                  if (!isOpposing) return false;

                  // Date proximity
                  const txTime = new Date(tx.transactionDate).getTime();
                  const diffDays = Math.abs(txTime - rowTime) / 86400000;
                  if (diffDays > 2.5) return false;

                  // Reference number match (HIGH signal)
                  const otherRef = (tx.metadata as Record<string, unknown> | undefined)?.bankReference as
                    | string
                    | undefined;
                  if (
                    row.bankReference &&
                    otherRef &&
                    row.bankReference.trim().toLowerCase() === otherRef.trim().toLowerCase()
                  ) {
                    return true;
                  }

                  // Transfer keyword match (DO NOT match solely based on amount alone)
                  const txDesc = tx.description.toLowerCase();
                  const hasTransferTerms =
                    /(?:transfer|self|neft|rtgs|imps|billdesk|cred|cc\s*payment)/i.test(descLower) ||
                    /(?:transfer|self|neft|rtgs|imps|billdesk|cred|cc\s*payment)/i.test(txDesc);

                  return hasTransferTerms;
                });

                if (opposingTx) {
                  const targetAcc = userOtherAccounts.find(
                    (a) => a._id.toString() === opposingTx.accountId.toString()
                  );
                  return {
                    isPotentialTransfer: true,
                    matchedAccountId: opposingTx.accountId.toString(),
                    matchedAccountName: targetAcc?.name || 'Your other account',
                    matchedTransactionId: opposingTx._id.toString(),
                    confidence: 'HIGH' as const,
                    reason: `Found matching opposing transaction of ₹${amtStr} on ${new Date(
                      opposingTx.transactionDate
                    ).toISOString().split('T')[0]} in '${targetAcc?.name || 'other account'}'`,
                  };
                }
              }

              return undefined;
            }

  /**
   * Normalizes transaction descriptions by removing transaction IDs, timestamps,
   * UPI handles, and extra symbols to compare textual similarity.
   */
  private static normalizeDescription(desc: string): string {
    return desc
      .toLowerCase()
      .replace(/upi\/[a-z0-9]+/gi, '')
      .replace(/\d{6,}/g, '') // remove reference numbers
      .replace(/[^a-z0-9]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
}
