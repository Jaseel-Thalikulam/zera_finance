/**
 * WealthOS - AI Provider Factory
 * Resolves configured provider from server environment variables.
 * Never exposes API keys to the client and never silently falls back across providers.
 */

import { AIProviderType } from '@/types/enums';
import { AIStatusInfo } from '@/types/ai';
import { ServiceUnavailableError, ValidationError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { IAIProvider } from './ai-provider.interface';
import { OpenAIProviderAdapter } from './openai.adapter';
import { GeminiProviderAdapter, normalizeGeminiModelId } from './gemini.adapter';
import { AIModelCatalog } from './model-catalog';
import { getAIFileStorageStatus } from '@/modules/ai/files/s3-compatible-storage';
import { getMalwareScannerStatus } from '@/modules/ai/files/webhook-malware-scanner';

export class AIProviderFactory {
  public static getStatus(): AIStatusInfo {
    const rawProvider = process.env.AI_PROVIDER?.trim().toUpperCase();
    if (!rawProvider) {
      return {
        configured: false,
        provider: null,
        model: null,
        message: ResponseMessages.AI_PROVIDER_NOT_CONFIGURED,
      };
    }

    if (rawProvider === AIProviderType.OPENAI) {
      const apiKey = process.env.OPENAI_API_KEY?.trim();
      const model = process.env.AI_MODEL?.trim() || 'gpt-4o-mini';
      if (!apiKey) {
        return {
          configured: false,
          provider: AIProviderType.OPENAI,
          model,
          message: 'OPENAI_API_KEY is missing in server environment.',
        };
      }
      return {
        configured: true,
        provider: AIProviderType.OPENAI,
        model,
        message: 'AI provider configured.',
      };
    }

    if (rawProvider === AIProviderType.GEMINI) {
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      const model = normalizeGeminiModelId(process.env.AI_MODEL?.trim() || 'gemini-3.5-flash-lite');
      if (!apiKey) {
        return {
          configured: false,
          provider: AIProviderType.GEMINI,
          model,
          message: 'GEMINI_API_KEY is missing in server environment.',
        };
      }
      return {
        configured: true,
        provider: AIProviderType.GEMINI,
        model,
        message: 'AI provider configured.',
      };
    }

    return {
      configured: false,
      provider: null,
      model: null,
      message: `Unsupported AI_PROVIDER "${rawProvider}".`,
    };
  }

  public static createForSelection(
    requestedProvider?: AIProviderType,
    requestedModel?: string
  ): IAIProvider {
    const envProvider = process.env.AI_PROVIDER?.trim().toUpperCase() as
      | AIProviderType
      | undefined;
    const targetProvider = requestedProvider ?? envProvider;

    if (!targetProvider) {
      throw new ServiceUnavailableError(ResponseMessages.AI_PROVIDER_NOT_CONFIGURED);
    }

    const validated = AIModelCatalog.validateSelection(
      targetProvider,
      requestedModel ?? (!requestedProvider ? process.env.AI_MODEL?.trim() : undefined)
    );

    if (validated.provider === AIProviderType.OPENAI) {
      const apiKey = process.env.OPENAI_API_KEY?.trim();
      if (!apiKey) {
        throw new ServiceUnavailableError('OPENAI_API_KEY is not configured on the server.');
      }
      return new OpenAIProviderAdapter({
        apiKey,
        model: validated.model,
        baseUrl: process.env.OPENAI_BASE_URL?.trim(),
      });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableError('GEMINI_API_KEY is not configured on the server.');
    }
    return new GeminiProviderAdapter({
      apiKey,
      model: validated.model,
    });
  }

  public static createFromEnv(): IAIProvider {
    const rawProvider = process.env.AI_PROVIDER?.trim().toUpperCase();
    if (!rawProvider) {
      throw new ServiceUnavailableError(ResponseMessages.AI_PROVIDER_NOT_CONFIGURED);
    }

    if (rawProvider === AIProviderType.OPENAI) {
      const apiKey = process.env.OPENAI_API_KEY?.trim();
      if (!apiKey) {
        throw new ServiceUnavailableError(ResponseMessages.AI_PROVIDER_NOT_CONFIGURED);
      }
      return new OpenAIProviderAdapter({
        apiKey,
        model: process.env.AI_MODEL?.trim() || 'gpt-4o-mini',
        baseUrl: process.env.OPENAI_BASE_URL?.trim(),
      });
    }

    if (rawProvider === AIProviderType.GEMINI) {
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        throw new ServiceUnavailableError(ResponseMessages.AI_PROVIDER_NOT_CONFIGURED);
      }
      return new GeminiProviderAdapter({
        apiKey,
        model: normalizeGeminiModelId(process.env.AI_MODEL?.trim() || 'gemini-3.5-flash-lite'),
      });
    }

    throw new ValidationError(`Unsupported AI provider: "${rawProvider}".`);
  }

  public static getDiagnostics() {
    const status = this.getStatus();
    const storage = getAIFileStorageStatus();
    const malwareScanner = getMalwareScannerStatus();
    return {
      ai: status,
      openaiConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      storage,
      malwareScanner,
      aiActionExecutionEnabled: process.env.AI_ACTION_EXECUTION_ENABLED === 'true',
      timestamp: new Date().toISOString(),
    };
  }
}
