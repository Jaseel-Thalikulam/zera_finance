/**
 * WealthOS - Authentication & Session Engine
 * Argon2id password hashing, SHA-256 session token hashing, and server-side authorization.
 */

import crypto from 'crypto';
import { cookies } from 'next/headers';
import mongoose, { Types } from 'mongoose';
import * as argon2 from '@node-rs/argon2';
import { config } from '@/config';
import { connectToDatabase, withTransaction } from '@/lib/mongodb';
import { Session, User } from '@/models';
import { ISession, IUser } from '@/types/models';
import { UnauthorizedError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { Logger } from '@/lib/utils/logger';

export interface AuthContext {
  user: IUser;
  session: ISession;
}

export class AuthService {
  /**
   * Hashes a plaintext password using Argon2id with memory-hard parameters.
   */
  public static async hashPassword(password: string): Promise<string> {
    return argon2.hash(password, {
      algorithm: 2, // Argon2id algorithm
      memoryCost: 19456, // 19 MiB
      timeCost: 2,
      outputLen: 32,
      parallelism: 1,
    });
  }

  /**
   * Verifies a candidate password against an Argon2id hash.
   */
  public static async verifyPassword(hash: string, candidate: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, candidate);
    } catch (error) {
      Logger.error('Password verification error', error);
      return false;
    }
  }

  /**
   * Generates a cryptographically secure random session token.
   */
  public static generateSessionToken(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  /**
   * Hashes a raw session token using SHA-256 for secure database storage.
   */
  public static hashSessionToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  /**
   * Creates a new session in MongoDB and returns the raw token to set in the cookie.
   */
  public static async createSession(
    userId: string | Types.ObjectId,
    metadata?: { ipAddress?: string; userAgent?: string }
  ): Promise<{ session: ISession; rawToken: string }> {
    await connectToDatabase();

    const rawToken = this.generateSessionToken();
    const tokenHash = this.hashSessionToken(rawToken);
    const expiresAt = new Date(Date.now() + config.auth.tokenExpiryHours * 60 * 60 * 1000);

    const sessionDoc = await Session.create({
      userId: new mongoose.Types.ObjectId(userId.toString()),
      tokenHash,
      expiresAt,
      lastUsedAt: new Date(),
      ipAddress: metadata?.ipAddress,
      userAgent: metadata?.userAgent,
    });

    return {
      session: sessionDoc.toObject() as ISession,
      rawToken,
    };
  }

  /**
   * Validates a raw session token, updates its lastUsedAt timestamp, and fetches the associated user.
   */
  public static async validateSession(rawToken: string): Promise<AuthContext | null> {
    if (!rawToken || typeof rawToken !== 'string' || !/^[0-9a-f]{64}$/i.test(rawToken)) {
      return null;
    }

    await connectToDatabase();

    const tokenHash = this.hashSessionToken(rawToken);
    const now = new Date();

    const sessionDoc = await Session.findOne({
      tokenHash,
      expiresAt: { $gt: now },
    });

    if (!sessionDoc || new Date(sessionDoc.expiresAt).getTime() <= now.getTime()) {
      return null;
    }

    // Refresh lastUsedAt asynchronously
    Session.updateOne(
      { _id: sessionDoc._id },
      { $set: { lastUsedAt: now } }
    ).exec().catch((err) => Logger.warn('Failed to update session lastUsedAt', { error: err }));

    const userDoc = await User.findOne({
      _id: sessionDoc.userId,
      isActive: true,
    });

    if (!userDoc) {
      return null;
    }

    return {
      session: sessionDoc.toObject() as ISession,
      user: userDoc.toObject() as IUser,
    };
  }

  /**
   * Invalidates a session by deleting it from MongoDB.
   */
  public static async invalidateSession(rawToken: string): Promise<void> {
    if (!rawToken) return;

    await connectToDatabase();
    const tokenHash = this.hashSessionToken(rawToken);
    await Session.deleteOne({ tokenHash });
  }

  /**
   * Invalidates all active sessions for a user (e.g. security reset).
   */
  public static async invalidateAllUserSessions(userId: string | Types.ObjectId): Promise<void> {
    await connectToDatabase();
    await Session.deleteMany({ userId: new mongoose.Types.ObjectId(userId.toString()) });
  }

  /**
   * Atomically rotates an active session token inside a MongoDB transaction.
   * Prevents concurrent double-rotation races and rolls back if replacement creation fails.
   */
  public static async rotateSession(
    rawToken: string,
    metadata?: { ipAddress?: string; userAgent?: string },
    options?: { skipCookie?: boolean }
  ): Promise<{ session: ISession; rawToken: string } | null> {
    if (!rawToken || typeof rawToken !== 'string' || !/^[0-9a-f]{64}$/i.test(rawToken)) {
      return null;
    }

    await connectToDatabase();
    const oldTokenHash = this.hashSessionToken(rawToken);
    const now = new Date();
    const newRawToken = this.generateSessionToken();
    const newTokenHash = this.hashSessionToken(newRawToken);
    const expiresAt = new Date(Date.now() + config.auth.tokenExpiryHours * 60 * 60 * 1000);

    const rotatedSession = await withTransaction(async (txSession) => {
      const claimedOld = await Session.findOneAndDelete(
        { tokenHash: oldTokenHash, expiresAt: { $gt: now } },
        { session: txSession }
      );
      if (!claimedOld) {
        return null;
      }

      const activeUser = await User.findOne(
        { _id: claimedOld.userId, isActive: true },
        null,
        { session: txSession }
      );
      if (!activeUser) {
        return null;
      }

      const [created] = await Session.create(
        [
          {
            userId: claimedOld.userId,
            tokenHash: newTokenHash,
            expiresAt,
            lastUsedAt: now,
            ipAddress: metadata?.ipAddress,
            userAgent: metadata?.userAgent,
          },
        ],
        { session: txSession }
      );

      return created.toObject() as ISession;
    });

    if (!rotatedSession) {
      return null;
    }

    if (!options?.skipCookie) {
      await this.setSessionCookie(newRawToken, rotatedSession.expiresAt);
    }

    return {
      session: rotatedSession,
      rawToken: newRawToken,
    };
  }

  /**
   * Sets the HttpOnly session cookie on the current HTTP response.
   */
  public static async setSessionCookie(rawToken: string, expiresAt: Date): Promise<void> {
    const cookieStore = await cookies();
    cookieStore.set(config.auth.sessionCookieName, rawToken, {
      httpOnly: true,
      secure: config.isProduction,
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
    });
  }

  /**
   * Clears the session cookie.
   */
  public static async clearSessionCookie(): Promise<void> {
    const cookieStore = await cookies();
    cookieStore.set(config.auth.sessionCookieName, '', {
      httpOnly: true,
      secure: config.isProduction,
      sameSite: 'lax',
      path: '/',
      expires: new Date(0),
    });
  }

  /**
   * Retrieves the current authenticated user and session from incoming cookies.
   */
  public static async getCurrentUser(): Promise<AuthContext | null> {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get(config.auth.sessionCookieName);

    if (!sessionCookie || !sessionCookie.value) {
      return null;
    }

    return this.validateSession(sessionCookie.value);
  }

  /**
   * Enforces server-side authentication. Throws UnauthorizedError if unauthenticated.
   * Derives verified user identity from the session.
   */
  public static async requireAuth(): Promise<AuthContext> {
    const authContext = await this.getCurrentUser();

    if (!authContext) {
      throw new UnauthorizedError(ResponseMessages.AUTH_SESSION_EXPIRED);
    }

    return authContext;
  }
}
