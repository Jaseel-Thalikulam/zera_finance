/**
 * WealthOS - User Request Validators
 * Zod schemas for user registration, authentication, and profile updates.
 */

import { z } from 'zod';
import { Currency } from '@/types/enums';
import { SYSTEM_DEFAULTS } from '@/lib/constants';

export const RegisterUserSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters long')
    .max(100, 'Name cannot exceed 100 characters'),
  email: z
    .string()
    .trim()
    .email('Please provide a valid email address')
    .toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .regex(/[0-9]/, 'Password must contain at least one number')
    .regex(/[^a-zA-Z0-9]/, 'Password must contain at least one special character'),
  currency: z.nativeEnum(Currency).default(SYSTEM_DEFAULTS.DEFAULT_CURRENCY),
  timezone: z.string().trim().default(SYSTEM_DEFAULTS.DEFAULT_TIMEZONE),
});

export const LoginUserSchema = z.object({
  email: z
    .string()
    .trim()
    .email('Please provide a valid email address')
    .toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

export const UpdateUserProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters long')
    .max(100, 'Name cannot exceed 100 characters')
    .optional(),
  currency: z.nativeEnum(Currency).optional(),
  timezone: z.string().trim().optional(),
});

export type RegisterUserInput = z.infer<typeof RegisterUserSchema>;
export type LoginUserInput = z.infer<typeof LoginUserSchema>;
export type UpdateUserProfileInput = z.infer<typeof UpdateUserProfileSchema>;
