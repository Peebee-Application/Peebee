"use client";

import { Check, Loader2, Play, Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export type LearnVoiceItem = {
  id: string;
  name: string;
  accent: "US" | "UK";
  gender: "Female" | "Male";
  langCode: "a" | "b";
  warmComment: string;
  sampleText: string;
  sampleUrl: string;
  isCustom?: boolean;
  engine?: "pocket-tts" | "elevenlabs";
};

const FALLBACK_VOICES: LearnVoiceItem[] = [
  {
    id: "bf_emma",
    name: "Emma",
    accent: "UK",
    gender: "Female",
    langCode: "b",
    warmComment: "Warm, articulate, and reassuring — feels like a thoughtful tutor sitting beside you.",
    sampleText: "Hey, I'm Emma, ready and excited about your learning journey. Let's get started!",
    sampleUrl: "/v1/learn/voices/bf_emma/sample",
  },
  {
    id: "af_heart",
    name: "Heart",
    accent: "US",
    gender: "Female",
    langCode: "a",
    warmComment: "Clear, friendly, and naturally engaging — great for everyday courses and deep dives.",
    sampleText: "Hey, I'm Heart, ready and excited about your learning journey. Let's get started!",
    sampleUrl: "/v1/learn/voices/af_heart/sample",
  },
  {
    id: "am_michael",
    name: "Michael",
    accent: "US",
    gender: "Male",
    langCode: "a",
    warmComment: "Steady, confident, and conversational — ideal for business, tech, and practical guides.",
    sampleText: "Hey, I'm Michael, ready and excited about your learning journey. Let's get started!",
    sampleUrl: "/v1/learn/voices/am_michael/sample",
  },
  {
    id: "bm_george",
    name: "George",
    accent: "UK",
    gender: "Male",
    langCode: "b",
    warmComment: "Calm, polished, and authoritative — shines on history, finance, and exam prep.",
    sampleText: "Hey, I'm George, ready and excited about your learning journey. Let's get started!",
    sampleUrl: "/v1/learn/voices/bm_george/sample",
  },
];

export function LearnVoicePicker({
  value,
  onChange,
  loadVoices,
  resolveUrl,
  getAuthHeaders,
}: {
  value: string;
  onChange: (voiceId: string) => void;
  loadVoices?: () => Promise<{ defaultVoiceId: string; voices: LearnVoiceItem[] }>;
  resolveUrl?: (path: string) => string;
  getAuthHeaders?: () => Record<string, string>;
}) {
  const [voices, setVoices] = useState<LearnVoiceItem[]>(FALLBACK_VOICES);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!loadVoices) return;
    let active = true;
    loadVoices()
      .then((res) => {
        if (!active || !Array.isArray(res.voices) || res.voices.length === 0) return;
        setVoices(res.voices);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [loadVoices]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setPlayingId(null);
    setLoadingId(null);
  };

  const toggleSample = async (voice: LearnVoiceItem) => {
    setSampleError(null);
    if (playingId === voice.id || loadingId === voice.id) {
      stopAudio();
      return;
    }
    stopAudio();
    setLoadingId(voice.id);
    let url = resolveUrl ? resolveUrl(voice.sampleUrl) : voice.sampleUrl;
    if (voice.isCustom && getAuthHeaders) {
      try {
        const res = await fetch(url, { headers: getAuthHeaders() });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        url = URL.createObjectURL(blob);
        blobUrlRef.current = url;
      } catch {
        stopAudio();
        setSampleError(`Couldn't play ${voice.name}'s sample right now — try again in a moment.`);
        return;
      }
    }
    const audio = new Audio(url);
    audioRef.current = audio;

    audio.oncanplaythrough = () => {
      if (audioRef.current !== audio) return;
      setLoadingId(null);
      setPlayingId(voice.id);
    };
    audio.onended = () => {
      if (audioRef.current === audio) stopAudio();
    };
    audio.onerror = () => {
      if (audioRef.current !== audio) return;
      stopAudio();
      setSampleError(`Couldn't play ${voice.name}'s sample right now — try again in a moment.`);
    };

    try {
      await audio.play();
    } catch {
      if (audioRef.current === audio) {
        stopAudio();
        setSampleError(`Couldn't play ${voice.name}'s sample right now — try again in a moment.`);
      }
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-extrabold text-ink">
          <Volume2 className="h-3.5 w-3.5 text-gold" />
          Choose your narrator voice
        </span>
        <span className="text-[11px] font-medium text-ink-500">
          Preview before generating · saved to CDN for instant playback
        </span>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {voices.map((voice) => {
          const selected = value === voice.id;
          const isLoading = loadingId === voice.id;
          const isPlaying = playingId === voice.id;
          return (
            <div
              key={voice.id}
              role="radio"
              aria-checked={selected}
              tabIndex={0}
              onClick={() => onChange(voice.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onChange(voice.id);
                }
              }}
              className={`group flex cursor-pointer flex-col justify-between gap-2 rounded-2xl border p-3 transition ${
                selected
                  ? "border-gold bg-gold/10 ring-1 ring-gold/40"
                  : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] hover:border-gold/50"
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-extrabold text-ink">{voice.name}</span>
                    {voice.isCustom ? (
                      <span className="rounded-full bg-gold/20 px-2 py-0.5 text-[10px] font-bold text-ink">
                        {voice.engine === "elevenlabs" ? "ElevenLabs" : "Pocket Clone"}
                      </span>
                    ) : (
                      <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-[10px] font-bold text-ink-500">
                        {voice.accent} · {voice.gender}
                      </span>
                    )}
                  </div>
                  {selected && (
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-gold text-ink-gold">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>
                <p className="text-[11px] leading-snug text-ink-500">{voice.warmComment}</p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void toggleSample(voice);
                  }}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2.5 text-[11px] font-bold text-ink transition hover:border-gold/60"
                >
                  {isLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : isPlaying ? (
                    <Square className="h-3 w-3 text-gold" />
                  ) : (
                    <Play className="h-3 w-3 text-gold" />
                  )}
                  <span>{isLoading ? "Loading…" : isPlaying ? "Stop" : "Sample voice"}</span>
                </button>
                <span className="text-[10px] font-semibold text-ink-500">
                  {selected ? "Selected" : "Tap to select"}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {sampleError && (
        <p className="text-xs font-medium text-red-600 dark:text-red-400">{sampleError}</p>
      )}
    </div>
  );
}
