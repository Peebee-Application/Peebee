"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, Mic, MicOff, Square, Undo2 } from "lucide-react";

export interface VoiceDictationFieldProps {
  id: string;
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  ariaLabel: string;
  multiline?: boolean;
  rows?: number;
  disabled?: boolean;
  maxLength?: number;
  /** When true, simulates dictation locally without accessing microphone or network. */
  isPracticeSandbox?: boolean;
  practiceSampleText?: string;
  /** Optional backend STT callback when browser realtime SpeechRecognition is unavailable. */
  onTranscribeAudio?: (blob: Blob, locale: string) => Promise<string>;
}

type DictationStatus = "idle" | "listening" | "processing" | "error";

const LOCALE_OPTIONS = [
  { code: "en-UG", label: "English (UG)" },
  { code: "en-US", label: "English" },
  { code: "sw-KE", label: "Swahili" },
  { code: "fr-FR", label: "French" },
];

export const VoiceDictationField: React.FC<VoiceDictationFieldProps> = ({
  id,
  value,
  onChange,
  placeholder = "Type your answer or tap Dictate…",
  ariaLabel,
  multiline = false,
  rows = 3,
  disabled = false,
  maxLength = 1500,
  isPracticeSandbox = false,
  practiceSampleText = "Napoleonic Code",
  onTranscribeAudio,
}) => {
  const [status, setStatus] = useState<DictationStatus>("idle");
  const [interimText, setInterimText] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [locale, setLocale] = useState("en-UG");
  const [lastSegmentBeforeDictation, setLastSegmentBeforeDictation] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const simTimerRef = useRef<number | null>(null);
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const stopAll = () => {
    if (simTimerRef.current) {
      window.clearTimeout(simTimerRef.current);
      simTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop race
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    setInterimText("");
    setStatus("idle");
  };

  useEffect(() => {
    return () => {
      if (simTimerRef.current) window.clearTimeout(simTimerRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const appendFinalText = (spoken: string) => {
    const clean = spoken.trim();
    if (!clean) return;
    const prev = valueRef.current;
    setLastSegmentBeforeDictation(prev);
    const spacer = prev.trim().length > 0 && !prev.endsWith(" ") ? " " : "";
    const combined = `${prev}${spacer}${clean}`.slice(0, maxLength);
    onChange(combined);
  };

  const handleStartDictation = async () => {
    if (disabled) return;
    setErrorMessage(null);
    setStatusNote(null);

    // Practice sandbox: never touch microphone or external network
    if (isPracticeSandbox) {
      setStatus("listening");
      setInterimText("Simulating speech input…");
      setStatusNote("Practice simulation — microphone and audio upload are disabled.");
      simTimerRef.current = window.setTimeout(() => {
        setInterimText("");
        appendFinalText(practiceSampleText);
        setStatus("idle");
        setStatusNote("Simulated transcript added. Edit freely before submitting.");
      }, 900);
      return;
    }

    const SpeechRecognitionCtor =
      typeof window !== "undefined"
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (SpeechRecognitionCtor) {
      try {
        const rec = new SpeechRecognitionCtor();
        rec.lang = locale;
        rec.interimResults = true;
        rec.continuous = false;
        recognitionRef.current = rec;
        setStatus("listening");
        setStatusNote("Listening… speak clearly, then review your text before submitting.");

        rec.onresult = (event: any) => {
          let interim = "";
          let finalChunk = "";
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const res = event.results[i];
            if (res.isFinal) {
              finalChunk += res[0]?.transcript ?? "";
            } else {
              interim += res[0]?.transcript ?? "";
            }
          }
          setInterimText(interim);
          if (finalChunk.trim()) {
            appendFinalText(finalChunk);
          }
        };

        rec.onerror = (event: any) => {
          const code = event?.error || "unknown";
          setStatus("error");
          setInterimText("");
          setErrorMessage(
            code === "not-allowed"
              ? "Microphone permission was denied. You can continue typing your answer."
              : code === "network"
                ? "Voice transcription is offline right now. Your typed answer is safe."
                : "Could not transcribe audio. Please retry or type your answer.",
          );
        };

        rec.onend = () => {
          setInterimText("");
          setStatus((prev) => (prev === "error" ? "error" : "idle"));
          recognitionRef.current = null;
        };

        rec.start();
        return;
      } catch {
        setStatus("error");
        setErrorMessage("Speech recognition could not start. Please type your answer.");
        return;
      }
    }

    // Fallback: record-and-transcribe if callback is provided (never fake realtime)
    if (onTranscribeAudio && typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        audioChunksRef.current = [];
        mediaRecorderRef.current = recorder;
        setStatus("listening");
        setStatusNote("Recording audio (transcribes after you tap Stop).");

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };
        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
          audioChunksRef.current = [];
          setStatus("processing");
          setStatusNote("Transcribing your recording…");
          try {
            const transcript = await onTranscribeAudio(blob, locale);
            appendFinalText(transcript);
            setStatus("idle");
            setStatusNote("Transcript added. Review and edit before submitting.");
          } catch {
            setStatus("error");
            setErrorMessage("Transcription failed. Your typed answer was preserved.");
          }
        };
        recorder.start();
      } catch {
        setStatus("error");
        setErrorMessage("Microphone permission was not granted. You can type your answer instead.");
      }
      return;
    }

    setStatus("error");
    setErrorMessage("Voice dictation is not supported in this browser. Type your answer directly.");
  };

  const handleUndoDictation = () => {
    if (lastSegmentBeforeDictation === null) return;
    onChange(lastSegmentBeforeDictation);
    setLastSegmentBeforeDictation(null);
    setStatusNote("Undid last dictated segment.");
  };

  return (
    <div className="space-y-2">
      {/* Single solid-fill Peebee .field-box wrapper */}
      <div className="field-box rounded-2xl border border-[var(--border-faint,rgba(10,10,10,0.14))] p-3 focus-within:border-[#C9A227]">
        {multiline ? (
          <textarea
            id={id}
            rows={rows}
            value={value}
            disabled={disabled}
            maxLength={maxLength}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            aria-label={ariaLabel}
            className="w-full resize-y text-sm leading-relaxed outline-none"
          />
        ) : (
          <input
            id={id}
            type="text"
            value={value}
            disabled={disabled}
            maxLength={maxLength}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            aria-label={ariaLabel}
            autoComplete="off"
            className="w-full text-sm font-medium outline-none"
          />
        )}
      </div>

      {/* Adjacent voice dictation controls (outside the field-box, keeping field solid) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {status === "listening" ? (
            <button
              type="button"
              onClick={stopAll}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-rose-600 px-3.5 text-xs font-extrabold text-white"
            >
              <Square className="h-3.5 w-3.5" aria-hidden />
              <span>Stop Dictation</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={disabled || status === "processing"}
              onClick={handleStartDictation}
              aria-label="Dictate answer with voice-to-text"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--border-faint,rgba(10,10,10,0.14))] bg-[rgb(var(--surface-card,255_255_255))] px-3.5 text-xs font-extrabold hover:border-[#C9A227] disabled:opacity-45"
            >
              {status === "processing" ? (
                <MicOff className="h-3.5 w-3.5 animate-pulse" aria-hidden />
              ) : (
                <Mic className="h-3.5 w-3.5 text-[#C9A227]" aria-hidden />
              )}
              <span>
                {status === "processing"
                  ? "Transcribing…"
                  : isPracticeSandbox
                    ? "Dictate (Simulated)"
                    : "Dictate"}
              </span>
            </button>
          )}

          {lastSegmentBeforeDictation !== null && !disabled && (
            <button
              type="button"
              onClick={handleUndoDictation}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-[var(--border-faint,rgba(10,10,10,0.12))] px-3 text-xs font-bold"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden />
              <span>Undo dictation</span>
            </button>
          )}
        </div>

        {/* Custom accessible locale switcher (no browser-native <select>) */}
        <div className="flex items-center gap-1" role="group" aria-label="Dictation language">
          {LOCALE_OPTIONS.map((opt) => (
            <button
              key={opt.code}
              type="button"
              disabled={disabled || status === "listening"}
              onClick={() => setLocale(opt.code)}
              aria-pressed={locale === opt.code}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                locale === opt.code
                  ? "bg-[#C9A227]/20 text-[#9A7815] dark:text-[#E0B93D]"
                  : "text-[rgb(var(--color-ink-500,92_102_112))] hover:bg-[rgb(var(--surface-muted,242_242_242))]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live interim transcript or status */}
      {interimText && (
        <div
          aria-live="polite"
          className="rounded-xl bg-[#C9A227]/12 px-3 py-2 text-xs font-semibold italic"
        >
          Hearing: “{interimText}”
        </div>
      )}

      {statusNote && !errorMessage && (
        <p aria-live="polite" className="text-[11px] text-[rgb(var(--color-ink-500,92_102_112))]">
          {statusNote}
        </p>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
};
