/**
 * WealthOS - Environment & Application Configuration (Phase 8.17)
 * Validates and exposes type-safe application configuration and production readiness checks.
 * Never logs or exposes secret values.
 */

import { z } from 'zod';
import { Currency } from '@/types/enums';

const DEV_FALLBACK_SESSION_SECRET =
  'wealthos_super_secret_development_key_minimum_32_chars_12345';

const emptyStringToUndefined = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.string().default('3000'),
  MONGODB_URI: z
    .string()
    .min(1, 'MONGODB_URI is required')
    .default('mongodb://localhost:27017/wealthos'),
  SESSION_SECRET: z.preprocess(emptyStringToUndefined, z.string().min(32).optional()),
  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET must be at least 32 characters long for security')
    .default(DEV_FALLBACK_SESSION_SECRET),
  DEFAULT_CURRENCY: z.nativeEnum(Currency).default(Currency.INR),
  DEFAULT_TIMEZONE: z.string().default('Asia/Kolkata'),
  CRON_SECRET: z.preprocess(emptyStringToUndefined, z.string().min(16).optional()),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error('Invalid environment variables:', parsedEnv.error.format());
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PHASE !== 'phase-production-build'
  ) {
    throw new Error('Invalid environment configuration in production');
  }
}

export const env = parsedEnv.success ? parsedEnv.data : envSchema.parse({});

export interface ProductionEnvAuditResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  checks: {
    mongodbConfigured: boolean;
    sessionSecretStrong: boolean;
    cronSecretConfigured: boolean;
    s3StorageConfigured: boolean;
    malwareScannerConfigured: boolean;
    aiExecutionDisabled: boolean;
    unscannedUploadsBlocked: boolean;
  };
}

/**
 * Audits environment readiness for production deployment without exposing any secret values.
 */
export function validateProductionEnvironment(
  rawEnv: Record<string, string | undefined> = process.env
): ProductionEnvAuditResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const mongoUri = rawEnv.MONGODB_URI?.trim() || '';
  const mongodbConfigured =
    mongoUri.length > 0 && !mongoUri.includes('localhost:27017/wealthos');
  if (!mongoUri) {
    errors.push('MONGODB_URI is missing.');
  } else if (mongoUri.includes('localhost') || mongoUri.includes('127.0.0.1')) {
    warnings.push('MONGODB_URI points to localhost; use MongoDB Atlas/managed replica set in production.');
  }

  const sessionSecret = rawEnv.SESSION_SECRET?.trim() || rawEnv.JWT_SECRET?.trim() || '';
  const sessionSecretStrong =
    sessionSecret.length >= 32 && sessionSecret !== DEV_FALLBACK_SESSION_SECRET;
  if (!sessionSecretStrong) {
    errors.push(
      'SESSION_SECRET (or JWT_SECRET) must be explicitly set to a unique >=32-character secret in production.'
    );
  }

  const cronSecret = rawEnv.CRON_SECRET?.trim() || '';
  const cronSecretConfigured = cronSecret.length >= 16;
  if (!cronSecretConfigured) {
    errors.push('CRON_SECRET (>=16 chars) is required for protected maintenance & health endpoints.');
  }

  const s3Configured = Boolean(
    rawEnv.AI_FILE_S3_ENDPOINT?.trim() &&
    rawEnv.AI_FILE_S3_BUCKET?.trim() &&
    rawEnv.AI_FILE_S3_ACCESS_KEY_ID?.trim() &&
    rawEnv.AI_FILE_S3_SECRET_ACCESS_KEY?.trim()
  );
  if (rawEnv.AI_FILE_STORAGE_BACKEND?.trim().toLowerCase() === 's3' && !s3Configured) {
    errors.push('AI_FILE_STORAGE_BACKEND=s3 requires all AI_FILE_S3_* variables.');
  } else if (!s3Configured) {
    warnings.push('AI_FILE_S3_* not configured; using single-instance LocalIsolatedFileStorage.');
  }

  const malwareScannerConfigured = Boolean(rawEnv.AI_MALWARE_SCANNER_URL?.trim());
  if (!malwareScannerConfigured) {
    warnings.push('AI_MALWARE_SCANNER_URL is unset; fail-closed DefaultMalwareScanner is active.');
  }

  const unscannedUploadsBlocked = rawEnv.AI_FILE_ALLOW_UNSCANNED_UPLOADS !== 'true';
  if (!unscannedUploadsBlocked) {
    errors.push('AI_FILE_ALLOW_UNSCANNED_UPLOADS=true is forbidden in production.');
  }

  const aiExecutionDisabled = rawEnv.AI_ACTION_EXECUTION_ENABLED !== 'true';
  if (!aiExecutionDisabled) {
    warnings.push('AI_ACTION_EXECUTION_ENABLED=true enables autonomous approved ledger mutations.');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    checks: {
      mongodbConfigured,
      sessionSecretStrong,
      cronSecretConfigured,
      s3StorageConfigured: s3Configured,
      malwareScannerConfigured,
      aiExecutionDisabled,
      unscannedUploadsBlocked,
    },
  };
}

export const config = {
  isProduction: env.NODE_ENV === 'production',
  isDevelopment: env.NODE_ENV === 'development',
  isTest: env.NODE_ENV === 'test',
  mongodb: {
    uri: env.MONGODB_URI,
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
  },
  auth: {
    jwtSecret: env.SESSION_SECRET || env.JWT_SECRET,
    sessionCookieName: 'wealthos_session',
    tokenExpiryHours: 24 * 7, // 7 days
  },
  app: {
    defaultCurrency: env.DEFAULT_CURRENCY,
    defaultTimezone: env.DEFAULT_TIMEZONE,
  },
  cron: {
    secret: env.CRON_SECRET,
  },
  ai: {
    defaultGeminiModel: 'gemini-3.5-flash-lite',
  },
} as const;
