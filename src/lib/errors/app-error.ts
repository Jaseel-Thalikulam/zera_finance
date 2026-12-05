/**
 * WealthOS - Application Error Hierarchy
 * Standardized typed errors for clean and predictable domain and API error handling.
 */

import { HttpStatus } from '@/lib/constants/http-status';
import { ResponseMessages } from '@/lib/constants/messages';

export class AppError extends Error {
  public readonly statusCode: HttpStatus;
  public readonly isOperational: boolean;
  public readonly details?: unknown;

  constructor(
    message: string,
    statusCode: HttpStatus = HttpStatus.INTERNAL_SERVER_ERROR,
    isOperational: boolean = true,
    details?: unknown
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.isOperational = isOperational;
    this.details = details;

    Error.captureStackTrace(this, this.constructor);
  }
}

export class ValidationError extends AppError {
  constructor(message: string = ResponseMessages.VALIDATION_FAILED, details?: unknown) {
    super(message, HttpStatus.BAD_REQUEST, true, details);
  }
}

export class BadRequestError extends AppError {
  constructor(message: string = 'Bad request', details?: unknown) {
    super(message, HttpStatus.BAD_REQUEST, true, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message: string = ResponseMessages.UNAUTHORIZED) {
    super(message, HttpStatus.UNAUTHORIZED, true);
  }
}

export class ForbiddenError extends AppError {
  constructor(message: string = ResponseMessages.FORBIDDEN) {
    super(message, HttpStatus.FORBIDDEN, true);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string = ResponseMessages.NOT_FOUND) {
    super(message, HttpStatus.NOT_FOUND, true);
  }
}

export class ConflictError extends AppError {
  constructor(message: string = ResponseMessages.CONFLICT) {
    super(message, HttpStatus.CONFLICT, true);
  }
}

export class FinancialIntegrityError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, HttpStatus.UNPROCESSABLE_ENTITY, true, details);
  }
}

export class RateLimitError extends AppError {
  constructor(message: string = 'Too many requests', details?: unknown) {
    super(message, HttpStatus.TOO_MANY_REQUESTS, true, details);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message: string = 'Service unavailable', details?: unknown) {
    super(message, HttpStatus.SERVICE_UNAVAILABLE, true, details);
  }
}
