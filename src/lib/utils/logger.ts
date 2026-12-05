/**
 * WealthOS - Centralized Structured Logger
 * Provides structured JSON logging and sanitizes sensitive financial and auth parameters.
 */

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogContext {
  userId?: string;
  requestId?: string;
  action?: string;
  entityType?: string;
  [key: string]: unknown;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'rawtoken',
  'sessiontoken',
  'tokenhash',
  'secret',
  'secretkey',
  'privatekey',
  'apikey',
  'openai_api_key',
  'gemini_api_key',
  'x-api-key',
  'cookie',
  'authorization',
  'credential',
  'pin',
  'cvv',
  'pan',
  'accountnumber',
]);

function redactSecretPatterns(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/sk-[A-Za-z0-9_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]');
}

function sanitize(data: unknown): unknown {
  if (data === null || data === undefined) {
    return data;
  }

  if (typeof data === 'string') {
    return redactSecretPatterns(data);
  }

  if (typeof data !== 'object') {
    return data;
  }

  if (Array.isArray(data)) {
    return data.map(sanitize);
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      sanitized[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      sanitized[key] = sanitize(value);
    } else if (typeof value === 'string') {
      sanitized[key] = redactSecretPatterns(value);
    } else {
      sanitized[key] = value;
    }
  }

  return sanitized;
}

export class Logger {
  private static format(level: LogLevel, message: string, context?: LogContext): string {
    const timestamp = new Date().toISOString();
    const logObject = {
      timestamp,
      level,
      message,
      ...(context ? { context: sanitize(context) } : {}),
    };

    return JSON.stringify(logObject);
  }

  public static debug(message: string, context?: LogContext): void {
    if (process.env.NODE_ENV !== 'production') {
      console.debug(this.format('debug', message, context));
    }
  }

  public static info(message: string, context?: LogContext): void {
    console.info(this.format('info', message, context));
  }

  public static warn(message: string, context?: LogContext): void {
    console.warn(this.format('warn', message, context));
  }

  public static error(message: string, error?: unknown, context?: LogContext): void {
    const errorDetails =
      error instanceof Error
        ? { name: error.name, message: error.message, stack: error.stack }
        : error;

    console.error(
      this.format('error', message, {
        ...context,
        error: errorDetails,
      })
    );
  }
}
