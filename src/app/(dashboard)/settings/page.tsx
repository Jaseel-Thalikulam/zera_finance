'use client';

import React, { useEffect, useState } from 'react';
import {
  Sun,
  Moon,
  Monitor,
  ShieldCheck,
  User,
  Cpu,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Fingerprint,
  Trash2,
  Loader2,
} from 'lucide-react';
import { startRegistration } from '@simplewebauthn/browser';
import { useTheme, ThemePreference } from '@/components/theme/ThemeProvider';

interface UserProfile {
  id: string;
  name: string;
  email: string;
  currency: string;
  timezone: string;
}

interface ProviderInfo {
  provider: string;
  label?: string;
  configured: boolean;
  defaultModel: string;
}

interface DiagnosticsInfo {
  storage?: { backend: string; multiInstanceReady: boolean };
  malwareScanner?: { configured: boolean; mode: string };
  aiActionExecutionEnabled?: boolean;
  realtimeReady?: boolean;
  embeddingReady?: boolean;
}

interface UsageSummaryInfo {
  plan: {
    tier: string;
    maxRequestsPerMinute: number;
    maxRequestsPerDay: number;
    maxDailyTokens: number;
  };
  rateLimits: {
    minuteUsed: number;
    minuteLimit: number;
    dayUsed: number;
    dayLimit: number;
    dailyTokensUsed?: number;
    dailyTokensLimit?: number;
  };
  last30Days: {
    totalRequests: number;
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
    estimatedCostUsd: string | null;
  };
  recentFailures: Array<{
    provider: string;
    modelName: string;
    status: string;
    errorClassification: string | null;
    requestType: string;
    createdAt: string;
  }>;
}

interface BiometricCredentialItem {
  id: string;
  deviceName: string;
  transports?: string[];
  createdAt: string;
}

export default function SettingsPage() {
  const { preference, resolvedTheme, setTheme } = useTheme();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsInfo | null>(null);
  const [usageSummary, setUsageSummary] = useState<UsageSummaryInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [biometricsSupported, setBiometricsSupported] = useState(false);
  const [credentials, setCredentials] = useState<BiometricCredentialItem[]>([]);
  const [biometricLoading, setBiometricLoading] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [biometricMessage, setBiometricMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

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

    async function loadSettingsData() {
      try {
        const [meRes, aiRes, usageRes, credsRes] = await Promise.all([
          fetch('/api/v1/auth/me'),
          fetch('/api/v1/ai/chat'),
          fetch('/api/v1/ai/usage'),
          fetch('/api/v1/auth/webauthn/credentials'),
        ]);

        if (!active) return;

        if (meRes.ok) {
          const meJson = await meRes.json();
          if (meJson.success && meJson.data?.user) {
            setProfile(meJson.data.user);
          }
        }
        if (aiRes.ok) {
          const aiJson = await aiRes.json();
          if (aiJson.success && Array.isArray(aiJson.data?.catalog)) {
            setProviders(aiJson.data.catalog);
          }
          if (aiJson.success && aiJson.data?.diagnostics) {
            setDiagnostics(aiJson.data.diagnostics);
          }
        }
        if (usageRes.ok) {
          const usageJson = await usageRes.json();
          if (usageJson.success && usageJson.data?.usage) {
            setUsageSummary(usageJson.data.usage);
          }
          if (usageJson.success && usageJson.data?.readiness) {
            setDiagnostics((prev) => ({ ...prev, ...usageJson.data.readiness }));
          }
        }
        if (credsRes.ok) {
          const credsJson = await credsRes.json();
          if (credsJson.success && Array.isArray(credsJson.data?.credentials)) {
            setCredentials(credsJson.data.credentials);
          }
        }
      } catch {
        // Non-fatal: page still displays theme and security defaults
      } finally {
        if (active) setLoading(false);
      }
    }
    loadSettingsData();
    return () => {
      active = false;
    };
  }, []);

  const refreshCredentials = async () => {
    try {
      const res = await fetch('/api/v1/auth/webauthn/credentials');
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data?.credentials)) {
          setCredentials(json.data.credentials);
        }
      }
    } catch {
      // Non-fatal
    }
  };

  const handleEnableBiometric = async () => {
    setBiometricLoading(true);
    setBiometricMessage(null);
    try {
      const optRes = await fetch('/api/v1/auth/webauthn/register/options', {
        method: 'POST',
      });
      const optJson = await optRes.json();
      if (!optRes.ok || !optJson.success) {
        throw new Error(optJson?.error?.message || 'Unable to start biometric registration.');
      }

      const registrationResponse = await startRegistration({
        optionsJSON: optJson.data,
      });

      const verifyRes = await fetch('/api/v1/auth/webauthn/register/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: registrationResponse }),
      });
      const verifyJson = await verifyRes.json();
      if (!verifyRes.ok || !verifyJson.success) {
        throw new Error(verifyJson?.error?.message || 'Biometric verification failed.');
      }

      await refreshCredentials();
      setBiometricMessage({
        type: 'success',
        text: 'Biometric login enabled for this device.',
      });
    } catch (error) {
      const errName = error instanceof Error ? error.name : '';
      if (errName === 'NotAllowedError') {
        setBiometricMessage({
          type: 'error',
          text: 'Biometric setup was cancelled or timed out.',
        });
      } else if (errName === 'InvalidStateError') {
        setBiometricMessage({
          type: 'error',
          text: 'This device is already registered for biometric login.',
        });
      } else {
        setBiometricMessage({
          type: 'error',
          text: error instanceof Error ? error.message : 'Unable to register biometric device.',
        });
      }
    } finally {
      setBiometricLoading(false);
    }
  };

  const handleRevokeCredential = async (id: string) => {
    setRevokingId(id);
    setBiometricMessage(null);
    try {
      const res = await fetch(`/api/v1/auth/webauthn/credentials?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to revoke biometric device.');
      }
      setCredentials((prev) => prev.filter((item) => item.id !== id));
      setBiometricMessage({
        type: 'success',
        text: 'Biometric device removed.',
      });
    } catch (error) {
      setBiometricMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Unable to revoke biometric device.',
      });
    } finally {
      setRevokingId(null);
    }
  };

  const themeOptions: Array<{
    value: ThemePreference;
    label: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
      {
        value: 'light',
        label: 'Light',
        description: 'Clean white & cool grey workspace with high-contrast blue accents',
        icon: Sun,
      },
      {
        value: 'dark',
        label: 'Dark',
        description: 'Deep navy & slate workspace tuned for low-light focus',
        icon: Moon,
      },
      {
        value: 'system',
        label: 'System',
        description: 'Follows your operating system appearance preference',
        icon: Monitor,
      },
    ];

  return (
    <div className="px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-5xl mx-auto space-y-6 sm:space-y-8 w-full min-w-0">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-5">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Workspace Settings
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
          Manage appearance, account preferences, AI readiness, and financial safety controls
        </p>
      </div>

      {/* Appearance & Theme */}
      <section
        aria-labelledby="settings-theme-heading"
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 shadow-xs space-y-4"
      >
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2
              id="settings-theme-heading"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              Appearance & Theme
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Active theme:{' '}
              <span className="font-semibold text-blue-600 dark:text-blue-400 capitalize">
                {resolvedTheme}
              </span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {themeOptions.map((option) => {
            const Icon = option.icon;
            const selected = preference === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setTheme(option.value)}
                aria-pressed={selected}
                className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${selected
                  ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-500/15 dark:border-blue-500 shadow-xs'
                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40'
                  }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Icon
                      className={`w-4 h-4 ${selected
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-slate-500 dark:text-slate-400'
                        }`}
                    />
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      {option.label}
                    </span>
                  </div>
                  {selected && (
                    <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  )}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {option.description}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Account Profile */}
      <section
        aria-labelledby="settings-profile-heading"
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 shadow-xs space-y-4"
      >
        <div className="flex items-center gap-2">
          <User className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h2
            id="settings-profile-heading"
            className="text-base font-semibold text-slate-900 dark:text-white"
          >
            Account Profile
          </h2>
        </div>

        {loading && !profile ? (
          <div className="h-20 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : profile ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Full Name
              </span>
              <span className="mt-1 block font-medium text-slate-900 dark:text-white">
                {profile.name}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Email Address
              </span>
              <span className="mt-1 block font-medium text-slate-900 dark:text-white">
                {profile.email}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Base Currency
              </span>
              <span className="mt-1 block font-mono font-medium text-slate-900 dark:text-white">
                {profile.currency}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Timezone
              </span>
              <span className="mt-1 block font-mono font-medium text-slate-900 dark:text-white">
                {profile.timezone}
              </span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Profile details are unavailable right now.
          </p>
        )}
      </section>

      {/* AI Provider & Financial Safety */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section
          aria-labelledby="settings-ai-heading"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2
              id="settings-ai-heading"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              AI Providers
            </h2>
          </div>

          <div className="space-y-2.5">
            {providers.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No provider metadata loaded yet.
              </p>
            ) : (
              providers.map((p) => (
                <div
                  key={p.provider}
                  className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {p.provider}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      {p.defaultModel}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full ${p.configured
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                      : 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                      }`}
                  >
                    {p.configured ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Configured
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5" /> Not Configured
                      </>
                    )}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>

        <section
          aria-labelledby="settings-security-heading"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 shadow-xs space-y-4"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2
              id="settings-security-heading"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              Security & AI Safeguards
            </h2>
          </div>

          <ul className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
            <li className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
              <Lock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <span>
                <strong className="text-slate-900 dark:text-white">Proposal-Only AI Execution:</strong>{' '}
                Autonomous ledger mutations remain disabled unless explicitly enabled and approved per action.
              </span>
            </li>
            <li className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <span>
                <strong className="text-slate-900 dark:text-white">Fail-Closed File Intelligence:</strong>{' '}
                Uploaded statements require verified malware scanning before extraction or AI indexing.
              </span>
            </li>
            {diagnostics && (
              <li className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
                <Cpu className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-900 dark:text-white">Infrastructure Mode:</strong>{' '}
                  Storage <code className="font-mono">{diagnostics.storage?.backend || 'local-isolated'}</code> ·
                  Scanner <code className="font-mono">{diagnostics.malwareScanner?.mode || 'unconfigured'}</code>
                </span>
              </li>
            )}
          </ul>
        </section>
      </div>

      {/* Security / Biometric Authentication */}
      <section
        aria-labelledby="settings-biometric-heading"
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 shadow-xs space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 flex items-center justify-center">
              <Fingerprint className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h2
                id="settings-biometric-heading"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                Biometric Authentication
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sign in quickly using Fingerprint, Face ID, or Windows Hello passkeys.
              </p>
            </div>
          </div>

          {biometricsSupported ? (
            <button
              type="button"
              onClick={() => void handleEnableBiometric()}
              disabled={biometricLoading}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-4 py-2 shadow-xs transition-colors disabled:opacity-60 cursor-pointer"
            >
              {biometricLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Registering…</span>
                </>
              ) : (
                <>
                  <Fingerprint className="w-4 h-4" />
                  <span>Enable Biometric Login</span>
                </>
              )}
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Platform Biometrics Unavailable
            </span>
          )}
        </div>

        {biometricMessage && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 ${biometricMessage.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-300'
                : 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-300'
              }`}
          >
            {biometricMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{biometricMessage.text}</span>
          </div>
        )}

        <div className="space-y-2.5">
          {credentials.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No biometric devices registered yet. Enable biometric login on this device for one-tap sign-in.
            </p>
          ) : (
            credentials.map((cred) => (
              <div
                key={cred.id}
                className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Fingerprint className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {cred.deviceName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Registered {new Date(cred.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRevokeCredential(cred.id)}
                  disabled={revokingId === cred.id}
                  aria-label={`Remove ${cred.deviceName}`}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {revokingId === cred.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>Remove</span>
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* AI Usage, Quotas & Operational Readiness */}
      <section
        aria-labelledby="settings-usage-heading"
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 shadow-xs space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="settings-usage-heading"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              AI Usage, Quotas & Operational Readiness
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              User-scoped rate limits, 30-day token accounting, and capability readiness
            </p>
          </div>
          {usageSummary?.plan && (
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30">
              Plan: {usageSummary.plan.tier}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Minute Rate Limit
            </span>
            <span className="mt-1.5 block text-lg font-bold text-slate-900 dark:text-white">
              {usageSummary ? `${usageSummary.rateLimits.minuteUsed} / ${usageSummary.rateLimits.minuteLimit}` : '0 / 15'}
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Daily Requests
            </span>
            <span className="mt-1.5 block text-lg font-bold text-slate-900 dark:text-white">
              {usageSummary ? `${usageSummary.rateLimits.dayUsed} / ${usageSummary.rateLimits.dayLimit}` : '0 / 100'}
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Daily Token Quota
            </span>
            <span className="mt-1.5 block text-lg font-bold text-slate-900 dark:text-white">
              {usageSummary
                ? `${(usageSummary.rateLimits.dailyTokensUsed ?? 0).toLocaleString()} / ${(usageSummary.rateLimits.dailyTokensLimit ?? usageSummary.plan.maxDailyTokens).toLocaleString()}`
                : '0 / 250,000'}
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              30d Tokens (In / Out / Cached)
            </span>
            <span className="mt-1.5 block text-base font-bold text-slate-900 dark:text-white">
              {usageSummary
                ? `${usageSummary.last30Days.inputTokens.toLocaleString()} / ${usageSummary.last30Days.outputTokens.toLocaleString()} / ${usageSummary.last30Days.cachedTokens.toLocaleString()}`
                : '0 / 0 / 0'}
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              30d Estimated Cost
            </span>
            <span className="mt-1.5 block text-lg font-bold text-slate-900 dark:text-white">
              {usageSummary?.last30Days.estimatedCostUsd
                ? `$${usageSummary.last30Days.estimatedCostUsd} USD`
                : 'Unavailable (rates unset)'}
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Capabilities
            </span>
            <span className="mt-1.5 block font-medium text-slate-700 dark:text-slate-300">
              Realtime: {diagnostics?.realtimeReady ? 'Ready' : 'Unconfigured'} · RAG:{' '}
              {diagnostics?.embeddingReady ? 'Ready' : 'Unconfigured'}
            </span>
          </div>
        </div>

        {
          usageSummary && usageSummary.recentFailures.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Recent AI Failure Classifications
              </h3>
              <div className="space-y-1.5">
                {usageSummary.recentFailures.map((f, idx) => (
                  <div
                    key={`${f.createdAt}_${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 text-xs"
                  >
                    <span className="font-medium text-rose-800 dark:text-rose-300">
                      {f.provider} ({f.modelName}) · {f.requestType}
                    </span>
                    <span className="font-mono text-rose-700 dark:text-rose-400">
                      {f.errorClassification || f.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )
        }
      </section >
    </div >
  );
}
