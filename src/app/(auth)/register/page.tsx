'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { Eye, EyeOff, Loader2, Lock, Mail, User, AlertCircle, CheckCircle2 } from 'lucide-react';
import { Currency } from '@/types/enums';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface RegisterFormData {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
  currency: Currency;
  timezone: string;
}

export default function RegisterPage() {
  const router = useRouter();

  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [passwordValue, setPasswordValue] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterFormData>({
    defaultValues: {
      name: '',
      email: '',
      password: '',
      confirmPassword: '',
      currency: Currency.INR,
      timezone: 'Asia/Kolkata',
    },
  });

  const passwordRegister = register('password', {
    required: 'Password is required',
    minLength: { value: 8, message: 'Password must be at least 8 characters' },
    validate: {
      hasNumber: (v) => /[0-9]/.test(v) || 'Must contain at least one number',
      hasSpecial: (v) => /[^a-zA-Z0-9]/.test(v) || 'Must contain at least one special character',
    },
  });

  // Password requirement checks
  const hasMinLength = passwordValue.length >= 8;
  const hasNumber = /[0-9]/.test(passwordValue);
  const hasSpecial = /[^a-zA-Z0-9]/.test(passwordValue);

  const onSubmit = async (data: RegisterFormData) => {
    setIsLoading(true);
    setServerError(null);

    try {
      const response = await fetch('/api/v1/auth/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: data.name,
          email: data.email,
          password: data.password,
          currency: data.currency,
          timezone: data.timezone,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        setServerError(result?.error?.message || 'Registration failed. Please review the details.');
        return;
      }

      // Successful registration & session creation
      router.push('/dashboard');
      router.refresh();
    } catch {
      setServerError('A network error occurred. Please check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
      <div className="bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl shadow-slate-200/60 dark:shadow-black/40 backdrop-blur-xl">
        <div className="text-center mb-8">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Create your account</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
              Establish your personal financial fortress on WealthOS
            </p>
        </div>

        {serverError && (
            <div className="mb-6 p-4 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 text-sm flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-rose-500 dark:text-rose-400 flex-shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">{serverError}</div>
            </div>
      )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              {/* Name Field */}
              <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="w-5 h-5 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="e.g. Rahul Sharma"
                      disabled={isLoading}
                      {...register('name', {
                        required: 'Name is required',
                        minLength: { value: 2, message: 'Name must be at least 2 characters' },
                        maxLength: { value: 100, message: 'Name cannot exceed 100 characters' },
                      })}
                      className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-300 dark:border-slate-800 focus:border-blue-600 dark:focus:border-blue-500 focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-500 rounded-xl pl-11 pr-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 transition-colors duration-150 disabled:opacity-50"
                    />
                  </div>
                  {errors.name && (
            <p className="text-rose-600 dark:text-rose-400 text-xs mt-1">{errors.name.message}</p>
                  )}
              </div>

              {/* Email Field */}
              <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-5 h-5 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      placeholder="you@domain.com"
                      disabled={isLoading}
                      {...register('email', {
                        required: 'Email is required',
                        pattern: {
                          value: /^\S+@\S+\.\S+$/,
                          message: 'Please enter a valid email address',
                        },
                      })}
                      className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-300 dark:border-slate-800 focus:border-blue-600 dark:focus:border-blue-500 focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-500 rounded-xl pl-11 pr-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 transition-colors duration-150 disabled:opacity-50"
                    />
                  </div>
                  {errors.email && (
            <p className="text-rose-600 dark:text-rose-400 text-xs mt-1">{errors.email.message}</p>
                  )}
              </div>

              {/* Primary Currency & Timezone Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                        Base Currency
                      </label>
                      <CustomSelect
                        disabled={isLoading}
                        {...register('currency')}
                        className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-300 dark:border-slate-800 focus:border-blue-600 dark:focus:border-blue-500 focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-500 rounded-xl px-3 py-2.5 text-sm text-slate-900 dark:text-white transition-colors duration-150 disabled:opacity-50"
                      >
                        <option value={Currency.INR}>INR (₹) - India</option>
                        <option value={Currency.USD}>USD ($) - US</option>
                        <option value={Currency.EUR}>EUR (€) - Eurozone</option>
                        <option value={Currency.GBP}>GBP (£) - UK</option>
                        <option value={Currency.AED}>AED (د.إ) - UAE</option>
                        <option value={Currency.SGD}>SGD (S$) - Singapore</option>
                      </CustomSelect>
                  </div>

                  <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                        Timezone
                      </label>
                      <CustomSelect
                        disabled={isLoading}
                        {...register('timezone')}
                        className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-300 dark:border-slate-800 focus:border-blue-600 dark:focus:border-blue-500 focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-500 rounded-xl px-3 py-2.5 text-sm text-slate-900 dark:text-white transition-colors duration-150 disabled:opacity-50"
                      >
                        <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                        <option value="Asia/Dubai">Asia/Dubai (GST)</option>
                        <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
                        <option value="Europe/London">Europe/London (GMT/BST)</option>
                        <option value="America/New_York">America/New_York (EST)</option>
                        <option value="America/Los_Angeles">America/Los_Angeles (PST)</option>
                      </CustomSelect>
                  </div>
                </div>

                {/* Password Field */}
                <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="w-5 h-5 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        placeholder="••••••••"
                        disabled={isLoading}
                        {...passwordRegister}
                        onChange={(e) => {
                          passwordRegister.onChange(e);
                          setPasswordValue(e.target.value);
                        }}
                        className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-300 dark:border-slate-800 focus:border-blue-600 dark:focus:border-blue-500 focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-500 rounded-xl pl-11 pr-11 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 transition-colors duration-150 disabled:opacity-50"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 focus:outline-none transition-colors"
                        tabIndex={-1}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                      </button>
                    </div>
                    {errors.password && (
            <p className="text-rose-600 dark:text-rose-400 text-xs mt-1">{errors.password.message}</p>
                    )}

                    {/* Password Requirements Checklist */}
                        <div className="mt-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800/60 space-y-1.5 text-xs">
                          <div className={`flex items-center gap-2 ${hasMinLength ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>At least 8 characters</span>
                          </div>
                            <div className={`flex items-center gap-2 ${hasNumber ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>At least one number</span>
                            </div>
                              <div className={`flex items-center gap-2 ${hasSpecial ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>At least one special character</span>
                              </div>
                            </div>
                          </div>

                          {/* Confirm Password Field */}
                          <div>
                              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5">
                                Confirm Password
                              </label>
                              <div className="relative">
                                <Lock className="w-5 h-5 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                                <input
                                  type={showPassword ? 'text' : 'password'}
                                  placeholder="••••••••"
                                  disabled={isLoading}
                                  {...register('confirmPassword', {
                                    required: 'Please confirm your password',
                                    validate: (val) => val === passwordValue || 'Passwords do not match',
                                  })}
                                  className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-300 dark:border-slate-800 focus:border-blue-600 dark:focus:border-blue-500 focus:ring-1 focus:ring-blue-600 dark:focus:ring-blue-500 rounded-xl pl-11 pr-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 transition-colors duration-150 disabled:opacity-50"
                                />
                              </div>
                              {errors.confirmPassword && (
            <p className="text-rose-600 dark:text-rose-400 text-xs mt-1">{errors.confirmPassword.message}</p>
                              )}
                          </div>

                          {/* Submit Button */}
                          <button
                            type="submit"
                            disabled={isLoading}
                            className="w-full mt-4 bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-semibold py-2.5 px-4 rounded-xl shadow-md shadow-blue-600/20 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 focus:ring-offset-white dark:focus:ring-offset-slate-900 transition-all duration-150 disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                          >
                            {isLoading ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Creating your account...</span>
                              </>
                            ) : (
                              <span>Create WealthOS Account</span>
                            )}
                          </button>
                        </form>

                            <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800/80 text-center">
                              <p className="text-sm text-slate-600 dark:text-slate-400">
                                Already have an account?{' '}
                                <Link
                                  href="/login"
                                  className="text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 font-semibold transition-colors"
                                >
                                  Sign in
                                </Link>
                              </p>
                            </div>
                        </div>
                        );
}
