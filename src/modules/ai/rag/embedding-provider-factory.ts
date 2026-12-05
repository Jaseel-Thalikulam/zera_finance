/**
 * WealthOS - Embedding Provider Factory (Phase 8.10)
 * Resolves explicit embedding provider & model with zero silent fallback.
 */

import { AIProviderType } from '@/types/enums';
import { ServiceUnavailableError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { AIModelCatalog } from '@/modules/ai/providers/model-catalog';
import { IEmbeddingProvider } from './rag.interface';
import { OpenAIEmbeddingProvider } from './openai-embedding.adapter';
import { GeminiEmbeddingProvider } from './gemini-embedding.adapter';

export class EmbeddingProviderFactory {
  public static createProvider(
    requestedProvider?: AIProviderType,
    requestedModel?: string
  ): IEmbeddingProvider {
    const envProvider = process.env.AI_PROVIDER?.trim().toUpperCase() as
      | AIProviderType
      | undefined;
    const target = requestedProvider ?? envProvider;
    if (!target) {
      throw new ServiceUnavailableError(ResponseMessages.AI_PROVIDER_NOT_CONFIGURED);
    }

    const validated = AIModelCatalog.validateEmbeddingSelection(target, requestedModel);

    if (validated.provider === AIProviderType.OPENAI) {
      const apiKey = process.env.OPENAI_API_KEY?.trim();
      if (!apiKey) {
        throw new ServiceUnavailableError('OPENAI_API_KEY is not configured on the server.');
      }
      return new OpenAIEmbeddingProvider({
        apiKey,
        model: validated.model,
        dimensions: validated.dimensions,
        baseUrl: process.env.OPENAI_BASE_URL?.trim(),
      });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableError('GEMINI_API_KEY is not configured on the server.');
    }
    return new GeminiEmbeddingProvider({
      apiKey,
      model: validated.model,
      dimensions: validated.dimensions,
    });
  }
}
