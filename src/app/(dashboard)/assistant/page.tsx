'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  FileText,
  Loader2,
  Menu,
  MessageSquare,
  Mic,
  Paperclip,
  Pause,
  Pencil,
  Phone,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Trash2,
  User,
  Volume2,
  VolumeX,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import {
  AIConversationStatus,
  AIMessageRole,
  AIProposalStatus,
  AIProviderType,
  AIStreamEventType,
} from '@/types/enums';
import {
  AIActionItem,
  AIConversationItem,
  AIFileAttachmentSummary,
  AIMessageItem,
  AIProposalItem,
  AIStatusInfo,
  AIStreamEvent,
} from '@/types/ai';
import type { AIProviderCatalogEntry } from '@/modules/ai/providers/model-catalog';
import { ActionExecutionPanel } from '@/components/ai/ActionExecutionPanel';
import { MarkdownRenderer } from '@/components/ai/MarkdownRenderer';
import { RealtimeVoicePanel } from '@/components/ai/RealtimeVoicePanel';
import {
  checkMicrophoneEnvironment,
  mapMicrophoneError,
} from '@/modules/ai/realtime/microphone-permission';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface ActiveToolBadge {
  toolCallId: string;
  toolName: string;
  done: boolean;
  success?: boolean;
}

interface ApiEnvelope<T = Record<string, unknown>> {
  success?: boolean;
  data?: T;
  error?: { message?: string } | string;
}

async function parseJsonSafely<T = ApiEnvelope>(res: Response): Promise<T | null> {
  try {
    const text = await res.text();
    if (!text.trim()) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function getApiErrorMessage(
  json: ApiEnvelope | null,
  res: Response,
  fallback: string
): string {
  if (json?.error) {
    if (typeof json.error === 'string') return json.error;
    if (typeof json.error.message === 'string' && json.error.message) {
      return json.error.message;
    }
  }
  return res.status >= 400 ? `${fallback} (HTTP ${res.status})` : fallback;
}

const FALLBACK_GEMINI_CATALOG_ENTRY: AIProviderCatalogEntry = {
  provider: AIProviderType.GEMINI,
  label: 'Google Gemini',
  configured: true,
  defaultModel: 'gemini-3.5-flash-lite',
  models: [
    {
      id: 'gemini-3.5-flash-lite',
      label: 'Gemini 3.5 Flash Lite',
      description: 'Fast, lightweight everyday financial Q&A',
      supportsStreaming: true,
      supportsTools: true,
    },
    {
      id: 'gemini-3.5-flash',
      label: 'Gemini 3.5 Flash',
      description: 'Low-latency streaming and multimodal reasoning',
      supportsStreaming: true,
      supportsTools: true,
    },
    {
      id: 'gemini-3.5-pro',
      label: 'Gemini 3.5 Pro',
      description: 'Deep multi-document financial reasoning',
      supportsStreaming: true,
      supportsTools: true,
    },
  ],
  voiceCapabilities: {
    supportsStt: true,
    sttModels: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.5-pro'],
    defaultSttModel: 'gemini-3.5-flash-lite',
    supportsTts: false,
    ttsModels: [],
    defaultTtsModel: null,
    ttsVoices: [],
    ttsLanguages: [],
  },
  realtimeCapabilities: {
    supportsRealtime: false,
    protocol: null,
    realtimeModels: [],
    defaultRealtimeModel: null,
    voices: [],
    maxSessionDurationSeconds: 0,
  },
  embeddingCapabilities: {
    supportsEmbeddings: true,
    embeddingModels: [{ id: 'text-embedding-004', dimensions: 768 }],
    defaultEmbeddingModel: 'text-embedding-004',
  },
};

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function groupConversationsByDate(
  conversations: AIConversationItem[],
  referenceDayStartMs: number | null
): Array<{ label: string; items: AIConversationItem[] }> {
  if (!referenceDayStartMs) {
    return conversations.length > 0 ? [{ label: 'Conversations', items: conversations }] : [];
  }
  const oneDayMs = 86400000;
  const groups: Record<'Today' | 'Yesterday' | 'Previous 7 Days' | 'Older', AIConversationItem[]> = {
    Today: [],
    Yesterday: [],
    'Previous 7 Days': [],
    Older: [],
  };

  for (const c of conversations) {
    const ts = new Date(c.lastMessageAt || c.createdAt).getTime();
    if (ts >= referenceDayStartMs) groups.Today.push(c);
    else if (ts >= referenceDayStartMs - oneDayMs) groups.Yesterday.push(c);
    else if (ts >= referenceDayStartMs - 7 * oneDayMs) groups['Previous 7 Days'].push(c);
    else groups.Older.push(c);
  }

  return (Object.entries(groups) as Array<[string, AIConversationItem[]]>)
    .filter(([, items]) => items.length > 0)
    .map(([label, items]) => ({ label, items }));
}

export default function AssistantPage() {
  const [statusInfo, setStatusInfo] = useState<AIStatusInfo | null>(null);
  const [catalog, setCatalog] = useState<AIProviderCatalogEntry[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<AIProviderType | ''>('');
  const [selectedModel, setSelectedModel] = useState<string>('');

  const [conversations, setConversations] = useState<AIConversationItem[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [referenceDayStartMs, setReferenceDayStartMs] = useState<number | null>(null);

  const [messages, setMessages] = useState<AIMessageItem[]>([]);
  const [proposals, setProposals] = useState<AIProposalItem[]>([]);
  const [actions, setActions] = useState<AIActionItem[]>([]);
  const [actionsExecutionEnabled, setActionsExecutionEnabled] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const [pendingAttachments, setPendingAttachments] = useState<AIFileAttachmentSummary[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [draft, setDraft] = useState('');

  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [activeTools, setActiveTools] = useState<ActiveToolBadge[]>([]);
  const [suggestedFollowUps, setSuggestedFollowUps] = useState<string[]>([]);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [proposalBusyId, setProposalBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Voice Input & Output (Phase 8.8 - asynchronous, non-realtime)
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcriptReadyBanner, setTranscriptReadyBanner] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const [audioLoadingMsgId, setAudioLoadingMsgId] = useState<string | null>(null);
  const [playingMsgId, setPlayingMsgId] = useState<string | null>(null);
  const [pausedMsgId, setPausedMsgId] = useState<string | null>(null);
  const [audioErrorByMsgId, setAudioErrorByMsgId] = useState<Record<string, string>>({});
  const [realtimeOpen, setRealtimeOpen] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingSecondsRef = useRef(0);
  const recordingCancelledRef = useRef(false);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlsRef = useRef<Record<string, string>>({});
  const speechSynthesisActiveRef = useRef(false);

  const loadConversations = useCallback(
    async (q = searchQuery, archived = showArchived) => {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (archived) params.set('status', AIConversationStatus.ARCHIVED);

      const res = await fetch(`/api/v1/ai/conversations?${params.toString()}`, {
        cache: 'no-store',
      });
      const json = await parseJsonSafely<{ success?: boolean; data?: { conversations?: AIConversationItem[] } }>(res);
      if (res.ok && json?.success) {
        setConversations((json.data?.conversations ?? []) as AIConversationItem[]);
      }
    },
    [searchQuery, showArchived]
  );

  const loadInit = useCallback(async () => {
    try {
      const [statusRes, convRes] = await Promise.all([
        fetch('/api/v1/ai/chat', { cache: 'no-store' }),
        fetch('/api/v1/ai/conversations', { cache: 'no-store' }),
      ]);
      const [statusJson, convJson] = await Promise.all([
        parseJsonSafely<{
          success?: boolean;
          data?: { status?: AIStatusInfo; catalog?: AIProviderCatalogEntry[] };
          error?: { message?: string } | string;
        }>(statusRes),
        parseJsonSafely<{
          success?: boolean;
          data?: { conversations?: AIConversationItem[] };
          error?: { message?: string } | string;
        }>(convRes),
      ]);
      setError(null);

          if (statusRes.ok && statusJson?.success) {
            const st = statusJson.data?.status ?? null;
            const cat = (statusJson.data?.catalog ?? []) as AIProviderCatalogEntry[];
            const resolvedCat = cat.length > 0 ? cat : [FALLBACK_GEMINI_CATALOG_ENTRY];
            setStatusInfo(st);
            setCatalog(resolvedCat);
            setSelectedProvider(st?.provider || resolvedCat[0].provider);
            setSelectedModel(st?.model || resolvedCat[0].defaultModel);
          } else {
            setCatalog([FALLBACK_GEMINI_CATALOG_ENTRY]);
            setSelectedProvider((prev) => prev || AIProviderType.GEMINI);
            setSelectedModel((prev) => prev || 'gemini-3.5-flash-lite');
            setError(getApiErrorMessage(statusJson, statusRes, 'Unable to load Zera model status'));
          }

            if (convRes.ok && convJson?.success) {
              setConversations((convJson.data?.conversations ?? []) as AIConversationItem[]);
            } else if (!convRes.ok) {
              setError((prev) =>
                prev || getApiErrorMessage(convJson, convRes, 'Unable to load conversations')
              );
            }
          } catch (err) {
            setCatalog((prev) => (prev.length > 0 ? prev : [FALLBACK_GEMINI_CATALOG_ENTRY]));
            setSelectedProvider((prev) => prev || AIProviderType.GEMINI);
            setSelectedModel((prev) => prev || 'gemini-3.5-flash-lite');
            setError(err instanceof Error ? err.message : 'Unable to load Zera');
          } finally {
            setLoadingInit(false);
          }
        }, []);

  const loadProposalsAndActions = useCallback(async (conversationId: string) => {
    try {
      const [propRes, actRes] = await Promise.all([
        fetch(`/api/v1/ai/proposals?conversationId=${encodeURIComponent(conversationId)}`, {
          cache: 'no-store',
        }),
        fetch(`/api/v1/ai/actions?conversationId=${encodeURIComponent(conversationId)}`, {
          cache: 'no-store',
        }),
      ]);
  const [propJson, actJson] = await Promise.all([
    parseJsonSafely<{ success?: boolean; data?: { proposals?: AIProposalItem[] } }>(propRes),
    parseJsonSafely<{
      success?: boolean;
      data?: { actions?: AIActionItem[]; executionEnabled?: boolean };
    }>(actRes),
  ]);
  if (propRes.ok && propJson?.success) {
    setProposals(propJson.data?.proposals ?? []);
  }
  if (actRes.ok && actJson?.success) {
    setActions(actJson.data?.actions ?? []);
    setActionsExecutionEnabled(Boolean(actJson.data?.executionEnabled));
  }
} catch {
  // Non-fatal refresh
}
  }, []);

const loadMessages = useCallback(
  async (conversationId: string) => {
    setLoadingMessages(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/ai/conversations/${conversationId}`, {
        cache: 'no-store',
      });
        const json = await parseJsonSafely<{
          success?: boolean;
          data?: { conversation?: AIConversationItem; messages?: AIMessageItem[] };
          error?: { message?: string } | string;
        }>(res);
        if (!res.ok || !json?.success) {
          throw new Error(getApiErrorMessage(json, res, 'Failed to load messages'));
        }
        const conv = json.data?.conversation as AIConversationItem | undefined;
        if (conv?.provider) setSelectedProvider(conv.provider);
        if (conv?.model) setSelectedModel(conv.model);
        setMessages(json.data?.messages ?? []);
        await loadProposalsAndActions(conversationId);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load conversation messages');
      } finally {
        setLoadingMessages(false);
      }
    },
    [loadProposalsAndActions]
  );

useEffect(() => {
  let cancelled = false;
  void Promise.resolve().then(() => {
    if (cancelled) return undefined;
    const now = new Date();
    setReferenceDayStartMs(
      new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    );
    return loadInit();
  });
  return () => {
    cancelled = true;
  };
}, [loadInit]);

useEffect(() => {
  const timer = setTimeout(() => {
    void loadConversations(searchQuery, showArchived);
  }, 250);
  return () => clearTimeout(timer);
}, [searchQuery, showArchived, loadConversations]);

const activeProviderModels = useMemo(() => {
  const entry = catalog.find((c) => c.provider === selectedProvider);
  return entry?.models ?? [];
}, [catalog, selectedProvider]);

const activeModelLabel = useMemo(() => {
  const found = activeProviderModels.find((m) => m.id === selectedModel);
  return found?.label || selectedModel || 'Select Model';
}, [activeProviderModels, selectedModel]);

useEffect(() => {
  const el = textareaRef.current;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
}, [draft]);

const groupedConversations = useMemo(
  () => groupConversationsByDate(conversations, referenceDayStartMs),
  [conversations, referenceDayStartMs]
);

const handleSelectConversation = (id: string) => {
  setActiveConversationId(id);
  setSuggestedFollowUps([]);
  setSidebarOpen(false);
  void loadMessages(id);
};

const handleNewConversation = async () => {
  setError(null);
  try {
    const res = await fetch('/api/v1/ai/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'New Financial Conversation',
        ...(selectedProvider ? { provider: selectedProvider } : {}),
        ...(selectedModel ? { model: selectedModel } : {}),
      }),
    });
      const json = await parseJsonSafely<{
        success?: boolean;
        data?: { conversation?: AIConversationItem };
        error?: { message?: string } | string;
      }>(res);
      if (!res.ok || !json?.success || !json.data?.conversation) {
        throw new Error(getApiErrorMessage(json, res, 'Failed to create conversation'));
      }
      const created = json.data.conversation as AIConversationItem;
      setConversations((prev) => [created, ...prev]);
      setActiveConversationId(created.id);
      setMessages([]);
      setProposals([]);
      setActions([]);
      setPendingAttachments([]);
      setSuggestedFollowUps([]);
      setSidebarOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create conversation');
    }
  };

  const handleRenameConversation = async (id: string) => {
    if (!renameDraft.trim()) {
      setRenamingId(null);
      return;
    }
    try {
      const res = await fetch(`/api/v1/ai/conversations/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: renameDraft.trim() }),
      });
        const json = await parseJsonSafely<{
          success?: boolean;
          data?: { conversation?: AIConversationItem };
        }>(res);
        if (res.ok && json?.success && json.data?.conversation) {
          const updated = json.data.conversation as AIConversationItem;
          setConversations((prev) => prev.map((c) => (c.id === id ? updated : c)));
        }
      } finally {
        setRenamingId(null);
      }
    };

    const handleArchiveConversation = async (id: string, archive: boolean) => {
      const res = await fetch(`/api/v1/ai/conversations/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: archive ? AIConversationStatus.ARCHIVED : AIConversationStatus.ACTIVE,
        }),
      });
      if (res.ok) {
        setConversations((prev) => prev.filter((c) => c.id !== id));
        if (activeConversationId === id) {
          setActiveConversationId(null);
          setMessages([]);
        }
      }
    };

    const handleDeleteConversation = async (id: string) => {
      setError(null);
      try {
        const res = await fetch(`/api/v1/ai/conversations/${id}`, { method: 'DELETE' });
          const json = await parseJsonSafely(res);
          if (!res.ok || !json?.success) {
            throw new Error(getApiErrorMessage(json, res, 'Failed to delete conversation'));
          }
          setConversations((prev) => prev.filter((c) => c.id !== id));
          if (activeConversationId === id) {
            setActiveConversationId(null);
            setMessages([]);
            setProposals([]);
            setActions([]);
            setSuggestedFollowUps([]);
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Unable to delete conversation');
        }
      };

      const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;

        setUploadingFile(true);
        setError(null);
        try {
          const formData = new FormData();
          formData.append('file', file);
          if (activeConversationId) {
            formData.append('conversationId', activeConversationId);
          }

          const res = await fetch('/api/v1/ai/files', {
            method: 'POST',
            body: formData,
          });
            const json = await parseJsonSafely<{
              success?: boolean;
              data?: { file?: AIFileAttachmentSummary };
              error?: { message?: string } | string;
            }>(res);
            if (!res.ok || !json?.success || !json.data?.file) {
              throw new Error(getApiErrorMessage(json, res, 'Failed to upload file'));
            }
            const uploaded = json.data.file as AIFileAttachmentSummary;
            setPendingAttachments((prev) => [...prev, uploaded].slice(0, 5));
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to upload attachment');
          } finally {
            setUploadingFile(false);
          }
        };

        const handleRemovePendingAttachment = async (fileId: string) => {
          setPendingAttachments((prev) => prev.filter((f) => f.id !== fileId));
          await fetch(`/api/v1/ai/files/${fileId}`, { method: 'DELETE' }).catch(() => undefined);
        };

        const handleIndexAttachment = async (fileId: string) => {
          setPendingAttachments((prev) =>
            prev.map((f) => (f.id === fileId ? { ...f, status: 'INDEXING' } : f))
          );
          setError(null);
          try {
            const res = await fetch(`/api/v1/ai/files/${fileId}/index`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ...(selectedProvider ? { provider: selectedProvider } : {}),
              }),
            });
            const json = await parseJsonSafely<{
              success?: boolean;
              data?: {
                indexStatus?: {
                  status?: AIFileAttachmentSummary['status'];
                  indexedChunkCount?: number;
                  indexedAt?: string;
                };
              };
              error?: { message?: string } | string;
            }>(res);
            if (!res.ok || !json?.success) {
              throw new Error(getApiErrorMessage(json, res, 'Failed to index document.'));
              throw new Error(getApiErrorMessage(json, res, 'Failed to index document.'));
            }
            const st = json.data?.indexStatus;
            setPendingAttachments((prev) =>
              prev.map((f) =>
                f.id === fileId
                  ? {
                    ...f,
                    status: st?.status || 'INDEXED',
                    indexedChunkCount: st?.indexedChunkCount,
                    indexedAt: st?.indexedAt,
                  }
                  : f
              )
            );
          } catch (err) {
            setPendingAttachments((prev) =>
              prev.map((f) => (f.id === fileId ? { ...f, status: 'INDEX_FAILED' } : f))
            );
            setError(err instanceof Error ? err.message : 'Unable to index attachment');
          }
        };

        const handleCancelStream = () => {
          abortControllerRef.current?.abort();
        };

        const handleCopyMessage = async (msgId: string, content: string) => {
          try {
            await navigator.clipboard.writeText(content);
            setCopiedMessageId(msgId);
            setTimeout(() => setCopiedMessageId(null), 1800);
          } catch {
            // Clipboard unavailable
          }
        };

        useEffect(() => {
          try {
            const saved = window.localStorage.getItem('wealthos_ai_voice_output_enabled');
            if (saved === 'true') setVoiceOutputEnabled(true);
          } catch {
            // Ignore storage unavailable
          }

          return () => {
            if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
            mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
            if (audioElRef.current) {
              audioElRef.current.pause();
              audioElRef.current = null;
            }
            Object.values(audioUrlsRef.current).forEach((u) => URL.revokeObjectURL(u));
            audioUrlsRef.current = {};
          };
        }, []);

        const toggleVoiceOutputPreference = () => {
          setVoiceOutputEnabled((prev) => {
            const next = !prev;
            try {
              window.localStorage.setItem('wealthos_ai_voice_output_enabled', String(next));
            } catch {
              // Ignore storage unavailable
            }
            if (!next && audioElRef.current) {
              audioElRef.current.pause();
              audioElRef.current.currentTime = 0;
              setPlayingMsgId(null);
              setPausedMsgId(null);
            }
            return next;
          });
        };

        const activeProviderCatalog = useMemo(
          () => catalog.find((c) => c.provider === selectedProvider) ?? null,
          [catalog, selectedProvider]
        );

        const cleanupRecordingResources = () => {
          if (recordingTimerRef.current) {
            clearInterval(recordingTimerRef.current);
            recordingTimerRef.current = null;
          }
          mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
          mediaRecorderRef.current = null;
          setIsRecording(false);
        };

        const tryBrowserSpeechRecognitionFallback = (): Promise<string | null> => {
          if (typeof window === 'undefined') return Promise.resolve(null);
          type SpeechRecognitionCtor = new () => {
            lang: string;
            interimResults: boolean;
            maxAlternatives: number;
            onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
            onerror: (() => void) | null;
            onend: (() => void) | null;
            start: () => void;
          };
          const win = window as unknown as {
            SpeechRecognition?: SpeechRecognitionCtor;
            webkitSpeechRecognition?: SpeechRecognitionCtor;
          };
          const Recognition = win.SpeechRecognition || win.webkitSpeechRecognition;
          if (!Recognition) return Promise.resolve(null);

          return new Promise((resolve) => {
            try {
              const recognition = new Recognition();
              let captured = '';
              let settled = false;
              const finish = (val: string | null) => {
                if (!settled) {
                  settled = true;
                  resolve(val);
                }
              };
              recognition.lang = 'en-IN';
              recognition.interimResults = false;
              recognition.maxAlternatives = 1;
              recognition.onresult = (ev) => {
                const text = ev.results?.[0]?.[0]?.transcript?.trim() ?? '';
                if (text) captured = text;
              };
              recognition.onerror = () => finish(null);
              recognition.onend = () => finish(captured || null);
              recognition.start();
              setTimeout(() => finish(captured || null), 8000);
            } catch {
              resolve(null);
            }
          });
        };

        const uploadRecordedAudio = async (blob: Blob, durationSec: number) => {
          setIsTranscribing(true);
          setVoiceError(null);
          try {
            const formData = new FormData();
            const ext = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm';
            formData.append('audio', blob, `voice-question.${ext}`);
            formData.append('durationSeconds', String(Math.max(1, durationSec)));
            if (selectedProvider) formData.append('provider', selectedProvider);

            const res = await fetch('/api/v1/ai/voice/transcribe', {
              method: 'POST',
              body: formData,
            });
            const json = await parseJsonSafely<{
              success?: boolean;
              data?: { transcript?: string };
              error?: { message?: string } | string;
            }>(res);
            if (!res.ok || !json?.success) {
              throw new Error(getApiErrorMessage(json, res, 'Speech-to-text failed.'));
            }

            const transcript = String(json.data?.transcript || '').trim();
            if (!transcript) {
              throw new Error('No recognizable speech detected.');
            }

            // Populate editable draft for user review; never auto-submit!
            setDraft((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
            setTranscriptReadyBanner(true);
          } catch (err) {
            const fallbackTranscript = await tryBrowserSpeechRecognitionFallback();
            if (fallbackTranscript) {
              setDraft((prev) =>
                prev.trim() ? `${prev.trim()} ${fallbackTranscript}` : fallbackTranscript
              );
              setTranscriptReadyBanner(true);
            } else {
              setVoiceError(err instanceof Error ? err.message : 'Unable to transcribe audio.');
            }
          } finally {
            setIsTranscribing(false);
            recordedChunksRef.current = [];
          }
        };

        const handleStartRecording = async () => {
          if (isRecording || isTranscribing || sending) return;
          setVoiceError(null);
          setTranscriptReadyBanner(false);

          if (
            typeof MediaRecorder === 'undefined'
          ) {
            setVoiceError('Microphone recording is not supported in this browser.');
            return;
          }

          const envCheck = checkMicrophoneEnvironment();
          if (!envCheck.ok) {
            setVoiceError(envCheck.message);
            return;
          }

          try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            mediaStreamRef.current = stream;
            recordedChunksRef.current = [];
            recordingCancelledRef.current = false;
            recordingSecondsRef.current = 0;
            setRecordingSeconds(0);

            const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
              ? 'audio/webm;codecs=opus'
              : MediaRecorder.isTypeSupported('audio/webm')
                ? 'audio/webm'
                : '';
            const recorder = preferredMime
              ? new MediaRecorder(stream, { mimeType: preferredMime })
              : new MediaRecorder(stream);

            recorder.ondataavailable = (ev) => {
              if (ev.data && ev.data.size > 0) {
                recordedChunksRef.current.push(ev.data);
              }
            };

            recorder.onstop = () => {
              const finalSec = recordingSecondsRef.current;
              const mimeType = recorder.mimeType || 'audio/webm';
              const chunks = recordedChunksRef.current;
              cleanupRecordingResources();

              if (recordingCancelledRef.current || chunks.length === 0) {
                recordedChunksRef.current = [];
                return;
              }

              const blob = new Blob(chunks, { type: mimeType });
              void uploadRecordedAudio(blob, finalSec);
            };

            mediaRecorderRef.current = recorder;
            recorder.start(250);
            setIsRecording(true);

            recordingTimerRef.current = setInterval(() => {
              recordingSecondsRef.current += 1;
              setRecordingSeconds(recordingSecondsRef.current);
              if (recordingSecondsRef.current >= 120) {
                recorder.stop();
              }
            }, 1000);
          } catch (err) {
            cleanupRecordingResources();
            setVoiceError(mapMicrophoneError(err).message);
          }
        };

        const handleStopAndTranscribe = () => {
          if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') return;
          recordingCancelledRef.current = false;
          mediaRecorderRef.current.stop();
        };

        const handleCancelRecording = () => {
          recordingCancelledRef.current = true;
          recordedChunksRef.current = [];
          if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
          } else {
            cleanupRecordingResources();
          }
          setRecordingSeconds(0);
        };

        const handleStopAudio = () => {
          if (audioElRef.current) {
            audioElRef.current.pause();
            audioElRef.current.currentTime = 0;
          }
          if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.cancel();
          }
          speechSynthesisActiveRef.current = false;
          setPlayingMsgId(null);
          setPausedMsgId(null);
        };

        const speakWithBrowserFallback = (msgId: string, content: string): boolean => {
          if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
            return false;
          }
          const cleanText = content
            .replace(/```[\s\S]*?```/g, ' ')
            .replace(/[#*_`>|]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (!cleanText) return false;

          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(cleanText);
          speechSynthesisActiveRef.current = true;
          utterance.onend = () => {
            speechSynthesisActiveRef.current = false;
            setPlayingMsgId(null);
            setPausedMsgId(null);
          };
          utterance.onerror = () => {
            speechSynthesisActiveRef.current = false;
            setPlayingMsgId(null);
            setPausedMsgId(null);
          };
          window.speechSynthesis.speak(utterance);
          setPlayingMsgId(msgId);
          setPausedMsgId(null);
          return true;
        };

        const handlePlayOrToggleAudio = async (msgId: string, content: string, forceReplay = false) => {
          if (playingMsgId === msgId && !forceReplay) {
            if (speechSynthesisActiveRef.current && typeof window !== 'undefined' && 'speechSynthesis' in window) {
              window.speechSynthesis.pause();
              setPlayingMsgId(null);
              setPausedMsgId(msgId);
              return;
            }
            if (audioElRef.current) {
              audioElRef.current.pause();
              setPlayingMsgId(null);
              setPausedMsgId(msgId);
              return;
            }
          }

          if (pausedMsgId === msgId && !forceReplay) {
            if (speechSynthesisActiveRef.current && typeof window !== 'undefined' && 'speechSynthesis' in window) {
              window.speechSynthesis.resume();
              setPausedMsgId(null);
              setPlayingMsgId(msgId);
              return;
            }
            if (audioElRef.current) {
              await audioElRef.current.play().catch(() => undefined);
              setPausedMsgId(null);
              setPlayingMsgId(msgId);
              return;
            }
          }

          handleStopAudio();
          setAudioErrorByMsgId((prev) => {
            const next = { ...prev };
            delete next[msgId];
            return next;
          });

          const providerSupportsServerTts =
            activeProviderCatalog === null || activeProviderCatalog.voiceCapabilities.supportsTts;

          if (!providerSupportsServerTts) {
            if (!speakWithBrowserFallback(msgId, content)) {
              setAudioErrorByMsgId((prev) => ({
                ...prev,
                [msgId]: 'Speech playback is not supported in this browser.',
              }));
            }
            return;
          }

          try {
            let url = audioUrlsRef.current[msgId];
            if (!url) {
              setAudioLoadingMsgId(msgId);
              const isPersistedId = /^[a-f0-9]{24}$/i.test(msgId);
              const res = await fetch('/api/v1/ai/voice/synthesize', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  ...(isPersistedId ? { messageId: msgId } : { text: content }),
                  ...(selectedProvider ? { provider: selectedProvider } : {}),
                }),
              });

              if (!res.ok) {
                if (speakWithBrowserFallback(msgId, content)) {
                  return;
                }
                const json = await parseJsonSafely(res);
                throw new Error(getApiErrorMessage(json, res, 'Unable to synthesize speech.'));
              }

              const audioBlob = await res.blob();
              url = URL.createObjectURL(audioBlob);
              audioUrlsRef.current[msgId] = url;
            }

            const audio = new Audio(url);
            audioElRef.current = audio;
            audio.onended = () => {
              setPlayingMsgId(null);
              setPausedMsgId(null);
            };
            audio.onerror = () => {
              setPlayingMsgId(null);
              setPausedMsgId(null);
              if (!speakWithBrowserFallback(msgId, content)) {
                setAudioErrorByMsgId((prev) => ({
                  ...prev,
                  [msgId]: 'Audio playback failed.',
                }));
              }
            };
            await audio.play();
            setPlayingMsgId(msgId);
            setPausedMsgId(null);
          } catch (err) {
            if (!speakWithBrowserFallback(msgId, content)) {
              setAudioErrorByMsgId((prev) => ({
                ...prev,
                [msgId]: err instanceof Error ? err.message : 'Unable to generate speech.',
              }));
            }
          } finally {
            setAudioLoadingMsgId(null);
          }
        };

        const sendMessageText = async (messageText: string) => {
          const trimmed = messageText.trim();
          if (!trimmed || sending) return;

          const controller = new AbortController();
          abortControllerRef.current = controller;

          setSending(true);
          setError(null);
          setLastFailedPrompt(null);
          setStreamingContent('');
          setActiveTools([]);

          const attachmentIds = pendingAttachments.map((a) => a.id);
          const optimisticUserId = `temp_user_${Date.now()}`;
          const optimisticUserMsg: AIMessageItem = {
            id: optimisticUserId,
            conversationId: activeConversationId ?? 'pending',
            role: AIMessageRole.USER,
            content: trimmed,
            attachments: pendingAttachments.length > 0 ? pendingAttachments : undefined,
            status: 'COMPLETED' as AIMessageItem['status'],
            createdAt: new Date().toISOString(),
          };
          setMessages((prev) => [...prev, optimisticUserMsg]);
          setDraft('');
          setPendingAttachments([]);

          let resolvedConvId = activeConversationId;

          try {
            const res = await fetch('/api/v1/ai/chat/stream', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                ...(activeConversationId ? { conversationId: activeConversationId } : {}),
                message: trimmed,
                idempotencyKey: generateIdempotencyKey(),
                ...(selectedProvider ? { provider: selectedProvider } : {}),
                ...(selectedModel ? { model: selectedModel } : {}),
                ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
              }),
              signal: controller.signal,
            });

            const contentType = res.headers.get('content-type') || '';
            if (!res.ok || !contentType.includes('text/event-stream') || !res.body) {
              const json = await parseJsonSafely<{
                error?: { message?: string; details?: { retryAfterSeconds?: number } } | string;
              }>(res);
              const baseMsg = getApiErrorMessage(json, res, 'Zera request failed');
              const retrySec =
                json?.error && typeof json.error === 'object'
                  ? json.error.details?.retryAfterSeconds
                  : undefined;
              const msg =
                typeof retrySec === 'number' && retrySec > 0 && !String(baseMsg).includes(`${retrySec}s`)
                  ? `${baseMsg} (Retry in ${retrySec}s)`
                  : baseMsg;
              throw new Error(msg);
            }

            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });

              const blocks = buffer.split('\n\n');
              buffer = blocks.pop() ?? '';

              for (const block of blocks) {
                const dataLine = block.split('\n').find((l) => l.startsWith('data:'));
                if (!dataLine) continue;

                let event: AIStreamEvent;
                try {
                  event = JSON.parse(dataLine.slice(5).trim()) as AIStreamEvent;
                } catch {
                  continue;
                }

                if (event.type === AIStreamEventType.MESSAGE_START) {
                  resolvedConvId = event.conversationId;
                  setActiveConversationId(event.conversationId);
                } else if (event.type === AIStreamEventType.CONTENT_DELTA) {
                  setStreamingContent((prev) => prev + event.delta);
                } else if (event.type === AIStreamEventType.TOOL_START) {
                  setActiveTools((prev) => [
                    ...prev,
                    { toolCallId: event.toolCallId, toolName: event.toolName, done: false },
                  ]);
                } else if (event.type === AIStreamEventType.TOOL_COMPLETE) {
                  setActiveTools((prev) =>
                    prev.map((t) =>
                      t.toolCallId === event.toolCallId
                        ? { ...t, done: true, success: event.success }
                        : t
                    )
                  );
                } else if (event.type === AIStreamEventType.PROPOSAL_CREATED) {
                  setProposals((prev) => [event.proposal, ...prev]);
                } else if (event.type === AIStreamEventType.ACTION_DRAFT_CREATED) {
                  setActions((prev) => [event.action, ...prev]);
                } else if (event.type === AIStreamEventType.MESSAGE_COMPLETE) {
                  setSuggestedFollowUps(event.suggestedFollowUps ?? []);
                  resolvedConvId = event.conversationId;
                } else if (event.type === AIStreamEventType.ERROR) {
                  throw new Error(event.message);
                }
              }
            }

            if (resolvedConvId) {
              await Promise.all([loadMessages(resolvedConvId), loadConversations()]);
            }
          } catch (err) {
            if (err instanceof Error && err.name === 'AbortError') {
              if (resolvedConvId) {
                await loadMessages(resolvedConvId);
              }
            } else {
              setLastFailedPrompt(trimmed);
              setMessages((prev) => prev.filter((m) => m.id !== optimisticUserId));
              setDraft(trimmed);
              setError(err instanceof Error ? err.message : 'Unable to send message');
            }
          } finally {
            abortControllerRef.current = null;
            setSending(false);
            setStreamingContent('');
            setActiveTools([]);
          }
        };

        const handleSend = async (e: React.FormEvent) => {
          e.preventDefault();
          await sendMessageText(draft);
        };

        const handleProposalAction = async (
          proposalId: string,
          action: 'confirm' | 'reject' | 'cancel',
          acknowledgeStaleWarning = false
        ) => {
          setProposalBusyId(proposalId);
          setError(null);
          try {
            const res = await fetch(`/api/v1/ai/proposals/${proposalId}/${action}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ acknowledgeStaleWarning }),
            });
              const json = await parseJsonSafely<{
                success?: boolean;
                data?: { proposal?: AIProposalItem };
                error?: { message?: string } | string;
              }>(res);
              if (!res.ok || !json?.success || !json.data?.proposal) {
                throw new Error(getApiErrorMessage(json, res, `Failed to ${action} proposal`));
              }
              const updated = json.data.proposal as AIProposalItem;
              setProposals((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            } catch (err) {
              setError(err instanceof Error ? err.message : `Unable to ${action} proposal`);
            } finally {
              setProposalBusyId(null);
            }
          };

          const handleActionWorkflow = async (
            action: AIActionItem,
            endpoint: 'approve' | 'execute' | 'reject' | 'cancel',
            acknowledgeReconfirmation = false
          ) => {
            setBusyActionId(action.id);
            setError(null);
            try {
              const payload =
                endpoint === 'approve'
                  ? {
                    expectedVersion: action.version,
                    approvalIdempotencyKey: generateIdempotencyKey(),
                    acknowledgeReconfirmation,
                  }
                  : endpoint === 'execute'
                    ? { expectedVersion: action.version }
                    : {};

              const res = await fetch(`/api/v1/ai/actions/${action.id}/${endpoint}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
              });
                  const json = await parseJsonSafely<{
                    success?: boolean;
                    data?: { action?: AIActionItem };
                    error?: { message?: string } | string;
                  }>(res);
                  if (!res.ok || !json?.success || !json.data?.action) {
                    if (activeConversationId) {
                      await loadProposalsAndActions(activeConversationId);
                    }
                    throw new Error(getApiErrorMessage(json, res, `Failed to ${endpoint} action`));
                  }
                  const updated = json.data.action as AIActionItem;
                  setActions((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
                } catch (err) {
                  setError(err instanceof Error ? err.message : `Unable to ${endpoint} action`);
                } finally {
                  setBusyActionId(null);
                }
              };

              return (
                <div className="assistant-shell mx-auto flex h-[calc(100dvh-3.5rem-env(safe-area-inset-top,0px))] md:h-dvh w-full max-w-7xl flex-col min-h-0 relative">
                  {/* Compact Single-Row Assistant Header */}
                  <header className="relative z-20 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800/80 bg-[#F8FAFC]/95 dark:bg-[#0B1120]/95 backdrop-blur-md px-2.5 sm:px-4">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSidebarOpen((v) => !v);
                          setModelMenuOpen(false);
                          setVoiceMenuOpen(false);
                        }}
                        aria-label="Toggle conversations sidebar"
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 lg:hidden cursor-pointer shrink-0"
                      >
                        <Menu className="h-5 w-5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setModelMenuOpen((v) => !v);
                          setVoiceMenuOpen(false);
                        }}
                        aria-expanded={modelMenuOpen}
                        aria-label="Select AI provider and model"
                        className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800/80 transition-colors cursor-pointer min-w-0"
                      >
                        <Bot className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span className="truncate max-w-[140px] sm:max-w-[240px]">{activeModelLabel}</span>
                        <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setVoiceMenuOpen((v) => !v);
                          setModelMenuOpen(false);
                        }}
                        aria-expanded={voiceMenuOpen}
                        aria-label="Voice and audio settings"
                        className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${voiceOutputEnabled
                          ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-500/15'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                          }`}
                      >
                        <SlidersHorizontal className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={handleNewConversation}
                        aria-label="New Chat"
                        className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-2.5 sm:px-3 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Plus className="h-4 w-4 shrink-0" />
                        <span className="hidden sm:inline">New Chat</span>
                      </button>
                    </div>

                    {/* Provider & Model Popover */}
                    {modelMenuOpen && catalog.length > 0 && (
                      <div className="absolute top-full left-2.5 sm:left-4 mt-1.5 w-72 max-w-[calc(100vw-1.25rem)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-xl p-3.5 space-y-3 z-50">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            AI Model Settings
                          </span>
                          <button
                            type="button"
                            onClick={() => setModelMenuOpen(false)}
                            aria-label="Close model settings"
                            className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                        <div className="space-y-2.5">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                              Provider
                            </label>
                            <CustomSelect
                              size="sm"
                              aria-label="AI Provider"
                              value={selectedProvider}
                              onChange={(e) => {
                                const nextProv = e.target.value as AIProviderType;
                                setSelectedProvider(nextProv);
                                const entry = catalog.find((c) => c.provider === nextProv);
                                if (entry) setSelectedModel(entry.defaultModel);
                              }}
                            >
                              {catalog.map((c) => (
                                <option key={c.provider} value={c.provider} disabled={!c.configured}>
                                  {c.label} {c.configured ? '' : '(Unconfigured)'}
                                </option>
                              ))}
                            </CustomSelect>
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                              Model
                            </label>
                            <CustomSelect
                              size="sm"
                              aria-label="AI Model"
                              value={selectedModel}
                              onChange={(e) => {
                                setSelectedModel(e.target.value);
                                setModelMenuOpen(false);
                              }}
                            >
                              {activeProviderModels.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.label}
                                </option>
                              ))}
                            </CustomSelect>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Voice & Audio Settings Popover */}
                    {voiceMenuOpen && (
                      <div className="absolute top-full right-2.5 sm:right-4 mt-1.5 w-64 max-w-[calc(100vw-1.25rem)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-xl p-3.5 space-y-2.5 z-50">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Voice &amp; Audio
                          </span>
                          <button
                            type="button"
                            onClick={() => setVoiceMenuOpen(false)}
                            aria-label="Close voice settings"
                            className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            toggleVoiceOutputPreference();
                          }}
                          aria-pressed={voiceOutputEnabled}
                          aria-label="Toggle voice output"
                          className={`w-full min-h-[42px] flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition cursor-pointer ${voiceOutputEnabled
                            ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                            : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                        >
                          <span className="flex items-center gap-2">
                            {voiceOutputEnabled ? (
                              <Volume2 className="h-4 w-4" />
                            ) : (
                              <VolumeX className="h-4 w-4" />
                            )}
                            <span>Auto-TTS Controls</span>
                          </span>
                          <span className="font-semibold">{voiceOutputEnabled ? 'On' : 'Off'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setVoiceMenuOpen(false);
                            setRealtimeOpen(true);
                          }}
                          disabled={
                            realtimeOpen ||
                            (activeProviderCatalog !== null &&
                              !activeProviderCatalog.realtimeCapabilities.supportsRealtime)
                          }
                          aria-label="Start realtime voice conversation"
                          title={
                            activeProviderCatalog &&
                              !activeProviderCatalog.realtimeCapabilities.supportsRealtime
                              ? `Realtime voice is not supported for ${activeProviderCatalog.label}`
                              : 'Start realtime bidirectional voice conversation'
                          }
                          className="w-full min-h-[42px] flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-700 transition hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-900/50 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <Phone className="h-4 w-4" />
                            <span>Live Voice Call</span>
                          </span>
                          <span className="text-[10px] opacity-80">WebRTC</span>
                        </button>
                      </div>
                    )}
                  </header>

                  {/* Config Warning */}
                  {!loadingInit && statusInfo && !statusInfo.configured && (
                    <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <div>
                        <span className="font-semibold">AI Provider Configuration Required: </span>
                        {statusInfo.message}
                      </div>
                    </div>
                  )}

                  {/* Error Banner */}
                  {error && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{error}</span>
                      </div>
                      {lastFailedPrompt && !sending && (
                        <button
                          type="button"
                          onClick={() => void sendMessageText(lastFailedPrompt)}
                          className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2.5 py-1 font-medium text-rose-900 hover:bg-rose-200"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Retry
                        </button>
                      )}
                    </div>
                  )}

                  {/* Main Split Workspace */}
                  <div className="relative flex min-h-0 flex-1 lg:grid lg:grid-cols-12 lg:gap-4 lg:p-4">
                    {/* Mobile Slide-Over & Desktop Sidebar */}
                    <div
                      className={`${sidebarOpen ? 'fixed inset-0 z-50 flex' : 'hidden'
                        } lg:static lg:z-auto lg:col-span-3 lg:flex lg:min-h-0`}
                    >
                      {/* Mobile Backdrop */}
                      {sidebarOpen && (
                        <div
                          className="fixed inset-0 bg-transparent backdrop-blur-md lg:hidden"
                          onClick={() => setSidebarOpen(false)}
                          aria-hidden="true"
                        />
                      )}

                      {/* Sidebar */}
                      <aside className="relative z-10 w-[82vw] max-w-[300px] h-full bg-white dark:bg-[#111827] border-r border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col min-h-0 pt-safe lg:pt-0 lg:w-full lg:max-w-none lg:rounded-2xl lg:border lg:shadow-none">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800 px-3.5 py-3 shrink-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              Zera History
                            </h2>
                            <button
                              type="button"
                              onClick={() => setShowArchived((v) => !v)}
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer shrink-0 ${showArchived
                                ? 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                                }`}
                            >
                              {showArchived ? 'Active' : 'Archived'}
                            </button>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                handleNewConversation();
                                setSidebarOpen(false);
                              }}
                              aria-label="New chat"
                              className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>New</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setSidebarOpen(false)}
                              aria-label="Close chat history"
                              className="lg:hidden min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        <div className="px-3 py-2.5 shrink-0">
                          <div className="relative">
                            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                            <input
                              type="text"
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              placeholder="Search conversations…"
                              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="flex-1 overflow-y-auto px-2.5 pb-6 space-y-4">
                          {loadingInit ? (
                            <div className="space-y-2 p-2">
                              <div className="h-10 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                              <div className="h-10 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
                            </div>
                          ) : groupedConversations.length === 0 ? (
                            <div className="p-4 text-center text-xs text-slate-400">
                              No {showArchived ? 'archived ' : ''}conversations found.
                            </div>
                          ) : (
                            groupedConversations.map((group) => (
                              <div key={group.label}>
                                <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wide text-slate-400 uppercase">
                                  {group.label}
                                </div>
                                <ul className="space-y-1">
                                  {group.items.map((c) => {
                                    const active = c.id === activeConversationId;
                                    return (
                                      <li
                                        key={c.id}
                                        className={`group min-h-[42px] px-3 py-2 rounded-xl text-sm flex items-center justify-between gap-2 transition-colors ${active
                                          ? 'bg-blue-50 text-blue-600 font-medium dark:bg-blue-500/15 dark:text-blue-400'
                                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                                          }`}
                                      >
                                        {renamingId === c.id ? (
                                          <input
                                            type="text"
                                            value={renameDraft}
                                            autoFocus
                                            onChange={(e) => setRenameDraft(e.target.value)}
                                            onBlur={() => void handleRenameConversation(c.id)}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter') void handleRenameConversation(c.id);
                                              if (e.key === 'Escape') setRenamingId(null);
                                            }}
                                            className="w-full rounded-lg border border-blue-300 bg-white dark:bg-slate-900 px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                                          />
                                        ) : (
                                          <>
                                            <button
                                              type="button"
                                              onClick={() => handleSelectConversation(c.id)}
                                              className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                                            >
                                              <MessageSquare className="h-4 w-4 shrink-0 opacity-70" />
                                              <span className="truncate">{c.title}</span>
                                            </button>
                                            <div className="flex items-center gap-0.5 opacity-100 lg:opacity-0 transition lg:group-hover:opacity-100 shrink-0">
                                              <button
                                                type="button"
                                                aria-label={`Rename ${c.title}`}
                                                onClick={() => {
                                                  setRenamingId(c.id);
                                                  setRenameDraft(c.title);
                                                }}
                                                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                              >
                                                <Pencil className="h-3.5 w-3.5" />
                                              </button>
                                              <button
                                                type="button"
                                                aria-label={`Archive ${c.title}`}
                                                onClick={() =>
                                                  void handleArchiveConversation(c.id, !showArchived)
                                                }
                                                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                              >
                                                <Archive className="h-3.5 w-3.5" />
                                              </button>
                                              <button
                                                type="button"
                                                aria-label={`Delete ${c.title}`}
                                                onClick={() => void handleDeleteConversation(c.id)}
                                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 cursor-pointer"
                                              >
                                                <Trash2 className="h-3.5 w-3.5" />
                                              </button>
                                            </div>
                                          </>
                                        )
                                        }
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                            ))
                          )}
                        </div>
                      </aside>
                    </div>

                    {/* Main Chat Panel */}
                    <section className="relative flex min-h-0 flex-1 flex-col bg-transparent lg:rounded-2xl lg:border lg:border-slate-200 dark:lg:border-slate-800 lg:bg-white dark:lg:bg-[#111827] lg:col-span-9">
                      {realtimeOpen && (
                        <RealtimeVoicePanel
                          conversationId={activeConversationId}
                          provider={selectedProvider}
                          onConversationResolved={(convId) => {
                            setActiveConversationId(convId);
                            void loadConversations();
                          }}
                          onSessionEnded={(convId) => {
                            setActiveConversationId(convId);
                            void loadConversations();
                            void loadMessages(convId);
                          }}
                          onClose={() => setRealtimeOpen(false)}
                        />
                      )}
                      <div className="flex-1 min-h-0 space-y-4 overflow-y-auto px-3 sm:px-5 pt-3 pb-24 md:pb-6">
                        {loadingMessages ? (
                          <div className="space-y-3">
                            <div className="h-16 w-3/4 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800" />
                            <div className="ml-auto h-12 w-1/2 animate-pulse rounded-2xl bg-blue-50 dark:bg-blue-500/15" />
                          </div>
                        ) : messages.length === 0 && !sending ? (
                          <div className="flex min-h-full flex-col items-center justify-center text-center py-6 px-2">
                            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                              <Bot className="h-5 w-5" />
                            </div>
                            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                              Ask Zera
                            </h3>
                            <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                              Query your live ledger, analyze uploaded statements, or plan guided financial actions.
                            </p>
                            <div className="mt-4 flex flex-wrap justify-center gap-2 max-w-md">
                              {[
                                'Summarize my monthly cashflow',
                                'Create a ₹8,000 Food budget',
                                'Find recurring expenses in my statement',
                              ].map((prompt) => (
                                <button
                                  key={prompt}
                                  type="button"
                                  onClick={() => setDraft(prompt)}
                                  className="rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] px-3.5 py-2 text-xs sm:text-sm text-slate-700 dark:text-slate-200 transition hover:border-blue-400 hover:bg-blue-50 dark:hover:border-blue-600 dark:hover:bg-blue-950/40 cursor-pointer shadow-xs"
                                >
                                  {prompt}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <>
                            {messages.map((m) => {
                              const isUser = m.role === AIMessageRole.USER;
                              return (
                                <div
                                  key={m.id}
                                  className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                                >
                                  {!isUser && (
                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                                      <Bot className="h-4 w-4" />
                                    </div>
                                  )}
                                  <div
                                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${isUser
                                      ? 'bg-blue-600 text-white'
                                      : 'border border-slate-200 bg-slate-50 text-slate-800'
                                      }`}
                                  >
                                    {isUser ? (
                                      <div className="whitespace-pre-wrap">{m.content}</div>
                                    ) : (
                                      <MarkdownRenderer content={m.content} />
                                    )}

                                    {/* User Message Attachments */}
                                    {m.attachments && m.attachments.length > 0 && (
                                      <div className="mt-2 flex flex-wrap gap-1.5">
                                        {m.attachments.map((att) => (
                                          <span
                                            key={att.id}
                                            className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-0.5 text-[11px]"
                                          >
                                            <FileText className="h-3 w-3" />
                                            {att.originalFilename} ({att.format})
                                          </span>
                                        ))}
                                      </div>
                                    )}

                                    {/* Assistant Document Citations */}
                                    {!isUser && m.citations && m.citations.length > 0 && (
                                      <details className="mt-2 border-t border-slate-200 pt-2 text-xs text-slate-600">
                                        <summary className="flex cursor-pointer flex-wrap items-center gap-1.5 font-medium text-slate-700">
                                          <FileText className="h-3.5 w-3.5 text-blue-600" />
                                          <span>
                                            Grounded in Uploaded Documents ({m.citations.length} citation
                                            {m.citations.length > 1 ? 's' : ''})
                                          </span>
                                        </summary>
                                        <p className="mt-1 text-[11px] text-slate-500">
                                          Document citations reflect untrusted uploaded file excerpts and are
                                          separate from verified WealthOS ledger records.
                                        </p>
                                        <div className="mt-2 space-y-1.5">
                                          {m.citations.map((cit, cIdx) => (
                                            <div
                                              key={`${m.id}_cit_${cIdx}`}
                                              className="rounded-lg border border-slate-200 bg-white p-2 text-[11px]"
                                            >
                                              <div className="font-semibold text-blue-700">
                                                {cit.originalFilename}
                                                {cit.pageNumber ? ` · Page ${cit.pageNumber}` : ''}
                                                {cit.worksheetName ? ` · Sheet "${cit.worksheetName}"` : ''}
                                                {cit.rowStart
                                                  ? ` · Rows ${cit.rowStart}-${cit.rowEnd ?? cit.rowStart}`
                                                  : cit.rowNumber
                                                    ? ` · Row ${cit.rowNumber}`
                                                    : ''}
                                                {cit.extractionVersion ? ` · v${cit.extractionVersion}` : ''}
                                              </div>
                                              <div className="mt-0.5 text-slate-600">{cit.excerpt}</div>
                                            </div>
                                          ))}
                                        </div>
                                      </details>
                                    )}

                                    {/* Read-Only Tool Evidence */}
                                    {!isUser && m.toolResults && m.toolResults.length > 0 && (
                                      <details className="mt-2 border-t border-slate-200 pt-2 text-xs text-slate-600">
                                        <summary className="flex cursor-pointer items-center gap-1 font-medium text-slate-700">
                                          <Wrench className="h-3.5 w-3.5" />
                                          Grounded in {m.toolResults.length} read-only tool
                                          {m.toolResults.length > 1 ? 's' : ''}
                                        </summary>
                                        <div className="mt-2 space-y-1.5">
                                          {m.toolResults.map((tr) => (
                                            <div
                                              key={tr.toolCallId}
                                              className="rounded-lg border border-slate-200 bg-white p-2 font-mono text-[11px]"
                                            >
                                              <div className="font-semibold text-blue-700">{tr.name}</div>
                                              <pre className="mt-1 overflow-x-auto text-slate-600">
                                                {JSON.stringify(tr.summary, null, 2)}
                                              </pre>
                                            </div>
                                          ))}
                                        </div>
                                      </details>
                                    )}

                                    {/* Assistant Response Controls (Copy & Voice Output) */}
                                    {!isUser && (
                                      <div className="mt-2 space-y-1">
                                        <div className="flex flex-wrap items-center justify-end gap-2">
                                          {(voiceOutputEnabled || playingMsgId === m.id || pausedMsgId === m.id) && (
                                            <>
                                              <button
                                                type="button"
                                                disabled={
                                                  audioLoadingMsgId === m.id ||
                                                  (activeProviderCatalog !== null &&
                                                    !activeProviderCatalog.voiceCapabilities.supportsTts &&
                                                    (typeof window === 'undefined' ||
                                                      !('speechSynthesis' in window)))
                                                }
                                                onClick={() => void handlePlayOrToggleAudio(m.id, m.content)}
                                                aria-label={
                                                  playingMsgId === m.id
                                                    ? 'Pause audio response'
                                                    : pausedMsgId === m.id
                                                      ? 'Resume audio response'
                                                      : 'Listen to response'
                                                }
                                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-blue-700 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                                              >
                                                {audioLoadingMsgId === m.id ? (
                                                  <>
                                                    <Loader2 className="h-3 w-3 animate-spin" />
                                                    Generating audio…
                                                  </>
                                                ) : playingMsgId === m.id ? (
                                                  <>
                                                    <Pause className="h-3 w-3" />
                                                    Pause
                                                  </>
                                                ) : pausedMsgId === m.id ? (
                                                  <>
                                                    <Play className="h-3 w-3" />
                                                    Resume
                                                  </>
                                                ) : (
                                                  <>
                                                    <Volume2 className="h-3 w-3" />
                                                    Listen
                                                  </>
                                                )}
                                              </button>

                                              {(playingMsgId === m.id || pausedMsgId === m.id) && (
                                                <>
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      void handlePlayOrToggleAudio(m.id, m.content, true)
                                                    }
                                                    aria-label="Replay audio response"
                                                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-600 hover:bg-slate-200/70"
                                                  >
                                                    <RotateCcw className="h-3 w-3" />
                                                    Replay
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={handleStopAudio}
                                                    aria-label="Stop audio response"
                                                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-rose-600 hover:bg-rose-50"
                                                  >
                                                    <Square className="h-3 w-3" />
                                                    Stop
                                                  </button>
                                                </>
                                              )}
                                            </>
                                          )}

                                          <button
                                            type="button"
                                            onClick={() => void handleCopyMessage(m.id, m.content)}
                                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
                                          >
                                            {copiedMessageId === m.id ? (
                                              <>
                                                <Check className="h-3 w-3 text-emerald-600" />
                                                Copied
                                              </>
                                            ) : (
                                              <>
                                                <Copy className="h-3 w-3" />
                                                Copy
                                              </>
                                            )}
                                          </button>
                                        </div>
                                        {audioErrorByMsgId[m.id] && (
                                          <p className="text-right text-[11px] text-rose-600">
                                            {audioErrorByMsgId[m.id]}
                                          </p>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                  {
                                    isUser && (
                                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700">
                                        <User className="h-4 w-4" />
                                      </div>
                                    )
                                  }
                                </div>
                              );
                            })}

                            {sending && (
                              <div className="flex justify-start gap-3">
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600">
                                  <Bot className="h-4 w-4" />
                                </div>
                                <div className="max-w-[85%] rounded-2xl border border-blue-200 bg-blue-50/40 px-4 py-3 text-sm text-slate-800">
                                  {activeTools.length > 0 && (
                                    <div className="mb-2 flex flex-wrap gap-1.5">
                                      {activeTools.map((t) => (
                                        <span
                                          key={t.toolCallId}
                                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${t.done
                                            ? 'bg-emerald-100 text-emerald-800'
                                            : 'bg-blue-100 text-blue-800'
                                            }`}
                                        >
                                          <Wrench className="h-3 w-3" />
                                          {t.toolName}
                                          {t.done ? ' ✓' : '…'}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {streamingContent ? (
                                    <MarkdownRenderer content={streamingContent} />
                                  ) : (
                                    <span>Analyzing your financial data…</span>
                                  )}
                                </div>
                              </div>
                            )}

                            {proposals.length > 0 && (
                              <div className="space-y-3 border-t border-slate-100 pt-4">
                                <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                                  Guided Financial Decision Proposals
                                </h3>
                                {proposals.map((p) => {
                                  const isPending =
                                    p.status === AIProposalStatus.AWAITING_CONFIRMATION ||
                                    p.status === AIProposalStatus.DRAFT;
                                  const busy = proposalBusyId === p.id;
                                  return (
                                    <div
                                      key={p.id}
                                      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                          <span className="text-xs font-medium text-blue-600">
                                            {p.type.replace(/_/g, ' ')}
                                          </span>
                                          <h4 className="text-sm font-semibold text-slate-900">{p.title}</h4>
                                        </div>
                                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                                          {p.status.replace(/_/g, ' ')}
                                        </span>
                                      </div>
                                      <p className="mt-1.5 text-xs text-slate-700">{p.summary}</p>
                                      <p className="mt-2 rounded-md bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
                                        {p.nonMutationNotice}
                                      </p>
                                      {isPending && (
                                        <div className="mt-3 flex flex-wrap gap-2">
                                          <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => void handleProposalAction(p.id, 'confirm')}
                                            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                                          >
                                            <CheckCircle2 className="h-3.5 w-3.5" />
                                            Confirm Decision
                                          </button>
                                          <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => void handleProposalAction(p.id, 'reject')}
                                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                          >
                                            <XCircle className="h-3.5 w-3.5" />
                                            Reject
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            <ActionExecutionPanel
                              actions={actions}
                              executionEnabled={actionsExecutionEnabled}
                              busyActionId={busyActionId}
                              onApprove={(action, ack) =>
                                void handleActionWorkflow(action, 'approve', ack)
                              }
                              onExecute={(action) => void handleActionWorkflow(action, 'execute')}
                              onReject={(action) => void handleActionWorkflow(action, 'reject')}
                              onCancel={(action) => void handleActionWorkflow(action, 'cancel')}
                            />

                            {!sending && suggestedFollowUps.length > 0 && (
                              <div className="flex flex-wrap gap-2 pt-2">
                                {suggestedFollowUps.map((q) => (
                                  <button
                                    key={q}
                                    type="button"
                                    onClick={() => void sendMessageText(q)}
                                    className="rounded-full border border-blue-200 bg-blue-50/70 px-3 py-1 text-xs font-medium text-blue-700 transition hover:bg-blue-100"
                                  >
                                    {q}
                                  </button>
                                ))}
                              </div>
                            )}
                          </>
                        )
                        }
                      </div>

                      {/* Floating Bottom Composer */}
                      <div className="fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom,0px))] z-30 px-2.5 pointer-events-none md:static md:px-4 md:pb-4 md:pt-2 md:pointer-events-auto">
                        <div className="mx-auto max-w-3xl lg:max-w-none pointer-events-auto rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-xl shadow-lg overflow-hidden">
                          {/* Pending Attachments Bar */}
                          {pendingAttachments.length > 0 && (
                            <div className="flex flex-wrap gap-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2">
                              {pendingAttachments.map((att) => (
                                <span
                                  key={att.id}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-200"
                                >
                                  <FileText className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                                  <span className="max-w-[140px] truncate">{att.originalFilename}</span>
                                  {att.status && (
                                    <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                                      {att.status === 'INDEXED'
                                        ? `Indexed${att.indexedChunkCount ? ` (${att.indexedChunkCount})` : ''}`
                                        : att.status === 'INDEXING'
                                          ? 'Indexing…'
                                          : att.status === 'INDEX_FAILED'
                                            ? 'Index Failed'
                                            : 'Ready'}
                                    </span>
                                  )}
                                  {att.status !== 'INDEXED' && att.status !== 'INDEXING' && (
                                    <button
                                      type="button"
                                      onClick={() => void handleIndexAttachment(att.id)}
                                      className="rounded bg-blue-50 dark:bg-blue-950/60 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100 cursor-pointer"
                                    >
                                      Index
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    aria-label={`Remove ${att.originalFilename}`}
                                    onClick={() => void handleRemovePendingAttachment(att.id)}
                                    className="rounded-full p-0.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Voice Recording / Transcript / Error Banner */}
                          {(isRecording || isTranscribing || transcriptReadyBanner || voiceError) && (
                            <div className="border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2 text-xs">
                              {isRecording && (
                                <div className="flex flex-wrap items-center justify-between gap-2 text-rose-700 dark:text-rose-400">
                                  <div className="flex items-center gap-2 font-medium">
                                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-600" />
                                    <span>
                                      Recording… {String(Math.floor(recordingSeconds / 60)).padStart(2, '0')}:
                                      {String(recordingSeconds % 60).padStart(2, '0')} / 02:00
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={handleCancelRecording}
                                      className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      onClick={handleStopAndTranscribe}
                                      className="rounded-md bg-rose-600 px-2.5 py-1 font-medium text-white hover:bg-rose-700 cursor-pointer"
                                    >
                                      Stop &amp; Transcribe
                                    </button>
                                  </div>
                                </div>
                              )}
                              {isTranscribing && (
                                <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  <span>Transcribing audio…</span>
                                </div>
                              )}
                              {transcriptReadyBanner && !isRecording && !isTranscribing && (
                                <div className="flex items-center justify-between gap-2 text-emerald-700 dark:text-emerald-400">
                                  <span>Voice transcript ready — review and edit below before sending.</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDraft('');
                                      setTranscriptReadyBanner(false);
                                    }}
                                    className="rounded px-2 py-0.5 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    Discard
                                  </button>
                                </div>
                              )}
                              {voiceError && (
                                <div className="flex items-center justify-between gap-2 text-rose-700 dark:text-rose-400">
                                  <span>{voiceError}</span>
                                  <button
                                    type="button"
                                    onClick={() => setVoiceError(null)}
                                    aria-label="Dismiss voice error"
                                    className="rounded p-0.5 hover:bg-rose-100 dark:hover:bg-rose-950/50 cursor-pointer"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Composer Row */}
                          <form
                            onSubmit={handleSend}
                            className="flex items-end gap-1.5 p-1.5 sm:p-2"
                          >
                            <input
                              ref={fileInputRef}
                              type="file"
                              accept=".pdf,.csv,.xlsx,.docx,.txt"
                              onChange={(e) => void handleFileUpload(e)}
                              className="hidden"
                            />
                            <button
                              type="button"
                              disabled={sending || uploadingFile}
                              onClick={() => fileInputRef.current?.click()}
                              aria-label="Attach financial document"
                              title="Attach PDF, CSV, XLSX, DOCX, or TXT"
                              className="w-10 h-10 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 transition hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white disabled:opacity-50 shrink-0 cursor-pointer"
                            >
                              <Paperclip className="h-4 w-4" />
                            </button>
                            <textarea
                              ref={textareaRef}
                              rows={1}
                              value={draft}
                              onChange={(e) => setDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                  e.preventDefault();
                                  if (draft.trim() && !sending && !uploadingFile) {
                                    void sendMessageText(draft);
                                  }
                                }
                              }}
                              placeholder="Ask Zera…"
                              disabled={sending}
                              className="flex-1 min-h-[40px] max-h-28 resize-none bg-transparent px-2 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
                            />
                            <button
                              type="button"
                              disabled={
                                sending ||
                                isTranscribing ||
                                isRecording ||
                                (activeProviderCatalog !== null &&
                                  !activeProviderCatalog.voiceCapabilities.supportsStt)
                              }
                              onClick={() => void handleStartRecording()}
                              aria-label="Record voice question"
                              title="Record voice question"
                              className="w-10 h-10 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 transition hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white disabled:opacity-50 shrink-0 cursor-pointer"
                            >
                              <Mic className="h-4 w-4" />
                            </button>
                            {sending ? (
                              <button
                                type="button"
                                onClick={handleCancelStream}
                                aria-label="Stop streaming"
                                className="w-10 h-10 inline-flex items-center justify-center rounded-xl bg-rose-600 text-white transition hover:bg-rose-700 shrink-0 cursor-pointer"
                              >
                                <Square className="h-4 w-4" />
                              </button>
                            ) : (
                              <button
                                type="submit"
                                disabled={!draft.trim() || uploadingFile}
                                aria-label="Send message"
                                className="w-10 h-10 inline-flex items-center justify-center rounded-xl bg-blue-600 text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40 shrink-0 cursor-pointer"
                              >
                                <Send className="h-4 w-4" />
                              </button>
                            )}
                          </form>
                        </div>
                      </div>
                    </section>
                  </div >
                </div >
              );
            }
