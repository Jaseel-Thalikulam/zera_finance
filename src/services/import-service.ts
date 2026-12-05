/**
 * WealthOS - Statement Import Service
 * Orchestrates statement staging, parsing, column mapping preview, duplicate evaluation,
 * internal transfer detection and execution, statement reconciliation,
 * and atomic financial ledger commits with idempotency and rollback guarantees.
 */

import crypto from 'crypto';
import mongoose from 'mongoose';
import {
  AuditAction,
  AuditEntityType,
  ImportBatchStatus,
  TransactionSource,
  TransactionStatus,
  TransactionType,
  TransferStatus,
} from '@/types/enums';
import { Account, Category, ImportBatch, Transaction, TransferGroup } from '@/models';
import { BadRequestError, ConflictError, NotFoundError } from '@/lib/errors/app-error';
import {
  ColumnMappingConfigInput,
  ConfirmImportInput,
  PreviewImportInput,
} from '@/lib/validators/import.validator';
import { StatementParser, RawParsedStatement, NormalizedImportRow } from './statement-parser';
import { DuplicateDetector, EvaluatedImportRow, DuplicateDetectionSummary } from './duplicate-detector';
import { BalanceService } from './balance-service';
import { AuditService } from './audit-service';
import { ReconciliationService, StatementReconciliationReport } from './reconciliation-service';

export interface StageUploadResult {
  importBatchId: string;
  filename: string;
  fileType: string;
  fileHash: string;
  fileSize: number;
  totalRows: number;
  headers: string[];
  sampleRows: Record<string, string>[];
  suggestedMapping: ColumnMappingConfigInput;
  isDuplicateFileWarning?: boolean;
  account: {
    id: string;
    name: string;
    accountType: string;
    currency: string;
    institutionName?: string;
  };
}

export interface PreviewResult {
  importBatchId: string;
  rows: EvaluatedImportRow[];
  summary: DuplicateDetectionSummary;
  reconciliation: StatementReconciliationReport;
}

export class ImportService {
  private static readonly BATCH_CHUNK_SIZE = 500;

  /**
   * Helper for atomic transaction execution with transient error retries.
   */
  private static async executeWithSessionOrDirect<T>(
    callback: (session?: mongoose.ClientSession) => Promise<T>,
    maxRetries = 3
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
            // Ignore abort failure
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
              // Ignore endSession
            }
            session = undefined;
          }
          await new Promise((res) => setTimeout(res, 50 * attempt));
          continue;
        }

        const isStandalone =
          msg.includes('Transaction numbers are only allowed') ||
          msg.includes('does not support retryable writes') ||
          msg.includes('does not support transactions') ||
          msg.includes('retryWrites=false') ||
          (err as { code?: number })?.code === 20 ||
          (err as { codeName?: string })?.codeName === 'IllegalOperation';

        if (isStandalone) {
          if (session) {
            try {
              await session.endSession();
            } catch {
              // Ignore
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
            // Ignore
          }
        }
      }
    }
    throw new Error('Import execution failed after maximum retries');
  }

  /**
   * Step 1 & 2: Validates the target account, hashes the statement buffer,
   * parses the raw content, extracts headers, and stages an ImportBatch record.
   */
  public static async stageUpload(
    userId: string | mongoose.Types.ObjectId,
    accountId: string | mongoose.Types.ObjectId,
    fileBuffer: Buffer,
    originalFileName: string,
    fileMimeType?: string,
    reqInfo?: { ip?: string; userAgent?: string }
  ): Promise<StageUploadResult> {
    // 1. Validate Account
    const account = await Account.findOne({ _id: accountId, userId }).lean();
    if (!account) {
      throw new NotFoundError('Target financial account not found or access denied');
    }
    if (account.isArchived) {
      throw new BadRequestError('Cannot import bank statements into an archived account');
    }
    if (!account.isActive) {
      throw new BadRequestError('Cannot import bank statements into an inactive account');
    }

    // 2. Hash file with SHA-256
    const fileHash = crypto.createHash('sha256').update(fileBuffer).digest('hex');

    // Check for previous upload with exact same hash for this account
    const existingCompleted = await ImportBatch.findOne({
      userId,
      accountId,
      fileHash,
      status: ImportBatchStatus.COMPLETED,
    }).lean();

    // 3. Parse spreadsheet / CSV
    const parsed: RawParsedStatement = await StatementParser.parseFileBuffer(
      fileBuffer,
      originalFileName,
      fileMimeType
    );

    // Take top 5 rows for sample preview
    const sampleRows = parsed.rows.slice(0, 5);

    // 4. Create staged ImportBatch record in DB
    const importBatch = new ImportBatch({
      userId: new mongoose.Types.ObjectId(userId.toString()),
      accountId: new mongoose.Types.ObjectId(accountId.toString()),
      filename: originalFileName,
      fileType: parsed.fileType,
      fileHash,
      fileSize: fileBuffer.length,
      mimeType: fileMimeType,
      totalRows: parsed.totalRawRows,
      successfulRows: 0,
      duplicateRows: 0,
      failedRows: 0,
      status: ImportBatchStatus.PARSED,
      rawHeaders: parsed.headers,
      sampleRows,
      mappingConfiguration: parsed.suggestedMapping as unknown as Record<string, string>,
      metadata: {
        stagedRows: parsed.rows,
        suggestedMapping: parsed.suggestedMapping,
      },
    });
    await importBatch.save();

    if (reqInfo) {
      await AuditService.log({
        userId,
        entityType: AuditEntityType.IMPORT_BATCH,
        entityId: importBatch._id,
        action: AuditAction.CREATE,
        newValues: {
          accountId: account._id.toString(),
          filename: originalFileName,
          fileHash,
          totalRows: parsed.totalRawRows,
        },
        ipAddress: reqInfo.ip,
        userAgent: reqInfo.userAgent,
      });
    }

    return {
      importBatchId: importBatch._id.toString(),
      filename: originalFileName,
      fileType: parsed.fileType,
      fileHash,
      fileSize: fileBuffer.length,
      totalRows: parsed.totalRawRows,
      headers: parsed.headers,
      sampleRows,
      suggestedMapping: parsed.suggestedMapping,
      isDuplicateFileWarning: Boolean(existingCompleted),
      account: {
        id: account._id.toString(),
        name: account.name,
        accountType: account.accountType,
        currency: account.currency,
        institutionName: account.institutionName,
      },
    };
  }

  /**
   * Step 3, 4 & 5: Applies user-selected column mapping, normalizes transaction rows,
   * runs duplicate detection, detects potential internal transfers, and performs statement reconciliation.
   */
  public static async generatePreview(
    userId: string | mongoose.Types.ObjectId,
    input: PreviewImportInput
  ): Promise<PreviewResult> {
    // 1. Fetch Account and ImportBatch
    const account = await Account.findOne({ _id: input.accountId, userId }).lean();
    if (!account) {
      throw new NotFoundError('Target financial account not found or access denied');
    }

    const batch = await ImportBatch.findOne({ _id: input.importBatchId, userId });
    if (!batch) {
      throw new NotFoundError('Import batch session not found or expired');
    }

    if (batch.status === ImportBatchStatus.CANCELLED) {
      throw new BadRequestError('Cannot generate preview for a cancelled import batch');
    }

    // Retrieve staged raw rows
    const stagedRows = (batch.toObject() as unknown as { metadata?: { stagedRows?: Record<string, string>[] } })
      ?.metadata?.stagedRows;

    if (!stagedRows || !Array.isArray(stagedRows) || stagedRows.length === 0) {
      throw new BadRequestError('No staged rows found in this import session. Please re-upload the statement.');
    }

    // 2. Normalize rows using provided mapping
    const normalizedRows: NormalizedImportRow[] = StatementParser.normalizeRows(
      stagedRows,
      input.mapping,
      account.accountType
    );

    // 3. Evaluate duplicates & internal transfer signals
    const { evaluatedRows, summary } = await DuplicateDetector.evaluateDuplicates(
      userId,
      account._id,
      normalizedRows
    );

    // 4. Calculate statement reconciliation
    const currentLedgerBalance = await BalanceService.calculateAccountLedgerBalance(
      userId,
      account._id
    );

    const reconciliation = ReconciliationService.reconcileStatement({
      accountType: account.accountType,
      currentLedgerBalance,
      rows: normalizedRows,
      userSpecifiedOpeningBalance: input.userSpecifiedOpeningBalance,
      userSpecifiedClosingBalance: input.userSpecifiedClosingBalance,
    });

    // 5. Update ImportBatch status and metrics
    batch.validRows = summary.validRows;
    batch.invalidRows = summary.invalidRows;
    batch.duplicateCandidates = summary.exactDuplicates + summary.possibleDuplicates;
    batch.totalDebit = summary.totalDebitAmount;
    batch.totalCredit = summary.totalCreditAmount;
    batch.status = ImportBatchStatus.PREVIEW_READY;
    batch.set('mappingConfiguration', input.mapping);
    await batch.save();

    return {
      importBatchId: batch._id.toString(),
      rows: evaluatedRows,
      summary,
      reconciliation,
    };
  }

  /**
   * Step 6 & 7: Commits approved rows into the permanent financial ledger.
   * Handles idempotency, concurrent request protection, internal transfer pair creation,
   * balance recalculation, chunking, and sensitive metadata purging.
   */
  public static async confirmImport(
    userId: string | mongoose.Types.ObjectId,
    input: ConfirmImportInput,
    reqInfo?: { ip?: string; userAgent?: string }
  ) {
    // 1. Fetch Account
    const account = await Account.findOne({ _id: input.accountId, userId });
    if (!account) {
      throw new NotFoundError('Account not found or access denied');
    }
    if (account.isArchived) {
      throw new BadRequestError('Cannot commit imported transactions to an archived account');
    }
    if (!account.isActive) {
      throw new BadRequestError('Cannot commit imported transactions to an inactive account');
    }

    // 2. Atomic state transition: PREVIEW_READY / PARSED -> PROCESSING (Concurrency Guard)
    const batch = await ImportBatch.findOneAndUpdate(
      {
        _id: input.importBatchId,
        userId,
        status: { $in: [ImportBatchStatus.PREVIEW_READY, ImportBatchStatus.PARSED] },
      },
      { $set: { status: ImportBatchStatus.PROCESSING } },
      { returnDocument: 'after' }
    );

    if (!batch) {
      const existing = await ImportBatch.findOne({ _id: input.importBatchId, userId }).lean();
      if (existing?.status === ImportBatchStatus.COMPLETED) {
        // Idempotent return: already committed successfully
        const currentBalance = await BalanceService.calculateAccountLedgerBalance(userId, account._id);
        return {
          success: true,
          importBatchId: existing._id.toString(),
          importedRows: existing.successfulRows,
          skippedRows: existing.skippedRows || 0,
          currentAccountBalance: currentBalance,
          idempotentReplay: true,
        };
      }
      if (existing?.status === ImportBatchStatus.PROCESSING) {
        throw new ConflictError('This import batch is currently being processed by another concurrent request');
      }
      if (existing?.status === ImportBatchStatus.CANCELLED) {
        throw new BadRequestError('Cannot commit an import batch that has been cancelled');
      }
      throw new BadRequestError('Import batch is not in a committable state');
    }

    // 3. Filter rows that user marked for import
    const rowsToImport = input.rows.filter((r) => r.action === 'IMPORT');
    if (rowsToImport.length === 0) {
      // Revert status back to PREVIEW_READY so user can adjust selection
      batch.status = ImportBatchStatus.PREVIEW_READY;
      await batch.save();
      throw new BadRequestError('No transactions selected for import');
    }

    // 4. Pre-validate categories if provided
    const categoryIds = rowsToImport
      .map((r) => r.categoryId)
      .filter((cid): cid is string => Boolean(cid));

    if (categoryIds.length > 0) {
      const uniqueCatIds = Array.from(new Set(categoryIds));
      const existingCategories = await Category.find({
        _id: { $in: uniqueCatIds },
        $or: [{ userId }, { isDefault: true }],
      }).lean();

      if (existingCategories.length !== uniqueCatIds.length) {
        batch.status = ImportBatchStatus.PREVIEW_READY;
        await batch.save();
        throw new BadRequestError('One or more selected categories do not exist or are inaccessible');
      }
    }

    // 5. Pre-validate any linked transfer destination accounts
    const transferRows = rowsToImport.filter((r) => r.isTransfer && r.linkedAccountId);
    const destinationAccountIds = Array.from(new Set(transferRows.map((r) => r.linkedAccountId!)));

    let destinationAccountsMap = new Map<string, typeof account>();
    if (destinationAccountIds.length > 0) {
      const destAccounts = await Account.find({
        _id: { $in: destinationAccountIds },
        userId,
        isArchived: false,
        isActive: true,
      });

      if (destAccounts.length !== destinationAccountIds.length) {
        batch.status = ImportBatchStatus.PREVIEW_READY;
        await batch.save();
        throw new BadRequestError('One or more linked transfer accounts are invalid, inactive, or not found');
      }

      destinationAccountsMap = new Map(destAccounts.map((a) => [a._id.toString(), a]));
    }

    // 6. Atomic Execution: Insert Transactions & Double-Entry Transfers
    try {
      const commitResult = await this.executeWithSessionOrDirect(async (session) => {
        let totalImportedCount = 0;
        const affectedAccountIds = new Set<string>([account._id.toString()]);

        // Separate standard rows from double-entry transfer rows
        const standardRows = rowsToImport.filter((r) => !r.isTransfer || !r.linkedAccountId);
        const activeTransferRows = rowsToImport.filter((r) => r.isTransfer && r.linkedAccountId);

        // A. Insert Standard Transactions in Chunks
        const standardTxDocs = standardRows.map((row) => ({
          userId: new mongoose.Types.ObjectId(userId.toString()),
          accountId: account._id,
          categoryId: row.categoryId ? new mongoose.Types.ObjectId(row.categoryId) : null,
          type: row.type,
          amount: mongoose.Types.Decimal128.fromString(row.amount),
          currency: account.currency,
          description: row.description,
          transactionDate: new Date(row.date),
          source: TransactionSource.STATEMENT_IMPORT,
          status: TransactionStatus.POSTED,
          importBatchId: batch._id,
          payee: row.payee || undefined,
          metadata: {
            bankReference: row.bankReference || undefined,
            importRowNumber: row.rowNumber,
            classification: row.classification || undefined,
          },
        }));

        for (let i = 0; i < standardTxDocs.length; i += this.BATCH_CHUNK_SIZE) {
          const chunk = standardTxDocs.slice(i, i + this.BATCH_CHUNK_SIZE);
          const inserted = await Transaction.insertMany(chunk, { session });
          totalImportedCount += inserted.length;
        }

        // B. Process Double-Entry Internal Transfers (Zero Duplicate Income/Expense)
        for (const tRow of activeTransferRows) {
          const destAccount = destinationAccountsMap.get(tRow.linkedAccountId!);
          if (!destAccount) continue;

          affectedAccountIds.add(destAccount._id.toString());

          // Determine Outflow vs Inflow side
          const isCurrentOutflow = tRow.type === TransactionType.EXPENSE;
          const sourceAcc = isCurrentOutflow ? account : destAccount;
          const destAcc = isCurrentOutflow ? destAccount : account;

          // Create TransferGroup
          const [transferGroup] = await TransferGroup.create(
            [
              {
                userId: new mongoose.Types.ObjectId(userId.toString()),
                sourceAccountId: sourceAcc._id,
                destinationAccountId: destAcc._id,
                amount: mongoose.Types.Decimal128.fromString(tRow.amount),
                currency: sourceAcc.currency,
                transactionDate: new Date(tRow.date),
                description: tRow.description,
                status: TransferStatus.COMPLETED,
              },
            ],
            { session }
          );

          // Create Source Leg (Outflow)
          const [sourceLeg] = await Transaction.create(
            [
              {
                userId: new mongoose.Types.ObjectId(userId.toString()),
                accountId: sourceAcc._id,
                type: TransactionType.TRANSFER,
                amount: mongoose.Types.Decimal128.fromString(tRow.amount),
                currency: sourceAcc.currency,
                description: `Transfer to ${destAcc.name}: ${tRow.description}`,
                transactionDate: new Date(tRow.date),
                source: TransactionSource.STATEMENT_IMPORT,
                status: TransactionStatus.POSTED,
                transferGroupId: transferGroup._id,
                importBatchId: batch._id,
                metadata: {
                  bankReference: tRow.bankReference || undefined,
                  importRowNumber: tRow.rowNumber,
                  isTransferLeg: 'SOURCE',
                },
              },
            ],
            { session }
          );

          // Create Destination Leg (Inflow)
          const [destLeg] = await Transaction.create(
            [
              {
                userId: new mongoose.Types.ObjectId(userId.toString()),
                accountId: destAcc._id,
                type: TransactionType.TRANSFER,
                amount: mongoose.Types.Decimal128.fromString(tRow.amount),
                currency: destAcc.currency,
                description: `Transfer from ${sourceAcc.name}: ${tRow.description}`,
                transactionDate: new Date(tRow.date),
                source: TransactionSource.STATEMENT_IMPORT,
                status: TransactionStatus.POSTED,
                transferGroupId: transferGroup._id,
                importBatchId: batch._id,
                metadata: {
                  bankReference: tRow.bankReference || undefined,
                  importRowNumber: tRow.rowNumber,
                  isTransferLeg: 'DESTINATION',
                },
              },
            ],
            { session }
          );

          // Link legs on TransferGroup
          transferGroup.sourceTransactionId = sourceLeg._id;
          transferGroup.destinationTransactionId = destLeg._id;
          await transferGroup.save({ session });

          totalImportedCount++;
        }

        // C. Recalculate and update ledger balances for all affected accounts
        for (const accId of affectedAccountIds) {
          await BalanceService.reconcileAccountBalance(userId, accId, session);
        }

        const currentAccountBalance = await BalanceService.calculateAccountLedgerBalance(
          userId,
          account._id
        );

        // D. Update Batch Document & Purge Staged PII
        batch.successfulRows = totalImportedCount;
        batch.skippedRows = input.rows.length - rowsToImport.length;
        batch.failedRows = 0;
        batch.status = ImportBatchStatus.COMPLETED;
        batch.completedAt = new Date();

        // Data retention: clear raw staged statement dumps from DB
        batch.set('metadata', {
          purgeCompletedAt: new Date(),
          totalImported: totalImportedCount,
          totalSkipped: batch.skippedRows,
        });

        await batch.save({ session });

        return {
          importedCount: totalImportedCount,
          skippedCount: batch.skippedRows,
          updatedBalance: currentAccountBalance,
        };
      });

      // Audit Log
      await AuditService.log({
        userId,
        entityType: AuditEntityType.IMPORT_BATCH,
        entityId: batch._id,
        action: AuditAction.IMPORT,
        newValues: {
          accountId: account._id.toString(),
          importedCount: commitResult.importedCount,
          skippedCount: commitResult.skippedCount,
          totalRows: batch.totalRows,
        },
        ipAddress: reqInfo?.ip,
        userAgent: reqInfo?.userAgent,
      });

      return {
        success: true,
        importBatchId: batch._id.toString(),
        importedRows: commitResult.importedCount,
        skippedRows: commitResult.skippedCount,
        currentAccountBalance: commitResult.updatedBalance,
      };
    } catch (err: unknown) {
      // On failure, transition to FAILED and record error summary
      batch.status = ImportBatchStatus.FAILED;
      batch.errorSummary = err instanceof Error ? err.message : String(err);
      await batch.save();
      throw err;
    }
  }

  /**
   * Safely cancels an uncommitted import batch and purges staged rows from memory/DB.
   */
  public static async cancelImport(
    userId: string | mongoose.Types.ObjectId,
    importBatchId: string | mongoose.Types.ObjectId
  ) {
    const batch = await ImportBatch.findOne({ _id: importBatchId, userId });
    if (!batch) {
      throw new NotFoundError('Import batch not found');
    }

    if (batch.status === ImportBatchStatus.COMPLETED) {
      throw new BadRequestError('Cannot cancel an already completed import batch');
    }

    batch.status = ImportBatchStatus.CANCELLED;
    batch.set('metadata', {
      cancelledAt: new Date(),
      note: 'Staged rows purged upon user cancellation',
    });
    await batch.save();

    return {
      success: true,
      importBatchId: batch._id.toString(),
      status: ImportBatchStatus.CANCELLED,
    };
  }

  /**
   * Retrieves list of past import batches for user.
   */
  public static async getImportBatches(
    userId: string | mongoose.Types.ObjectId,
    page = 1,
    limit = 20
  ) {
    const skip = (page - 1) * limit;

    const [batches, total] = await Promise.all([
      ImportBatch.find({ userId })
        .populate('accountId', 'name accountType color icon institutionName')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ImportBatch.countDocuments({ userId }),
    ]);

    return {
      batches,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Retrieves a single import batch by ID with its imported transactions.
   */
  public static async getImportBatchById(
    userId: string | mongoose.Types.ObjectId,
    importBatchId: string | mongoose.Types.ObjectId
  ) {
    const batch = await ImportBatch.findOne({ _id: importBatchId, userId })
      .populate('accountId', 'name accountType currency color icon institutionName')
      .lean();

    if (!batch) {
      throw new NotFoundError('Import batch not found');
    }

    const transactions = await Transaction.find({ importBatchId, userId })
      .populate('categoryId', 'name type color icon')
      .sort({ transactionDate: -1, createdAt: -1 })
      .lean();

    return {
      batch,
      transactions,
    };
  }
}
