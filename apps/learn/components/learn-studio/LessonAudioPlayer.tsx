"use client";

import { Pause, Play, RefreshCw, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";

const SPEEDS = [0.75, 1, 1.25, 1.5] as const;

export function LessonAudioPlayer({
  lessonId,
  title,
  script,
  initialAudioUrl,
  initialProvider,
  language,
  onAudioUpdated,
}: {
  lessonId: string;
  title: string;
  script: string;
  initialAudioUrl: string | null;
  initialProvider: string | null;
  language: string;
  onAudioUpdated?: (audioUrl: string | null, providerUsed: string) => void;
}) {
  const [audioUrl, setAudioUrl] = useState<string | null>(initialAudioUrl);
  const [provider, setProvider] = useState<string>(initialProvider || "web-speech");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [activeSentence, setActiveSentence] = useState<number>(-1);
  const [synthesizing, setSynthesizing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const browserTimerRef = useRef<number | null>(null);

  const sentences = useMemo(
    () =>
      script
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter(Boolean),
    [script],
  );

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      if (browserTimerRef.current) window.clearInterval(browserTimerRef.current);
    };
  }, []);

  const resolvedUrl = api.learnStudioMediaUrl(audioUrl);

  const stopBrowserSpeech = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (browserTimerRef.current) {
      window.clearInterval(browserTimerRef.current);
      browserTimerRef.current = null;
    }
    setPlaying(false);
  };

  const playBrowserSpeech = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setError("Browser speech playback is unavailable on this device.");
      return;
    }
    stopBrowserSpeech();
    const utter = new SpeechSynthesisUtterance(`${title}. ${script}`);
    utter.rate = speed;
    utter.lang = language.toLowerCase().startsWith("sw") ? "sw" : "en-UG";

    let idx = 0;
    setActiveSentence(0);
    setPlaying(true);
    const estSeconds = Math.max(4, Math.round(script.split(/\s+/).length / (2.4 * speed)));
    setDuration(estSeconds);
    setCurrentTime(0);

    const startedAt = Date.now();
    browserTimerRef.current = window.setInterval(() => {
      const elapsed = (Date.now() - startedAt) / 1000;
      setCurrentTime(Math.min(estSeconds, elapsed));
      const ratio = Math.min(1, elapsed / estSeconds);
      const nextIdx = Math.min(sentences.length - 1, Math.floor(ratio * sentences.length));
      if (nextIdx !== idx) {
        idx = nextIdx;
        setActiveSentence(nextIdx);
      }
    }, 300);

    utter.onend = () => {
      stopBrowserSpeech();
      setCurrentTime(estSeconds);
      setActiveSentence(-1);
    };
    utter.onerror = () => stopBrowserSpeech();
    window.speechSynthesis.speak(utter);
  };

  const togglePlay = () => {
    setError(null);
    if (resolvedUrl && audioRef.current) {
      if (playing) {
        audioRef.current.pause();
        setPlaying(false);
      } else {
        audioRef.current.playbackRate = speed;
        void audioRef.current.play().then(() => setPlaying(true)).catch(() => {
          playBrowserSpeech();
        });
      }
      return;
    }
    if (playing) stopBrowserSpeech();
    else playBrowserSpeech();
  };

  const handleRegenerateAudio = async () => {
    if (!script.trim() || synthesizing) return;
    setSynthesizing(true);
    setError(null);
    try {
      const res = await api.learnStudioSynthesizeTts({
        text: script,
        lang: language,
        lessonId,
      });
      setAudioUrl(res.audioUrl);
      setProvider(res.providerUsed);
      onAudioUpdated?.(res.audioUrl, res.providerUsed);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSynthesizing(false);
    }
  };

  const formatTime = (s: number) => {
    const whole = Math.max(0, Math.floor(s));
    const m = Math.floor(whole / 60);
    const rem = whole % 60;
    return `${m}:${String(rem).padStart(2, "0")}`;
  };

  if (!script.trim()) return null;

  return (
    <section className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold/15 text-gold">
            <Volume2 className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <h3 className="text-sm font-bold text-ink">Audio Lesson</h3>
            <p className="text-xs text-ink-500">Engine: {provider}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleRegenerateAudio()}
          disabled={synthesizing}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink hover:border-gold disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${synthesizing ? "animate-spin" : ""}`} aria-hidden />
          <span>{synthesizing ? "Rendering…" : "Render voice"}</span>
        </button>
      </div>

      {resolvedUrl && (
        <audio
          ref={audioRef}
          src={resolvedUrl}
          preload="metadata"
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            const d = e.currentTarget.duration || 1;
            setCurrentTime(t);
            if (sentences.length > 0) {
              setActiveSentence(Math.min(sentences.length - 1, Math.floor((t / d) * sentences.length)));
            }
          }}
          onEnded={() => {
            setPlaying(false);
            setActiveSentence(-1);
          }}
        />
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          className="inline-flex h-11 min-w-24 items-center justify-center gap-1.5 rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold"
          aria-label={playing ? "Pause audio lesson" : "Play audio lesson"}
        >
          {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
          <span>{playing ? "Pause" : "Play"}</span>
        </button>

        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="text-xs tabular-nums text-ink-500">{formatTime(currentTime)}</span>
          <input
            type="range"
            min={0}
            max={Math.max(1, Math.floor(duration || 100))}
            value={Math.min(Math.floor(currentTime), Math.max(1, Math.floor(duration || 100)))}
            onChange={(e) => {
              const target = Number(e.target.value);
              setCurrentTime(target);
              if (audioRef.current && resolvedUrl) {
                audioRef.current.currentTime = target;
              }
            }}
            aria-label="Audio scrub bar"
            className="h-2 w-full accent-gold"
          />
          <span className="text-xs tabular-nums text-ink-500">{formatTime(duration)}</span>
        </div>

        <div role="group" aria-label="Playback speed" className="filter-bar flex items-center gap-1 rounded-xl bg-[rgb(var(--surface-muted))] p-1">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={speed === s}
              onClick={() => setSpeed(s)}
              className={`min-h-8 rounded-lg px-2 text-xs font-bold ${speed === s ? "bg-gold text-ink-gold" : "text-ink-500"}`}
            >
              {s}x
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}

      {sentences.length > 0 && (
        <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-sm leading-relaxed">
          {sentences.map((sentence, idx) => (
            <span
              key={idx}
              className={`mr-1 inline rounded px-1 transition ${
                idx === activeSentence ? "bg-gold/30 font-semibold text-ink" : "text-ink-500"
              }`}
            >
              {sentence}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
