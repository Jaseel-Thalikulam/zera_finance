/**
 * WealthOS - OpenAI Asynchronous Voice Adapters (Phase 8.8)
 * Implements ISpeechToTextProvider and ITextToSpeechProvider without exposing API keys.
 */

import { AIProviderType } from '@/types/enums';
import {
  BadRequestError,
  RateLimitError,
  ServiceUnavailableError,
} from '@/lib/errors/app-error';
import {
  ISpeechToTextProvider,
  ITextToSpeechProvider,
  SpeechSynthesisRequest,
  SpeechSynthesisResult,
  SpeechTranscriptionRequest,
  SpeechTranscriptionResult,
} from './voice-provider.interface';

export const AI_VOICE_TIMEOUT_MS = 25000;

function combineSignals(
  timeoutMs: number,
  externalSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Voice provider request timed out.')), timeoutMs);
  if (timer.unref) timer.unref();

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

export class OpenAISpeechToTextAdapter implements ISpeechToTextProvider {
  public readonly providerType = AIProviderType.OPENAI;
  public readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(params: { apiKey: string; model: string; baseUrl?: string }) {
    this.apiKey = params.apiKey;
    this.model = params.model;
    this.baseUrl = (params.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  }

  public async transcribe(
    request: SpeechTranscriptionRequest,
    externalSignal?: AbortSignal
  ): Promise<SpeechTranscriptionResult> {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(request.audioBuffer)], {
      type: request.mimeType,
    });
    form.append('file', blob, request.fileName);
    form.append('model', this.model);
    if (request.language?.trim()) {
      form.append('language', request.language.trim());
    }

    const { signal, cleanup } = combineSignals(AI_VOICE_TIMEOUT_MS, externalSignal);
    try {
      const res = await fetch(`${this.baseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: form,
        signal,
      });

      if (res.status === 429) {
        throw new RateLimitError('Speech-to-text provider rate limit reached. Please try again.');
      }
      if (!res.ok) {
        throw new ServiceUnavailableError(
          `Speech-to-text provider returned status ${res.status}.`
        );
      }

      const data = (await res.json().catch(() => null)) as {
        text?: unknown;
        language?: unknown;
      } | null;

      if (!data || typeof data.text !== 'string') {
        throw new ServiceUnavailableError('Invalid transcription response from speech provider.');
      }

      const transcript = data.text.trim();
      if (!transcript) {
        throw new BadRequestError('No recognizable speech detected in the audio recording.');
      }

      return {
        transcript,
        ...(typeof data.language === 'string' ? { language: data.language } : {}),
      };
    } catch (err) {
      if (err instanceof BadRequestError || err instanceof RateLimitError || err instanceof ServiceUnavailableError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ServiceUnavailableError('Speech-to-text request timed out.');
      }
      throw new ServiceUnavailableError('Speech-to-text provider request failed.');
    } finally {
      cleanup();
    }
  }
}

export class OpenAITextToSpeechAdapter implements ITextToSpeechProvider {
  public readonly providerType = AIProviderType.OPENAI;
  public readonly model: string;
  public readonly supportedVoices = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'] as const;
  public readonly supportedLanguages = ['en', 'hi', 'es', 'fr', 'de', 'ja'] as const;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(params: { apiKey: string; model: string; baseUrl?: string }) {
    this.apiKey = params.apiKey;
    this.model = params.model;
    this.baseUrl = (params.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  }

  public async synthesize(
    request: SpeechSynthesisRequest,
    externalSignal?: AbortSignal
  ): Promise<SpeechSynthesisResult> {
    const voice = (request.voice || 'alloy').trim().toLowerCase();
    if (!this.supportedVoices.includes(voice as (typeof this.supportedVoices)[number])) {
      throw new BadRequestError(
        `Unsupported voice "${voice}" for OpenAI text-to-speech.`
      );
    }

    if (request.language?.trim()) {
      const lang = request.language.trim().toLowerCase();
      if (!this.supportedLanguages.includes(lang as (typeof this.supportedLanguages)[number])) {
        throw new BadRequestError(
          `Unsupported language "${lang}" for OpenAI text-to-speech.`
        );
      }
    }

    const { signal, cleanup } = combineSignals(AI_VOICE_TIMEOUT_MS, externalSignal);
    try {
      const res = await fetch(`${this.baseUrl}/audio/speech`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          input: request.text,
          voice,
          response_format: 'mp3',
        }),
        signal,
      });

      if (res.status === 429) {
        throw new RateLimitError('Text-to-speech provider rate limit reached. Please try again.');
      }
      if (!res.ok) {
        throw new ServiceUnavailableError(
          `Text-to-speech provider returned status ${res.status}.`
        );
      }

      const arrBuf = await res.arrayBuffer();
      const audioBuffer = Buffer.from(arrBuf);
      if (audioBuffer.length === 0) {
        throw new ServiceUnavailableError('Empty audio buffer returned by text-to-speech provider.');
      }

      return {
        audioBuffer,
        mimeType: 'audio/mpeg',
        voice,
      };
    } catch (err) {
      if (err instanceof BadRequestError || err instanceof RateLimitError || err instanceof ServiceUnavailableError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ServiceUnavailableError('Text-to-speech request timed out.');
      }
      throw new ServiceUnavailableError('Text-to-speech provider request failed.');
    } finally {
      cleanup();
    }
  }
}
