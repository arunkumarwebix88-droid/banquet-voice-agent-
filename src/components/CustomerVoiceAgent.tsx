import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Download,
  FileText,
  MapPin,
  MessageCircle,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useFirebase } from './FirebaseContext.tsx';
import type { TranscriptLine, VoiceLanguage } from '../types/banquet.ts';

interface LiveActionCard {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  timestamp: string;
}

type CallState = 'idle' | 'connecting' | 'listening' | 'speaking' | 'error';

function pcm16ToBase64(float32: Float32Array): string {
  const buffer = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToFloat32Pcm(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const float32 = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < float32.length; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export function CustomerVoiceAgent() {
  const { snapshot, refreshPublicCatalog } = useFirebase();
  const hall = snapshot.hallProfile;
  const packages = snapshot.packages.filter((p) => p.isActive);
  const photos = snapshot.mediaLibrary.filter((m) => m.type === 'photo');

  const urlParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const [customerName, setCustomerName] = useState(urlParams.get('name') || '');
  const [customerPhone, setCustomerPhone] = useState(urlParams.get('phone') || '');
  const [language, setLanguage] = useState<VoiceLanguage>(() => {
    const p = urlParams.get('lang');
    if (p === 'Hindi' || p === 'English' || p === 'Hinglish') return p;
    return snapshot.adminSettings.defaultLanguage || 'Hinglish';
  });
  const [voiceChoice, setVoiceChoice] = useState<'Kore' | 'Puck'>('Kore');
  const [callState, setCallState] = useState<CallState>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(true);
  const [statusError, setStatusError] = useState('');
  const [transcript, setTranscript] = useState<TranscriptLine[]>([
    {
      speaker: 'agent',
      text: `Namaste! Welcome to ${hall.name}. Main ${snapshot.adminSettings.aiPersonaName}, aapki Banquet Executive hoon. Aap date availability, packages, ya hall visit ke baare mein Hindi, Hinglish, ya English mein pooch sakte hain.`,
      timestamp: '00:00',
    },
  ]);
  const [actionCards, setActionCards] = useState<LiveActionCard[]>([]);
  const [textInput, setTextInput] = useState('');
  const [textLoading, setTextLoading] = useState(false);
  const [interactionId, setInteractionId] = useState<string | undefined>(undefined);

  // Instant Availability Widget state
  const [checkDate, setCheckDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 10);
    return d.toISOString().slice(0, 10);
  });
  const [checkSlot, setCheckSlot] = useState<'Full Day' | 'Day' | 'Evening'>('Full Day');
  const [availabilityResult, setAvailabilityResult] = useState<{
    available: boolean;
    message?: string;
    reason?: string;
  } | null>(null);
  const [checkingDate, setCheckingDate] = useState(false);

  // Refs for WebSocket & AudioContext to avoid stale closures
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const isMutedRef = useRef<boolean>(false);
  const callStartRef = useRef<number>(Date.now());
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [transcript, actionCards]);

  useEffect(() => {
    return () => {
      stopVoiceResources();
    };
  }, []);

  const stopPlaybackQueue = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    }
  };

  const stopVoiceResources = () => {
    stopPlaybackQueue();
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close();
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close();
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'end_call' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
  };

  const elapsedLabel = () => {
    const sec = Math.max(0, Math.floor((Date.now() - callStartRef.current) / 1000));
    return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  };

  const playPcmChunk = (base64Pcm: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const float32 = base64ToFloat32Pcm(base64Pcm);
    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.getChannelData(0).set(float32);
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    if (nextStartTimeRef.current < now) {
      nextStartTimeRef.current = now + 0.03;
    }
    source.start(nextStartTimeRef.current);
    nextStartTimeRef.current += audioBuffer.duration;
    activeSourcesRef.current.push(source);
    setCallState('speaking');
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
      if (activeSourcesRef.current.length === 0 && wsRef.current?.readyState === WebSocket.OPEN) {
        setCallState('listening');
      }
    };
  };

  const startLiveVoiceCall = async () => {
    setStatusError('');
    setCallState('connecting');
    callStartRef.current = Date.now();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({
        lang: language,
        voice: voiceChoice,
        name: customerName.trim(),
        phone: customerPhone.trim(),
      });
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/voice?${qs.toString()}`);
      wsRef.current = ws;

      ws.onopen = () => {
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;
        source.connect(processor);
        processor.connect(inputCtx.destination);

        processor.onaudioprocess = (ev) => {
          if (isMutedRef.current || ws.readyState !== WebSocket.OPEN) return;
          const pcmBase64 = pcm16ToBase64(ev.inputBuffer.getChannelData(0));
          ws.send(JSON.stringify({ type: 'audio', data: pcmBase64 }));
        };
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === 'ready') {
          setCallState('listening');
        } else if (msg.type === 'audio' && msg.data) {
          playPcmChunk(msg.data);
        } else if (msg.type === 'interrupted') {
          stopPlaybackQueue();
          setCallState('listening');
        } else if (msg.type === 'input_transcript' && msg.text) {
          setTranscript((prev) => [
            ...prev,
            { speaker: 'customer', text: msg.text, timestamp: elapsedLabel() },
          ]);
        } else if (msg.type === 'output_transcript' && msg.text) {
          setTranscript((prev) => [
            ...prev,
            { speaker: 'agent', text: msg.text, timestamp: elapsedLabel() },
          ]);
        } else if (msg.type === 'action') {
          setActionCards((prev) => [
            {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: msg.name,
              args: msg.args || {},
              result: msg.result || {},
              timestamp: elapsedLabel(),
            },
            ...prev,
          ]);
          void refreshPublicCatalog();
        } else if (msg.type === 'error') {
          setStatusError(msg.message || 'Voice stream interrupted.');
          setCallState('error');
        }
      };

      ws.onerror = () => {
        setStatusError('Unable to reach live voice channel. You can continue using text + voice playback below.');
        setCallState('error');
      };

      ws.onclose = () => {
        if (callState !== 'idle') {
          setCallState('idle');
        }
      };
    } catch (err) {
      stopVoiceResources();
      setCallState('idle');
      setStatusError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow mic access or type below to talk with audio playback.'
          : 'Microphone unavailable on this device. Use the quick message box below to converse with audio playback.'
      );
    }
  };

  const endLiveVoiceCall = () => {
    stopVoiceResources();
    setCallState('idle');
    void refreshPublicCatalog();
  };

  const playTtsAudio = async (text: string) => {
    if (!speakReplies) return;
    try {
      const resp = await fetch('/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: voiceChoice }),
      });
      if (!resp.ok) return;
      const data = await resp.json();
      if (data.audioBase64) {
        const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
        await audio.play();
      }
    } catch {
      // non-fatal playback skip
    }
  };

  const sendTextOrPrompt = async (customText?: string) => {
    const prompt = (customText ?? textInput).trim();
    if (!prompt || textLoading) return;
    if (!customText) setTextInput('');

    // If live WebSocket call is active, forward as text turn in the live call
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      setTranscript((prev) => [
        ...prev,
        { speaker: 'customer', text: prompt, timestamp: elapsedLabel() },
      ]);
      wsRef.current.send(JSON.stringify({ type: 'text', text: prompt }));
      return;
    }

    setTextLoading(true);
    setStatusError('');
    setTranscript((prev) => [
      ...prev,
      { speaker: 'customer', text: prompt, timestamp: elapsedLabel() },
    ]);

    try {
      const resp = await fetch('/api/voice/text-turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: prompt,
          previousInteractionId: interactionId,
          language,
          customerName: customerName.trim(),
          phone: customerPhone.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to get response');
      }
      setInteractionId(data.interactionId);
      setTranscript((prev) => [
        ...prev,
        { speaker: 'agent', text: data.reply, timestamp: elapsedLabel() },
      ]);
      if (Array.isArray(data.actions) && data.actions.length > 0) {
        const newCards: LiveActionCard[] = data.actions.map(
          (a: { name: string; args: Record<string, unknown>; result: Record<string, unknown> }) => ({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: a.name,
            args: a.args || {},
            result: a.result || {},
            timestamp: elapsedLabel(),
          })
        );
        setActionCards((prev) => [...newCards, ...prev]);
        void refreshPublicCatalog();
      }
      void playTtsAudio(data.reply);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to send message');
    } finally {
      setTextLoading(false);
    }
  };

  const handleQuickAvailability = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckingDate(true);
    try {
      const resp = await fetch(
        `/api/public/check-availability?date=${encodeURIComponent(checkDate)}&slotType=${encodeURIComponent(checkSlot)}`
      );
      const data = await resp.json();
      setAvailabilityResult(data);
    } catch {
      setAvailabilityResult({ available: false, reason: 'Unable to check availability right now.' });
    } finally {
      setCheckingDate(false);
    }
  };

  const whatsappHref = `https://wa.me/${hall.whatsappNumber.replace(/[^\d]/g, '')}?text=${encodeURIComponent(
    `Namaste! I want to enquire about booking ${hall.name}.`
  )}`;

  const quickPrompts = [
    'Next weekend ki availability check karein?',
    '300 guests ke liye wedding package price kya hoga?',
    'Hall ki photos WhatsApp par bhej dijiye',
    'Kal shaam 4 baje site visit book karni hai',
  ];

  const isCallActive = callState === 'connecting' || callState === 'listening' || callState === 'speaking';

  return (
    <div className="bg-slate-50 min-h-screen">
      {/* Main Interactive Voice Executive Workspace */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left Column: Venue Identity + Animated Voice Executive Console */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col flex-1">
              <div className="relative h-48 sm:h-56 bg-blue-950 overflow-hidden">
                <img
                  src="/src/assets/images/banquet_grand_hall_1797577339666.jpg"
                  alt={hall.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent" />
                <div className="absolute bottom-4 left-5 right-5 text-white">
                  <p className="text-xs font-medium text-amber-300 tracking-wide mb-1">
                    {hall.city} · {hall.capacityMin}–{hall.capacityMax} Guests · {hall.parkingCapacity} Valet Cars
                  </p>
                  <h1 className="font-display text-2xl sm:text-3xl font-semibold leading-tight text-balance">
                    {hall.name}
                  </h1>
                </div>
              </div>

              {/* Voice Control Center */}
              <div className="p-5 sm:p-6 flex flex-col flex-1 justify-between gap-5">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div>
                      <h2 className="font-display text-2xl font-semibold text-slate-900">
                        {snapshot.adminSettings.aiPersonaName} · AI Sales Executive
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Real-time Hindi, Hinglish & English Voice Concierge
                      </p>
                    </div>
                  </div>

                  {/* Language & Voice Segmented Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        Conversation Language
                      </label>
                      <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                        {(['Hinglish', 'Hindi', 'English'] as VoiceLanguage[]).map((lang) => (
                          <button
                            key={lang}
                            type="button"
                            disabled={isCallActive}
                            onClick={() => setLanguage(lang)}
                            className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                              language === lang
                                ? 'bg-white text-blue-900 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            } disabled:opacity-60`}
                          >
                            {lang}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        Executive Voice
                      </label>
                      <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                        <button
                          type="button"
                          disabled={isCallActive}
                          onClick={() => setVoiceChoice('Kore')}
                          className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            voiceChoice === 'Kore'
                              ? 'bg-white text-blue-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          } disabled:opacity-60`}
                        >
                          Female
                        </button>
                        <button
                          type="button"
                          disabled={isCallActive}
                          onClick={() => setVoiceChoice('Puck')}
                          className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            voiceChoice === 'Puck'
                              ? 'bg-white text-blue-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          } disabled:opacity-60`}
                        >
                          Male
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Optional Guest Identification Inputs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Your Name (e.g. Rahul)"
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
                    />
                    <input
                      type="tel"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="WhatsApp Number (+91...)"
                      className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900 tabular-nums"
                    />
                  </div>
                </div>

                {/* Animated Voice Orb + Primary Call CTA */}
                <div className="flex flex-col items-center justify-center py-5 border-y border-slate-100">
                  <div className="relative flex items-center justify-center w-28 h-28 mb-4">
                    {(callState === 'listening' || callState === 'speaking') && (
                      <span
                        className={`absolute inset-0 rounded-full animate-voice-ring ${
                          callState === 'speaking' ? 'bg-amber-400/35' : 'bg-blue-600/25'
                        }`}
                      />
                    )}
                    <div
                      className={`relative z-10 w-20 h-20 rounded-full flex items-center justify-center transition-colors border ${
                        callState === 'speaking'
                          ? 'bg-amber-600 border-amber-500 text-white'
                          : isCallActive
                          ? 'bg-blue-900 border-blue-800 text-white'
                          : 'bg-slate-100 border-slate-200 text-blue-900'
                      }`}
                    >
                      {callState === 'speaking' ? (
                        <Volume2 className="w-8 h-8" />
                      ) : isCallActive ? (
                        <Mic className="w-8 h-8" />
                      ) : (
                        <Phone className="w-7 h-7" />
                      )}
                    </div>
                  </div>

                  <p className="text-sm font-medium text-slate-900 mb-1">
                    {callState === 'idle' && 'Tap below to speak directly'}
                    {callState === 'connecting' && 'Connecting microphone & voice channel...'}
                    {callState === 'listening' && 'Listening — speak in Hindi, Hinglish, or English'}
                    {callState === 'speaking' && `${snapshot.adminSettings.aiPersonaName} is speaking...`}
                    {callState === 'error' && 'Voice channel unavailable'}
                  </p>
                  <p className="text-xs text-slate-500 mb-4 text-center max-w-xs">
                    Ask about dates, per-plate rates, hall photos, or schedule a visit.
                  </p>

                  {statusError && (
                    <div className="w-full mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      {statusError}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-center gap-3 w-full">
                    {!isCallActive ? (
                      <button
                        type="button"
                        onClick={startLiveVoiceCall}
                        className="flex-1 min-h-[48px] px-6 py-3 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                      >
                        <Mic className="w-4 h-4" />
                        <span>Start Conversation</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setIsMuted((m) => !m)}
                          className="min-h-[48px] px-4 py-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap"
                        >
                          {isMuted ? <MicOff className="w-4 h-4 text-amber-700" /> : <Mic className="w-4 h-4" />}
                          <span>{isMuted ? 'Unmute' : 'Mute'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={endLiveVoiceCall}
                          className="flex-1 min-h-[48px] px-6 py-3 rounded-xl bg-red-700 hover:bg-red-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                        >
                          <PhoneOff className="w-4 h-4" />
                          <span>End Conversation</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Direct WhatsApp Bridge Link */}
                <div className="flex items-center justify-between gap-3 pt-1">
                  <div className="text-xs text-slate-600">
                    Prefer WhatsApp? Message <span className="font-mono font-medium text-slate-900">{hall.whatsappNumber}</span>
                  </div>
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp Chat</span>
                  </a>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Live Transcript, Text Input with Audio Playback & AI Action Cards */}
          <div className="lg:col-span-7 flex flex-col bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Live Conversation & Executive Actions
                </h2>
                <p className="text-xs text-slate-500">
                  Verified hall availability, quotes, photos, and bookings update here in real time
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSpeakReplies((s) => !s)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                {speakReplies ? <Volume2 className="w-3.5 h-3.5 text-blue-900" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
                <span>{speakReplies ? 'Audio On' : 'Audio Muted'}</span>
              </button>
            </div>

            {/* Transcript + Action Cards Scroll Viewport */}
            <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[430px] bg-slate-50/50">
              {transcript.map((line, idx) => (
                <div
                  key={`${idx}-${line.timestamp}`}
                  className={`flex flex-col ${line.speaker === 'customer' ? 'items-end' : 'items-start'}`}
                >
                  <div className="text-[11px] text-slate-400 mb-1 px-1 tabular-nums">
                    {line.speaker === 'customer' ? 'You' : snapshot.adminSettings.aiPersonaName} · {line.timestamp}
                  </div>
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      line.speaker === 'customer'
                        ? 'bg-blue-900 text-white rounded-br-sm'
                        : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                    }`}
                  >
                    {line.text}
                  </div>
                </div>
              ))}

              {/* Live Tool Execution Cards */}
              {actionCards.map((card) => (
                <div
                  key={card.id}
                  className="bg-white border border-amber-200 rounded-xl p-4 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-amber-800">
                      Action Completed: {card.name.replace(/_/g, ' ')}
                    </span>
                    <span className="font-mono text-slate-400 tabular-nums">{card.timestamp}</span>
                  </div>

                  {card.name === 'check_availability' && (
                    <div className="text-sm text-slate-700 flex items-start gap-2">
                      <CheckCircle2
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          card.result.available ? 'text-emerald-600' : 'text-amber-700'
                        }`}
                      />
                      <span>{String(card.result.message || card.result.reason || '')}</span>
                    </div>
                  )}

                  {card.name === 'share_hall_photos_whatsapp' && Array.isArray(card.result.photos) && (
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      {(card.result.photos as Array<{ title: string; url: string }>).map((p, i) => (
                        <div key={i} className="rounded-lg overflow-hidden border border-slate-200">
                          <img
                            src={p.url}
                            alt={p.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-20 object-cover"
                          />
                          <p className="text-[11px] text-slate-700 p-1.5 truncate">{p.title}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {card.name === 'send_package_pdf_whatsapp' && Boolean(card.result.pdfUrl) && (
                    <div className="flex items-center justify-between gap-3 pt-1">
                      <span className="text-xs text-slate-700 truncate">{String(card.result.title)}</span>
                      <a
                        href={String(card.result.pdfUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-900 text-white text-xs font-medium whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Open Brochure PDF</span>
                      </a>
                    </div>
                  )}

                  {['create_booking_enquiry', 'hold_booking_slot', 'schedule_site_visit', 'reschedule_site_visit', 'transfer_to_human'].includes(
                    card.name
                  ) && (
                    <p className="text-xs text-slate-600">
                      {card.result.error
                        ? String(card.result.error)
                        : card.result.note
                        ? String(card.result.note)
                        : card.result.message
                        ? String(card.result.message)
                        : `Confirmed for ${String(card.args.customerName || 'Guest')} (${String(
                            card.result.eventDate || card.result.visitDate || ''
                          )})`}
                    </p>
                  )}
                </div>
              ))}

              {textLoading && (
                <div className="text-xs text-slate-500 px-2">
                  {snapshot.adminSettings.aiPersonaName} is checking hall records...
                </div>
              )}
              <div ref={transcriptEndRef} />
            </div>

            {/* Quick Suggestion Buttons + Text Input */}
            <div className="p-4 border-t border-slate-200 bg-white space-y-3">
              <div className="flex flex-wrap gap-2">
                {quickPrompts.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    onClick={() => void sendTextOrPrompt(qp)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 text-xs text-slate-700 transition-colors"
                  >
                    {qp}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendTextOrPrompt();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder={`Ask in ${language} (e.g., "15 May available hai?" or "Book a hall visit")`}
                  className="flex-1 min-h-[44px] px-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
                />
                <button
                  type="submit"
                  disabled={textLoading || !textInput.trim()}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  <span>Send</span>
                </button>
              </form>
            </div>
          </div>
        </div>

        {/* Full-Width Live Availability & Instant Venue Strip */}
        <div className="mt-8 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-5">
              <p className="text-xs font-medium text-amber-700 mb-1">Real-Time Database Check</p>
              <h2 className="font-display text-2xl font-semibold text-slate-900">
                Check Event Date Availability
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Verified directly against confirmed bookings and blocked calendar slots.
              </p>
            </div>
            <form
              onSubmit={handleQuickAvailability}
              className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
            >
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Event Date</label>
                <input
                  type="date"
                  value={checkDate}
                  onChange={(e) => setCheckDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Slot</label>
                <select
                  value={checkSlot}
                  onChange={(e) => setCheckSlot(e.target.value as 'Full Day' | 'Day' | 'Evening')}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
                >
                  <option value="Full Day">Full Day</option>
                  <option value="Day">Day Slot</option>
                  <option value="Evening">Evening Slot</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={checkingDate}
                className="min-h-[44px] px-5 py-2.5 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                {checkingDate ? 'Checking...' : 'Check Availability'}
              </button>
            </form>
          </div>
          {availabilityResult && (
            <div
              className={`mt-4 p-3.5 rounded-xl border text-sm flex items-center justify-between gap-4 ${
                availabilityResult.available
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <span>{availabilityResult.message || availabilityResult.reason}</span>
              {availabilityResult.available && (
                <button
                  type="button"
                  onClick={() =>
                    void sendTextOrPrompt(`Please hold ${checkDate} (${checkSlot}) for me.`)
                  }
                  className="px-3 py-1.5 rounded-lg bg-blue-900 text-white text-xs font-semibold whitespace-nowrap"
                >
                  Request Hold via AI
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Packages & Pricing Section */}
      <section id="packages" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 border-t border-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-medium text-amber-700 mb-1">Transparent Tariff & Catering</p>
            <h2 className="font-display text-3xl font-semibold text-slate-900">
              Curated Banquet Packages
            </h2>
          </div>
          <a
            href="/api/brochures/all-packages"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-800 whitespace-nowrap self-start sm:self-auto"
          >
            <FileText className="w-4 h-4 text-blue-900" />
            <span>Download Full Brochure PDF</span>
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {packages.map((pkg) => (
            <div key={pkg.id} className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-4 mb-3">
                  <div>
                    <p className="text-xs font-medium text-amber-700 mb-1">
                      {pkg.category} · {pkg.minGuests}–{pkg.maxGuests} Guests
                    </p>
                    <h3 className="font-display text-2xl font-semibold text-slate-900">{pkg.name}</h3>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xl font-bold text-blue-900 tabular-nums">
                      ₹{pkg.pricePerPlate.toLocaleString('en-IN')}
                      <span className="text-xs font-normal text-slate-500"> / plate</span>
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      + ₹{pkg.hallRentalFee.toLocaleString('en-IN')} rental
                    </div>
                  </div>
                </div>
                <p className="text-sm text-slate-600 mb-4">{pkg.description}</p>
                <ul className="space-y-1.5 text-sm text-slate-700 mb-5">
                  {pkg.inclusions.map((inc, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="text-amber-700 mt-1">·</span>
                      <span>{inc}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                <a
                  href={pkg.pdfUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-blue-900 hover:underline inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Menu & Tariff PDF</span>
                </a>
                <button
                  type="button"
                  onClick={() =>
                    void sendTextOrPrompt(
                      `Mujhe ${pkg.name} package ki details aur estimate bataiye.`
                    )
                  }
                  className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-blue-900 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Ask Executive
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Hall Photo Gallery & Facilities */}
      <section id="gallery" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 border-t border-slate-200">
        <div className="mb-6">
          <p className="text-xs font-medium text-amber-700 mb-1">Venue Spaces & Amenities</p>
          <h2 className="font-display text-3xl font-semibold text-slate-900">
            Explore {hall.name}
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-8">
          {photos.map((photo) => (
            <div key={photo.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
              <div className="aspect-[4/3] bg-slate-100 overflow-hidden">
                <img
                  src={photo.url}
                  alt={photo.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-4">
                <p className="text-xs font-medium text-amber-700 mb-1">{photo.category}</p>
                <h3 className="text-sm font-semibold text-slate-900 mb-1">{photo.title}</h3>
                <p className="text-xs text-slate-600 line-clamp-2">{photo.caption}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Venue Info & Facilities Summary */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-3">
            <h3 className="font-display text-2xl font-semibold text-slate-900">Venue Specifications</h3>
            <p className="text-sm text-slate-600 leading-relaxed">{hall.description}</p>
            <div className="space-y-1.5 text-sm text-slate-700 pt-2">
              <p className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-blue-900 shrink-0" />
                <span>{hall.address}, {hall.city}</span>
              </p>
              <p className="flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-900 shrink-0" />
                <span className="tabular-nums">
                  {hall.capacityMin}–{hall.capacityMax} Guests · {hall.parkingCapacity} Valet Cars
                </span>
              </p>
              <p className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-blue-900 shrink-0" />
                <span>{hall.operatingHours}</span>
              </p>
            </div>
          </div>
          <div className="lg:col-span-7">
            <h4 className="text-sm font-semibold text-slate-900 mb-3">Included Facilities</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {hall.facilities.map((fac, idx) => (
                <div
                  key={idx}
                  className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-700"
                >
                  {fac}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
