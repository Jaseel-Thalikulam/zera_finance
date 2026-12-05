/**
 * WealthOS - Browser Microphone Environment & Permission Lifecycle Helpers (Phase 8.11.1)
 * Pure, testable helpers for secure-context checks, DOMException mapping, and track cleanup.
 */

export type MicrophonePermissionState =
  | 'initial'
  | 'requesting'
  | 'granted'
  | 'denied'
  | 'prompt_dismissed'
  | 'device_unavailable'
  | 'device_busy'
  | 'unsupported_browser'
  | 'insecure_context';

export interface MicrophoneErrorMapping {
  state: MicrophonePermissionState;
  message: string;
  canRetry: boolean;
}

export function checkMicrophoneEnvironment(env?: {
  isSecureContext?: boolean;
  hostname?: string;
  hasMediaDevices?: boolean;
  hasGetUserMedia?: boolean;
}): { ok: true } | { ok: false; state: MicrophonePermissionState; message: string } {
  const isLocalhost =
    typeof env?.hostname === 'string'
      ? env.hostname === 'localhost' || env.hostname === '127.0.0.1'
      : typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const secure =
    env?.isSecureContext !== undefined
      ? env.isSecureContext
      : typeof window !== 'undefined'
        ? window.isSecureContext || isLocalhost
        : false;

  if (!secure) {
    return {
      ok: false,
      state: 'insecure_context',
      message:
        'Microphone access requires a secure HTTPS connection (or localhost during local development).',
    };
  }

  const hasMediaDevices =
    env?.hasMediaDevices !== undefined
      ? env.hasMediaDevices
      : typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices);

  const hasGetUserMedia =
    env?.hasGetUserMedia !== undefined
      ? env.hasGetUserMedia
      : typeof navigator !== 'undefined' &&
        typeof navigator.mediaDevices?.getUserMedia === 'function';

  if (!hasMediaDevices || !hasGetUserMedia) {
    return {
      ok: false,
      state: 'unsupported_browser',
      message:
        'Your browser does not support microphone capture (MediaDevices.getUserMedia is unavailable).',
    };
  }

  return { ok: true };
}

export function mapMicrophoneError(err: unknown): MicrophoneErrorMapping {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';
  const rawMessage =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message || '').toLowerCase()
      : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    if (rawMessage.includes('dismiss')) {
      return {
        state: 'prompt_dismissed',
        message:
          'Microphone permission prompt was dismissed. Click "Start Voice Session" to try again.',
        canRetry: true,
      };
    }
    return {
      state: 'denied',
      message:
        'Microphone access was denied. Enable microphone permission for this site in your browser settings and click Retry.',
      canRetry: true,
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      state: 'device_unavailable',
      message:
        'No usable microphone was found. Connect a microphone and try again.',
      canRetry: true,
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      state: 'device_busy',
      message:
        'Your microphone appears to be in use by another application or could not be started.',
      canRetry: true,
    };
  }

  if (name === 'OverconstrainedError') {
    return {
      state: 'device_unavailable',
      message:
        'The available microphone does not satisfy the required audio constraints.',
      canRetry: true,
    };
  }

  if (name === 'SecurityError') {
    return {
      state: 'insecure_context',
      message:
        'Microphone access was blocked by browser security policy. Ensure the page is served over HTTPS or localhost.',
      canRetry: false,
    };
  }

  if (name === 'AbortError') {
    return {
      state: 'prompt_dismissed',
      message: 'Microphone initialization was interrupted. Click Retry to request access again.',
      canRetry: true,
    };
  }

  return {
    state: 'prompt_dismissed',
    message: 'Unable to access the microphone. Please check your device and browser permissions.',
    canRetry: true,
  };
}

export function stopMediaStreamTracks(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore individual track stop errors
      }
    });
  } catch {
    // Ignore stream cleanup errors
  }
}

export async function queryMicrophonePermissionState(): Promise<
  'granted' | 'denied' | 'prompt' | 'unavailable'
> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.permissions ||
    typeof navigator.permissions.query !== 'function'
  ) {
    return 'unavailable';
  }
  try {
    const status = await navigator.permissions.query({
      name: 'microphone' as PermissionName,
    });
    if (
      status.state === 'granted' ||
      status.state === 'denied' ||
      status.state === 'prompt'
    ) {
      return status.state;
    }
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

export function logMicDiagnostic(
  event: string,
  details: Record<string, unknown> = {}
): void {
  if (process.env.NODE_ENV === 'production') return;
  console.debug(`[WealthOS:MicDiagnostic] ${event}`, details);
}
