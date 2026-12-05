'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Hand,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RotateCcw,
  ShieldCheck,
  Volume2,
  X,
} from 'lucide-react';
import { AIProviderType } from '@/types/enums';
import type { RealtimeSessionSummary } from '@/modules/ai/realtime/realtime-voice.interface';
import {
  checkMicrophoneEnvironment,
  logMicDiagnostic,
  mapMicrophoneError,
  MicrophonePermissionState,
  queryMicrophonePermissionState,
  stopMediaStreamTracks,
} from '@/modules/ai/realtime/microphone-permission';

export type RealtimeUIState =
  | 'waiting_permission'
  | 'requesting_permission'
  | 'connecting'
  | 'listening'
  | 'user_speaking'
  | 'processing'
  | 'assistant_speaking'
  | 'interrupted'
  | 'connection_failed'
  | 'disconnected';

interface RealtimeTranscriptLine {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface RealtimeVoicePanelProps {
  conversationId: string | null;
  provider: AIProviderType | '';
  onConversationResolved: (convId: string) => void;
  onSessionEnded: (convId: string) => void;
  onClose: () => void;
}

export function RealtimeVoicePanel({
  conversationId,
  provider,
  onConversationResolved,
  onSessionEnded,
  onClose,
}: RealtimeVoicePanelProps) {
  const [uiState, setUiState] = useState<RealtimeUIState>('waiting_permission');
  const [micState, setMicState] = useState<MicrophonePermissionState>('initial');
  const [micError, setMicError] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [session, setSession] = useState<RealtimeSessionSummary | null>(null);
  const [muted, setMuted] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [transcripts, setTranscripts] = useState<RealtimeTranscriptLine[]>([]);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micRequestInFlightRef = useRef(false);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const sessionSecretRef = useRef<string>('');
  const sessionIdRef = useRef<string>('');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingUserTranscriptRef = useRef<string>('');
  const pendingAssistantTextRef = useRef<string>('');

  const cleanupPeerOnly = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (dcRef.current) {
      try {
        dcRef.current.onopen = null;
        dcRef.current.onmessage = null;
        dcRef.current.close();
      } catch {
        // Ignore close errors
      }
      dcRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.ontrack = null;
        pcRef.current.close();
      } catch {
        // Ignore close errors
      }
      pcRef.current = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.pause();
      remoteAudioRef.current.srcObject = null;
      remoteAudioRef.current = null;
    }
  }, []);

  const cleanupAllResources = useCallback(() => {
    cleanupPeerOnly();
    if (micStreamRef.current) {
      try {
        micStreamRef.current.getAudioTracks().forEach((track) => {
          track.onended = null;
        });
      } catch {
        // Ignore track listener cleanup errors
      }
    }
    stopMediaStreamTracks(micStreamRef.current);
    micStreamRef.current = null;
    micRequestInFlightRef.current = false;
    pendingUserTranscriptRef.current = '';
    pendingAssistantTextRef.current = '';
  }, [cleanupPeerOnly]);

  const connectWebRtc = useCallback(
    async (
      stream: MediaStream,
      params: {
        sessionId: string;
        sessionSecret: string;
        ephemeralToken: string;
        endpointUrl: string;
      }
    ) => {
      cleanupPeerOnly();
      setUiState('connecting');
      setConnectionError(null);

      if (typeof RTCPeerConnection === 'undefined') {
        setUiState('connection_failed');
        setConnectionError('WebRTC is not supported in this browser.');
        return;
      }

      try {
        await fetch(`/api/v1/ai/realtime/sessions/${params.sessionId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'connect',
            sessionSecret: params.sessionSecret,
          }),
        });

        const pc = new RTCPeerConnection();
        pcRef.current = pc;
        pc.onconnectionstatechange = () => {
          logMicDiagnostic('webrtc_connection_state', {
            connectionState: pc.connectionState,
          });
        };

        const audioEl = new Audio();
        audioEl.autoplay = true;
        remoteAudioRef.current = audioEl;

        pc.ontrack = (ev) => {
          if (ev.streams[0]) {
            audioEl.srcObject = ev.streams[0];
          }
        };

        // Attach the exact MediaStream acquired from the user gesture
        stream.getAudioTracks().forEach((track) => {
          pc.addTrack(track, stream);
        });

        const dc = pc.createDataChannel('oai-events');
        dcRef.current = dc;

        dc.onopen = async () => {
          setUiState('listening');
          await fetch(`/api/v1/ai/realtime/sessions/${params.sessionId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'active',
              sessionSecret: params.sessionSecret,
            }),
          }).catch(() => undefined);

          if (!timerRef.current) {
            timerRef.current = setInterval(() => {
              setElapsedSeconds((s) => s + 1);
            }, 1000);
          }
        };

        dc.onmessage = async (ev) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
          } catch {
            return;
          }

          const type = String(msg.type || '');
          if (type === 'input_audio_buffer.speech_started') {
            setUiState('user_speaking');
            if (remoteAudioRef.current) {
              remoteAudioRef.current.muted = true;
            }
          } else if (type === 'input_audio_buffer.speech_stopped') {
            setUiState('processing');
            if (remoteAudioRef.current) {
              remoteAudioRef.current.muted = false;
            }
          } else if (type === 'response.audio.delta') {
            setUiState('assistant_speaking');
          } else if (type === 'response.audio_transcript.delta') {
            pendingAssistantTextRef.current += String(msg.delta || '');
          } else if (type === 'conversation.item.input_audio_transcription.completed') {
            const userText = String(msg.transcript || '').trim();
            if (userText) {
              pendingUserTranscriptRef.current = userText;
              setTranscripts((prev) => [
                ...prev,
                { id: `u_${Date.now()}`, role: 'user', text: userText },
              ]);
            }
          } else if (type === 'response.done') {
            setUiState('listening');
            const assistantText = pendingAssistantTextRef.current.trim();
            const userText = pendingUserTranscriptRef.current.trim();
            pendingAssistantTextRef.current = '';
            pendingUserTranscriptRef.current = '';

            if (assistantText) {
              setTranscripts((prev) => [
                ...prev,
                { id: `a_${Date.now()}`, role: 'assistant', text: assistantText },
              ]);
            }

            if (userText || assistantText) {
              await fetch(`/api/v1/ai/realtime/sessions/${params.sessionId}/turns`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  userTranscript: userText || undefined,
                  assistantResponse: assistantText || undefined,
                  sessionSecret: params.sessionSecret,
                }),
              }).catch(() => undefined);
            }
          } else if (type === 'response.function_call_arguments.done') {
            const callId = String(msg.call_id || '');
            const toolName = String(msg.name || '');
            let args: Record<string, unknown> = {};
            try {
              args = JSON.parse(String(msg.arguments || '{}')) as Record<string, unknown>;
            } catch {
              args = {};
            }

            const toolRes = await fetch(
              `/api/v1/ai/realtime/sessions/${params.sessionId}/tools`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  toolCallId: callId,
                  toolName,
                  arguments: args,
                  sessionSecret: params.sessionSecret,
                }),
              }
            );
            const toolJson = await toolRes.json().catch(() => null);
            const output = toolJson?.data?.output ?? { error: 'Tool unavailable' };

            if (dc.readyState === 'open') {
              dc.send(
                JSON.stringify({
                  type: 'conversation.item.create',
                  item: {
                    type: 'function_call_output',
                    call_id: callId,
                    output: JSON.stringify(output),
                  },
                })
              );
              dc.send(JSON.stringify({ type: 'response.create' }));
            }
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            setUiState('connection_failed');
            setConnectionError('Realtime WebRTC connection dropped.');
          }
        };

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        const sdpRes = await fetch(params.endpointUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.ephemeralToken}`,
            'Content-Type': 'application/sdp',
          },
          body: offer.sdp,
        });
        if (!sdpRes.ok) {
          throw new Error(
            `WebRTC negotiation with realtime endpoint failed (status ${sdpRes.status}).`
          );
        }

        const answerSdp = await sdpRes.text();
        await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
      } catch (err) {
        cleanupPeerOnly();
        setUiState('connection_failed');
        const msg =
          err instanceof Error
            ? err.message
            : 'Failed to establish WebRTC audio connection.';
        setConnectionError(msg);
        await fetch(`/api/v1/ai/realtime/sessions/${params.sessionId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'fail',
            failureReason: msg.slice(0, 300),
            sessionSecret: params.sessionSecret,
          }),
        }).catch(() => undefined);
      }
    },
    [cleanupPeerOnly]
  );

  // Explicit user click handler: acquires microphone FIRST inside user gesture, then creates session
  const handleStartVoiceSession = async () => {
    if (
      micRequestInFlightRef.current ||
      uiState === 'connecting' ||
      uiState === 'listening' ||
      uiState === 'assistant_speaking' ||
      uiState === 'user_speaking'
    ) {
      return;
    }

    setMicError(null);
    setConnectionError(null);

    const envCheck = checkMicrophoneEnvironment();
    logMicDiagnostic('environment_check', {
      ok: envCheck.ok,
      isSecureContext:
        typeof window !== 'undefined' ? window.isSecureContext : false,
      hasMediaDevices:
        typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices),
    });
    if (!envCheck.ok) {
      setMicState(envCheck.state);
      setMicError(envCheck.message);
      setUiState('waiting_permission');
      return;
    }

    let stream = micStreamRef.current;
    if (!stream || stream.getAudioTracks().every((t) => t.readyState === 'ended')) {
      micRequestInFlightRef.current = true;
      setMicState('requesting');
      setUiState('requesting_permission');
      // Query Permissions API in parallel without delaying user-gesture getUserMedia
      const permPromise = queryMicrophonePermissionState();
      try {
        logMicDiagnostic('get_user_media_invoke', { audio: true });
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micStreamRef.current = stream;
        setMicState('granted');
        setElapsedSeconds(0);
        setMuted(false);
        setTranscripts([]);
        stream.getAudioTracks().forEach((track) => {
          track.onended = () => {
            logMicDiagnostic('audio_track_ended_unexpectedly', {
              label: track.label || 'unknown',
            });
            cleanupAllResources();
            setMicState('device_unavailable');
            setMicError(
              'Microphone was disconnected or permission was revoked. Reconnect or enable microphone access and click Retry.'
            );
            setUiState('waiting_permission');
          };
        });
        const permState = await permPromise;
        logMicDiagnostic('get_user_media_granted', {
          permissionState: permState,
          tracks: stream.getAudioTracks().map((t) => ({
            readyState: t.readyState,
            enabled: t.enabled,
            muted: t.muted,
          })),
        });
      } catch (err) {
        const permState = await permPromise;
        const errObj = err as { name?: string; message?: string } | null;
        logMicDiagnostic('get_user_media_error', {
          permissionState: permState,
          errorName: errObj?.name || typeof err,
          errorMessage: errObj?.message || String(err),
        });
        const mapped = mapMicrophoneError(err);
        setMicState(mapped.state);
        setMicError(mapped.message);
        setUiState('waiting_permission');
        micRequestInFlightRef.current = false;
        return;
      } finally {
        micRequestInFlightRef.current = false;
      }
    } else {
      setMicState('granted');
    }

    setUiState('connecting');
    try {
      const res = await fetch('/api/v1/ai/realtime/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(conversationId ? { conversationId } : {}),
          ...(provider ? { provider } : {}),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(
          json?.error?.message || json?.error || 'Unable to create realtime voice session.'
        );
      }

      const sess = json.data.session as RealtimeSessionSummary;
      setSession(sess);
      sessionIdRef.current = sess.id;
      sessionSecretRef.current = String(json.data.sessionSecret || '');
      onConversationResolved(sess.conversationId);

      await connectWebRtc(stream, {
        sessionId: sess.id,
        sessionSecret: sessionSecretRef.current,
        ephemeralToken: String(json.data.ephemeralToken || ''),
        endpointUrl: String(json.data.endpointUrl || ''),
      });
    } catch (err) {
      setUiState('connection_failed');
      setConnectionError(
        err instanceof Error ? err.message : 'Unable to start realtime voice session.'
      );
    }
  };

  useEffect(() => {
    return () => {
      cleanupAllResources();
      if (sessionIdRef.current) {
        void fetch(`/api/v1/ai/realtime/sessions/${sessionIdRef.current}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'end',
            sessionSecret: sessionSecretRef.current,
          }),
        }).catch(() => undefined);
      }
    };
  }, [cleanupAllResources]);

  const handleToggleMute = () => {
    const nextMuted = !muted;
    micStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setMuted(nextMuted);
  };

  const handleInterrupt = async () => {
    if (dcRef.current && dcRef.current.readyState === 'open') {
      dcRef.current.send(JSON.stringify({ type: 'response.cancel' }));
      dcRef.current.send(JSON.stringify({ type: 'output_audio_buffer.clear' }));
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = true;
      setTimeout(() => {
        if (remoteAudioRef.current) remoteAudioRef.current.muted = false;
      }, 250);
    }
    pendingAssistantTextRef.current = '';
    setUiState('interrupted');
    if (sessionIdRef.current) {
      await fetch(`/api/v1/ai/realtime/sessions/${sessionIdRef.current}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'interrupt',
          sessionSecret: sessionSecretRef.current,
        }),
      }).catch(() => undefined);
    }
  };

  const handleRetryConnection = async () => {
    if (!sessionIdRef.current || !micStreamRef.current) {
      await handleStartVoiceSession();
      return;
    }
    setUiState('connecting');
    setConnectionError(null);
    const res = await fetch(`/api/v1/ai/realtime/sessions/${sessionIdRef.current}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reconnect' }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      setUiState('connection_failed');
      setConnectionError(json?.error?.message || 'Unable to reconnect realtime session.');
      return;
    }
    sessionSecretRef.current = String(json.data.sessionSecret || '');
    await connectWebRtc(micStreamRef.current, {
      sessionId: sessionIdRef.current,
      sessionSecret: sessionSecretRef.current,
      ephemeralToken: String(json.data.ephemeralToken || ''),
      endpointUrl: String(json.data.endpointUrl || ''),
    });
  };

  const handleEnd = async () => {
    cleanupAllResources();
    const convId = session?.conversationId || conversationId || '';
    if (sessionIdRef.current) {
      await fetch(`/api/v1/ai/realtime/sessions/${sessionIdRef.current}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'end',
          sessionSecret: sessionSecretRef.current,
        }),
      }).catch(() => undefined);
      sessionIdRef.current = '';
    }
    setUiState('disconnected');
    if (convId) onSessionEnded(convId);
    onClose();
  };

  const statusLabel: Record<RealtimeUIState, string> = {
    waiting_permission: 'Microphone permission required before connecting',
    requesting_permission: 'Requesting microphone permission…',
    connecting: 'Connecting realtime session…',
    listening: 'Listening… Speak naturally',
    user_speaking: 'You are speaking…',
    processing: 'Processing…',
    assistant_speaking: 'Zera speaking…',
    interrupted: 'Interrupted — listening…',
    connection_failed: 'WebRTC / session connection failed',
    disconnected: 'Disconnected',
  };

  const isSessionLive =
    uiState === 'listening' ||
    uiState === 'user_speaking' ||
    uiState === 'processing' ||
    uiState === 'assistant_speaking' ||
    uiState === 'interrupted';

  return (
    <div
      role="region"
      aria-label="Realtime voice conversation"
      className="border-b border-blue-200 bg-blue-50/70 px-4 py-3 text-xs dark:border-blue-900/60 dark:bg-blue-950/30"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          {uiState === 'requesting_permission' || uiState === 'connecting' || uiState === 'processing' ? (
            <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" />
          ) : uiState === 'assistant_speaking' ? (
            <Volume2 className="h-4 w-4 animate-pulse text-blue-600 dark:text-blue-400" />
          ) : (
            <Radio
              className={`h-4 w-4 ${uiState === 'connection_failed' || micError
                ? 'text-rose-600 dark:text-rose-400'
                : isSessionLive
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-blue-600 dark:text-blue-400'
                }`}
            />
          )}
          <div>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Realtime Voice Mode
            </span>
            <span className="ml-2 text-slate-600 dark:text-slate-300">{statusLabel[uiState]}</span>
          </div>
          {isSessionLive && (
            <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              {String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:
              {String(elapsedSeconds % 60).padStart(2, '0')} / 10:00
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {uiState === 'waiting_permission' && (
            <>
              <button
                type="button"
                onClick={() => void handleStartVoiceSession()}
                disabled={micState === 'unsupported_browser' || micState === 'insecure_context'}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Mic className="h-3.5 w-3.5" />
                {micError ? 'Retry Microphone Access' : 'Start Voice Session'}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close realtime voice panel"
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <X className="h-3.5 w-3.5" />
                Cancel
              </button>
            </>
          )}

          {(isSessionLive || uiState === 'connecting' || uiState === 'connection_failed') && (
            <>
              <button
                type="button"
                onClick={handleToggleMute}
                aria-pressed={muted}
                aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {muted ? (
                  <MicOff className="h-3.5 w-3.5 text-rose-600" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
                {muted ? 'Unmute' : 'Mute'}
              </button>

              <button
                type="button"
                onClick={() => void handleInterrupt()}
                aria-label="Interrupt Zera"
                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
              >
                <Hand className="h-3.5 w-3.5" />
                Interrupt
              </button>

              {uiState === 'connection_failed' && (
                <button
                  type="button"
                  onClick={() => void handleRetryConnection()}
                  className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1 font-medium text-white hover:bg-blue-700"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Retry Connection
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleEnd()}
                aria-label="End realtime voice conversation"
                className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 font-medium text-white hover:bg-rose-700"
              >
                <PhoneOff className="h-3.5 w-3.5" />
                End Call
              </button>
            </>
          )}
        </div>
      </div>

      {uiState === 'waiting_permission' && !micError && (
        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
          Microphone access is required for realtime voice. Your browser will ask for permission when
          you click <strong>Start Voice Session</strong>.
        </p>
      )}

      {micError && (
        <div
          role="alert"
          className="mt-2 flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{micError}</span>
        </div>
      )}

      {connectionError && (
        <div
          role="alert"
          className="mt-2 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{connectionError}</span>
        </div>
      )}

      {transcripts.length > 0 && (
        <div className="mt-2 max-h-24 space-y-1 overflow-y-auto rounded border border-blue-100 bg-white p-2 text-[11px] dark:border-slate-700 dark:bg-slate-900">
          {transcripts.slice(-4).map((t) => (
            <div key={t.id}>
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {t.role === 'user' ? 'You: ' : 'Zera: '}
              </span>
              <span className="text-slate-600 dark:text-slate-300">{t.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
