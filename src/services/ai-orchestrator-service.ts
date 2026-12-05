/**
 * WealthOS - AI Financial Assistant Orchestrator Service (Phase 8.1 - 8.3)
 * Coordinates provider completions & SSE streaming, multi-turn conversational context,
 * bounded read-only tool execution, idempotent persistence, rate limiting, and usage telemetry.
 */

import mongoose from 'mongoose';
import {
  AIMessageRole,
  AIMessageStatus,
  AIProviderType,
  AIRequestStatus,
  AIStreamEventType,
} from '@/types/enums';
import {
  AIChatResponse,
  AIConversationalState,
  AIStreamEvent,
  AIToolCallSummary,
  AIToolExecutionRecord,
} from '@/types/ai';
import { AI_LIMITS } from '@/lib/constants/ai';
import { ResponseMessages } from '@/lib/constants/messages';
import {
  BadRequestError,
  ConflictError,
  RateLimitError,
  ServiceUnavailableError,
  ValidationError,
} from '@/lib/errors/app-error';
import {
  AIChatRequestInput,
  AIChatRequestSchema,
} from '@/lib/validators/ai.validator';
import {
  AIProviderCompletionResponse,
  AIProviderMessage,
  IAIProvider,
} from '@/modules/ai/providers/ai-provider.interface';
import { AIProviderFactory } from '@/modules/ai/providers/provider-factory';
import {
  sanitizeUntrustedText,
  WEALTHOS_ASSISTANT_SYSTEM_PROMPT,
  wrapUntrustedEvidence,
} from '@/modules/ai/prompts/system-prompt';
import { FinancialContextEngine } from '@/modules/ai/context/financial-context-engine';
import { ConversationalContextManager } from '@/modules/ai/context/conversation-context-manager';
import { ActionDraftGenerator } from '@/modules/ai/actions/action-draft-generator';
import { AIFileService } from '@/modules/ai/files/ai-file-service';
import { AIFile } from '@/modules/ai/files/ai-file.model';
import { DocumentRetrievalService } from '@/modules/ai/rag/document-retrieval-service';
import type { IEmbeddingProvider } from '@/modules/ai/rag/rag.interface';
import { AIFileStatus } from '@/types/enums';
import { User } from '@/models';
import { createFinancialToolRegistry } from '@/modules/ai/tools/financial-tools';
import { AIToolRegistry } from '@/modules/ai/tools/tool-registry';
import { selectToolsForIntent } from '@/modules/ai/tools/tool-selector';
import { AIConversationService } from './ai-conversation-service';
import { AIUsageService } from './ai-usage-service';

export interface AIOrchestratorOptions {
  providerOverride?: IAIProvider;
  embeddingProviderOverride?: IEmbeddingProvider;
  toolRegistryOverride?: AIToolRegistry;
  rateLimitOverrides?: { maxPerMinute?: number; maxPerDay?: number };
  maxToolCalls?: number;
  providerTimeoutMs?: number;
}

const inFlightRequestKeys = new Set<string>();

export class AIOrchestratorService {
  private static async executeOrchestration(params: {
    userId: string | mongoose.Types.ObjectId;
    rawInput: AIChatRequestInput;
    options: AIOrchestratorOptions;
    streamMode: boolean;
    emitEvent?: (event: AIStreamEvent) => void;
    abortSignal?: AbortSignal;
  }): Promise<AIChatResponse> {
    const { userId, rawInput, options, streamMode, emitEvent, abortSignal } = params;
    const parsed = AIChatRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const input = parsed.data;
    const userIdStr = userId.toString();
    const startTime = Date.now();
    const requestId = new mongoose.Types.ObjectId().toString();

    const dedupeKey = input.idempotencyKey
      ? `${userIdStr}:${input.conversationId || 'new'}:${input.idempotencyKey}`
      : null;

    if (dedupeKey && inFlightRequestKeys.has(dedupeKey)) {
      throw new ConflictError(ResponseMessages.AI_DUPLICATE_REQUEST);
    }
    if (dedupeKey) {
      inFlightRequestKeys.add(dedupeKey);
    }

    try {
      // 0. Fast-path idempotent replay check BEFORE consuming a rate-limit slot
      if (input.conversationId && input.idempotencyKey) {
        const preExistingTurn = await AIConversationService.findIdempotentTurn(
          userId,
          input.conversationId,
          input.idempotencyKey
        );
        if (preExistingTurn) {
          const convDetail = await AIConversationService.getConversationWithMessages(
            userId,
            input.conversationId,
            { page: 1, limit: 1 }
          );
          const replayState = await AIConversationService.getConversationalState(
            userId,
            input.conversationId
          );
          const replayFollowUps = replayState
            ? ConversationalContextManager.buildSuggestedFollowUps(
              replayState.lastDomains,
              replayState
            )
            : [];

          const replayProvider =
            convDetail.conversation.provider ?? input.provider ?? AIProviderType.OPENAI;
          const replayModel =
            convDetail.conversation.model ?? input.model ?? 'default';

          if (streamMode && emitEvent) {
            emitEvent({
              type: AIStreamEventType.MESSAGE_START,
              conversationId: input.conversationId,
              userMessageId: preExistingTurn.userMessage.id,
              requestId,
            });
            emitEvent({
              type: AIStreamEventType.CONTENT_DELTA,
              delta: preExistingTurn.assistantMessage.content,
            });
            emitEvent({
              type: AIStreamEventType.MESSAGE_COMPLETE,
              conversationId: input.conversationId,
              assistantMessageId: preExistingTurn.assistantMessage.id,
              content: preExistingTurn.assistantMessage.content,
              suggestedFollowUps: replayFollowUps,
              conversationalState: replayState ?? undefined,
              usage: {
                provider: replayProvider,
                model: replayModel,
                inputTokens: 0,
                outputTokens: 0,
                toolExecutions: 0,
                durationMs: Date.now() - startTime,
                estimatedCostUsd: null,
              },
            });
          }

          return {
            conversation: convDetail.conversation,
            userMessage: preExistingTurn.userMessage,
            assistantMessage: preExistingTurn.assistantMessage,
            suggestedFollowUps: replayFollowUps,
            usage: {
              provider: replayProvider,
              model: replayModel,
              inputTokens: 0,
              outputTokens: 0,
              toolExecutions: 0,
              durationMs: Date.now() - startTime,
              estimatedCostUsd: null,
            },
          };
        }
      }

      // 1. Enforce per-user rate limit (one atomic slot per new generation request)
      try {
        await AIUsageService.enforceRateLimit(userId, {
          ...options.rateLimitOverrides,
          requestId,
        });
      } catch (err) {
        if (err instanceof RateLimitError) {
          await AIUsageService.recordUsage({
            userId,
            provider: options.providerOverride?.providerType ?? AIProviderType.OPENAI,
            modelName: options.providerOverride?.model ?? 'rate-limited',
            inputTokens: 0,
            outputTokens: 0,
            toolExecutions: 0,
            durationMs: Date.now() - startTime,
            status: AIRequestStatus.RATE_LIMITED,
          });
        }
        throw err;
      }

      // 2. Resolve configured provider & validated model selection
      let provider: IAIProvider;
      try {
        provider =
          options.providerOverride ??
          AIProviderFactory.createForSelection(input.provider, input.model);
      } catch (err) {
        await AIUsageService.recordUsage({
          userId,
          provider: input.provider ?? AIProviderType.OPENAI,
          modelName: input.model ?? 'unconfigured',
          inputTokens: 0,
          outputTokens: 0,
          toolExecutions: 0,
          durationMs: Date.now() - startTime,
          status: AIRequestStatus.CONFIG_ERROR,
        });
        throw err;
      }

      // 3. Ensure user-owned conversation exists
      let conversationId = input.conversationId;
      if (!conversationId) {
        const titleSnippet = sanitizeUntrustedText(input.message, 60) || 'Financial Question';
        const createdConv = await AIConversationService.createConversation(userId, {
          title: titleSnippet,
          ...(input.provider ? { provider: input.provider } : {}),
          ...(input.model ? { model: input.model } : {}),
        });
        conversationId = createdConv.id;
      } else if (input.provider || input.model) {
        await AIConversationService.updateConversation(userId, conversationId, {
          ...(input.provider ? { provider: input.provider } : {}),
          ...(input.model ? { model: input.model } : {}),
        }).catch(() => undefined);
      }

      // 4. Idempotent replay check (prevents duplicate persistence on retry/disconnect)
      if (input.idempotencyKey) {
        const existingTurn = await AIConversationService.findIdempotentTurn(
          userId,
          conversationId,
          input.idempotencyKey
        );
        if (existingTurn) {
          const convDetail = await AIConversationService.getConversationWithMessages(
            userId,
            conversationId,
            { page: 1, limit: 1 }
          );
          const replayState = await AIConversationService.getConversationalState(
            userId,
            conversationId
          );
          const replayFollowUps = replayState
            ? ConversationalContextManager.buildSuggestedFollowUps(
              replayState.lastDomains,
              replayState
            )
            : [];

          if (streamMode && emitEvent) {
            emitEvent({
              type: AIStreamEventType.MESSAGE_START,
              conversationId,
              userMessageId: existingTurn.userMessage.id,
              requestId,
            });
            emitEvent({
              type: AIStreamEventType.CONTENT_DELTA,
              delta: existingTurn.assistantMessage.content,
            });
            emitEvent({
              type: AIStreamEventType.MESSAGE_COMPLETE,
              conversationId,
              assistantMessageId: existingTurn.assistantMessage.id,
              content: existingTurn.assistantMessage.content,
              suggestedFollowUps: replayFollowUps,
              conversationalState: replayState ?? undefined,
              usage: {
                provider: provider.providerType,
                model: provider.model,
                inputTokens: 0,
                outputTokens: 0,
                toolExecutions: 0,
                durationMs: Date.now() - startTime,
                estimatedCostUsd: null,
              },
            });
          }

          return {
            conversation: convDetail.conversation,
            userMessage: existingTurn.userMessage,
            assistantMessage: existingTurn.assistantMessage,
            suggestedFollowUps: replayFollowUps,
            usage: {
              provider: provider.providerType,
              model: provider.model,
              inputTokens: 0,
              outputTokens: 0,
              toolExecutions: 0,
              durationMs: Date.now() - startTime,
              estimatedCostUsd: null,
            },
          };
        }
      }

      // 5. Load bounded history, conversational context state, and verified document / RAG evidence
      const requestedAttachmentIds = input.attachmentIds ?? [];
      const [historyData, previousState, indexedInScope] = await Promise.all([
        AIConversationService.getConversationWithMessages(userId, conversationId, {
          page: 1,
          limit: AI_LIMITS.MAX_CONVERSATION_HISTORY_MESSAGES,
        }),
        AIConversationService.getConversationalState(userId, conversationId),
        AIFile.find({
          userId: new mongoose.Types.ObjectId(userIdStr),
          status: AIFileStatus.INDEXED,
          retentionExpiresAt: { $gt: new Date() },
          ...(requestedAttachmentIds.length > 0
            ? { _id: { $in: requestedAttachmentIds } }
            : { conversationId: new mongoose.Types.ObjectId(conversationId) }),
        })
          .select('_id')
          .lean(),
      ]);

      const indexedIdSet = new Set(indexedInScope.map((f) => f._id.toString()));
      const indexedFileIds = Array.from(indexedIdSet);
      const nonIndexedAttachmentIds = requestedAttachmentIds.filter(
        (id) => !indexedIdSet.has(id)
      );

      let ragResult = null;
      if (indexedFileIds.length > 0) {
        try {
          ragResult = await DocumentRetrievalService.retrieveEvidence(
            {
              userId: userIdStr,
              query: input.message,
              fileIds: indexedFileIds,
              provider: input.provider,
            },
            { embeddingProviderOverride: options.embeddingProviderOverride }
          );
        } catch {
          // If embedding provider is not configured on the server, fall back cleanly to direct extracted evidence
          ragResult = null;
        }
      }

      const fallbackIds =
        ragResult === null ? requestedAttachmentIds : nonIndexedAttachmentIds;
      const directDocEvidence = await AIFileService.buildDocumentEvidenceContext(
        userIdStr,
        fallbackIds,
        input.message
      );

      const docEvidence = {
        attachments: [
          ...(ragResult?.attachments ?? []),
          ...directDocEvidence.attachments,
        ],
        citations: [...(ragResult?.citations ?? []), ...directDocEvidence.citations],
        promptBlock: [
          ragResult?.promptBlock ?? '',
          directDocEvidence.promptBlock,
        ]
          .filter(Boolean)
          .join('\n\n'),
      };

      const messageMetadata = {
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
        ...(docEvidence.attachments.length > 0 ? { attachments: docEvidence.attachments } : {}),
      };

      const userMessage = await AIConversationService.appendMessage({
        userId,
        conversationId,
        role: AIMessageRole.USER,
        content: input.message,
        status: AIMessageStatus.COMPLETED,
        metadata: Object.keys(messageMetadata).length > 0 ? messageMetadata : undefined,
      });

      if (streamMode && emitEvent && docEvidence.citations.length > 0) {
        emitEvent({
          type: AIStreamEventType.DOCUMENT_EVIDENCE,
          citations: docEvidence.citations,
        });
      }

      if (streamMode && emitEvent) {
        emitEvent({
          type: AIStreamEventType.MESSAGE_START,
          conversationId,
          userMessageId: userMessage.id,
          requestId,
        });
      }

      // 6. Ambiguous follow-up clarification check
      const clarification = ConversationalContextManager.detectClarificationNeeded(
        input.message,
        previousState
      );
      if (clarification.needsClarification && clarification.clarifyingQuestion) {
        const clarificationContent =
          clarification.clarifyingQuestion +
          (clarification.candidateInterpretations &&
            clarification.candidateInterpretations.length > 0
            ? `\n\nFor example:\n${clarification.candidateInterpretations
              .map((c) => `- ${c}`)
              .join('\n')}`
            : '');

        if (streamMode && emitEvent) {
          emitEvent({
            type: AIStreamEventType.CONTENT_DELTA,
            delta: clarificationContent,
          });
        }

        const assistantMessage = await AIConversationService.appendMessage({
          userId,
          conversationId,
          role: AIMessageRole.ASSISTANT,
          content: clarificationContent,
          status: AIMessageStatus.COMPLETED,
          metadata: messageMetadata,
        });

        const latestConv = await AIConversationService.getConversationWithMessages(
          userId,
          conversationId,
          { page: 1, limit: 1 }
        );
        const durationMs = Date.now() - startTime;
        const suggestedFollowUps = clarification.candidateInterpretations ?? [];

        if (streamMode && emitEvent) {
          emitEvent({
            type: AIStreamEventType.MESSAGE_COMPLETE,
            conversationId,
            assistantMessageId: assistantMessage.id,
            content: clarificationContent,
            suggestedFollowUps,
            conversationalState: previousState ?? undefined,
            usage: {
              provider: provider.providerType,
              model: provider.model,
              inputTokens: 0,
              outputTokens: 0,
              toolExecutions: 0,
              durationMs,
              estimatedCostUsd: null,
            },
          });
        }

        return {
          conversation: latestConv.conversation,
          userMessage,
          assistantMessage,
          suggestedFollowUps,
          usage: {
            provider: provider.providerType,
            model: provider.model,
            inputTokens: 0,
            outputTokens: 0,
            toolExecutions: 0,
            durationMs,
            estimatedCostUsd: null,
          },
        };
      }

      // 6b. Natural-language action draft preparation (strictly non-approving, non-executing)
      const userDoc = await User.findById(userIdStr).select('currency').lean();
      const draftResult = await ActionDraftGenerator.tryPrepareActionDraft({
        userId: userIdStr,
        conversationId,
        message: input.message,
        defaultCurrency: userDoc?.currency || 'INR',
      });

      if (draftResult.matched) {
        const draftText = draftResult.needsClarification
          ? draftResult.clarificationMessage
          : draftResult.explanationMessage;

        if (streamMode && emitEvent) {
          if (!draftResult.needsClarification) {
            emitEvent({
              type: AIStreamEventType.ACTION_DRAFT_CREATED,
              action: draftResult.action,
            });
          }
          emitEvent({
            type: AIStreamEventType.CONTENT_DELTA,
            delta: draftText,
          });
        }

        const assistantMessage = await AIConversationService.appendMessage({
          userId,
          conversationId,
          role: AIMessageRole.ASSISTANT,
          content: draftText,
          status: AIMessageStatus.COMPLETED,
          metadata: messageMetadata,
        });

        const latestConv = await AIConversationService.getConversationWithMessages(
          userId,
          conversationId,
          { page: 1, limit: 1 }
        );
        const durationMs = Date.now() - startTime;
        const createdActionDrafts = draftResult.needsClarification
          ? undefined
          : [draftResult.action];

        if (streamMode && emitEvent) {
          emitEvent({
            type: AIStreamEventType.MESSAGE_COMPLETE,
            conversationId,
            assistantMessageId: assistantMessage.id,
            content: draftText,
            suggestedFollowUps: [],
            conversationalState: previousState ?? undefined,
            usage: {
              provider: provider.providerType,
              model: provider.model,
              inputTokens: 0,
              outputTokens: 0,
              toolExecutions: 0,
              durationMs,
              estimatedCostUsd: null,
            },
          });
        }

        return {
          conversation: latestConv.conversation,
          userMessage,
          assistantMessage,
          suggestedFollowUps: [],
          ...(createdActionDrafts ? { createdActionDrafts } : {}),
          usage: {
            provider: provider.providerType,
            model: provider.model,
            inputTokens: 0,
            outputTokens: 0,
            toolExecutions: 0,
            durationMs,
            estimatedCostUsd: null,
          },
        };
      }

      // 7. Resolve follow-up context & build fresh financial context
      const followUp = ConversationalContextManager.resolveFollowUpContext(
        input.message,
        previousState
      );

      const registry = options.toolRegistryOverride ?? createFinancialToolRegistry();
      const maxTools = options.maxToolCalls ?? AI_LIMITS.MAX_TOOL_CALLS_PER_REQUEST;
      const providerTimeoutMs = options.providerTimeoutMs ?? AI_LIMITS.PROVIDER_REQUEST_TIMEOUT_MS;
      const requestDeadline = startTime + Math.max(providerTimeoutMs * 2, 30000);

      const queryContext = await FinancialContextEngine.buildQueryContext(userIdStr, input.message);
      const effectiveDomains = Array.from(
        new Set([...queryContext.detectedDomains, ...followUp.inheritedDomains])
      );

      const contextMessage = `Relevant Financial Context (passive evidence only): ${wrapUntrustedEvidence(
        JSON.stringify({
          domains: effectiveDomains,
          currency: queryContext.currency,
          missingData: queryContext.missingData,
          staleValuations: queryContext.staleValuations,
          slices: queryContext.slices,
        })
      )}`;

      const systemParts = [WEALTHOS_ASSISTANT_SYSTEM_PROMPT];
      if (followUp.resolvedInstructionBlock) {
        systemParts.push(followUp.resolvedInstructionBlock);
      }
      if (docEvidence.promptBlock) {
        systemParts.push(docEvidence.promptBlock);
      }
      systemParts.push(contextMessage);

      const modelMessages: AIProviderMessage[] = [
        { role: 'system', content: systemParts.join('\n\n') },
        ...historyData.messages
          .filter((m) => m.role === AIMessageRole.USER || m.role === AIMessageRole.ASSISTANT)
          .map((m) => ({
            role: m.role === AIMessageRole.USER ? ('user' as const) : ('assistant' as const),
            content: m.content,
          })),
        { role: 'user', content: input.message },
      ];

      const recentUserMessages = historyData.messages
        .filter((m) => m.role === AIMessageRole.USER)
        .map((m) => m.content);
      const selectedTools = selectToolsForIntent({
        message: input.message,
        recentUserMessages,
        allTools: registry.getToolSpecs(),
      });

      let totalInputTokens = 0;
      let totalOutputTokens = 0;
      let totalCachedTokens = 0;
      let toolExecutions = 0;
      const allToolCalls: AIToolCallSummary[] = [];
      const allToolResults: AIToolExecutionRecord[] = [];
      let finalAssistantText = '';
      let aborted = false;

      try {
        for (let step = 0; step <= maxTools; step++) {
          if (abortSignal?.aborted) {
            aborted = true;
            break;
          }

          const remainingBudgetMs = requestDeadline - Date.now();
          if (remainingBudgetMs <= 0) {
            throw new ServiceUnavailableError(ResponseMessages.AI_PROVIDER_TIMEOUT);
          }

          const controller = new AbortController();
          const onParentAbort = () => controller.abort();
          if (abortSignal) {
            abortSignal.addEventListener('abort', onParentAbort, { once: true });
          }
          const timer = setTimeout(
            () => controller.abort(),
            Math.min(providerTimeoutMs, remainingBudgetMs)
          );

          let completion: AIProviderCompletionResponse | null = null;
          let streamedContentThisStep = '';
          try {
            if (streamMode && provider.generateCompletionStream) {
              for await (const chunk of provider.generateCompletionStream(
                {
                  messages: modelMessages,
                  tools: selectedTools,
                },
                controller.signal
              )) {
                if (abortSignal?.aborted) {
                  aborted = true;
                  break;
                }
                if (chunk.type === 'content_delta') {
                  streamedContentThisStep += chunk.delta;
                  emitEvent?.({
                    type: AIStreamEventType.CONTENT_DELTA,
                    delta: chunk.delta,
                  });
                } else if (chunk.type === 'done') {
                  completion = chunk.response;
                }
              }
            } else {
              completion = await provider.generateCompletion(
                {
                  messages: modelMessages,
                  tools: selectedTools,
                },
                controller.signal
              );
              if (streamMode && completion.content && (!completion.toolCalls || completion.toolCalls.length === 0)) {
                emitEvent?.({
                  type: AIStreamEventType.CONTENT_DELTA,
                  delta: completion.content,
                });
              }
            }
          } catch (err) {
            if (abortSignal?.aborted) {
              aborted = true;
              if (streamedContentThisStep && !finalAssistantText) {
                finalAssistantText = streamedContentThisStep;
              }
              break;
            }
            throw err;
          } finally {
            clearTimeout(timer);
            if (abortSignal) {
              abortSignal.removeEventListener('abort', onParentAbort);
            }
          }

          if (aborted) {
            if (streamedContentThisStep && !finalAssistantText) {
              finalAssistantText = streamedContentThisStep;
            }
            break;
          }

          if (!completion) {
            throw new ServiceUnavailableError('AI provider stream ended without a completion payload.');
          }

          totalInputTokens += completion.usage.inputTokens;
          totalOutputTokens += completion.usage.outputTokens;
          totalCachedTokens += completion.usage.cachedTokens ?? 0;

          if (!completion.toolCalls || completion.toolCalls.length === 0) {
            finalAssistantText = completion.content;
            break;
          }

          if (toolExecutions + completion.toolCalls.length > maxTools) {
            throw new BadRequestError(ResponseMessages.AI_TOOL_LIMIT_EXCEEDED);
          }

          modelMessages.push({
            role: 'assistant',
            content: completion.content || '',
            toolCalls: completion.toolCalls,
          });

          for (const tc of completion.toolCalls) {
            if (abortSignal?.aborted) {
              aborted = true;
              break;
            }
            toolExecutions += 1;
            allToolCalls.push({
              id: tc.id,
              name: tc.name,
              arguments: tc.arguments,
            });

            if (streamMode && emitEvent) {
              emitEvent({
                type: AIStreamEventType.TOOL_START,
                toolCallId: tc.id,
                toolName: tc.name,
                arguments: tc.arguments,
              });
            }

            const execRes = await registry.executeTool(userIdStr, tc.name, tc.arguments);
            const record: AIToolExecutionRecord = {
              toolCallId: tc.id,
              name: tc.name,
              success: true,
              summary: execRes.output,
            };
            allToolResults.push(record);

            if (streamMode && emitEvent) {
              emitEvent({
                type: AIStreamEventType.TOOL_COMPLETE,
                toolCallId: tc.id,
                toolName: tc.name,
                success: true,
              });
            }

            modelMessages.push({
              role: 'tool',
              toolCallId: tc.id,
              toolName: tc.name,
              content: JSON.stringify(execRes.output),
            });
          }

          if (streamMode && emitEvent && allToolResults.length > 0) {
            emitEvent({
              type: AIStreamEventType.EVIDENCE,
              toolResults: allToolResults,
            });
          }
        }

        if (!aborted && !finalAssistantText) {
          throw new BadRequestError(ResponseMessages.AI_TOOL_LIMIT_EXCEEDED);
        }

        const persistedContent =
          finalAssistantText || (aborted ? '[Response cancelled by user]' : '');

        const assistantMessage = await AIConversationService.appendMessage({
          userId,
          conversationId,
          role: AIMessageRole.ASSISTANT,
          content: persistedContent,
          toolCalls: allToolCalls.length > 0 ? allToolCalls : undefined,
          toolResults: allToolResults.length > 0 ? allToolResults : undefined,
          status: AIMessageStatus.COMPLETED,
          metadata: {
            ...(messageMetadata ?? {}),
            ...(docEvidence.citations.length > 0
              ? { citations: docEvidence.citations }
              : {}),
            ...(aborted ? { aborted: true } : {}),
          },
        });

        const updatedState: AIConversationalState =
          ConversationalContextManager.extractConversationalState({
            previousState,
            userMessage: input.message,
            assistantContent: persistedContent,
            toolResults: allToolResults,
            domains: effectiveDomains,
            defaultCurrency: queryContext.currency,
          });

        await AIConversationService.updateConversationalState(
          userId,
          conversationId,
          updatedState
        );

        const suggestedFollowUps = ConversationalContextManager.buildSuggestedFollowUps(
          effectiveDomains,
          updatedState
        );

        const durationMs = Date.now() - startTime;
        const estimatedCostUsd = await AIUsageService.recordUsage({
          userId,
          conversationId,
          requestId,
          requestType: streamMode ? 'STREAM' : toolExecutions > 0 ? 'TOOL_CALL' : 'CHAT',
          provider: provider.providerType,
          modelName: provider.model,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          cachedTokens: totalCachedTokens,
          toolExecutions,
          durationMs,
          status: AIRequestStatus.SUCCESS,
        });

        const latestConv = await AIConversationService.getConversationWithMessages(
          userId,
          conversationId,
          { page: 1, limit: 1 }
        );

        if (streamMode && emitEvent) {
          emitEvent({
            type: AIStreamEventType.MESSAGE_COMPLETE,
            conversationId,
            assistantMessageId: assistantMessage.id,
            content: persistedContent,
            suggestedFollowUps,
            conversationalState: updatedState,
            aborted,
            usage: {
              provider: provider.providerType,
              model: provider.model,
              inputTokens: totalInputTokens,
              outputTokens: totalOutputTokens,
              toolExecutions,
              durationMs,
              estimatedCostUsd,
            },
          });
        }

        return {
          conversation: latestConv.conversation,
          userMessage,
          assistantMessage,
          suggestedFollowUps,
          usage: {
            provider: provider.providerType,
            model: provider.model,
            inputTokens: totalInputTokens,
            outputTokens: totalOutputTokens,
            toolExecutions,
            durationMs,
            estimatedCostUsd,
          },
        };
      } catch (err) {
        const durationMs = Date.now() - startTime;
        const status =
          err instanceof ServiceUnavailableError &&
            err.message === ResponseMessages.AI_PROVIDER_TIMEOUT
            ? AIRequestStatus.TIMEOUT
            : err instanceof RateLimitError
              ? AIRequestStatus.RATE_LIMITED
              : AIRequestStatus.FAILED;

        const errSource =
          err &&
            typeof err === 'object' &&
            'details' in err &&
            err.details &&
            typeof err.details === 'object' &&
            'source' in err.details
            ? String((err.details as { source?: unknown }).source || '')
            : err instanceof Error
              ? err.name
              : 'UNKNOWN_ERROR';

        await AIUsageService.recordUsage({
          userId,
          conversationId,
          requestId,
          requestType: streamMode ? 'STREAM' : 'CHAT',
          provider: provider.providerType,
          modelName: provider.model,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          toolExecutions,
          durationMs,
          status,
          errorClassification: errSource || null,
        });
        throw err;
      }
    } finally {
      if (dedupeKey) {
        inFlightRequestKeys.delete(dedupeKey);
      }
    }
  }

  public static async chat(
    userId: string | mongoose.Types.ObjectId,
    rawInput: AIChatRequestInput,
    options: AIOrchestratorOptions = {}
  ): Promise<AIChatResponse> {
    return this.executeOrchestration({
      userId,
      rawInput,
      options,
      streamMode: false,
    });
  }

  public static async chatStream(
    userId: string | mongoose.Types.ObjectId,
    rawInput: AIChatRequestInput,
    emitEvent: (event: AIStreamEvent) => void,
    options: AIOrchestratorOptions = {},
    abortSignal?: AbortSignal
  ): Promise<AIChatResponse> {
    return this.executeOrchestration({
      userId,
      rawInput,
      options,
      streamMode: true,
      emitEvent,
      abortSignal,
    });
  }
}
