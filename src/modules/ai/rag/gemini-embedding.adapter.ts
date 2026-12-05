/**
 * WealthOS - Google Gemini Embedding Provider Adapter (Phase 8.10)
 */

import { AIProviderType } from '@/types/enums';
import {
  BadRequestError,
  RateLimitError,
  ServiceUnavailableError,
} from '@/lib/errors/app-error';
import { IEmbeddingProvider } from './rag.interface';

const EMBEDDING_TIMEOUT_MS = 15000;
const MAX_EMBEDDING_INPUT_CHARS = 8000;

export class GeminiEmbeddingProvider implements IEmbeddingProvider {
  public readonly providerType = AIProviderType.GEMINI;
  public readonly model: string;
  public readonly dimensions: number;
  private readonly apiKey: string;

  constructor(params: { apiKey: string; model: string; dimensions: number }) {
    this.apiKey = params.apiKey;
    this.model = params.model;
    this.dimensions = params.dimensions;
  }

  public async embedTexts(texts: string[], externalSignal?: AbortSignal): Promise<number[][]> {
    if (texts.length === 0) return [];
    for (const t of texts) {
      if (typeof t !== 'string' || !t.trim()) {
        throw new BadRequestError('Embedding input text cannot be empty.');
      }
      if (t.length > MAX_EMBEDDING_INPUT_CHARS) {
        throw new BadRequestError(
          `Embedding input text exceeds maximum length of ${MAX_EMBEDDING_INPUT_CHARS} characters.`
        );
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error('Gemini embedding request timed out.')),
      EMBEDDING_TIMEOUT_MS
    );
    if (timer.unref) timer.unref();

    const onAbort = () => controller.abort(externalSignal?.reason);
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort(externalSignal.reason);
      else externalSignal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        this.model
      )}:batchEmbedContents?key=${encodeURIComponent(this.apiKey)}`;

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: texts.map((text) => ({
            model: `models/${this.model}`,
            content: { parts: [{ text }] },
          })),
        }),
        signal: controller.signal,
      });

      if (res.status === 429) {
        throw new RateLimitError('Gemini embedding rate limit reached.');
      }
      if (res.status === 401 || res.status === 403) {
        throw new ServiceUnavailableError('Gemini embedding authentication failed.');
      }
      if (!res.ok) {
        throw new ServiceUnavailableError(`Gemini embedding returned status ${res.status}.`);
      }

      const json = (await res.json().catch(() => null)) as {
        embeddings?: Array<{ values?: unknown }>;
      } | null;

      if (!json || !Array.isArray(json.embeddings) || json.embeddings.length !== texts.length) {
        throw new ServiceUnavailableError('Invalid embedding response from Gemini.');
      }

      return json.embeddings.map((item) => {
        if (
          !Array.isArray(item.values) ||
          item.values.length !== this.dimensions ||
          item.values.some((n) => typeof n !== 'number' || !Number.isFinite(n))
        ) {
          throw new ServiceUnavailableError(
            `Gemini embedding dimension mismatch: expected ${this.dimensions}.`
          );
        }
        return item.values as number[];
      });
    } catch (err) {
        if (err instanceof BadRequestError || err instanceof RateLimitError || err instanceof ServiceUnavailableError) {
          throw err;
        }
        if (err instanceof Error && err.name === 'AbortError') {
          throw new ServiceUnavailableError('Gemini embedding request timed out.');
        }
        throw new ServiceUnavailableError('Gemini embedding request failed.');
      } finally {
        clearTimeout(timer);
        externalSignal?.removeEventListener('abort', onAbort);
      }
    }
  }
