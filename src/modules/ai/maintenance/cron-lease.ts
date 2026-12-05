/**
 * WealthOS - Ownership-Fenced Cron Lease Manager (Phase 8.17.1)
 * Prevents concurrent cron runs and prevents expired/stalled jobs from releasing
 * a newer execution's active lease.
 */

import mongoose from 'mongoose';
import { AIRateLimitWindow } from '@/models';

const MAINTENANCE_LOCK_USER_ID = new mongoose.Types.ObjectId('000000000000000000000000');

export async function acquireMaintenanceLease(
  lockKey: string,
  ownerToken: string,
  ttlMs: number = 5 * 60 * 1000,
  now: Date = new Date()
): Promise<boolean> {
  const leaseUntil = new Date(now.getTime() + ttlMs);
  const res = await AIRateLimitWindow.findOneAndUpdate(
    {
      userId: MAINTENANCE_LOCK_USER_ID,
      windowKey: lockKey,
      $or: [{ count: 0 }, { expiresAt: { $lte: now } }],
    },
    {
      $set: { count: 1, ownerToken, expiresAt: leaseUntil },
      $setOnInsert: { userId: MAINTENANCE_LOCK_USER_ID, windowKey: lockKey },
    },
    { upsert: true, returnDocument: 'after' }
  ).catch((err: unknown) => {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? (err as { code?: number }).code
        : undefined;
    if (code === 11000) return null;
    throw err;
  });

  return Boolean(res && res.ownerToken === ownerToken);
}

export async function releaseMaintenanceLease(
  lockKey: string,
  ownerToken: string
): Promise<boolean> {
  const res = await AIRateLimitWindow.updateOne(
    {
      userId: MAINTENANCE_LOCK_USER_ID,
      windowKey: lockKey,
      ownerToken,
    },
    { $set: { count: 0, ownerToken: null } }
  );
  return (res.modifiedCount ?? 0) > 0;
}
