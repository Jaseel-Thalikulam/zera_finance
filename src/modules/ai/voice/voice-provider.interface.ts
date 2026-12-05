/**
 * WealthOS - Provider-Independent Voice Interfaces (Phase 8.8)
 * Asynchronous speech-to-text and text-to-speech contracts.
 * No realtime voice streaming is introduced here.
 */

import { AIProviderType } from '@/types/enums';

export interface SpeechTranscriptionRequest {
  audioBuffer: Buffer;
  mimeType: string;
  fileName: string;
  language?: string;
}

export interface SpeechTranscriptionResult {
  transcript: string;
  language?: string;
}

export interface SpeechSynthesisRequest {
  text: string;
  voice?: string;
  language?: string;
  format?: 'mp3';
}

export interface SpeechSynthesisResult {
  audioBuffer: Buffer;
  mimeType: 'audio/mpeg';
  voice: string;
}

export interface AIVoiceCapabilities {
  supportsStt: boolean;
  sttModels: readonly string[];
  defaultSttModel: string | null;
  supportsTts: boolean;
  ttsModels: readonly string[];
  defaultTtsModel: string | null;
  ttsVoices: readonly string[];
  ttsLanguages: readonly string[];
}

export interface ISpeechToTextProvider {
  readonly providerType: AIProviderType;
  readonly model: string;
  transcribe(
    request: SpeechTranscriptionRequest,
    signal?: AbortSignal
  ): Promise<SpeechTranscriptionResult>;
}

export interface ITextToSpeechProvider {
  readonly providerType: AIProviderType;
  readonly model: string;
  readonly supportedVoices: readonly string[];
  readonly supportedLanguages: readonly string[];
  synthesize(
    request: SpeechSynthesisRequest,
    signal?: AbortSignal
  ): Promise<SpeechSynthesisResult>;
}
