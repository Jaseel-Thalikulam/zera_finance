/**
 * WealthOS - Phase 8.1 AI Orchestration & Assistant Types
 */

import {
  AIConversationStatus,
  AIMessageRole,
  AIMessageStatus,
  AIProviderType,
} from './enums';

export interface AIToolCallSummary {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface AIToolExecutionRecord {
  toolCallId: string;
  name: string;
  success: boolean;
  summary: Record<string, unknown>;
  error?: string;
}

export interface AIFileAttachmentSummary {
  id: string;
  originalFilename: string;
  format: string;
  sizeBytes: number;
  sha256: string;
  status?: string;
  extractionMethod: string;
  extractionVersion: string;
  extractedAt: string;
  indexedChunkCount?: number;
  indexedAt?: string;
}

export interface AIDocumentCitation {
  fileId: string;
  originalFilename: string;
  format: string;
  sha256: string;
  extractedAt: string;
  extractionMethod: string;
  extractionVersion: string;
  chunkId?: string;
  sectionRef?: string;
  pageNumber?: number;
  worksheetName?: string;
  rowNumber?: number;
  rowStart?: number;
  rowEnd?: number;
  similarityScore?: number;
  excerpt: string;
}

export interface AIConversationItem {
  id: string;
  title: string;
  status: AIConversationStatus;
  provider?: AIProviderType | null;
  model?: string | null;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AIMessageItem {
  id: string;
  conversationId: string;
  role: AIMessageRole;
  content: string;
  toolCalls?: AIToolCallSummary[];
  toolResults?: AIToolExecutionRecord[];
  attachments?: AIFileAttachmentSummary[];
  citations?: AIDocumentCitation[];
  status: AIMessageStatus;
  createdAt: string;
}

export interface AIChatResponse {
  conversation: AIConversationItem;
  userMessage: AIMessageItem;
  assistantMessage: AIMessageItem;
  usage: {
    provider: AIProviderType;
    model: string;
    inputTokens: number;
    outputTokens: number;
    toolExecutions: number;
    durationMs: number;
    estimatedCostUsd?: string | null;
  };
  suggestedFollowUps?: string[];
  createdActionDrafts?: import('./ai-action').AIActionItem[];
}

export * from './ai-proposal';
export * from './ai-action';

export interface AIStatusInfo {
  configured: boolean;
  provider: AIProviderType | null;
  model: string | null;
  message: string;
}
