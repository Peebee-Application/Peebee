"use client";

import { Loader2, Mic, MicOff, Square } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, errorMessage } from "../../lib/api";

type SpeechRecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function detectVoiceMode(): "none" | "speech" | "recorder" {
  if (getSpeechCtor()) return "speech";
  if (
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== "undefined"
  ) {
    return "recorder";
  }
  return "none";
}

const emptySubscribe = () => () => {};

function languageToBcp47(language?: string): string {
  const l = (language || "english").toLowerCase();
  if (l.startsWith("lug")) return "lg-UG";
  if (l.startsWith("sw")) return "sw-UG";
  return "en-UG";
}

/**
 * 2-tier STT mic button:
 *  - Tier 2: Browser Web Speech API live dictation (zero cost)
 *  - Tier 1 fallback: MediaRecorder -> POST /v1/learn/stt/transcribe (OpenAI Whisper on Workers AI)
 * When `inline` is true (inside a `.field-box`), renders with a transparent background so the
 * field stays a single solid colour edge-to-edge.
 */
export function VoiceMicButton({
  onTranscript,
  onError,
  language = "English",
  inline = true,
  label = "Speak input",
}: {
  onTranscript: (text: string) => void;
  onError?: (msg: string) => void;
  language?: string;
  inline?: boolean;
  label?: string;
}) {
  const mode = useSyncExternalStore(emptySubscribe, detectVoiceMode, () => "none" as const);
  const [state, setState] = useState<"idle" | "listening" | "transcribing">("idle");
  const recognitionRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        /* ignore */
      }
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {
          /* ignore */
        }
      }
    };
  }, []);

  if (mode === "none") return null;

  const startOrStop = async () => {
    if (state === "transcribing") return;

    if (mode === "speech") {
      if (state === "listening") {
        recognitionRef.current?.stop();
        setState("idle");
        return;
      }
      const Ctor = getSpeechCtor();
      if (!Ctor) return;
      const rec = new Ctor();
      rec.lang = languageToBcp47(language);
      rec.interimResults = false;
      rec.continuous = false;
      recognitionRef.current = rec;
      rec.onresult = (event) => {
        const transcript = Array.from(event.results)
          .map((res) => res[0]?.transcript ?? "")
          .join(" ")
          .trim();
        if (transcript) onTranscript(transcript);
      };
      rec.onerror = () => {
        setState("idle");
        onError?.("Could not hear clearly. Please try again or type your topic.");
      };
      rec.onend = () => setState("idle");
      setState("listening");
      try {
        rec.start();
      } catch {
        setState("idle");
      }
      return;
    }

    // Tier 1 fallback: record brief audio clip and send to Whisper endpoint
    if (state === "listening") {
      recorderRef.current?.stop();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size === 0) {
          setState("idle");
          return;
        }
        setState("transcribing");
        try {
          const res = await api.learnStudioTranscribeStt(blob, language);
          if (res.text) onTranscript(res.text);
        } catch (err) {
          onError?.(errorMessage(err));
        } finally {
          setState("idle");
        }
      };
      setState("listening");
      recorder.start();
    } catch {
      setState("idle");
      onError?.("Microphone permission was denied or unavailable.");
    }
  };

  const baseCls = inline
    ? "flex h-11 w-11 shrink-0 items-center justify-center bg-transparent text-ink-500 transition hover:text-ink disabled:opacity-50"
    : "inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 py-2 text-sm font-semibold text-ink transition hover:border-gold disabled:opacity-50";

  return (
    <button
      type="button"
      onClick={() => void startOrStop()}
      disabled={state === "transcribing"}
      className={`${baseCls} ${state === "listening" ? "!text-gold" : ""}`}
      aria-label={state === "listening" ? "Stop voice input" : label}
      title={state === "listening" ? "Tap to stop recording" : label}
    >
      {state === "transcribing" ? (
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
      ) : state === "listening" ? (
        <Square className="h-4 w-4 fill-current animate-pulse" aria-hidden />
      ) : mode === "speech" ? (
        <Mic className="h-5 w-5" aria-hidden />
      ) : (
        <MicOff className="h-5 w-5" aria-hidden />
      )}
      {!inline && (
        <span>
          {state === "transcribing"
            ? "Transcribing…"
            : state === "listening"
              ? "Listening… tap to stop"
              : label}
        </span>
      )}
    </button>
  );
}
