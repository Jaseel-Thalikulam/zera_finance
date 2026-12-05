/**
 * WealthOS - Realtime Voice Provider Factory (Phase 8.9)
 * Resolves explicit realtime voice adapters with capability verification and zero silent fallback.
 */

import { AIProviderType } from '@/types/enums';
import { ServiceUnavailableError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { AIModelCatalog } from '@/modules/ai/providers/model-catalog';
import { IRealtimeVoiceProvider } from './realtime-voice.interface';
import { OpenAIRealtimeVoiceProvider } from './openai-realtime.adapter';

export class RealtimeProviderFactory {
  public static createProvider(
    requestedProvider?: AIProviderType,
    requestedModel?: string,
    requestedVoice?: string
  ): {
    provider: IRealtimeVoiceProvider;
    validatedModel: string;
    validatedVoice: string;
    maxSessionDurationSeconds: number;
  } {
    const envProvider = process.env.AI_PROVIDER?.trim().toUpperCase() as
      | AIProviderType
      | undefined;
    const target = requestedProvider ?? envProvider;
    if (!target) {
      throw new ServiceUnavailableError(ResponseMessages.AI_PROVIDER_NOT_CONFIGURED);
    }

    const validated = AIModelCatalog.validateRealtimeSelection(
      target,
      requestedModel,
      requestedVoice
    );

    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableError('OPENAI_API_KEY is not configured on the server.');
    }

    return {
      provider: new OpenAIRealtimeVoiceProvider({
        apiKey,
        model: validated.model,
        baseUrl: process.env.OPENAI_BASE_URL?.trim(),
      }),
      validatedModel: validated.model,
      validatedVoice: validated.voice,
      maxSessionDurationSeconds: validated.capabilities.maxSessionDurationSeconds,
    };
  }
}
