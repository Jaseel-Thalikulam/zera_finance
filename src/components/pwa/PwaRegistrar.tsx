'use client';

import { useEffect } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __wealthosInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export function isPwaInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  const standaloneMedia =
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches);
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  const androidReferrer =
    typeof document !== 'undefined' && document.referrer.startsWith('android-app://');
  return Boolean(standaloneMedia || iosStandalone || androidReferrer);
}

export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onBeforeInstallPrompt = (event: Event) => {
      if (isPwaInstalled()) {
        window.__wealthosInstallPrompt = null;
        window.dispatchEvent(new CustomEvent('wealthos:pwa-installed'));
        return;
      }
      event.preventDefault();
      window.__wealthosInstallPrompt = event as BeforeInstallPromptEvent;
      window.dispatchEvent(new CustomEvent('wealthos:pwa-install-available'));
    };

    const onAppInstalled = () => {
      window.__wealthosInstallPrompt = null;
      window.dispatchEvent(new CustomEvent('wealthos:pwa-installed'));
    };

    const standaloneQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;
    const minimalUiQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: minimal-ui)')
        : null;

    const onDisplayModeChange = () => {
      if (isPwaInstalled()) {
        window.__wealthosInstallPrompt = null;
        window.dispatchEvent(new CustomEvent('wealthos:pwa-installed'));
      }
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    standaloneQuery?.addEventListener('change', onDisplayModeChange);
    minimalUiQuery?.addEventListener('change', onDisplayModeChange);

    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
        // Non-blocking registration; app remains fully functional without SW.
      });
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
      standaloneQuery?.removeEventListener('change', onDisplayModeChange);
      minimalUiQuery?.removeEventListener('change', onDisplayModeChange);
    };
  }, []);

  return null;
}
