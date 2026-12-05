/**
 * WealthOS - Provider-Independent Realtime Voice Interfaces (Phase 8.9)
 * Defines provider, session handle, and session manager contracts without coupling
 * the orchestrator or UI to vendor-specific wire protocols.
 */

import type mongoose from 'mongoose';
import { AIProviderType, RealtimeSessionStatus } from '@/types/enums';
import type { AIProviderToolSpec } from '@/modules/ai/providers/ai-provider.interface';

export interface AIRealtimeCapabilities {
  supportsRealtime: boolean;
  protocol: 'webrtc' | null;
  realtimeModels: readonly string[];
  defaultRealtimeModel: string | null;
  voices: readonly string[];
  maxSessionDurationSeconds: number;
}

export interface CreateEphemeralSessionParams {
  model: string;
  voice: string;
  instructions: string;
  tools: AIProviderToolSpec[];
}

export interface RealtimeEphemeralSessionResult {
  providerSessionId: string;
  ephemeralToken: string;
  expiresAt: string;
  endpointUrl: string;
  protocol: 'webrtc';
}

export interface IRealtimeVoiceProvider {
  readonly providerType: AIProviderType;
  readonly model: string;
  createEphemeralSession(
    params: CreateEphemeralSessionParams,
    signal?: AbortSignal
  ): Promise<RealtimeEphemeralSessionResult>;
}

export interface IRealtimeVoiceSession {
  readonly sessionId: string;
  readonly status: RealtimeSessionStatus;
  interrupt(): Promise<void>;
  close(reason?: string): Promise<void>;
}

export interface RealtimeSessionSummary {
  id: string;
  conversationId: string;
  provider: AIProviderType;
  model: string;
  voice: string;
  status: RealtimeSessionStatus;
  expiresAt: string;
  startedAt?: string;
  endedAt?: string;
  durationSeconds: number;
  interruptionCount: number;
  turnCount: number;
  reconnectCount: number;
}

export interface IRealtimeVoiceSessionManager {
  createSession(
    params: {
      userId: string | mongoose.Types.ObjectId;
      conversationId?: string;
      provider?: AIProviderType;
      model?: string;
      voice?: string;
    },
    options?: { providerOverride?: IRealtimeVoiceProvider }
  ): Promise<{
    session: RealtimeSessionSummary;
    sessionSecret: string;
    ephemeralToken: string;
    endpointUrl: string;
    protocol: 'webrtc';
  }>;
}
