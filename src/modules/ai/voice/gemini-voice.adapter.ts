/**
 * WealthOS - Google Gemini Asynchronous Speech-to-Text Adapter (Phase 8.8)
 * Uses Gemini generateContent inlineData for asynchronous transcription only.
 * Text-to-speech is intentionally not supported on Gemini in this phase.
 */

import { AIProviderType } from '@/types/enums';
import {
  BadRequestError,
  RateLimitError,
  ServiceUnavailableError,
} from '@/lib/errors/app-error';
import {
  ISpeechToTextProvider,
  SpeechTranscriptionRequest,
  SpeechTranscriptionResult,
} from './voice-provider.interface';
import { AI_VOICE_TIMEOUT_MS } from './openai-voice.adapter';

export class GeminiSpeechToTextAdapter implements ISpeechToTextProvider {
  public readonly providerType = AIProviderType.GEMINI;
  public readonly model: string;
  private readonly apiKey: string;

  constructor(params: { apiKey: string; model: string }) {
    this.apiKey = params.apiKey;
    this.model = params.model;
  }

  public async transcribe(
    request: SpeechTranscriptionRequest,
    externalSignal?: AbortSignal
  ): Promise<SpeechTranscriptionResult> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error('Gemini speech-to-text timed out.')),
      AI_VOICE_TIMEOUT_MS
    );
    if (timer.unref) timer.unref();

    const onExternalAbort = () => controller.abort(externalSignal?.reason);
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort(externalSignal.reason);
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        this.model
      )}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

      const prompt = request.language?.trim()
        ? `Transcribe the spoken audio verbatim in language "${request.language.trim()}". Output only the transcript text without commentary.`
        : 'Transcribe the spoken audio verbatim. Output only the transcript text without commentary.';

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: request.mimeType,
                    data: request.audioBuffer.toString('base64'),
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0,
          },
        }),
        signal: controller.signal,
      });

      if (res.status === 429) {
        throw new RateLimitError('Gemini speech-to-text rate limit reached.');
      }
      if (!res.ok) {
        throw new ServiceUnavailableError(
          `Gemini speech-to-text returned status ${res.status}.`
        );
      }

      const data = (await res.json().catch(() => null)) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{ text?: unknown }>;
          };
        }>;
      } | null;

      const rawText = data?.candidates?.[0]?.content?.parts
        ?.map((p) => (typeof p.text === 'string' ? p.text : ''))
        .join(' ')
        .trim();

      if (!rawText) {
        throw new BadRequestError('No recognizable speech detected in the audio recording.');
      }

      return {
        transcript: rawText,
        ...(request.language?.trim() ? { language: request.language.trim() } : {}),
      };
    } catch (err) {
      if (err instanceof BadRequestError || err instanceof RateLimitError || err instanceof ServiceUnavailableError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ServiceUnavailableError('Gemini speech-to-text request timed out.');
      }
      throw new ServiceUnavailableError('Gemini speech-to-text provider request failed.');
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }
}
