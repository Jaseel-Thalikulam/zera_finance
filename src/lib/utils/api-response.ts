/**
 * WealthOS - Standardized API Response Utilities
 * Generates consistent JSON envelopes across all API route handlers.
 */

import { NextResponse } from 'next/server';
import { HttpStatus } from '@/lib/constants/http-status';
import { AppError } from '@/lib/errors/app-error';

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
    [key: string]: unknown;
  };
}

export class ApiResponseHandler {
  /**
   * Generates a successful JSON response.
   */
  public static success<T>(
    data: T,
    statusCode: HttpStatus = HttpStatus.OK,
    meta?: ApiResponse<T>['meta']
  ): NextResponse<ApiResponse<T>> {
    const payload: ApiResponse<T> = {
      success: true,
      data,
      ...(meta ? { meta } : {}),
    };

    return NextResponse.json(payload, { status: statusCode });
  }

  /**
   * Generates a 201 Created JSON response.
   */
  public static created<T>(
    data: T,
    meta?: ApiResponse<T>['meta']
  ): NextResponse<ApiResponse<T>> {
    return this.success(data, HttpStatus.CREATED, meta);
  }

  /**
   * Generates an error JSON response.
   */
  public static error(
    error: Error | AppError | unknown,
    fallbackMessage: string = 'An unexpected error occurred'
  ): NextResponse<ApiResponse<null>> {
    if (error instanceof AppError) {
      const headers: Record<string, string> = {};
      if (
        error.statusCode === HttpStatus.TOO_MANY_REQUESTS &&
        error.details &&
        typeof error.details === 'object' &&
        'retryAfterSeconds' in error.details &&
        typeof (error.details as { retryAfterSeconds?: unknown }).retryAfterSeconds === 'number'
      ) {
        const retrySec = (error.details as { retryAfterSeconds: number }).retryAfterSeconds;
        if (retrySec > 0) {
          headers['Retry-After'] = String(retrySec);
        }
      }

      return NextResponse.json(
        {
          success: false,
          error: {
            code: error.name,
            message: error.message,
            details: error.details,
          },
        },
        { status: error.statusCode, ...(Object.keys(headers).length > 0 ? { headers } : {}) }
      );
    }

    if (error instanceof Error) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'InternalServerError',
            message: process.env.NODE_ENV === 'production' ? fallbackMessage : error.message,
          },
        },
        { status: HttpStatus.INTERNAL_SERVER_ERROR }
      );
    }

    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'UnknownError',
          message: fallbackMessage,
        },
      },
      { status: HttpStatus.INTERNAL_SERVER_ERROR }
    );
  }
}
