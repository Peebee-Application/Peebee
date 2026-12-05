"use client";

import { Loader2, Square, X } from "lucide-react";
import { useEffect, useRef } from "react";

const BAR_COUNT = 26;

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Realistic 60fps sound-wave visualizer rendered inside the search bar while
 * recording voice input (or a compact status indicator while transcoding).
 * Uses a real Web Audio AnalyserNode when available so bar heights mirror
 * vocal frequency bands and loudness in real time; falls back to a smooth
 * organic speech-wave envelope when running browser SpeechRecognition alone.
 */
export function VoiceSearchWave({
  mode,
  analyser,
  seconds,
  interimText,
  statusText,
  onStop,
  onCancel,
}: {
  mode: "listening" | "processing";
  analyser: AnalyserNode | null;
  seconds: number;
  interimText?: string;
  statusText?: string;
  onStop: () => void;
  onCancel: () => void;
}) {
  const barRefs = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    if (mode !== "listening") return;
    let raf = 0;
    const freqData = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;
    const timeData = analyser ? new Uint8Array(analyser.fftSize) : null;
    const smoothed = new Float32Array(BAR_COUNT).fill(0.16);
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const tick = (now: number) => {
      const t = now * 0.004;
      let rms = 0;
      if (analyser && freqData && timeData) {
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(timeData);
        let sum = 0;
        for (let i = 0; i < timeData.length; i++) {
          const v = (timeData[i] - 128) / 128;
          sum += v * v;
        }
        rms = Math.min(1, Math.sqrt(sum / timeData.length) * 3.8);
      }

      for (let i = 0; i < BAR_COUNT; i++) {
        // Symmetric center-weighted vocal envelope so edges taper naturally.
        const pos = (i + 0.5) / BAR_COUNT;
        const envelope = Math.pow(Math.sin(Math.PI * pos), 0.6);
        let target: number;

        if (analyser && freqData) {
          // Mirror vocal frequency bins (approx 150Hz..3600Hz) outward from center.
          const distFromCenter = Math.abs(pos - 0.5) * 2;
          const bin = Math.min(freqData.length - 1, Math.floor(2 + distFromCenter * 34));
          const spec = (freqData[bin] ?? 0) / 255;
          const idleRipple = reduced ? 0.16 : 0.14 + 0.06 * Math.sin(t * 1.4 + i * 0.55);
          const energy = Math.min(1, spec * 0.85 + rms * 0.55);
          target = Math.max(idleRipple, Math.min(1, (0.14 + energy * 0.95) * (0.45 + 0.55 * envelope)));
        } else {
          // Organic multi-harmonic wave when browser SpeechRecognition owns the mic.
          const wave = reduced
            ? 0.28
            : 0.24 +
              0.28 * Math.abs(Math.sin(t * 1.65 + i * 0.42)) +
              0.22 * Math.abs(Math.sin(t * 2.7 - i * 0.28));
          target = Math.max(0.14, Math.min(0.95, wave * (0.4 + 0.6 * envelope)));
        }

        const prev = smoothed[i];
        const alpha = target > prev ? 0.45 : 0.2;
        const next = prev + (target - prev) * alpha;
        smoothed[i] = next;

        const el = barRefs.current[i];
        if (el) {
          el.style.transform = `scaleY(${next.toFixed(3)})`;
          el.classList.toggle("is-hot", next > 0.52);
        }
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [mode, analyser]);

  if (mode === "processing") {
    return (
      <div className="filter-search-wave" role="status" aria-live="polite">
        <Loader2 className="h-[18px] w-[18px] shrink-0 animate-spin text-ink-500" aria-hidden />
        <span className="filter-search-wave-status">{statusText || "Transcribing…"}</span>
        <button type="button" className="filter-search-clear" aria-label="Cancel" onClick={onCancel}>
          <X size={17} aria-hidden />
        </button>
      </div>
    );
  }

  return (
    <div className="filter-search-wave" role="status" aria-live="polite">
      <span className="filter-search-wave-dot" aria-hidden />
      <span className="filter-search-wave-time">{formatElapsed(seconds)}</span>
      <div className="filter-search-wave-bars" aria-label={interimText ? `Listening: ${interimText}` : "Listening"}>
        {Array.from({ length: BAR_COUNT }, (_, i) => (
          <span
            key={i}
            ref={(el) => {
              barRefs.current[i] = el;
            }}
            className="filter-search-wave-bar"
          />
        ))}
      </div>
      <button type="button" className="filter-search-clear" aria-label="Cancel voice search" onClick={onCancel}>
        <X size={18} aria-hidden />
      </button>
      <button type="button" className="filter-search-wave-stop" aria-label="Stop and search" onClick={onStop}>
        <Square className="h-4 w-4 fill-current" aria-hidden />
      </button>
    </div>
  );
}
