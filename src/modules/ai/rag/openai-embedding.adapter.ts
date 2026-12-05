/**
 * WealthOS - OpenAI Embedding Provider Adapter (Phase 8.10)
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

export class OpenAIEmbeddingProvider implements IEmbeddingProvider {
  public readonly providerType = AIProviderType.OPENAI;
  public readonly model: string;
  public readonly dimensions: number;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(params: {
    apiKey: string;
    model: string;
    dimensions: number;
    baseUrl?: string;
  }) {
    this.apiKey = params.apiKey;
    this.model = params.model;
    this.dimensions = params.dimensions;
    this.baseUrl = (params.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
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
      () => controller.abort(new Error('OpenAI embedding request timed out.')),
      EMBEDDING_TIMEOUT_MS
    );
    if (timer.unref) timer.unref();

    const onAbort = () => controller.abort(externalSignal?.reason);
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort(externalSignal.reason);
      else externalSignal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      const res = await fetch(`${this.baseUrl}/embeddings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.model,
          input: texts,
        }),
        signal: controller.signal,
      });

      if (res.status === 429) {
        throw new RateLimitError('Embedding provider rate limit reached.');
      }
      if (res.status === 401 || res.status === 403) {
        throw new ServiceUnavailableError('Embedding provider authentication failed.');
      }
      if (!res.ok) {
        throw new ServiceUnavailableError(`Embedding provider returned status ${res.status}.`);
      }

      const json = (await res.json().catch(() => null)) as {
        data?: Array<{ index?: number; embedding?: unknown }>;
      } | null;

      if (!json || !Array.isArray(json.data) || json.data.length !== texts.length) {
        throw new ServiceUnavailableError('Invalid embedding response payload.');
      }

      const sorted = [...json.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      return sorted.map((item) => {
        if (
          !Array.isArray(item.embedding) ||
          item.embedding.length !== this.dimensions ||
          item.embedding.some((n) => typeof n !== 'number' || !Number.isFinite(n))
        ) {
          throw new ServiceUnavailableError(
            `Embedding dimension mismatch: expected ${this.dimensions}.`
          );
        }
        return item.embedding as number[];
      });
    } catch (err) {
        if (err instanceof BadRequestError || err instanceof RateLimitError || err instanceof ServiceUnavailableError) {
          throw err;
        }
        if (err instanceof Error && err.name === 'AbortError') {
          throw new ServiceUnavailableError('Embedding request timed out.');
        }
        throw new ServiceUnavailableError('Embedding provider request failed.');
      } finally {
        clearTimeout(timer);
        externalSignal?.removeEventListener('abort', onAbort);
      }
    }
  }
