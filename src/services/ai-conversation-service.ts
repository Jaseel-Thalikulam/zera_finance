/**
 * WealthOS - AI Conversation Persistence Service
 * Manages user-scoped AI conversations and paginated message history.
 */

import mongoose from 'mongoose';
import {
  AIConversationStatus,
  AIMessageRole,
  AIMessageStatus,
  AuditAction,
  AuditEntityType,
} from '@/types/enums';
import {
  AIConversationItem,
  AIConversationalState,
  AIMessageItem,
  AIToolCallSummary,
  AIToolExecutionRecord,
} from '@/types/ai';
import {
  AIConversation,
  AIConversationDocument,
  AIMessage,
  AIMessageDocument,
  AIProposal,
} from '@/models';
import { withTransaction } from '@/lib/mongodb';
import { AuditService } from './audit-service';
import { NotFoundError, ValidationError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import {
  AIConversationDetailQueryInput,
  AIConversationDetailQuerySchema,
  AIConversationListQueryInput,
  AIConversationListQuerySchema,
  CreateAIConversationInput,
  CreateAIConversationSchema,
  UpdateAIConversationInput,
  UpdateAIConversationSchema,
} from '@/lib/validators/ai.validator';
import type { AIProviderType } from '@/types/enums';

interface AuditContext {
  ipAddress?: string;
  userAgent?: string;
}

export class AIConversationService {
  public static serializeConversation(
    doc: AIConversationDocument | (Record<string, unknown> & { _id: mongoose.Types.ObjectId })
  ): AIConversationItem {
    const d = doc as unknown as {
      _id: mongoose.Types.ObjectId;
      title: string;
      status: AIConversationStatus;
      metadata?: Record<string, unknown>;
      lastMessageAt: Date;
      createdAt: Date;
      updatedAt: Date;
    };
    return {
      id: d._id.toString(),
      title: d.title,
      status: d.status,
      provider: (d.metadata?.provider as AIProviderType | undefined) ?? null,
      model: (d.metadata?.model as string | undefined) ?? null,
      lastMessageAt: new Date(d.lastMessageAt).toISOString(),
      createdAt: new Date(d.createdAt).toISOString(),
      updatedAt: new Date(d.updatedAt).toISOString(),
    };
  }

  public static serializeMessage(
    doc: AIMessageDocument | (Record<string, unknown> & { _id: mongoose.Types.ObjectId })
  ): AIMessageItem {
    const d = doc as unknown as {
      _id: mongoose.Types.ObjectId;
      conversationId: mongoose.Types.ObjectId;
      role: AIMessageRole;
      content: string;
      toolCalls?: AIToolCallSummary[];
      toolResults?: AIToolExecutionRecord[];
      metadata?: Record<string, unknown>;
      status: AIMessageStatus;
      createdAt: Date;
    };
    return {
      id: d._id.toString(),
      conversationId: d.conversationId.toString(),
      role: d.role,
      content: d.content,
      ...(d.toolCalls ? { toolCalls: d.toolCalls } : {}),
      ...(d.toolResults ? { toolResults: d.toolResults } : {}),
      ...(Array.isArray(d.metadata?.attachments)
        ? { attachments: d.metadata.attachments as AIMessageItem['attachments'] }
        : {}),
      ...(Array.isArray(d.metadata?.citations)
        ? { citations: d.metadata.citations as AIMessageItem['citations'] }
        : {}),
      status: d.status,
      createdAt: new Date(d.createdAt).toISOString(),
    };
  }

  public static async createConversation(
    userId: string | mongoose.Types.ObjectId,
    rawInput: CreateAIConversationInput = {},
    auditContext?: AuditContext
  ): Promise<AIConversationItem> {
    const parsed = CreateAIConversationSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }

    const created = await AIConversation.create({
      userId: new mongoose.Types.ObjectId(userId.toString()),
      title: parsed.data.title,
      status: AIConversationStatus.ACTIVE,
      lastMessageAt: new Date(),
      metadata: {
        ...(parsed.data.provider ? { provider: parsed.data.provider } : {}),
        ...(parsed.data.model ? { model: parsed.data.model } : {}),
      },
    });

    await AuditService.log({
      userId,
      entityType: AuditEntityType.AI_CONVERSATION,
      entityId: created._id as mongoose.Types.ObjectId,
      action: AuditAction.CREATE,
      newValues: { title: created.title },
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return this.serializeConversation(created);
  }

  public static async listConversations(
    userId: string | mongoose.Types.ObjectId,
    rawQuery: AIConversationListQueryInput = {}
  ): Promise<{
    conversations: AIConversationItem[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const parsed = AIConversationListQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const { page, limit, q, status } = parsed.data;
    const filter: Record<string, unknown> = {
      userId,
      status: status ?? { $ne: AIConversationStatus.ARCHIVED },
    };
    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.title = { $regex: escaped, $options: 'i' };
    }

    const [docs, total] = await Promise.all([
      AIConversation.find(filter)
        .sort({ lastMessageAt: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AIConversation.countDocuments(filter),
    ]);

    return {
      conversations: docs.map((d) => this.serializeConversation(d)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  public static async getConversationWithMessages(
    userId: string | mongoose.Types.ObjectId,
    conversationId: string,
    rawQuery: AIConversationDetailQueryInput = {}
  ): Promise<{
    conversation: AIConversationItem;
    messages: AIMessageItem[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      throw new ValidationError('Invalid conversation ID.');
    }
    const parsed = AIConversationDetailQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }
    const { page, limit } = parsed.data;

    const conversationDoc = await AIConversation.findOne({
      _id: conversationId,
      userId,
    }).lean();
    if (!conversationDoc) {
      throw new NotFoundError(ResponseMessages.AI_CONVERSATION_NOT_FOUND);
    }

    const msgFilter = { conversationId: conversationDoc._id, userId };
    const [msgDocs, total] = await Promise.all([
      AIMessage.find(msgFilter)
        .sort({ createdAt: 1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AIMessage.countDocuments(msgFilter),
    ]);

    return {
      conversation: this.serializeConversation(conversationDoc),
      messages: msgDocs.map((m) => this.serializeMessage(m)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  public static async getConversationalState(
    userId: string | mongoose.Types.ObjectId,
    conversationId: string
  ): Promise<AIConversationalState | null> {
    if (!mongoose.Types.ObjectId.isValid(conversationId)) return null;
    const conv = await AIConversation.findOne({ _id: conversationId, userId })
      .select('metadata')
      .lean();
    const state = conv?.metadata?.contextState as AIConversationalState | undefined;
    return state ?? null;
  }

  public static async updateConversationalState(
    userId: string | mongoose.Types.ObjectId,
    conversationId: string,
    state: AIConversationalState
  ): Promise<void> {
    await AIConversation.updateOne(
      { _id: conversationId, userId },
      { $set: { 'metadata.contextState': state } }
    );
  }

  public static async findIdempotentTurn(
    userId: string | mongoose.Types.ObjectId,
    conversationId: string,
    idempotencyKey: string
  ): Promise<{ userMessage: AIMessageItem; assistantMessage: AIMessageItem } | null> {
    const messages = await AIMessage.find({
      userId,
      conversationId,
      'metadata.idempotencyKey': idempotencyKey,
    })
      .sort({ createdAt: 1 })
      .lean();

    const userDoc = messages.find((m) => m.role === AIMessageRole.USER);
    const assistantDoc = messages.find((m) => m.role === AIMessageRole.ASSISTANT);
    if (!userDoc || !assistantDoc) return null;

    return {
      userMessage: this.serializeMessage(userDoc),
      assistantMessage: this.serializeMessage(assistantDoc),
    };
  }

  public static async appendMessage(params: {
    userId: string | mongoose.Types.ObjectId;
    conversationId: string;
    role: AIMessageRole;
    content: string;
    status?: AIMessageStatus;
    toolCalls?: AIToolCallSummary[];
    toolResults?: AIToolExecutionRecord[];
    metadata?: Record<string, unknown>;
  }): Promise<AIMessageItem> {
    const conv = await AIConversation.findOne({
      _id: params.conversationId,
      userId: params.userId,
    });
    if (!conv) {
      throw new NotFoundError(ResponseMessages.AI_CONVERSATION_NOT_FOUND);
    }

    const now = new Date();
    const created = await AIMessage.create({
      conversationId: conv._id,
      userId: new mongoose.Types.ObjectId(params.userId.toString()),
      role: params.role,
      content: params.content,
      toolCalls: params.toolCalls,
      toolResults: params.toolResults,
      status: params.status ?? AIMessageStatus.COMPLETED,
      ...(params.metadata ? { metadata: params.metadata } : {}),
    });

    conv.lastMessageAt = now;
    await conv.save();

    return this.serializeMessage(created);
  }

  public static async updateConversation(
    userId: string | mongoose.Types.ObjectId,
    conversationId: string,
    rawInput: UpdateAIConversationInput,
    auditContext?: AuditContext
  ): Promise<AIConversationItem> {
    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      throw new ValidationError('Invalid conversation ID.');
    }
    const parsed = UpdateAIConversationSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }

    const setFields: Record<string, unknown> = {};
    if (parsed.data.title) setFields.title = parsed.data.title;
    if (parsed.data.status) setFields.status = parsed.data.status;
    if (parsed.data.provider) setFields['metadata.provider'] = parsed.data.provider;
    if (parsed.data.model) setFields['metadata.model'] = parsed.data.model;

    const updated = await AIConversation.findOneAndUpdate(
      { _id: conversationId, userId },
      { $set: setFields },
      { returnDocument: 'after' }
    ).lean();

    if (!updated) {
      throw new NotFoundError(ResponseMessages.AI_CONVERSATION_NOT_FOUND);
    }

    await AuditService.log({
      userId,
      entityType: AuditEntityType.AI_CONVERSATION,
      entityId: updated._id,
      action: AuditAction.UPDATE,
      newValues: setFields,
      ipAddress: auditContext?.ipAddress,
      userAgent: auditContext?.userAgent,
    });

    return this.serializeConversation(updated);
  }

  public static async deleteConversation(
    userId: string | mongoose.Types.ObjectId,
    conversationId: string,
    auditContext?: AuditContext
  ): Promise<void> {
    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      throw new ValidationError('Invalid conversation ID.');
    }

    await withTransaction(async (session) => {
      const deleted = await AIConversation.findOneAndDelete(
        { _id: conversationId, userId },
        { session }
      );
      if (!deleted) {
        throw new NotFoundError(ResponseMessages.AI_CONVERSATION_NOT_FOUND);
      }
      await Promise.all([
        AIMessage.deleteMany({ conversationId: deleted._id, userId }, { session }),
        AIProposal.deleteMany({ conversationId: deleted._id, userId }, { session }),
      ]);

      await AuditService.log({
        userId,
        entityType: AuditEntityType.AI_CONVERSATION,
        entityId: deleted._id as mongoose.Types.ObjectId,
        action: AuditAction.DELETE,
        previousValues: { title: deleted.title },
        ipAddress: auditContext?.ipAddress,
        userAgent: auditContext?.userAgent,
      });
    });
  }
}
