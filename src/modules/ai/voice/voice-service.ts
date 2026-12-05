/**
 * WealthOS - AI Voice Service (Phase 8.8)
 * Coordinates asynchronous speech-to-text and text-to-speech with:
 * - Strict audio validation & temporary storage cleanup
 * - Per-user rate limiting & concurrency limits
 * - Message ownership & visible-content-only TTS enforcement
 * - Duplicate TTS request coalescing & short-lived caching
 * - Privacy-safe usage logging (never stores raw audio or transcripts)
 */

import crypto from 'node:crypto';
import mongoose from 'mongoose';
import {
  AIMessageRole,
  AIMessageStatus,
  AIProviderType,
  AIRequestStatus,
} from '@/types/enums';
import {
  BadRequestError,
  NotFoundError,
  RateLimitError,
} from '@/lib/errors/app-error';
import { AIMessage } from '@/models';
import { AIUsageService } from '@/services/ai-usage-service';
import {
  ISpeechToTextProvider,
  ITextToSpeechProvider,
  SpeechSynthesisResult,
} from './voice-provider.interface';
import { VoiceProviderFactory } from './voice-provider-factory';
import { AI_VOICE_LIMITS, AudioValidator } from './audio-validator';
import { defaultTempAudioStorage, TempAudioStorage } from './temp-audio-storage';

export interface VoiceServiceOptions {
  sttProviderOverride?: ISpeechToTextProvider;
  ttsProviderOverride?: ITextToSpeechProvider;
  tempStorage?: TempAudioStorage;
  signal?: AbortSignal;
}

const activeVoiceRequestsByUser = new Map<string, number>();
const voiceRateWindowByUser = new Map<string, { windowStart: number; count: number }>();

const ttsInFlightCache = new Map<string, Promise<SpeechSynthesisResult>>();
const ttsResultCache = new Map<
  string,
  { result: SpeechSynthesisResult; expiresAt: number }
>();

export class VoiceService {
  private static acquireUserSlot(userId: string): void {
    const now = Date.now();
    const rate = voiceRateWindowByUser.get(userId);
    if (!rate || now - rate.windowStart >= 60_000) {
      voiceRateWindowByUser.set(userId, { windowStart: now, count: 1 });
    } else {
      if (rate.count >= AI_VOICE_LIMITS.MAX_VOICE_REQUESTS_PER_MINUTE) {
        throw new RateLimitError('Voice request rate limit exceeded. Please wait a minute.');
      }
      rate.count += 1;
    }

    const active = activeVoiceRequestsByUser.get(userId) ?? 0;
    if (active >= AI_VOICE_LIMITS.MAX_CONCURRENT_VOICE_REQUESTS_PER_USER) {
      throw new RateLimitError('Too many concurrent voice requests in progress. Please wait.');
    }
    activeVoiceRequestsByUser.set(userId, active + 1);
  }

  private static releaseUserSlot(userId: string): void {
    const current = activeVoiceRequestsByUser.get(userId) ?? 1;
    if (current <= 1) activeVoiceRequestsByUser.delete(userId);
    else activeVoiceRequestsByUser.set(userId, current - 1);
  }

  public static clearCachesForTesting(): void {
    activeVoiceRequestsByUser.clear();
    voiceRateWindowByUser.clear();
    ttsInFlightCache.clear();
    ttsResultCache.clear();
  }

  public static async transcribeAudio(
    params: {
      userId: string | mongoose.Types.ObjectId;
      audioBuffer: Buffer;
      mimeType?: string;
      fileName?: string;
      durationSeconds?: number;
      provider?: AIProviderType;
      model?: string;
      language?: string;
    },
    options: VoiceServiceOptions = {}
  ): Promise<{
    transcript: string;
    provider: AIProviderType;
    model: string;
    durationMs: number;
  }> {
    const userIdStr = params.userId.toString();
    const tempStorage = options.tempStorage ?? defaultTempAudioStorage;
    const validated = AudioValidator.validateAudioUpload({
      buffer: params.audioBuffer,
      mimeType: params.mimeType,
      fileName: params.fileName,
      durationSeconds: params.durationSeconds,
    });

    const provider =
      options.sttProviderOverride ??
      VoiceProviderFactory.createSttProvider(params.provider, params.model);

    this.acquireUserSlot(userIdStr);
    const start = Date.now();
    let tempFilePath: string | null = null;
    let status = AIRequestStatus.SUCCESS;

    try {
      tempFilePath = await tempStorage.writeTempAudio(
        params.audioBuffer,
        validated.extension
      );

      const result = await provider.transcribe(
        {
          audioBuffer: params.audioBuffer,
          mimeType: validated.normalizedMime,
          fileName: validated.safeFilename,
          language: params.language,
        },
        options.signal
      );

      const transcript = (result?.transcript || '').trim();
      if (!transcript) {
        throw new BadRequestError('Speech-to-text returned an empty transcript.');
      }

      return {
        transcript,
        provider: provider.providerType,
        model: provider.model,
        durationMs: Date.now() - start,
      };
    } catch (err) {
      status =
        err instanceof RateLimitError
          ? AIRequestStatus.RATE_LIMITED
          : AIRequestStatus.FAILED;
      throw err;
    } finally {
      if (tempFilePath) {
        await tempStorage.deleteTempAudio(tempFilePath);
      }
      this.releaseUserSlot(userIdStr);

      // Log usage metadata ONLY — never store raw audio or transcript content
        await AIUsageService.recordUsage({
          userId: userIdStr,
          requestType: 'STT',
          provider: provider.providerType,
          modelName: `stt:${provider.model}`,
          inputTokens: 0,
          outputTokens: 0,
          toolExecutions: 0,
          durationMs: Date.now() - start,
          status,
        }).catch(() => undefined);
      }
  }

  public static async synthesizeSpeech(
        params: {
          userId: string | mongoose.Types.ObjectId;
          messageId?: string;
          text?: string;
          provider?: AIProviderType;
          model?: string;
          voice?: string;
          language?: string;
        },
        options: VoiceServiceOptions = {}
      ): Promise<{
        audioBuffer: Buffer;
        mimeType: 'audio/mpeg';
        provider: AIProviderType;
        model: string;
        voice: string;
        deduplicated: boolean;
      }> {
    const userIdStr = params.userId.toString();

    let targetText = '';
    if (params.messageId) {
      if (!mongoose.Types.ObjectId.isValid(params.messageId)) {
        throw new BadRequestError('Invalid messageId.');
      }
      const msg = await AIMessage.findOne({
        _id: params.messageId,
        userId: new mongoose.Types.ObjectId(userIdStr),
        role: AIMessageRole.ASSISTANT,
        status: AIMessageStatus.COMPLETED,
      }).lean();

      if (!msg) {
        throw new NotFoundError('Assistant message not found or cannot be synthesized.');
      }
      // Synthesize ONLY user-visible assistant content (never toolCalls/toolResults)
      targetText = (msg.content || '').trim();
    } else {
      targetText = (params.text || '').trim();
    }

    if (!targetText) {
      throw new BadRequestError('No readable assistant response text to synthesize.');
    }
    if (targetText.length > AI_VOICE_LIMITS.MAX_TTS_TEXT_CHARS) {
      targetText = targetText.slice(0, AI_VOICE_LIMITS.MAX_TTS_TEXT_CHARS);
    }

    const provider =
      options.ttsProviderOverride ??
      VoiceProviderFactory.createTtsProvider(params.provider, params.model);

    const requestedVoice = (params.voice || 'alloy').trim().toLowerCase();
    const requestedLang = (params.language || '').trim().toLowerCase();

    const textHash = crypto.createHash('sha256').update(targetText).digest('hex').slice(0, 16);
    const cacheKey = `${userIdStr}:${provider.providerType}:${provider.model}:${requestedVoice}:${requestedLang}:${params.messageId || textHash
      }`;

    const cached = ttsResultCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        audioBuffer: cached.result.audioBuffer,
        mimeType: cached.result.mimeType,
        provider: provider.providerType,
        model: provider.model,
        voice: cached.result.voice,
        deduplicated: true,
      };
    }

    const existingInFlight = ttsInFlightCache.get(cacheKey);
    if (existingInFlight) {
      const res = await existingInFlight;
      return {
        audioBuffer: res.audioBuffer,
        mimeType: res.mimeType,
        provider: provider.providerType,
        model: provider.model,
        voice: res.voice,
        deduplicated: true,
      };
    }

    this.acquireUserSlot(userIdStr);
    const start = Date.now();
    let status = AIRequestStatus.SUCCESS;

    const synthesisPromise = provider.synthesize(
      {
        text: targetText,
        voice: requestedVoice,
        language: requestedLang || undefined,
        format: 'mp3',
      },
      options.signal
    );
    ttsInFlightCache.set(cacheKey, synthesisPromise);

    try {
      const result = await synthesisPromise;
      ttsResultCache.set(cacheKey, {
        result,
        expiresAt: Date.now() + AI_VOICE_LIMITS.TTS_DEDUPE_TTL_MS,
      });

      return {
        audioBuffer: result.audioBuffer,
        mimeType: result.mimeType,
        provider: provider.providerType,
        model: provider.model,
        voice: result.voice,
        deduplicated: false,
      };
    } catch (err) {
      status =
        err instanceof RateLimitError
          ? AIRequestStatus.RATE_LIMITED
          : AIRequestStatus.FAILED;
      throw err;
    } finally {
      ttsInFlightCache.delete(cacheKey);
      this.releaseUserSlot(userIdStr);

        await AIUsageService.recordUsage({
          userId: userIdStr,
          requestType: 'TTS',
          provider: provider.providerType,
          modelName: `tts:${provider.model}`,
          inputTokens: 0,
          outputTokens: 0,
          toolExecutions: 0,
          durationMs: Date.now() - start,
          status,
        }).catch(() => undefined);
      }
  }
  }
