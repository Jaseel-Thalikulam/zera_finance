/**
 * WealthOS - OpenAI-Compatible Provider Adapter (Isolated)
 */

import { AIProviderType } from '@/types/enums';
import {
  BadRequestError,
  ServiceUnavailableError,
} from '@/lib/errors/app-error';
import { executeProviderFetchWithRetry } from './provider-reliability';
import { AI_LIMITS } from '@/lib/constants/ai';
import {
  AIProviderCompletionRequest,
  AIProviderCompletionResponse,
  AIProviderStreamChunk,
  IAIProvider,
} from './ai-provider.interface';

export class OpenAIProviderAdapter implements IAIProvider {
  public readonly providerType = AIProviderType.OPENAI;
  public readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(params: { apiKey: string; model: string; baseUrl?: string }) {
    this.apiKey = params.apiKey;
    this.model = params.model;
    this.baseUrl = (params.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  }

  private buildRequestBody(request: AIProviderCompletionRequest, stream: boolean) {
    const messagesPayload = request.messages.map((m) => {
      if (m.role === 'tool') {
        return {
          role: 'tool',
          tool_call_id: m.toolCallId,
          content: m.content,
        };
      }
      if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
        return {
          role: 'assistant',
          content: m.content || null,
          tool_calls: m.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: {
              name: tc.name,
              arguments: JSON.stringify(tc.arguments),
            },
          })),
        };
      }
      return {
        role: m.role,
        content: m.content,
      };
    });

    const toolsPayload =
      request.tools && request.tools.length > 0
        ? request.tools.map((t) => ({
          type: 'function',
          function: {
            name: t.name,
            description: t.description,
            parameters: t.parametersJsonSchema,
          },
        }))
        : undefined;

    return {
      model: this.model,
      messages: messagesPayload,
      ...(toolsPayload ? { tools: toolsPayload, tool_choice: 'auto' } : {}),
      temperature: request.temperature ?? 0.2,
      ...(request.maxTokens ? { max_tokens: request.maxTokens } : {}),
      ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
    };
  }

  public async generateCompletion(
    request: AIProviderCompletionRequest,
    signal?: AbortSignal
  ): Promise<AIProviderCompletionResponse> {
        const hasToolResults = request.messages.some((m) => m.role === 'tool');
        const response = await executeProviderFetchWithRetry({
          provider: AIProviderType.OPENAI,
          url: `${this.baseUrl}/chat/completions`,
          init: {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${this.apiKey}`,
            },
            body: JSON.stringify(this.buildRequestBody(request, false)),
    },
    signal,
      allowRetry: !hasToolResults,
    });

let json: unknown;
try {
  json = await response.json();
} catch {
  throw new BadRequestError('AI provider returned malformed JSON.');
}

const data = json as {
  choices?: Array<{
    finish_reason?: string;
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
  };
};

const choice = data?.choices?.[0];
if (!choice || !choice.message) {
  throw new BadRequestError('AI provider returned an unexpected response structure.');
}

const parsedToolCalls: AIProviderCompletionResponse['toolCalls'] = [];
for (const tc of choice.message.tool_calls || []) {
  if (!tc.id || !tc.function?.name) {
    throw new BadRequestError('AI provider returned a malformed tool call.');
  }
  let parsedArgs: Record<string, unknown> = {};
  if (tc.function.arguments) {
    try {
      parsedArgs = JSON.parse(tc.function.arguments) as Record<string, unknown>;
    } catch {
      throw new BadRequestError('AI provider returned malformed JSON tool arguments.');
    }
  }
  parsedToolCalls.push({
    id: tc.id,
    name: tc.function.name,
    arguments: parsedArgs,
  });
}

return {
  content: (choice.message.content || '').slice(0, AI_LIMITS.MAX_PROVIDER_RESPONSE_CHARS),
  toolCalls: parsedToolCalls,
  finishReason:
    choice.finish_reason === 'tool_calls'
      ? 'tool_calls'
      : choice.finish_reason === 'stop'
        ? 'stop'
        : choice.finish_reason === 'length'
          ? 'length'
          : 'unknown',
  usage: {
    inputTokens: data.usage?.prompt_tokens ?? 0,
    outputTokens: data.usage?.completion_tokens ?? 0,
    ...(data.usage?.prompt_tokens_details?.cached_tokens !== undefined
      ? { cachedTokens: data.usage.prompt_tokens_details.cached_tokens }
      : {}),
  },
};
  }

  public async * generateCompletionStream(
  request: AIProviderCompletionRequest,
  signal ?: AbortSignal
): AsyncIterable < AIProviderStreamChunk > {
      const hasToolResults = request.messages.some((m) => m.role === 'tool');
      const response = await executeProviderFetchWithRetry({
        provider: AIProviderType.OPENAI,
        url: `${this.baseUrl}/chat/completions`,
        init: {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify(this.buildRequestBody(request, true)),
    },
    signal,
    allowRetry: !hasToolResults,
  });
  if(!response.body) {
  throw new ServiceUnavailableError('AI provider returned an empty stream body.');
}

const reader = response.body.getReader();
const decoder = new TextDecoder();
let buffer = '';
let content = '';
let finishReason: AIProviderCompletionResponse['finishReason'] = 'unknown';
let inputTokens = 0;
let outputTokens = 0;
const toolCallMap = new Map<number, { id: string; name: string; argsRaw: string }>();

try {
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;

      let parsed: {
        choices?: Array<{
          finish_reason?: string | null;
          delta?: {
            content?: string | null;
            tool_calls?: Array<{
              index?: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      try {
        parsed = JSON.parse(payload);
      } catch {
        continue;
      }

      if (parsed.usage) {
        inputTokens = parsed.usage.prompt_tokens ?? inputTokens;
        outputTokens = parsed.usage.completion_tokens ?? outputTokens;
      }

      const choice = parsed.choices?.[0];
      if (!choice) continue;

      if (choice.finish_reason === 'tool_calls') finishReason = 'tool_calls';
      else if (choice.finish_reason === 'stop') finishReason = 'stop';
      else if (choice.finish_reason === 'length') finishReason = 'length';

      const deltaText = choice.delta?.content;
      if (deltaText) {
        content += deltaText;
            yield { type: 'content_delta', delta: deltaText };
      }

      for (const tc of choice.delta?.tool_calls ?? []) {
        const idx = tc.index ?? 0;
        const existing = toolCallMap.get(idx) ?? {
          id: tc.id || `openai_tc_${Date.now()}_${idx}`,
          name: tc.function?.name || '',
          argsRaw: '',
        };
        if (tc.id) existing.id = tc.id;
        if (tc.function?.name) existing.name = tc.function.name;
        if (tc.function?.arguments) existing.argsRaw += tc.function.arguments;
        toolCallMap.set(idx, existing);
      }
    }
  }
} finally {
  reader.releaseLock();
}

const parsedToolCalls: AIProviderCompletionResponse['toolCalls'] = [];
for (const tc of Array.from(toolCallMap.entries())
  .sort(([a], [b]) => a - b)
  .map(([, v]) => v)) {
  if (!tc.name) continue;
  let parsedArgs: Record<string, unknown> = {};
  if (tc.argsRaw) {
    try {
      parsedArgs = JSON.parse(tc.argsRaw) as Record<string, unknown>;
    } catch {
      throw new BadRequestError('AI provider returned malformed JSON tool arguments.');
    }
  }
  parsedToolCalls.push({
    id: tc.id,
    name: tc.name,
    arguments: parsedArgs,
  });
}

    yield {
  type: 'done',
    response: {
    content,
      toolCalls: parsedToolCalls,
        finishReason: parsedToolCalls.length > 0 ? 'tool_calls' : finishReason,
          usage: { inputTokens, outputTokens },
  },
};
  }
}
