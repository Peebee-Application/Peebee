"use client";

import { Headphones, Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import { useRef, useState } from "react";

const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
const WAVE_BARS = [
  28, 46, 68, 42, 84, 60, 36, 74, 92, 54, 40, 78, 64, 88, 48, 62,
  82, 44, 68, 94, 52, 72, 80, 46, 36, 66, 54, 76, 42, 58, 38, 30,
];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * Compact Peebee studio audio player:
 * square thumbnail on the left, interactive voice/sound wave bars on the right,
 * and play / rewind / forward / playback speed controls below.
 */
export function AudioPlayer({ src, art, onEnded }: { src: string; art?: React.ReactNode; onEnded?: () => void }) {
  const el = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [speed, setSpeed] = useState(1);

  const progress = length > 0 ? Math.max(0, Math.min(1, time / length)) : 0;
  const activeBars = Math.round(progress * WAVE_BARS.length);

  const toggle = () => {
    const a = el.current;
    if (!a) return;
    if (a.paused) void a.play();
    else a.pause();
  };
  const skip = (by: number) => {
    if (el.current) el.current.currentTime = Math.max(0, Math.min(length || Infinity, el.current.currentTime + by));
  };
  const seekRatio = (ratio: number) => {
    if (!el.current || !length) return;
    const next = Math.max(0, Math.min(length, ratio * length));
    el.current.currentTime = next;
    setTime(next);
  };
  const cycle = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (el.current) el.current.playbackRate = next;
  };

  return (
    <div className="ln-card !gap-4">
      <audio
        ref={el}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          onEnded?.();
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
      />

      {/* Top row: compact square thumbnail on the left + interactive sound wave bars on the right */}
      <div className="flex items-center gap-3.5">
        {art ? (
          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-[rgb(var(--surface-muted))] shadow-sm">
            {art}
          </div>
        ) : (
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[rgb(var(--color-black-700))] text-gold shadow-sm" aria-hidden>
            <Headphones size={26} />
          </span>
        )}

        <div className="min-w-0 flex-1 space-y-1.5">
          <div
            role="slider"
            tabIndex={0}
            aria-label="Audio playback position"
            aria-valuemin={0}
            aria-valuemax={Math.round(length)}
            aria-valuenow={Math.round(time)}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              seekRatio((e.clientX - rect.left) / rect.width);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") skip(-5);
              if (e.key === "ArrowRight") skip(5);
            }}
            className="flex h-11 cursor-pointer items-center gap-[3px] py-1"
          >
            {WAVE_BARS.map((height, idx) => {
              const filled = idx < activeBars;
              const isHead = playing && idx === Math.max(0, activeBars - 1);
              return (
                <span
                  key={idx}
                  style={{ height: `${height}%` }}
                  className={`flex-1 rounded-full transition-colors duration-150 ${
                    filled
                      ? "bg-gold"
                      : "bg-[rgb(var(--color-ink)/0.14)] dark:bg-[rgb(255_255_255/0.18)]"
                  } ${isHead ? "animate-pulse" : ""}`}
                />
              );
            })}
          </div>
          <div className="flex items-center justify-between text-[11.5px] font-bold tabular-nums text-ink-500">
            <span>{clock(time)}</span>
            <span>{length ? clock(length) : "--:--"}</span>
          </div>
        </div>
      </div>

      {/* Bottom row: playback speed + rewind / play / forward controls */}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--border-faint)] pt-3">
        <button
          type="button"
          onClick={cycle}
          aria-label={`Playback speed ${speed}x`}
          className="inline-flex h-10 min-w-[54px] items-center justify-center rounded-full bg-[rgb(var(--surface-muted))] px-3 text-xs font-extrabold tabular-nums text-ink"
        >
          {speed}×
        </button>

        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={() => skip(-15)}
            aria-label="Rewind 15 seconds"
            className="relative flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink active:scale-95"
          >
            <RotateCcw className="h-[19px] w-[19px]" aria-hidden />
          </button>

          <button
            type="button"
            onClick={toggle}
            aria-label={playing ? "Pause" : "Play"}
            className="flex h-14 w-14 items-center justify-center rounded-full bg-gold text-ink-gold shadow-[var(--shadow-glow-gold)] active:scale-95"
          >
            {playing ? <Pause className="h-6 w-6" aria-hidden /> : <Play className="h-6 w-6 translate-x-0.5" aria-hidden />}
          </button>

          <button
            type="button"
            onClick={() => skip(15)}
            aria-label="Forward 15 seconds"
            className="relative flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink active:scale-95"
          >
            <RotateCw className="h-[19px] w-[19px]" aria-hidden />
          </button>
        </div>

        <span className="inline-flex h-10 min-w-[54px] items-center justify-end text-[11px] font-bold text-ink-500">
          {playing ? "Playing" : "15s"}
        </span>
      </div>
    </div>
  );
}
