/**
 * WealthOS - Statement Parser Service
 * Robust, formula-safe parser for CSV and Excel (.xlsx, .xls) bank and credit card statements.
 * Features auto-detection heuristics for major Indian banks (HDFC, ICICI, SBI, Axis, Kotak, etc.).
 */

import ExcelJS from 'exceljs';
import Decimal from 'decimal.js';
import { AccountType, ImportFileType, StatementClassification, TransactionType } from '@/types/enums';
import { BadRequestError } from '@/lib/errors/app-error';

export interface ColumnMappingConfig {
  dateColumn: string;
  descriptionColumn: string;
  debitColumn?: string;
  creditColumn?: string;
  amountColumn?: string;
  typeColumn?: string;
  referenceColumn?: string;
  balanceColumn?: string;
  dateFormat: string; // 'AUTO' | 'DD/MM/YYYY' | 'DD-MM-YYYY' | 'YYYY-MM-DD' | 'DD-MMM-YYYY'
  hasHeaderRow: boolean;
  headerRowIndex: number;
}

export interface RawParsedStatement {
  fileType: ImportFileType;
  headers: string[];
  rows: Record<string, string>[];
  totalRawRows: number;
  suggestedMapping: ColumnMappingConfig;
}

export interface PotentialTransferSignal {
  isPotentialTransfer: boolean;
  matchedAccountId?: string;
  matchedAccountName?: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  reason: string;
}

export interface NormalizedImportRow {
  rowNumber: number;
  rawRow: Record<string, string>;
  date: Date | null;
  dateStr: string;
  description: string;
  amount: string; // Positive decimal string with 2 decimals
  type: TransactionType;
  classification?: StatementClassification;
  requiresReview?: boolean;
  reviewReason?: string;
  potentialTransfer?: PotentialTransferSignal;
  bankReference?: string;
  runningBalance?: string;
  isValid: boolean;
  validationError?: string;
}

export class StatementParser {
  private static readonly MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
  private static readonly MAX_ALLOWED_ROWS = 5000;
  private static readonly MAX_WORKSHEETS = 5;
  private static readonly MAX_COLUMNS = 40;
  private static readonly MAX_TOTAL_CELLS = 100000;
  private static readonly DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  private static sanitizeHeaderKey(header: string, index: number): string {
    const trimmed = header.trim();
    if (!trimmed || this.DANGEROUS_KEYS.has(trimmed.toLowerCase())) {
      return `Column_${index + 1}`;
    }
    return trimmed;
  }

  private static parseCsvBufferToMatrix(buffer: Buffer): unknown[][] {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const matrix: unknown[][] = [];
    let currentRow: string[] = [];
    let currentCell = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            currentCell += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          currentCell += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentCell);
        currentCell = '';
        if (currentRow.length > this.MAX_COLUMNS) {
          throw new BadRequestError(`CSV row exceeds maximum allowed ${this.MAX_COLUMNS} columns.`);
        }
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') {
          i++;
        }
        currentRow.push(currentCell);
        currentCell = '';
        if (currentRow.some((c) => c.trim().length > 0)) {
          matrix.push(currentRow);
          if (matrix.length > this.MAX_ALLOWED_ROWS + 500) {
            throw new BadRequestError(
              `Statement exceeds maximum allowed row limit (${this.MAX_ALLOWED_ROWS} data rows).`
            );
          }
        }
        currentRow = [];
      } else {
        currentCell += ch;
      }
    }

    if (currentCell.length > 0 || currentRow.length > 0) {
      currentRow.push(currentCell);
      if (currentRow.some((c) => c.trim().length > 0)) {
        matrix.push(currentRow);
      }
    }

    return matrix;
  }

  private static extractSafeExcelCellValue(rawVal: ExcelJS.CellValue): unknown {
    if (rawVal === null || rawVal === undefined) return '';
    if (typeof rawVal === 'number') {
      if (!Number.isFinite(rawVal)) {
        throw new BadRequestError('Statement contains non-finite numeric cell values.');
      }
      return rawVal;
    }
    if (typeof rawVal === 'string' || typeof rawVal === 'boolean') {
      return rawVal;
    }
    if (rawVal instanceof Date) {
      const y = rawVal.getUTCFullYear();
      const m = String(rawVal.getUTCMonth() + 1).padStart(2, '0');
      const d = String(rawVal.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    if (typeof rawVal === 'object') {
      if ('formula' in rawVal || 'sharedFormula' in rawVal) {
        const res = (rawVal as { result?: unknown }).result;
        if (res && typeof res === 'object' && 'error' in (res as Record<string, unknown>)) {
          return '';
        }
        return this.extractSafeExcelCellValue(res as ExcelJS.CellValue);
      }
      if ('richText' in rawVal && Array.isArray((rawVal as { richText?: unknown[] }).richText)) {
        return (rawVal as { richText: Array<{ text?: string }> }).richText
          .map((rt) => rt.text ?? '')
          .join('');
      }
      if ('text' in rawVal) {
        return String((rawVal as { text?: unknown }).text ?? '');
      }
      if ('error' in rawVal) {
        return '';
      }
    }
    return String(rawVal);
  }

  private static async parseXlsxBufferToMatrix(buffer: Buffer): Promise<unknown[][]> {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    } catch {
      throw new BadRequestError('Failed to parse .xlsx statement. The file may be corrupt or encrypted.');
    }

    if (!workbook.worksheets || workbook.worksheets.length === 0) {
      throw new BadRequestError('Statement file contains no readable sheets');
    }

    if (workbook.worksheets.length > this.MAX_WORKSHEETS) {
      throw new BadRequestError(
        `Statement workbook contains ${workbook.worksheets.length} sheets, exceeding the maximum allowed limit of ${this.MAX_WORKSHEETS}.`
      );
    }

    const sheet = workbook.worksheets[0];
    if (!sheet) {
      throw new BadRequestError('First sheet could not be read');
    }

    const matrix: unknown[][] = [];
    let totalCells = 0;

    sheet.eachRow({ includeEmpty: false }, (row) => {
      const rawValues = Array.isArray(row.values) ? row.values.slice(1) : [];
      if (rawValues.length > this.MAX_COLUMNS) {
        throw new BadRequestError(
          `Statement row exceeds maximum allowed ${this.MAX_COLUMNS} columns.`
        );
      }

      const rowCells = rawValues.map((v) => this.extractSafeExcelCellValue(v));
      totalCells += rowCells.length;
      if (totalCells > this.MAX_TOTAL_CELLS) {
        throw new BadRequestError(
          `Statement exceeds maximum allowed parsed cell limit (${this.MAX_TOTAL_CELLS}).`
        );
      }

      if (rowCells.some((c) => c !== null && c !== undefined && String(c).trim().length > 0)) {
        matrix.push(rowCells);
        if (matrix.length > this.MAX_ALLOWED_ROWS + 500) {
          throw new BadRequestError(
            `Statement exceeds maximum allowed row limit (${this.MAX_ALLOWED_ROWS} data rows).`
          );
        }
      }
    });

    return matrix;
  }

  /**
   * Sanitizes cell values to prevent CSV / Formula injection attacks.
   * Strips or neutralizes dangerous leading characters (=, +, -, @, \t, \r)
   * while preserving legitimate negative numeric values.
   */
  public static sanitizeCellValue(rawVal: unknown): string {
    if (rawVal === null || rawVal === undefined) return '';

    let str = String(rawVal).trim();
    if (!str) return '';

    // Remove any null bytes or carriage returns
    str = str.replace(/\0/g, '').replace(/\r/g, '');

    // Check if the string begins with dangerous spreadsheet formula triggers: =, @, \t
    if (/^[=@\t]/.test(str)) {
      // Neutralize formula execution by prefixing with a single quote or stripping
      return `'${str.replace(/^[=@\t]+/, '')}`;
    }

    // If starts with + or -, only allow if it is a valid numeric string, e.g. -1250.50 or +500
    if (/^[+-]/.test(str)) {
      // Test if it's a number (including commas)
      const cleanNum = str.replace(/[,₹\s]/g, '');
      if (isNaN(Number(cleanNum))) {
        // Not a number, likely formula attempt like +cmd|' ...'
        return `'${str.replace(/^[+-]+/, '')}`;
      }
    }

    return str;
  }

  /**
   * Reads a CSV or XLSX buffer, validates file signature and bounds,
   * performs security sanitization, extracts headers and raw string rows, and suggests column mapping.
   */
    public static async parseFileBuffer(
      buffer: Buffer,
      originalFileName: string,
      fileMimeType?: string
  ): Promise < RawParsedStatement > {
        if(!buffer || buffer.length === 0) {
        throw new BadRequestError('Statement file is empty');
      }

      if (buffer.length > this.MAX_FILE_SIZE_BYTES) {
        throw new BadRequestError(
          `File size exceeds maximum allowed limit of ${this.MAX_FILE_SIZE_BYTES / (1024 * 1024)}MB`
        );
      }

      const detectedType = this.validateFileSignatureAndDetectType(
        buffer,
        originalFileName,
        fileMimeType
      );

      const rawMatrix =
        detectedType === ImportFileType.XLSX
          ? await this.parseXlsxBufferToMatrix(buffer)
          : this.parseCsvBufferToMatrix(buffer);

      if (!rawMatrix || rawMatrix.length === 0) {
        throw new BadRequestError('Statement sheet is empty');
      }

      // Detect header row index (skip bank letterheads / metadata rows)
      const headerRowIndex = this.findHeaderRowIndex(rawMatrix);
      const rawHeaderRow = rawMatrix[headerRowIndex] || [];

      const headers: string[] = [];
      const seenHeaders = new Set<string>();

      for (let i = 0; i < rawHeaderRow.length; i++) {
        let h = this.sanitizeHeaderKey(this.sanitizeCellValue(rawHeaderRow[i]), i);
        if (!h) {
          h = `Column_${i + 1}`;
        }
        // Ensure unique headers
        let uniqueHeader = h;
        let counter = 2;
        while (seenHeaders.has(uniqueHeader.toLowerCase())) {
          uniqueHeader = `${h}_${counter++}`;
        }
        seenHeaders.add(uniqueHeader.toLowerCase());
        headers.push(uniqueHeader);
      }

      // Extract data rows
      const dataRows: Record<string, string>[] = [];
      for (let r = headerRowIndex + 1; r < rawMatrix.length; r++) {
        const row = rawMatrix[r];
        if (!row || row.length === 0) continue;

        const hasContent = row.some(
          (cell) => cell !== null && cell !== undefined && String(cell).trim().length > 0
        );
        if (!hasContent) continue;

        const rowObj: Record<string, string> = Object.create(null);
        let nonEmptyCellCount = 0;

        for (let c = 0; c < headers.length; c++) {
          const headerName = headers[c];
          const val = this.sanitizeCellValue(row[c]);
          rowObj[headerName] = val;
          if (val) nonEmptyCellCount++;
        }

        const firstCell = String(row[0] || '').toLowerCase();
        if (
          firstCell.includes('total') ||
          firstCell.includes('statement summary') ||
          firstCell.includes('end of statement') ||
          firstCell.includes('page ')
        ) {
          continue;
        }

        if (nonEmptyCellCount > 0) {
          if (dataRows.length >= this.MAX_ALLOWED_ROWS) {
            throw new BadRequestError(
              `Statement exceeds maximum allowed limit of ${this.MAX_ALLOWED_ROWS} transaction rows. Please split the file.`
            );
          }
          dataRows.push({ ...rowObj });
        }
      }

      if (dataRows.length === 0) {
        throw new BadRequestError('No transaction rows detected in statement. Please verify file format.');
      }

      const suggestedMapping = this.suggestColumnMapping(headers);

      return {
        fileType: detectedType,
        headers,
        rows: dataRows,
        totalRawRows: dataRows.length,
        suggestedMapping,
      };
    }

  /**
   * Identifies the header row index by scanning the first 25 rows for typical statement columns.
   */
  private static findHeaderRowIndex(matrix: unknown[][]): number {
  const maxScanRows = Math.min(25, matrix.length);
  let bestRowIdx = 0;
  let highestScore = 0;

  const keywords = [
    'date', 'txn date', 'transaction date', 'value date',
    'narration', 'description', 'particulars', 'remarks',
    'debit', 'dr', 'withdrawal',
    'credit', 'cr', 'deposit',
    'amount', 'balance', 'chq', 'ref', 'utr',
  ];

  for (let r = 0; r < maxScanRows; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;

    let score = 0;
    for (const cell of row) {
      if (!cell) continue;
      const cellLower = String(cell).toLowerCase().trim();
      for (const kw of keywords) {
        if (cellLower === kw || cellLower.includes(kw)) {
          score++;
          break;
        }
      }
    }

    if (score > highestScore) {
      highestScore = score;
      bestRowIdx = r;
    }
  }

  return bestRowIdx;
}

  /**
   * Heuristic auto-mapping for standard Indian bank statements (HDFC, ICICI, SBI, Axis, Kotak, etc.)
   */
  public static suggestColumnMapping(headers: string[]): ColumnMappingConfig {
  const config: ColumnMappingConfig = {
    dateColumn: '',
    descriptionColumn: '',
    debitColumn: '',
    creditColumn: '',
    amountColumn: '',
    typeColumn: '',
    referenceColumn: '',
    balanceColumn: '',
    dateFormat: 'AUTO',
    hasHeaderRow: true,
    headerRowIndex: 0,
  };

  const normalize = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

  for (const h of headers) {
    const norm = normalize(h);

    // Date column
    if (!config.dateColumn) {
      if (
        norm === 'txndate' ||
        norm === 'transactiondate' ||
        norm === 'date' ||
        norm === 'valuedate' ||
        norm === 'postingdate' ||
        norm.includes('date')
      ) {
        config.dateColumn = h;
        continue;
      }
    }

    // Description / Narration column
    if (!config.descriptionColumn) {
      if (
        norm === 'narration' ||
        norm === 'description' ||
        norm === 'particulars' ||
        norm === 'transactionremarks' ||
        norm === 'remarks' ||
        norm.includes('narrat') ||
        norm.includes('partic')
      ) {
        config.descriptionColumn = h;
        continue;
      }
    }

    // Debit column
    if (!config.debitColumn) {
      if (
        norm === 'withdrawalamt' ||
        norm === 'withdrawalamount' ||
        norm === 'withdrawal' ||
        norm === 'debitamt' ||
        norm === 'debitamount' ||
        norm === 'debit' ||
        norm === 'dramount' ||
        norm === 'dr'
      ) {
        config.debitColumn = h;
        continue;
      }
    }

    // Credit column
    if (!config.creditColumn) {
      if (
        norm === 'depositamt' ||
        norm === 'depositamount' ||
        norm === 'deposit' ||
        norm === 'creditamt' ||
        norm === 'creditamount' ||
        norm === 'credit' ||
        norm === 'cramount' ||
        norm === 'cr'
      ) {
        config.creditColumn = h;
        continue;
      }
    }

    // Signed Amount column (fallback if no debit/credit separate headers)
    if (!config.amountColumn) {
      if (
        norm === 'amount' ||
        norm === 'txnamount' ||
        norm === 'transactionamount' ||
        norm === 'netamount'
      ) {
        config.amountColumn = h;
        continue;
      }
    }

    // Reference / Cheque number
    if (!config.referenceColumn) {
      if (
        norm === 'chqrefno' ||
        norm === 'refno' ||
        norm === 'referenceno' ||
        norm === 'referencenumber' ||
        norm === 'chequeno' ||
        norm === 'utr' ||
        norm === 'txnid' ||
        norm === 'transactionid' ||
        norm.includes('refno') ||
        norm.includes('cheque')
      ) {
        config.referenceColumn = h;
        continue;
      }
    }

    // Type / CR-DR indicator
    if (!config.typeColumn) {
      if (
        norm === 'type' ||
        norm === 'drcr' ||
        norm === 'crdr' ||
        norm === 'trantype' ||
        norm === 'transactiontype'
      ) {
        config.typeColumn = h;
        continue;
      }
    }

    // Balance column
    if (!config.balanceColumn) {
      if (
        norm === 'closingbalance' ||
        norm === 'balance' ||
        norm === 'closingbal' ||
        norm === 'availbalance' ||
        norm.includes('balance')
      ) {
        config.balanceColumn = h;
        continue;
      }
    }
  }

  return config;
}

  /**
   * Normalizes raw rows into strongly typed transactions using the provided column mapping.
   * Enforces account semantics:
   *  - Deposit accounts: Debit = EXPENSE, Credit = INCOME
   *  - Credit card accounts: Debit = EXPENSE (purchase), Credit = REFUND / PAYMENT (payment)
   */
  public static normalizeRows(
  rows: Record < string, string > [],
  mapping: ColumnMappingConfig,
  accountType: AccountType = AccountType.BANK_ACCOUNT
): NormalizedImportRow[] {
  if (!mapping.dateColumn) {
    throw new BadRequestError('Date column mapping is required');
  }
  if (!mapping.descriptionColumn) {
    throw new BadRequestError('Description / Narration column mapping is required');
  }
  const hasSplitAmount = Boolean(mapping.debitColumn || mapping.creditColumn);
  const hasSingleAmount = Boolean(mapping.amountColumn);

  if (!hasSplitAmount && !hasSingleAmount) {
    throw new BadRequestError('Please specify Debit & Credit columns or a single Amount column');
  }

  const normalizedRows: NormalizedImportRow[] = [];

  for (let idx = 0; idx < rows.length; idx++) {
    const rawRow = rows[idx];
    const rowNumber = idx + 1;

    // Extract values
    const rawDate = rawRow[mapping.dateColumn];
    const rawDesc = rawRow[mapping.descriptionColumn];
    const rawRef = mapping.referenceColumn ? rawRow[mapping.referenceColumn] : undefined;
    const rawBalance = mapping.balanceColumn ? rawRow[mapping.balanceColumn] : undefined;

    const dateParsed = this.parseDate(rawDate, mapping.dateFormat);
    const description = (rawDesc || '').trim();

    let amountDecimal: Decimal | null = null;
    let transactionType: TransactionType = TransactionType.EXPENSE;
    let isDebit = true;
    let validationError: string | undefined;

    if (!dateParsed) {
      validationError = `Invalid or unparseable date value: '${rawDate || ''}'`;
    } else if (!description) {
      validationError = 'Missing transaction description / narration';
    } else {
      // Amount resolution logic
      if (mapping.debitColumn && mapping.creditColumn) {
        const debitVal = this.parseAmount(rawRow[mapping.debitColumn]);
        const creditVal = this.parseAmount(rawRow[mapping.creditColumn]);

        if (debitVal && debitVal.greaterThan(0)) {
          amountDecimal = debitVal;
          isDebit = true;
        } else if (creditVal && creditVal.greaterThan(0)) {
          amountDecimal = creditVal;
          isDebit = false;
        } else {
          validationError = 'Both Debit and Credit amounts are empty or zero';
        }
      } else if (mapping.amountColumn) {
        const rawAmountStr = rawRow[mapping.amountColumn] || '';
        const parsed = this.parseSignedAmount(rawAmountStr);

        if (!parsed || parsed.amount.isZero()) {
          validationError = `Invalid transaction amount: '${rawAmountStr}'`;
        } else {
          amountDecimal = parsed.amount;

          // Check if there is an explicit type column (DR/CR)
          let explicitType = parsed.inferredType;
          if (mapping.typeColumn && rawRow[mapping.typeColumn]) {
            const typeVal = rawRow[mapping.typeColumn].toUpperCase().trim();
            if (typeVal.includes('CR') || typeVal.includes('CREDIT') || typeVal.includes('DEP')) {
              explicitType = 'CR';
            } else if (typeVal.includes('DR') || typeVal.includes('DEBIT') || typeVal.includes('WDL')) {
              explicitType = 'DR';
            }
          }

          isDebit = explicitType === 'DR';
        }
      }
    }

    let classification: StatementClassification = StatementClassification.PURCHASE;
    let requiresReview = false;
    let reviewReason: string | undefined;

    if (amountDecimal && amountDecimal.greaterThan(0) && !validationError) {
      const classified = this.classifyTransaction(description, isDebit, accountType);
      transactionType = classified.type;
      classification = classified.classification;
      requiresReview = classified.requiresReview;
      reviewReason = classified.reviewReason;
    }

    const isValid = !validationError && amountDecimal !== null && amountDecimal.greaterThan(0);

    normalizedRows.push({
      rowNumber,
      rawRow,
      date: dateParsed,
      dateStr: dateParsed ? dateParsed.toISOString().split('T')[0] : '',
      description,
      amount: amountDecimal ? amountDecimal.toFixed(2) : '0.00',
      type: transactionType,
      classification,
      requiresReview,
      reviewReason,
      bankReference: rawRef ? rawRef.trim() : undefined,
      runningBalance: rawBalance ? this.parseAmount(rawBalance)?.toFixed(2) : undefined,
      isValid,
      validationError,
    });
  }

  return normalizedRows;
}

  /**
   * Intelligently classifies statement entries, distinguishing:
   * - Purchases and charges
   * - Refunds (contra-expense)
   * - Bill payments (from user's bank accounts)
   * - Reversals (fees/charges)
   * - Rewards and cashback
   * - Uncertain credit card credits (flagged for review)
   * - Internal bank transfer indicators
   */
  public static classifyTransaction(
  description: string,
  isDebit: boolean,
  accountType: AccountType
): {
  type: TransactionType;
  classification: StatementClassification;
  requiresReview: boolean;
  reviewReason ?: string;
} {
  const desc = (description || '').trim();

  if (accountType === AccountType.CREDIT_CARD) {
    if (isDebit) {
      return {
        type: TransactionType.EXPENSE,
        classification: StatementClassification.PURCHASE,
        requiresReview: false,
      };
    } else {
      // Credit entry on a Credit Card:
      // 1. Bill Payments
      const isBillPayment =
        /(?:payment\s*(?:received|from|through|via|by|a\/c|ref)?|autopay|auto\s*debit|neft|rtgs|imps|upi|billdesk|cred\b|netbanking|cheque\s*(?:dep|payment)|ach\s*credit|ibill|bbps|paytm|phonepe|gpay|fund\s*transfer|cash\s*deposit)/i.test(
          desc
        );
      if (isBillPayment) {
        return {
          type: TransactionType.REFUND, // Default reduction of liability for unlinked CC bill payment
          classification: StatementClassification.BILL_PAYMENT,
          requiresReview: false,
        };
      }

      // 2. Merchant Refunds / Returns
      const isRefund = /(?:refund|return|credit\s*voucher|chargeback|dispute\s*credit)/i.test(desc);
      if (isRefund) {
        return {
          type: TransactionType.REFUND,
          classification: StatementClassification.REFUND,
          requiresReview: false,
        };
      }

      // 3. Reversals
      const isReversal = /(?:reversal|rev\b|surcharge\s*reversal|fee\s*reversal|interest\s*reversal|reversed)/i.test(desc);
      if (isReversal) {
        return {
          type: TransactionType.REFUND,
          classification: StatementClassification.REVERSAL,
          requiresReview: false,
        };
      }

      // 4. Rewards / Cashback
      const isCashback = /(?:cashback|cash\s*back|reward\s*points?|reward\s*redemption|milestone\s*bonus|loyalty\s*credit)/i.test(desc);
      if (isCashback) {
        return {
          type: TransactionType.REFUND,
          classification: StatementClassification.CASHBACK,
          requiresReview: false,
        };
      }

      // 5. Uncertain credit on credit card (DO NOT automatically assume refund)
      return {
        type: TransactionType.REFUND,
        classification: StatementClassification.UNCERTAIN,
        requiresReview: true,
        reviewReason: 'Uncertain credit entry on credit card. Please verify whether this is a bill payment, merchant refund, or cashback.',
      };
    }
  } else {
    // Standard Deposit / Bank Account
    if (isDebit) {
      const isTransfer = /(?:transfer\s*(?:to|towards)|self\s*transfer|own\s*a\/?c|funds?\s*transfer|sweep\s*(?:out|to)|imps\s*p2a|neft\s*p2a)/i.test(desc);
      if (isTransfer) {
        return {
          type: TransactionType.EXPENSE,
          classification: StatementClassification.INTERNAL_TRANSFER,
          requiresReview: true,
          reviewReason: 'Potential internal transfer to another account detected in narration.',
        };
      }

      return {
        type: TransactionType.EXPENSE,
        classification: StatementClassification.PURCHASE,
        requiresReview: false,
      };
    } else {
      // Credit (Inflow)
      const isTransfer = /(?:transfer\s*from|self\s*transfer|own\s*a\/?c|funds?\s*transfer|sweep\s*(?:in|from)|imps\s*p2a|neft\s*p2a)/i.test(desc);
      if (isTransfer) {
        return {
          type: TransactionType.INCOME,
          classification: StatementClassification.INTERNAL_TRANSFER,
          requiresReview: true,
          reviewReason: 'Potential internal transfer from another account detected in narration.',
        };
      }

      const isRefund = /(?:refund|return|credit\s*voucher|chargeback|reversal|reversed)/i.test(desc);
      if (isRefund) {
        return {
          type: TransactionType.REFUND,
          classification: StatementClassification.REFUND,
          requiresReview: false,
        };
      }

      return {
        type: TransactionType.INCOME,
        classification: StatementClassification.INCOME,
        requiresReview: false,
      };
    }
  }
}

  /**
   * Robust Date parser supporting Indian formats:
   * DD/MM/YYYY, DD-MM-YYYY, DD-MMM-YYYY, YYYY-MM-DD, Excel Serial Date
   */
  public static parseDate(val: unknown, formatHint ?: string): Date | null {
  if (!val) return null;

  if (val instanceof Date && !isNaN(val.getTime())) {
    return val;
  }

  const str = String(val).trim();
  if (!str) return null;

  // Prioritize ISO format if explicitly hinted
  if (formatHint === 'YYYY-MM-DD') {
    const isoMatch = str.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/);
    if (isoMatch) {
      const year = parseInt(isoMatch[1], 10);
      const month = parseInt(isoMatch[2], 10);
      const day = parseInt(isoMatch[3], 10);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        const d = new Date(Date.UTC(year, month - 1, day));
        if (!isNaN(d.getTime())) return d;
      }
    }
  }

  // 1. Check Excel serial date number (e.g. 45678 or 45678.5)
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    const serial = parseFloat(str);
    // Excel base date: 1899-12-30 (due to Lotus 1-2-3 leap year bug)
    const excelEpoch = new Date(Date.UTC(1899, 11, 30));
    const days = Math.floor(serial);
    const milliseconds = Math.round((serial - days) * 86400000);
    const d = new Date(excelEpoch.getTime() + days * 86400000 + milliseconds);
    if (!isNaN(d.getTime())) return d;
  }

  // 2. Format: DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmyMatch = str.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/);
  if (dmyMatch) {
    let day = parseInt(dmyMatch[1], 10);
    let month = parseInt(dmyMatch[2], 10);
    let year = parseInt(dmyMatch[3], 10);

    if (year < 100) {
      year += year < 50 ? 2000 : 1900;
    }

    // Check if format is actually YYYY-MM-DD
    if (day > 1000) {
      // It was YYYY-MM-DD
      const isoMatch = str.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/);
      if (isoMatch) {
        year = parseInt(isoMatch[1], 10);
        month = parseInt(isoMatch[2], 10);
        day = parseInt(isoMatch[3], 10);
      }
    }

    // Month is 1-indexed in match, 0-indexed in JS Date
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const d = new Date(Date.UTC(year, month - 1, day));
      if (!isNaN(d.getTime())) return d;
    }
  }

  // 3. Format: DD-MMM-YYYY or DD MMM YYYY (e.g. 15-Aug-2026, 01 Apr 2026)
  const monthNames: Record<string, number> = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  };
  const namedMonthMatch = str.match(/^(\d{1,2})[\s\-]([a-zA-Z]{3})[\s\-](\d{2,4})/);
  if (namedMonthMatch) {
    const day = parseInt(namedMonthMatch[1], 10);
    const monthKey = namedMonthMatch[2].toLowerCase();
    let year = parseInt(namedMonthMatch[3], 10);
    if (year < 100) year += 2000;

    if (monthNames[monthKey] !== undefined && day >= 1 && day <= 31) {
      const d = new Date(Date.UTC(year, monthNames[monthKey], day));
      if (!isNaN(d.getTime())) return d;
    }
  }

  // 4. Fallback to standard Date.parse
  const fallbackDate = new Date(str);
  if (!isNaN(fallbackDate.getTime())) {
    return fallbackDate;
  }

  return null;
}

  /**
   * Parses positive financial amount string, supporting Indian comma format (1,50,000.00),
   * Rupee symbols (₹, INR, Rs.), and spaces.
   */
  public static parseAmount(val: unknown): Decimal | null {
  if (val === null || val === undefined) return null;
  let str = String(val).trim();
  if (!str) return null;

  // Remove currency markers, commas, quotes, CR/DR tags
  str = str.replace(/[₹$€£,]|INR|Rs\.?|\bCR\b|\bDR\b|'|"|\s/gi, '');

  // Check for negative indicator like (100.00) or -100
  const isNegative = str.startsWith('-') || (str.startsWith('(') && str.endsWith(')'));
  str = str.replace(/[()\-+]/g, '');

  if (!str) return null;

  try {
    const num = new Decimal(str);
    return isNegative ? num.abs() : num;
  } catch {
    return null;
  }
}

  /**
   * Parses single signed amount column (e.g. -500.00, (1200.00), 1500.00 Cr, 2500.00 Dr).
   */
  public static parseSignedAmount(val: string): { amount: Decimal; inferredType: 'DR' | 'CR' } | null {
  if (!val) return null;
  const str = val.trim();
  if (!str) return null;

  let inferredType: 'DR' | 'CR' = 'CR';

  const upper = str.toUpperCase();
  if (upper.includes('DR') || upper.includes('DEBIT') || upper.includes('WDL')) {
    inferredType = 'DR';
  } else if (upper.includes('CR') || upper.includes('CREDIT') || upper.includes('DEP')) {
    inferredType = 'CR';
  }

  // Parentheses or leading minus indicate DR / Expense
  if (str.startsWith('-') || (str.startsWith('(') && str.endsWith(')'))) {
    inferredType = 'DR';
  }

  const clean = this.parseAmount(str);
  if (!clean || clean.isZero()) {
    return null;
  }

  return {
    amount: clean,
    inferredType,
  };
}

  /**
   * Validates actual file magic bytes and extension/MIME consistency.
   * Rejects legacy binary .xls files explicitly with an actionable message.
   */
  private static validateFileSignatureAndDetectType(
  buffer: Buffer,
  fileName: string,
  mimeType ?: string
): ImportFileType {
    const ext = fileName.split('.').pop()?.toLowerCase();
    const isZipMagic =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07);
    const isOle2Magic =
      buffer.length >= 8 &&
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0 &&
      buffer[4] === 0xa1 &&
      buffer[5] === 0xb1 &&
      buffer[6] === 0x1a &&
      buffer[7] === 0xe1;

      if (ext === 'xls' || isOle2Magic || mimeType?.includes('ms-excel')) {
        throw new BadRequestError(
          'Legacy .xls binary format is no longer supported for security reasons. Please save or export your statement as .xlsx or .csv and upload again.'
        );
      }

      if (ext === 'xlsx' || mimeType?.includes('spreadsheetml') || mimeType?.includes('openxmlformats')) {
        if (!isZipMagic) {
          throw new BadRequestError(
            'Invalid .xlsx file signature. The file may be corrupt, non-OOXML, or have a misleading extension.'
          );
        }
        return ImportFileType.XLSX;
      }

      if (ext === 'csv' || mimeType?.includes('csv')) {
        if (isZipMagic || isOle2Magic) {
          throw new BadRequestError(
            'Invalid .csv file: binary spreadsheet content detected with a .csv extension.'
          );
        }
        const sample = buffer.subarray(0, Math.min(buffer.length, 1024));
        if (sample.includes(0x00)) {
          throw new BadRequestError('Invalid .csv file: binary null bytes detected.');
        }
        return ImportFileType.CSV;
      }

      throw new BadRequestError(
        'Unsupported statement file format. Please upload a valid .csv or .xlsx file.'
      );
    }
  }
