/**
 * WealthOS - OpenAI Realtime Voice Provider Adapter (Phase 8.9)
 * Uses the GA OpenAI Realtime API:
 * - Server-side ephemeral credential minting: POST /v1/realtime/client_secrets
 * - Browser WebRTC SDP negotiation endpoint: POST /v1/realtime/calls
 * Never exposes permanent OPENAI_API_KEY to the browser.
 */

import { AIProviderType } from '@/types/enums';
import {
  BadRequestError,
  RateLimitError,
  ServiceUnavailableError,
} from '@/lib/errors/app-error';
import {
  CreateEphemeralSessionParams,
  IRealtimeVoiceProvider,
  RealtimeEphemeralSessionResult,
} from './realtime-voice.interface';

const REALTIME_SETUP_TIMEOUT_MS = 15000;

function redactSecrets(text: string): string {
  return text
    .replace(/sk-[A-Za-z0-9_-]+/g, 'sk-[REDACTED]')
    .replace(/ek_[A-Za-z0-9_-]+/g, 'ek_[REDACTED]');
}

export class OpenAIRealtimeVoiceProvider implements IRealtimeVoiceProvider {
  public readonly providerType = AIProviderType.OPENAI;
  public readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(params: { apiKey: string; model: string; baseUrl?: string }) {
    this.apiKey = params.apiKey;
    this.model = params.model;
    this.baseUrl = (params.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  }

  public async createEphemeralSession(
    params: CreateEphemeralSessionParams,
    externalSignal?: AbortSignal
  ): Promise<RealtimeEphemeralSessionResult> {
    if (!this.apiKey?.trim()) {
      throw new ServiceUnavailableError('OPENAI_API_KEY is not configured on the server.');
    }

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error('Realtime session setup timed out.')),
      REALTIME_SETUP_TIMEOUT_MS
    );
    if (timer.unref) timer.unref();

    const onAbort = () => controller.abort(externalSignal?.reason);
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort(externalSignal.reason);
      else externalSignal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      const toolsPayload = params.tools.map((t) => ({
        type: 'function',
        name: t.name,
        description: t.description,
        parameters: t.parametersJsonSchema,
      }));

        const targetModel = params.model || this.model;
        const res = await fetch(`${this.baseUrl}/realtime/client_secrets`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
              expires_after: {
                anchor: 'created_at',
                seconds: 60,
              },
                session: {
                  type: 'realtime',
                  model: targetModel,
                  output_modalities: ['audio'],
                  instructions: params.instructions,
                  tools: toolsPayload,
                  tool_choice: 'auto',
                  audio: {
                    input: {
                      transcription: {
                        model: 'gpt-4o-mini-transcribe',
                      },
                      turn_detection: {
                        type: 'server_vad',
                        threshold: 0.5,
                        prefix_padding_ms: 300,
                        silence_duration_ms: 600,
                        create_response: true,
                      },
                    },
                    output: {
                      voice: params.voice || 'alloy',
                    },
                  },
                },
              }),
          signal: controller.signal,
        });

        if(res.status === 429) {
          throw new RateLimitError('Realtime voice provider rate limit reached.');
    }

      if (!res.ok) {
      const errBody = (await res.json().catch(() => null)) as {
        error?: { message?: unknown };
      } | null;
      const rawMsg =
        typeof errBody?.error?.message === 'string' ? redactSecrets(errBody.error.message) : '';

      if (res.status === 401 || res.status === 403) {
        throw new ServiceUnavailableError(
          'Realtime voice provider authentication failed. Verify server API key configuration.'
        );
      }
      if (res.status === 400 || res.status === 404) {
        throw new BadRequestError(
          rawMsg
            ? `Realtime voice session request rejected: ${rawMsg}`
            : `Realtime voice provider rejected the request (status ${res.status}).`
        );
      }
      throw new ServiceUnavailableError(
        `Realtime voice provider returned status ${res.status}.`
      );
    }

    const data = (await res.json().catch(() => null)) as {
      value?: unknown;
      expires_at?: unknown;
      session?: { id?: unknown };
      client_secret?: { value?: unknown; expires_at?: unknown };
    } | null;

    const token =
    typeof data?.value === 'string'
      ? data.value
      : typeof data?.client_secret?.value === 'string'
        ? data.client_secret.value
        : '';

    if (!token) {
      throw new ServiceUnavailableError(
        'Realtime voice provider did not return an ephemeral client secret.'
      );
    }

    const expiresAtSec =
    typeof data?.expires_at === 'number'
      ? data.expires_at
      : typeof data?.client_secret?.expires_at === 'number'
        ? data.client_secret.expires_at
        : Math.floor(Date.now() / 1000) + 60;

    const providerSessionId =
      typeof data?.session?.id === 'string'
        ? data.session.id
        : `rt_${Date.now()}`;

    return {
      providerSessionId,
      ephemeralToken: token,
      expiresAt: new Date(expiresAtSec * 1000).toISOString(),
      endpointUrl: `${this.baseUrl}/realtime/calls`,
      protocol: 'webrtc',
    };
  } catch(err) {
      if (
        err instanceof BadRequestError ||
        err instanceof RateLimitError ||
        err instanceof ServiceUnavailableError
      ) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ServiceUnavailableError('Realtime voice session setup timed out.');
      }
      throw new ServiceUnavailableError('Failed to establish realtime voice session.');
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onAbort);
    }
  }
}
