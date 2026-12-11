/**
 * WealthOS - Server-Approved AI Provider & Model Catalog (Phase 8.7)
 * Validates provider/model selections on the backend without ever exposing API keys.
 */

import { AIProviderType } from '@/types/enums';
import { BadRequestError, ServiceUnavailableError } from '@/lib/errors/app-error';
import type { AIVoiceCapabilities } from '@/modules/ai/voice/voice-provider.interface';
import type { AIRealtimeCapabilities } from '@/modules/ai/realtime/realtime-voice.interface';
import type { AIEmbeddingCapabilities } from '@/modules/ai/rag/rag.interface';
import { normalizeGeminiModelId } from './gemini.adapter';

export interface ApprovedAIModel {
  id: string;
  label: string;
  description: string;
  supportsStreaming: boolean;
  supportsTools: boolean;
}

export interface AIProviderCatalogEntry {
  provider: AIProviderType;
  label: string;
  configured: boolean;
  defaultModel: string;
  models: ApprovedAIModel[];
  voiceCapabilities: AIVoiceCapabilities;
  realtimeCapabilities: AIRealtimeCapabilities;
  embeddingCapabilities: AIEmbeddingCapabilities;
}

const EMBEDDING_CAPABILITIES: Record<
  AIProviderType.OPENAI | AIProviderType.GEMINI,
  AIEmbeddingCapabilities
> = {
  [AIProviderType.OPENAI]: {
    supportsEmbeddings: true,
    embeddingModels: [
      { id: 'text-embedding-3-small', dimensions: 1536 },
      { id: 'text-embedding-3-large', dimensions: 3072 },
    ],
    defaultEmbeddingModel: 'text-embedding-3-small',
  },
  [AIProviderType.GEMINI]: {
    supportsEmbeddings: true,
    embeddingModels: [{ id: 'text-embedding-004', dimensions: 768 }],
    defaultEmbeddingModel: 'text-embedding-004',
  },
};

const REALTIME_CAPABILITIES: Record<
  AIProviderType.OPENAI | AIProviderType.GEMINI,
  AIRealtimeCapabilities
> = {
  [AIProviderType.OPENAI]: {
    supportsRealtime: true,
    protocol: 'webrtc',
    realtimeModels: [
      'gpt-realtime-mini',
      'gpt-realtime',
      'gpt-4o-realtime-preview',
      'gpt-4o-mini-realtime-preview',
    ],
    defaultRealtimeModel: 'gpt-realtime-mini',
    voices: ['alloy', 'ash', 'ballad', 'coral', 'echo', 'marin', 'sage', 'shimmer', 'verse'],
    maxSessionDurationSeconds: 600,
  },
  [AIProviderType.GEMINI]: {
    supportsRealtime: false,
    protocol: null,
    realtimeModels: [],
    defaultRealtimeModel: null,
    voices: [],
    maxSessionDurationSeconds: 0,
  },
};

const VOICE_CAPABILITIES: Record<
  AIProviderType.OPENAI | AIProviderType.GEMINI,
  AIVoiceCapabilities
> = {
  [AIProviderType.OPENAI]: {
    supportsStt: true,
    sttModels: ['gpt-4o-mini-transcribe', 'whisper-1'],
    defaultSttModel: 'gpt-4o-mini-transcribe',
    supportsTts: true,
    ttsModels: ['gpt-4o-mini-tts', 'tts-1'],
    defaultTtsModel: 'gpt-4o-mini-tts',
    ttsVoices: ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'],
    ttsLanguages: ['en', 'hi', 'es', 'fr', 'de', 'ja'],
  },
  [AIProviderType.GEMINI]: {
    supportsStt: true,
    sttModels: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.5-pro'],
    defaultSttModel: 'gemini-3.5-flash-lite',
    supportsTts: false,
    ttsModels: [],
    defaultTtsModel: null,
    ttsVoices: [],
    ttsLanguages: [],
  },
};

const APPROVED_MODELS: Record<AIProviderType.OPENAI | AIProviderType.GEMINI, ApprovedAIModel[]> = {
  [AIProviderType.OPENAI]: [
    {
      id: 'gpt-4o-mini',
      label: 'GPT-4o Mini',
      description: 'Fast, cost-efficient financial reasoning and tool orchestration.',
      supportsStreaming: true,
      supportsTools: true,
    },
    {
      id: 'gpt-4o',
      label: 'GPT-4o',
      description: 'High-accuracy multi-document analysis and complex comparisons.',
      supportsStreaming: true,
      supportsTools: true,
    },
    {
      id: 'gpt-4.1-mini',
      label: 'GPT-4.1 Mini',
      description: 'Balanced speed and structured financial analysis.',
      supportsStreaming: true,
      supportsTools: true,
    },
  ],
  [AIProviderType.GEMINI]: [
    {
      id: 'gemini-3.5-flash-lite',
      label: 'Gemini 3.5 Flash Lite',
      description: 'Fast, lightweight everyday financial Q&A and low-latency streaming.',
      supportsStreaming: true,
      supportsTools: true,
    },
    {
      id: 'gemini-3.5-flash',
      label: 'Gemini 3.5 Flash',
      description: 'Low-latency streaming with strong spreadsheet and PDF synthesis.',
      supportsStreaming: true,
      supportsTools: true,
    },
    {
      id: 'gemini-3.5-pro',
      label: 'Gemini 3.5 Pro',
      description: 'Deep multi-document financial reasoning and complex planning.',
      supportsStreaming: true,
      supportsTools: true,
    },
  ],
};

export class AIModelCatalog {
  public static isProviderConfigured(provider: AIProviderType): boolean {
    if (provider === AIProviderType.OPENAI) {
      return Boolean(process.env.OPENAI_API_KEY?.trim());
    }
    if (provider === AIProviderType.GEMINI) {
      return Boolean(process.env.GEMINI_API_KEY?.trim());
    }
    return false;
  }

  public static getCatalog(): AIProviderCatalogEntry[] {
    return [
      {
        provider: AIProviderType.OPENAI,
        label: 'OpenAI',
        configured: this.isProviderConfigured(AIProviderType.OPENAI),
        defaultModel: 'gpt-4o-mini',
        models: APPROVED_MODELS[AIProviderType.OPENAI],
        voiceCapabilities: VOICE_CAPABILITIES[AIProviderType.OPENAI],
        realtimeCapabilities: REALTIME_CAPABILITIES[AIProviderType.OPENAI],
        embeddingCapabilities: EMBEDDING_CAPABILITIES[AIProviderType.OPENAI],
      },
      {
        provider: AIProviderType.GEMINI,
        label: 'Google Gemini',
        configured: this.isProviderConfigured(AIProviderType.GEMINI),
        defaultModel: 'gemini-3.5-flash-lite',
        models: APPROVED_MODELS[AIProviderType.GEMINI],
        voiceCapabilities: VOICE_CAPABILITIES[AIProviderType.GEMINI],
        realtimeCapabilities: REALTIME_CAPABILITIES[AIProviderType.GEMINI],
        embeddingCapabilities: EMBEDDING_CAPABILITIES[AIProviderType.GEMINI],
      },
    ];
  }

  public static validateSelection(
    provider: AIProviderType,
    model?: string
  ): { provider: AIProviderType.OPENAI | AIProviderType.GEMINI; model: string } {
    if (provider !== AIProviderType.OPENAI && provider !== AIProviderType.GEMINI) {
      throw new BadRequestError(`Unsupported AI provider "${provider}".`);
    }

    if (!this.isProviderConfigured(provider)) {
      throw new ServiceUnavailableError(
        `AI provider "${provider}" is not configured on the server.`
      );
    }

    const approved = APPROVED_MODELS[provider];
    const rawModel = model?.trim() || approved[0].id;
    const selectedModel =
      provider === AIProviderType.GEMINI ? normalizeGeminiModelId(rawModel) : rawModel;
    const isApproved = approved.some((m) => m.id === selectedModel);
    if (!isApproved) {
      throw new BadRequestError(
        `Model "${selectedModel}" is not in the server-approved catalog for ${provider}.`
      );
    }

    return { provider, model: selectedModel };
  }

  public static getVoiceCapabilities(
    provider: AIProviderType
  ): AIVoiceCapabilities {
    if (provider !== AIProviderType.OPENAI && provider !== AIProviderType.GEMINI) {
      throw new BadRequestError(`Unsupported AI provider "${provider}".`);
    }
    return VOICE_CAPABILITIES[provider];
  }

  public static validateVoiceSelection(
    provider: AIProviderType,
    capability: 'stt' | 'tts',
    requestedModel?: string
  ): {
    provider: AIProviderType.OPENAI | AIProviderType.GEMINI;
    model: string;
    capabilities: AIVoiceCapabilities;
  } {
    if (provider !== AIProviderType.OPENAI && provider !== AIProviderType.GEMINI) {
      throw new BadRequestError(`Unsupported AI provider "${provider}".`);
    }

    const caps = VOICE_CAPABILITIES[provider];
    if (capability === 'stt' && (!caps.supportsStt || !caps.defaultSttModel)) {
      throw new BadRequestError(
        `Speech-to-text is not supported for AI provider "${provider}".`
      );
    }
    if (capability === 'tts' && (!caps.supportsTts || !caps.defaultTtsModel)) {
      throw new BadRequestError(
        `Text-to-speech is not supported for AI provider "${provider}".`
      );
    }

    if (!this.isProviderConfigured(provider)) {
      throw new ServiceUnavailableError(
        `AI provider "${provider}" is not configured on the server.`
      );
    }

    const allowedModels = capability === 'stt' ? caps.sttModels : caps.ttsModels;
    const defaultModel =
      capability === 'stt' ? caps.defaultSttModel! : caps.defaultTtsModel!;
    const rawModel = requestedModel?.trim() || defaultModel;
    const selectedModel =
      provider === AIProviderType.GEMINI ? normalizeGeminiModelId(rawModel) : rawModel;

    if (!allowedModels.includes(selectedModel)) {
      throw new BadRequestError(
        `Model "${selectedModel}" does not support ${capability.toUpperCase()} on provider "${provider}".`
      );
    }

    return { provider, model: selectedModel, capabilities: caps };
  }

  public static validateRealtimeSelection(
    provider: AIProviderType,
    requestedModel?: string,
    requestedVoice?: string
  ): {
    provider: AIProviderType.OPENAI | AIProviderType.GEMINI;
    model: string;
    voice: string;
    capabilities: AIRealtimeCapabilities;
  } {
    if (provider !== AIProviderType.OPENAI && provider !== AIProviderType.GEMINI) {
      throw new BadRequestError(`Unsupported AI provider "${provider}".`);
    }

    const caps = REALTIME_CAPABILITIES[provider];
    if (!caps.supportsRealtime || !caps.defaultRealtimeModel) {
      throw new BadRequestError(
        `Realtime voice conversations are not supported for AI provider "${provider}".`
      );
    }

    if (!this.isProviderConfigured(provider)) {
      throw new ServiceUnavailableError(
        `AI provider "${provider}" is not configured on the server.`
      );
    }

    const selectedModel = requestedModel?.trim() || caps.defaultRealtimeModel;
    if (!caps.realtimeModels.includes(selectedModel)) {
      throw new BadRequestError(
        `Model "${selectedModel}" does not support realtime voice on provider "${provider}".`
      );
    }

    const selectedVoice = (requestedVoice || 'alloy').trim().toLowerCase();
    if (!caps.voices.includes(selectedVoice)) {
      throw new BadRequestError(
        `Voice "${selectedVoice}" is not supported for realtime voice on provider "${provider}".`
      );
    }

    return {
      provider,
      model: selectedModel,
      voice: selectedVoice,
      capabilities: caps,
    };
  }

  public static validateEmbeddingSelection(
    provider: AIProviderType,
    requestedModel?: string
  ): {
    provider: AIProviderType.OPENAI | AIProviderType.GEMINI;
    model: string;
    dimensions: number;
  } {
    if (provider !== AIProviderType.OPENAI && provider !== AIProviderType.GEMINI) {
      throw new BadRequestError(`Unsupported AI provider "${provider}".`);
    }

    const caps = EMBEDDING_CAPABILITIES[provider];
    if (!caps.supportsEmbeddings || !caps.defaultEmbeddingModel) {
      throw new BadRequestError(
        `Embeddings are not supported for AI provider "${provider}".`
      );
    }

    if (!this.isProviderConfigured(provider)) {
      throw new ServiceUnavailableError(
        `AI provider "${provider}" is not configured on the server.`
      );
    }

    const selectedId = requestedModel?.trim() || caps.defaultEmbeddingModel;
    const match = caps.embeddingModels.find((m) => m.id === selectedId);
    if (!match) {
      throw new BadRequestError(
        `Model "${selectedId}" is not an approved embedding model for provider "${provider}".`
      );
    }

    return {
      provider,
      model: match.id,
      dimensions: match.dimensions,
    };
  }
}
