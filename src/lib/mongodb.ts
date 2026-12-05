/**
 * WealthOS - MongoDB Connection & Transaction Manager
 * Implements cached singleton connection handling for Next.js and atomic transaction orchestration.
 */

import mongoose from 'mongoose';
import { config } from '@/config';
import { Logger } from '@/lib/utils/logger';

interface MongooseConnectionCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

// Augment the global scope to preserve the cached connection across hot-module reloading in Next.js
declare global {
  var mongooseCache: MongooseConnectionCache | undefined;
}

const cached: MongooseConnectionCache = global.mongooseCache || {
  conn: null,
  promise: null,
};

if (!global.mongooseCache) {
  global.mongooseCache = cached;
}

/**
 * Connects to MongoDB with connection pooling and caching.
 */
export async function connectToDatabase(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    cached.conn = mongoose;
    return cached.conn;
  }

  if (cached.conn) {
    return cached.conn;
  }

  if (!cached.promise) {
    const opts: mongoose.ConnectOptions = {
      bufferCommands: false,
      maxPoolSize: config.mongodb.maxPoolSize,
      serverSelectionTimeoutMS: config.mongodb.serverSelectionTimeoutMS,
      socketTimeoutMS: config.mongodb.socketTimeoutMS,
    };

    Logger.info('Establishing new MongoDB connection...', {
      uri: config.mongodb.uri.replace(/\/\/([^:]+):([^@]+)@/, '//$1:***@'),
    });

    cached.promise = mongoose
      .connect(config.mongodb.uri, opts)
      .then((m) => {
        Logger.info('MongoDB connected successfully');
        return m;
      })
      .catch((err) => {
        cached.promise = null;
        Logger.error('MongoDB connection failure', err);
        throw err;
      });
  }

  try {
    cached.conn = await cached.promise;
  } catch (e) {
    cached.promise = null;
    throw e;
  }

  return cached.conn;
}

/**
 * Executes a callback within a managed MongoDB transaction session.
 * Automatically commits on success or aborts on failure.
 *
 * @param callback Function executing atomic operations with the active session
 * @returns Result of the callback
 */
export async function withTransaction<T>(
  callback: (session: mongoose.ClientSession) => Promise<T>
): Promise<T> {
  const mongooseInstance = await connectToDatabase();
  const session = await mongooseInstance.startSession();

  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await callback(session);
    });
    return result;
  } catch (error) {
    Logger.error('Transaction aborted due to error', error);
    throw error;
  } finally {
    await session.endSession();
  }
}

/**
 * Disconnects from MongoDB (useful for test tear-downs or graceful process shutdowns).
 */
export async function disconnectFromDatabase(): Promise<void> {
  if (cached.conn) {
    await mongoose.disconnect();
    cached.conn = null;
    cached.promise = null;
    Logger.info('MongoDB disconnected');
  }
}
