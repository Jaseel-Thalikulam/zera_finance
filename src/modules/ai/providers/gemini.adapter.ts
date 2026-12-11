/**
 * WealthOS - Google Gemini Provider Adapter (Isolated)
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

const UNSUPPORTED_GEMINI_SCHEMA_KEYS = new Set([
  'additionalProperties',
  '$schema',
  'default',
  'title',
  '$id',
  'examples',
]);

export function normalizeGeminiModelId(model: string): string {
  const trimmed = model.trim();
  if (trimmed === 'gemini-2.5-pro') return 'gemini-3.5-pro';
  if (trimmed === 'gemini-2.5-flash' || trimmed.startsWith('gemini-2.5-')) {
    return 'gemini-3.5-flash-lite';
  }
  return trimmed;
}

/**
 * Gemini's v1beta FunctionDeclaration.parameters uses an OpenAPI-style schema subset
 * that rejects JSON Schema keywords such as `additionalProperties`, `$schema`, `default`, `title`, `$id`, and `examples`.
 */
export function sanitizeSchemaForGemini(schema: unknown): unknown {
  if (Array.isArray(schema)) {
    return schema.map(sanitizeSchemaForGemini);
  }
  if (!schema || typeof schema !== 'object') {
    return schema;
  }

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (UNSUPPORTED_GEMINI_SCHEMA_KEYS.has(key)) {
      continue;
    }
    out[key] = sanitizeSchemaForGemini(value);
  }
  return out;
}

export class GeminiProviderAdapter implements IAIProvider {
  public readonly providerType = AIProviderType.GEMINI;
  public readonly model: string;
  private readonly apiKey: string;

  constructor(params: { apiKey: string; model: string }) {
    this.apiKey = params.apiKey;
    this.model = normalizeGeminiModelId(params.model);
  }

  private buildRequestBody(request: AIProviderCompletionRequest) {
    const systemMsg = request.messages.find((m) => m.role === 'system')?.content;

    type GeminiPart =
      | { text: string }
      | {
          functionCall: { name: string; args: Record<string, unknown> };
          thoughtSignature?: string;
        }
      | { functionResponse: { name: string; response: { content: string } } };

    const contents: Array<{ role: 'user' | 'model'; parts: GeminiPart[] }> = [];

    for (const m of request.messages) {
      if (m.role === 'system') continue;

      let role: 'user' | 'model';
      const parts: GeminiPart[] = [];

      if ((m.role as string) === 'tool' || (m.role as string) === 'function') {
        role = 'user';
        parts.push({
          functionResponse: {
            name: m.toolName || 'tool',
            response: { content: m.content },
          },
        });
      } else if (m.role === 'assistant') {
        role = 'model';
        if (m.content) {
          parts.push({ text: m.content });
        }
        if (m.toolCalls && m.toolCalls.length > 0) {
          for (let i = 0; i < m.toolCalls.length; i++) {
            const tc = m.toolCalls[i];
            const thoughtSignature =
              tc.thoughtSignature ||
              (i === 0 ? 'context_engineering_is_the_way_to_go' : undefined);
            parts.push({
              functionCall: {
                name: tc.name,
                args: tc.arguments ?? {},
              },
              ...(thoughtSignature ? { thoughtSignature } : {}),
            });
          }
        }
        if (parts.length === 0) {
          parts.push({ text: '' });
        }
      } else {
        role = 'user';
        parts.push({ text: m.content });
      }

      const prev = contents[contents.length - 1];
      if (prev && prev.role === role) {
        prev.parts.push(...parts);
      } else {
        contents.push({ role, parts });
      }
    }

    const tools =
      request.tools && request.tools.length > 0
        ? [
          {
            functionDeclarations: request.tools.map((t) => ({
              name: t.name,
              description: t.description,
              parameters: sanitizeSchemaForGemini(t.parametersJsonSchema),
            })),
          },
        ]
        : undefined;

    return {
      ...(systemMsg ? { systemInstruction: { parts: [{ text: systemMsg }] } } : {}),
      contents,
      ...(tools ? { tools } : {}),
      generationConfig: {
        temperature: request.temperature ?? 0.2,
        ...(request.maxTokens ? { maxOutputTokens: request.maxTokens } : {}),
      },
    };
  }

  public async generateCompletion(
    request: AIProviderCompletionRequest,
    signal?: AbortSignal
  ): Promise<AIProviderCompletionResponse> {
    const hasToolResults = request.messages.some((m) => m.role === 'tool');
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      this.model
    )}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

    const response = await executeProviderFetchWithRetry({
      provider: AIProviderType.GEMINI,
      url: endpoint,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.buildRequestBody(request)),
      },
      signal,
      allowRetry: !hasToolResults,
    });

    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new BadRequestError('Gemini provider returned malformed JSON.');
    }

    const data = json as {
      candidates?: Array<{
        finishReason?: string;
        content?: {
          parts?: Array<{
            text?: string;
            thought?: boolean;
            thoughtSignature?: string;
            thought_signature?: string;
            functionCall?: { name?: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        cachedContentTokenCount?: number;
      };
    };

    const candidate = data?.candidates?.[0];
    const parts = candidate?.content?.parts;
    if (!candidate || !parts || parts.length === 0) {
      throw new BadRequestError('Gemini provider returned an empty or malformed response.');
    }

    const textParts: string[] = [];
    const toolCalls: AIProviderCompletionResponse['toolCalls'] = [];
    let pendingThoughtSignature: string | undefined;

    parts.forEach((p, idx) => {
      const partSig = p.thoughtSignature ?? p.thought_signature;
      if (partSig && !p.functionCall) {
        pendingThoughtSignature = partSig;
      }
      if (p.text && !p.thought) textParts.push(p.text);
      if (p.functionCall?.name) {
        const thoughtSignature = partSig ?? pendingThoughtSignature;
        pendingThoughtSignature = undefined;
        toolCalls.push({
          id: `gemini_tc_${Date.now()}_${idx}`,
          name: p.functionCall.name,
          arguments: p.functionCall.args ?? {},
          ...(thoughtSignature ? { thoughtSignature } : {}),
        });
      }
    });

    return {
      content: textParts.join('\n').trim().slice(0, AI_LIMITS.MAX_PROVIDER_RESPONSE_CHARS),
      toolCalls,
      finishReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
      usage: {
        inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
        ...(data.usageMetadata?.cachedContentTokenCount !== undefined
          ? { cachedTokens: data.usageMetadata.cachedContentTokenCount }
          : {}),
      },
    };
  }

  public async * generateCompletionStream(
    request: AIProviderCompletionRequest,
    signal?: AbortSignal
  ): AsyncIterable<AIProviderStreamChunk> {
    const hasToolResults = request.messages.some((m) => m.role === 'tool');
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      this.model
    )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(this.apiKey)}`;

    const response = await executeProviderFetchWithRetry({
      provider: AIProviderType.GEMINI,
      url: endpoint,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.buildRequestBody(request)),
      },
      signal,
      allowRetry: !hasToolResults,
    });
    if (!response.body) {
      throw new ServiceUnavailableError('Gemini provider returned an empty stream body.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    const toolCalls: AIProviderCompletionResponse['toolCalls'] = [];
    let pendingThoughtSignature: string | undefined;
    let inputTokens = 0;
    let outputTokens = 0;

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
          if (!payload || payload === '[DONE]') continue;

          let parsed: {
            candidates?: Array<{
              content?: {
                parts?: Array<{
                  text?: string;
                  thought?: boolean;
                  thoughtSignature?: string;
                  thought_signature?: string;
                  functionCall?: { name?: string; args?: Record<string, unknown> };
                }>;
              };
            }>;
            usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
          };
          try {
            parsed = JSON.parse(payload);
          } catch {
            continue;
          }

          if (parsed.usageMetadata) {
            inputTokens = parsed.usageMetadata.promptTokenCount ?? inputTokens;
            outputTokens = parsed.usageMetadata.candidatesTokenCount ?? outputTokens;
          }

          const parts = parsed.candidates?.[0]?.content?.parts ?? [];
          for (let idx = 0; idx < parts.length; idx++) {
            const p = parts[idx];
            const partSig = p.thoughtSignature ?? p.thought_signature;
            if (partSig && !p.functionCall) {
              pendingThoughtSignature = partSig;
            }
            if (p.text && !p.thought) {
              content += p.text;
              yield { type: 'content_delta', delta: p.text };
            }
            if (p.functionCall?.name) {
              const thoughtSignature = partSig ?? pendingThoughtSignature;
              pendingThoughtSignature = undefined;
              toolCalls.push({
                id: `gemini_tc_${Date.now()}_${toolCalls.length}_${idx}`,
                name: p.functionCall.name,
                arguments: p.functionCall.args ?? {},
                ...(thoughtSignature ? { thoughtSignature } : {}),
              });
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    yield {
      type: 'done',
      response: {
        content: content.trim(),
        toolCalls,
        finishReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
        usage: { inputTokens, outputTokens },
      },
    };
  }
}
