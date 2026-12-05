/**
 * WealthOS - Deterministic Recurrence Scheduler (Asia/Kolkata IST)
 * Handles calendar date arithmetic, month-end clamping (29th/30th/31st),
 * leap-year February handling, and bounded schedule projections.
 */

import Decimal from 'decimal.js';
import { RecurrenceFrequency } from '@/types/enums';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export interface ISTDateParts {
  year: number;
  month: number; // 1..12
  day: number;   // 1..31
}

export class RecurrenceScheduler {
  /**
   * Extracts (year, month, day) in Asia/Kolkata (UTC+05:30).
   */
  public static getISTDateParts(date: Date | string): ISTDateParts {
    const d = typeof date === 'string' ? new Date(date) : date;
    const shifted = new Date(d.getTime() + IST_OFFSET_MS);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
    };
  }

  /**
   * Constructs a UTC Date representing 00:00:00.000 IST for (year, month, day).
   */
  public static fromISTDateParts(year: number, month: number, day: number): Date {
    const utcMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - IST_OFFSET_MS;
    return new Date(utcMs);
  }

  /**
   * Normalizes any Date or ISO string to 00:00:00.000 IST on its IST calendar date.
   */
  public static normalizeToISTDate(date: Date | string): Date {
    const { year, month, day } = this.getISTDateParts(date);
    return this.fromISTDateParts(year, month, day);
  }

  /**
   * Returns 23:59:59.999 IST on the IST calendar date of the given Date.
   */
  public static getISTEndOfDay(date: Date | string): Date {
    const { year, month, day } = this.getISTDateParts(date);
    const utcMs = Date.UTC(year, month - 1, day, 23, 59, 59, 999) - IST_OFFSET_MS;
    return new Date(utcMs);
  }

  /**
   * Returns number of days in a calendar month (handles leap years accurately).
   */
  public static getDaysInMonth(year: number, month: number): number {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  /**
   * Advances a calendar date by N months while preserving anchorDayOfMonth
   * using a consistent last-day-of-month clamping policy:
   * e.g. anchorDay=31 in Jan -> Feb 28 (or 29 in leap year) -> Mar 31.
   */
  public static addMonthsWithAnchor(
    year: number,
    month: number,
    monthsToAdd: number,
    anchorDayOfMonth: number
  ): Date {
    const totalMonths = year * 12 + (month - 1) + monthsToAdd;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonth = (totalMonths % 12) + 1;
    const daysInTarget = this.getDaysInMonth(targetYear, targetMonth);
    const clampedDay = Math.min(anchorDayOfMonth, daysInTarget);
    return this.fromISTDateParts(targetYear, targetMonth, clampedDay);
  }

  /**
   * Advances an IST date by N calendar days.
   */
  public static addDaysIST(date: Date, daysToAdd: number): Date {
    const { year, month, day } = this.getISTDateParts(date);
    const utcMidnight = new Date(Date.UTC(year, month - 1, day + daysToAdd));
    return this.fromISTDateParts(
      utcMidnight.getUTCFullYear(),
      utcMidnight.getUTCMonth() + 1,
      utcMidnight.getUTCDate()
    );
  }

  /**
   * Computes the next occurrence date after `currentScheduledDate`.
   * Returns null if the next date falls strictly after `endDate` (in IST calendar days).
   */
  public static computeNextOccurrenceDate(
    currentScheduledDate: Date,
    frequency: RecurrenceFrequency,
    interval: number = 1,
    anchorDayOfMonth?: number,
    endDate?: Date | null
  ): Date | null {
    const safeInterval = Math.max(1, interval);
    const parts = this.getISTDateParts(currentScheduledDate);
    const anchor = anchorDayOfMonth ?? parts.day;

    let nextDate: Date;

    switch (frequency) {
      case RecurrenceFrequency.DAILY:
        nextDate = this.addDaysIST(currentScheduledDate, safeInterval);
        break;
      case RecurrenceFrequency.WEEKLY:
        nextDate = this.addDaysIST(currentScheduledDate, 7 * safeInterval);
        break;
      case RecurrenceFrequency.BIWEEKLY:
        nextDate = this.addDaysIST(currentScheduledDate, 14 * safeInterval);
        break;
      case RecurrenceFrequency.CUSTOM_DAYS:
        nextDate = this.addDaysIST(currentScheduledDate, safeInterval);
        break;
      case RecurrenceFrequency.MONTHLY:
        nextDate = this.addMonthsWithAnchor(parts.year, parts.month, 1 * safeInterval, anchor);
        break;
      case RecurrenceFrequency.QUARTERLY:
        nextDate = this.addMonthsWithAnchor(parts.year, parts.month, 3 * safeInterval, anchor);
        break;
      case RecurrenceFrequency.SEMI_ANNUAL:
        nextDate = this.addMonthsWithAnchor(parts.year, parts.month, 6 * safeInterval, anchor);
        break;
      case RecurrenceFrequency.YEARLY:
        nextDate = this.addMonthsWithAnchor(parts.year, parts.month, 12 * safeInterval, anchor);
        break;
      default:
        nextDate = this.addMonthsWithAnchor(parts.year, parts.month, 1, anchor);
    }

    if (endDate) {
      const normalizedEnd = this.normalizeToISTDate(endDate);
      if (nextDate.getTime() > normalizedEnd.getTime()) {
        return null;
      }
    }

    return nextDate;
  }

  /**
   * Projects scheduled occurrence dates falling inside [rangeStart, rangeEnd] without mutating DB.
   */
  public static projectOccurrencesInRange(
    nextOccurrenceDate: Date | null | undefined,
    rangeStart: Date,
    rangeEnd: Date,
    frequency: RecurrenceFrequency,
    interval: number,
    anchorDayOfMonth: number,
    endDate?: Date | null,
    maxCount: number = 60
  ): Date[] {
    if (!nextOccurrenceDate) return [];

    const results: Date[] = [];
    let cursor: Date | null = this.normalizeToISTDate(nextOccurrenceDate);
    const normStart = this.normalizeToISTDate(rangeStart);
    const normEnd = this.getISTEndOfDay(rangeEnd);

    let guard = 0;
    while (cursor && cursor.getTime() <= normEnd.getTime() && guard < maxCount) {
      guard += 1;
      if (cursor.getTime() >= normStart.getTime()) {
        results.push(cursor);
      }
      cursor = this.computeNextOccurrenceDate(cursor, frequency, interval, anchorDayOfMonth, endDate);
    }

    return results;
  }

  /**
   * Normalizes any billing frequency amount into its monthly equivalent using Decimal.js.
   */
  public static computeMonthlyEquivalent(
    amount: Decimal | string,
    frequency: RecurrenceFrequency,
    interval: number = 1
  ): Decimal {
    const amt = amount instanceof Decimal ? amount : new Decimal(amount);
    const safeInterval = Math.max(1, interval);

    switch (frequency) {
      case RecurrenceFrequency.DAILY:
        return amt.times(30).dividedBy(safeInterval);
      case RecurrenceFrequency.WEEKLY:
        return amt.times(52).dividedBy(12 * safeInterval);
      case RecurrenceFrequency.BIWEEKLY:
        return amt.times(26).dividedBy(12 * safeInterval);
      case RecurrenceFrequency.CUSTOM_DAYS:
        return amt.times(30).dividedBy(safeInterval);
      case RecurrenceFrequency.MONTHLY:
        return amt.dividedBy(safeInterval);
      case RecurrenceFrequency.QUARTERLY:
        return amt.dividedBy(3 * safeInterval);
      case RecurrenceFrequency.SEMI_ANNUAL:
        return amt.dividedBy(6 * safeInterval);
      case RecurrenceFrequency.YEARLY:
        return amt.dividedBy(12 * safeInterval);
      default:
        return amt;
    }
  }
}
