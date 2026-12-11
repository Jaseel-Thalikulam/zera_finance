/**
 * WealthOS - Provider-Independent AI Adapter Contract
 */

import { AIProviderType } from '@/types/enums';

export interface AIProviderToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  thoughtSignature?: string;
}

export interface AIProviderMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCallId?: string;
  toolName?: string;
  toolCalls?: AIProviderToolCall[];
}

export interface AIProviderToolSpec {
  name: string;
  description: string;
  parametersJsonSchema: Record<string, unknown>;
}

export interface AIProviderCompletionRequest {
  messages: AIProviderMessage[];
  tools?: AIProviderToolSpec[];
  temperature?: number;
  maxTokens?: number;
}

export interface AIProviderCompletionResponse {
  content: string;
  toolCalls: AIProviderToolCall[];
  finishReason: 'stop' | 'tool_calls' | 'length' | 'unknown';
  usage: {
    inputTokens: number;
    outputTokens: number;
    cachedTokens?: number;
  };
}

export type AIProviderStreamChunk =
  | {
      type: 'content_delta';
      delta: string;
    }
  | {
      type: 'done';
      response: AIProviderCompletionResponse;
    };

export interface IAIProvider {
  readonly providerType: AIProviderType;
  readonly model: string;
  generateCompletion(
    request: AIProviderCompletionRequest,
    signal?: AbortSignal
  ): Promise<AIProviderCompletionResponse>;

  generateCompletionStream?(
    request: AIProviderCompletionRequest,
    signal?: AbortSignal
  ): AsyncIterable<AIProviderStreamChunk>;
}
