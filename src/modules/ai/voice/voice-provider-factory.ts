/**
 * WealthOS - Voice Provider Factory (Phase 8.8)
 * Resolves explicit STT / TTS adapters with capability verification and zero silent fallback.
 */

import { AIProviderType } from '@/types/enums';
import { ServiceUnavailableError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { AIModelCatalog } from '@/modules/ai/providers/model-catalog';
import {
  ISpeechToTextProvider,
  ITextToSpeechProvider,
} from './voice-provider.interface';
import {
  OpenAISpeechToTextAdapter,
  OpenAITextToSpeechAdapter,
} from './openai-voice.adapter';
import { GeminiSpeechToTextAdapter } from './gemini-voice.adapter';

export class VoiceProviderFactory {
  private static resolveRequestedProvider(
    requestedProvider?: AIProviderType
  ): AIProviderType {
    const envProvider = process.env.AI_PROVIDER?.trim().toUpperCase() as
      | AIProviderType
      | undefined;
    const target = requestedProvider ?? envProvider;
    if (!target) {
      throw new ServiceUnavailableError(ResponseMessages.AI_PROVIDER_NOT_CONFIGURED);
    }
    return target;
  }

  public static createSttProvider(
    requestedProvider?: AIProviderType,
    requestedModel?: string
  ): ISpeechToTextProvider {
    const target = this.resolveRequestedProvider(requestedProvider);
    const validated = AIModelCatalog.validateVoiceSelection(
      target,
      'stt',
      requestedModel
    );

    if (validated.provider === AIProviderType.OPENAI) {
      const apiKey = process.env.OPENAI_API_KEY?.trim();
      if (!apiKey) {
        throw new ServiceUnavailableError('OPENAI_API_KEY is not configured on the server.');
      }
      return new OpenAISpeechToTextAdapter({
        apiKey,
        model: validated.model,
        baseUrl: process.env.OPENAI_BASE_URL?.trim(),
      });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableError('GEMINI_API_KEY is not configured on the server.');
    }
    return new GeminiSpeechToTextAdapter({
      apiKey,
      model: validated.model,
    });
  }

  public static createTtsProvider(
    requestedProvider?: AIProviderType,
    requestedModel?: string
  ): ITextToSpeechProvider {
    const target = this.resolveRequestedProvider(requestedProvider);
    const validated = AIModelCatalog.validateVoiceSelection(
      target,
      'tts',
      requestedModel
    );

    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableError('OPENAI_API_KEY is not configured on the server.');
    }
    return new OpenAITextToSpeechAdapter({
      apiKey,
      model: validated.model,
      baseUrl: process.env.OPENAI_BASE_URL?.trim(),
    });
  }
}
