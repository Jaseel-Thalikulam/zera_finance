'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { Eye, EyeOff, Loader2, Lock, Mail, AlertCircle, Fingerprint } from 'lucide-react';
import { startAuthentication } from '@simplewebauthn/browser';
import { LoginUserInput } from '@/lib/validators';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectPath = searchParams.get('redirect') || '/dashboard';

  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [biometricsSupported, setBiometricsSupported] = useState(false);
  const [isBiometricLoading, setIsBiometricLoading] = useState(false);

  useEffect(() => {
    let active = true;
    async function detectBiometrics() {
      if (
        typeof window === 'undefined' ||
        typeof window.PublicKeyCredential === 'undefined' ||
        typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function'
      ) {
        return;
      }
      try {
        const available =
          await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
        if (active) setBiometricsSupported(available);
      } catch {
        if (active) setBiometricsSupported(false);
      }
    }
    void detectBiometrics();
    return () => {
      active = false;
    };
  }, []);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<LoginUserInput>({
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const handleBiometricLogin = async () => {
    setIsBiometricLoading(true);
    setServerError(null);

    try {
      const typedEmail = getValues('email')?.trim();
      const optRes = await fetch('/api/v1/auth/webauthn/login/options', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(typedEmail ? { email: typedEmail } : {}),
      });
      const optJson = await optRes.json();

      if (!optRes.ok || !optJson.success) {
        setServerError(optJson?.error?.message || 'Unable to start biometric login.');
        return;
      }

      const authResponse = await startAuthentication({
        optionsJSON: optJson.data,
      });

      const verifyRes = await fetch('/api/v1/auth/webauthn/login/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: authResponse }),
      });
      const verifyJson = await verifyRes.json();

      if (!verifyRes.ok || !verifyJson.success) {
        setServerError(verifyJson?.error?.message || 'Biometric sign-in failed.');
        return;
      }

      router.push(redirectPath);
      router.refresh();
    } catch (error) {
      const errName = error instanceof Error ? error.name : '';
      if (errName === 'NotAllowedError') {
        setServerError('Biometric prompt was cancelled or timed out. Please try again or use your password.');
      } else if (errName === 'NotSupportedError') {
        setServerError('Biometric sign-in is not supported on this browser.');
      } else {
        setServerError(
          error instanceof Error
            ? error.message
            : 'Unable to complete biometric sign-in. Please use your password.'
        );
      }
    } finally {
      setIsBiometricLoading(false);
    }
  };

  const onSubmit = async (data: LoginUserInput) => {
    setIsLoading(true);
    setServerError(null);

    try {
      const response = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        setServerError(result?.error?.message || 'Invalid email or password. Please try again.');
        return;
      }

      // Successful login
      router.push(redirectPath);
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
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Welcome back</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
          Access your unified financial ledger and wealth position
        </p>
      </div>

      {serverError && (
        <div className="mb-6 p-4 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 text-sm flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-rose-500 dark:text-rose-400 flex-shrink-0 mt-0.5" />
          <div className="flex-1 leading-relaxed">{serverError}</div>
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        {/* Email Field */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
            Email Address
          </label>
          <div className="relative">
            <Mail className="w-5 h-5 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="email"
              placeholder="you@domain.com"
              autoComplete="email"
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
            <p className="text-rose-600 dark:text-rose-400 text-xs mt-1.5">{errors.email.message}</p>
          )}
        </div>

        {/* Password Field */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
            Password
          </label>
          <div className="relative">
            <Lock className="w-5 h-5 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type={showPassword ? 'text' : 'password'}
              placeholder="••••••••"
              autoComplete="current-password"
              disabled={isLoading}
              {...register('password', {
                required: 'Password is required',
              })}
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
            <p className="text-rose-600 dark:text-rose-400 text-xs mt-1.5">{errors.password.message}</p>
          )}
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          disabled={isLoading || isBiometricLoading}
          className="w-full mt-2 bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-semibold py-2.5 px-4 rounded-xl shadow-md shadow-blue-600/20 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2 focus:ring-offset-white dark:focus:ring-offset-slate-900 transition-all duration-150 disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Authenticating...</span>
            </>
          ) : (
            <span>Sign In to WealthOS</span>
          )}
        </button>
      </form>

      {biometricsSupported && (
        <div className="mt-4 space-y-3">
          <div className="relative flex items-center justify-center">
            <div className="w-full border-t border-slate-200 dark:border-slate-800" />
            <span className="bg-white dark:bg-slate-900 px-3 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              or
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleBiometricLogin()}
            disabled={isLoading || isBiometricLoading}
            className="w-full min-h-[44px] bg-slate-50 hover:bg-blue-50 dark:bg-slate-950/70 dark:hover:bg-blue-500/15 border border-slate-200 hover:border-blue-300 dark:border-slate-700 dark:hover:border-blue-500/40 text-slate-800 hover:text-blue-700 dark:text-slate-100 dark:hover:text-blue-300 font-semibold py-2.5 px-4 rounded-xl transition-all duration-150 disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
          >
            {isBiometricLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
                <span>Verifying Biometrics…</span>
              </>
            ) : (
              <>
                <Fingerprint className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                <span>Sign in with Biometrics</span>
              </>
            )}
          </button>
        </div>
      )}

      <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800/80 text-center">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Don&apos;t have an account yet?{' '}
          <Link
            href="/register"
            className="text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 font-semibold transition-colors"
          >
            Create account
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="text-center p-8 text-slate-400">Loading WealthOS...</div>}>
      <LoginForm />
    </Suspense>
  );
}
