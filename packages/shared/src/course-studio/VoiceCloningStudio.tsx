"use client";

import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Lock,
  Mic,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceCloneEngine = "pocket-tts" | "elevenlabs";

export type VoiceCloneEntitlement = {
  ready: boolean;
  enabled: boolean;
  isAdmin: boolean;
  isAdminExempt: boolean;
  isProvider: boolean;
  isAuthorized: boolean;
  paidRequired: boolean;
  activeTier: "standard" | "premium" | null;
  hasActiveSubscription: boolean;
  subscriptionExpiresAt: string | null;
  standardPriceUgx: number;
  elevenLabsPriceUgx: number;
  durationDays: number;
  maxVoicesPerProvider: number;
  voiceCount: number;
  canClonePocket: boolean;
  canCloneElevenLabs: boolean;
  elevenLabsEnabled: boolean;
  elevenLabsConfigured: boolean;
  pocketConfigured: boolean;
};

export type ClonedVoiceItem = {
  id: string;
  ownerId: string;
  visibility: "private" | "org" | "public";
  name: string;
  gender: string;
  style: string;
  language: string;
  engine: VoiceCloneEngine;
  sampleDurationSec: number | null;
  status: "pending" | "compiled" | "error";
  compileError: string | null;
  isActive: boolean;
  consentConfirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
  sampleUrl: string;
};

export type VoiceCloningApiClient = {
  baseUrl: string;
  getAuthHeaders?: () => Record<string, string>;
};

const MAX_RECORD_SECONDS = 30;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export function VoiceCloningStudio({
  apiBaseUrl,
  getAuthHeaders,
  mode = "provider",
}: {
  apiBaseUrl: string;
  getAuthHeaders?: () => Record<string, string>;
  mode?: "provider" | "admin";
}) {
  const base = `${apiBaseUrl.replace(/\/+$/, "")}/v1/learn/studio/voices`;

  const [entitlement, setEntitlement] = useState<VoiceCloneEntitlement | null>(null);
  const [voices, setVoices] = useState<ClonedVoiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Plan checkout state
  const [checkingOut, setCheckingOut] = useState<"standard" | "premium" | null>(null);

  // New voice form state
  const [engine, setEngine] = useState<VoiceCloneEngine>("pocket-tts");
  const [name, setName] = useState("");
  const [gender, setGender] = useState("Neutral");
  const [style, setStyle] = useState("Warm & clear instructor");
  const [language, setLanguage] = useState("en");
  const [consent, setConsent] = useState(false);

  // Audio capture / upload state
  const [sampleBlob, setSampleBlob] = useState<Blob | null>(null);
  const [sampleFileName, setSampleFileName] = useState<string>("recording.webm");
  const [samplePreviewUrl, setSamplePreviewUrl] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Action states
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [previewAudioUrl, setPreviewAudioUrl] = useState<string | null>(null);

  const authHeaders = useCallback(
    () => (getAuthHeaders ? getAuthHeaders() : {}),
    [getAuthHeaders],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const entRes = await fetch(`${base}/entitlement`, { headers: authHeaders() });
      const entData = (await entRes.json().catch(() => ({}))) as VoiceCloneEntitlement & {
        message?: string;
        error?: string;
      };
      if (!entRes.ok) {
        throw new Error(entData.message || entData.error || "Could not load voice cloning status.");
      }
      setEntitlement(entData);

      if (entData.isAuthorized) {
        const listRes = await fetch(base, { headers: authHeaders() });
        if (listRes.ok) {
          const listData = (await listRes.json()) as { voices?: ClonedVoiceItem[] };
          setVoices(Array.isArray(listData.voices) ? listData.voices : []);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Voice Cloning Studio.");
    } finally {
      setLoading(false);
    }
  }, [base, authHeaders]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (samplePreviewUrl) URL.revokeObjectURL(samplePreviewUrl);
      if (previewAudioUrl) URL.revokeObjectURL(previewAudioUrl);
    };
  }, [samplePreviewUrl, previewAudioUrl]);

  const setNewSample = (blob: Blob, filename: string) => {
    if (samplePreviewUrl) URL.revokeObjectURL(samplePreviewUrl);
    setSampleBlob(blob);
    setSampleFileName(filename);
    setSamplePreviewUrl(URL.createObjectURL(blob));
  };

  const stopRecording = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== "inactive") {
      rec.stop();
    }
    mediaRecorderRef.current = null;
    setRecording(false);
  };

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";
      const rec = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size > 0) setNewSample(blob, "voice-recording.webm");
      };
      mediaRecorderRef.current = rec;
      setRecordSeconds(0);
      setRecording(true);
      rec.start();

      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((prev) => {
          if (prev + 1 >= MAX_RECORD_SECONDS) {
            stopRecording();
            return MAX_RECORD_SECONDS;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      setError("Microphone access was denied. You can upload an audio file instead.");
    }
  };

  const handleFileChange = (file: File | null) => {
    if (!file) return;
    setError(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setError("Audio file must be 15 MB or smaller.");
      return;
    }
    setNewSample(file, file.name || "sample.wav");
  };

  const handleCheckout = async (tier: "standard" | "premium") => {
    setCheckingOut(tier);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${base}/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ tier, paymentMethod: "wallet" }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.message || data.error || "Checkout failed.");
      setNotice(
        tier === "premium"
          ? "Premium Voice Cloning (Pocket TTS + ElevenLabs) activated!"
          : "Standard Voice Cloning (Pocket TTS) activated!",
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete checkout.");
    } finally {
      setCheckingOut(null);
    }
  };

  const handleCloneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sampleBlob) {
      setError("Record or upload a voice sample first (5–20 seconds of clear speech works best).");
      return;
    }
    if (!consent) {
      setError("Please confirm you own this voice or have explicit permission to clone it.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("name", name.trim());
      form.append("gender", gender);
      form.append("style", style.trim());
      form.append("language", language);
      form.append("engine", engine);
      form.append("consentConfirmed", "true");
      form.append("file", sampleBlob, sampleFileName);

      const res = await fetch(`${base}/clone`, {
        method: "POST",
        headers: authHeaders(),
        body: form,
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        voice?: ClonedVoiceItem;
        error?: string;
        message?: string;
      };
      if (!res.ok && !data.voice) {
        throw new Error(data.message || data.error || "Voice cloning failed.");
      }
      if (data.ok) {
        setNotice(`Cloned "${data.voice?.name || name}" successfully! It is now available in the Course voice picker.`);
        setName("");
        setConsent(false);
        setSampleBlob(null);
        if (samplePreviewUrl) URL.revokeObjectURL(samplePreviewUrl);
        setSamplePreviewUrl(null);
      } else {
        setError(data.error || "Voice saved with compile error. Click Recompile to retry.");
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to clone voice.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecompile = async (id: string) => {
    setBusyId(`recompile:${id}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${base}/${encodeURIComponent(id)}/recompile`, {
        method: "POST",
        headers: authHeaders(),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; message?: string };
      if (!res.ok && !data.ok) throw new Error(data.message || data.error || "Recompile failed.");
      setNotice("Voice recompiled and ready.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Recompile failed.");
    } finally {
      setBusyId(null);
    }
  };

  const handlePreview = async (voice: ClonedVoiceItem) => {
    setBusyId(`preview:${voice.id}`);
    setError(null);
    try {
      const res = await fetch(`${base}/${encodeURIComponent(voice.id)}/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          text: `Hello! I'm ${voice.name}, ready to narrate your next Peebee course lesson.`,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
        throw new Error(errData.message || errData.error || "Preview failed.");
      }
      const blob = await res.blob();
      if (previewAudioUrl) URL.revokeObjectURL(previewAudioUrl);
      const url = URL.createObjectURL(blob);
      setPreviewAudioUrl(url);
      const audio = new Audio(url);
      await audio.play().catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not play preview.");
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (voice: ClonedVoiceItem) => {
    setBusyId(`toggle:${voice.id}`);
    setError(null);
    try {
      const res = await fetch(`${base}/${encodeURIComponent(voice.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ isActive: !voice.isActive }),
      });
      if (!res.ok) throw new Error("Could not update voice status.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (voice: ClonedVoiceItem) => {
    setBusyId(`delete:${voice.id}`);
    setError(null);
    try {
      const res = await fetch(`${base}/${encodeURIComponent(voice.id)}`, {
        method: "DELETE",
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error("Could not delete voice.");
      setNotice(`Deleted "${voice.name}".`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-sm text-ink-500">
        <Loader2 className="h-4 w-4 animate-spin text-gold" />
        <span>Loading Voice Cloning Studio…</span>
      </div>
    );
  }

  if (entitlement && !entitlement.isAuthorized && mode !== "admin") {
    return (
      <div className="space-y-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5">
        <div className="flex items-center gap-2 text-sm font-extrabold text-ink">
          <Lock className="h-4 w-4 text-amber-600" />
          <span>Providers &amp; Admin Only</span>
        </div>
        <p className="text-xs text-ink-500">
          Custom voice cloning is available exclusively to approved Learn Providers and Peebee Admin inside Course Studio.
          Free customer accounts cannot clone voices.
        </p>
      </div>
    );
  }

  const canUseSelectedEngine =
    engine === "elevenlabs" ? Boolean(entitlement?.canCloneElevenLabs) : Boolean(entitlement?.canClonePocket);

  return (
    <div className="space-y-5">
      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-medium text-ink">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-ink">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {/* Plan / Entitlement Card */}
      {entitlement && (
        <section className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-ink">
                <Volume2 className="h-4 w-4 text-gold" />
                <span>Voice Cloning Studio</span>
              </h3>
              <p className="text-xs text-ink-500">
                Clone your voice with <strong>Kyutai Pocket TTS</strong> (Standard) or{" "}
                <strong>ElevenLabs</strong> (Premium).{" "}
                {entitlement.voiceCount}/{entitlement.maxVoicesPerProvider} slots used.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-gold/15 px-3 py-1 text-[11px] font-bold text-ink">
              {entitlement.isAdminExempt ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5 text-gold" /> Admin Exempt · All Engines
                </>
              ) : entitlement.activeTier === "premium" ? (
                <>
                  <Sparkles className="h-3.5 w-3.5 text-gold" /> Premium Active
                </>
              ) : entitlement.activeTier === "standard" ? (
                "Standard Active"
              ) : (
                <>
                  <Lock className="h-3 w-3" /> Upgrade Required
                </>
              )}
            </span>
          </div>

          {!entitlement.isAdminExempt && entitlement.paidRequired && entitlement.activeTier !== "premium" && (
            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              {entitlement.activeTier !== "standard" && (
                <div className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3.5">
                  <div className="space-y-1">
                    <p className="text-xs font-extrabold text-ink">Standard · Pocket TTS</p>
                    <p className="text-[11px] text-ink-500">
                      Zero-shot voice cloning hosted on Peebee Railway TTS. Up to {entitlement.maxVoicesPerProvider} custom voices.
                    </p>
                    <p className="text-sm font-black text-ink">
                      {entitlement.standardPriceUgx.toLocaleString()} UGX{" "}
                      <span className="text-[11px] font-medium text-ink-500">/ {entitlement.durationDays} days</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={checkingOut !== null}
                    onClick={() => void handleCheckout("standard")}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-gold px-3 text-xs font-extrabold text-ink-gold disabled:opacity-50"
                  >
                    {checkingOut === "standard" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    <span>Activate Standard (Wallet)</span>
                  </button>
                </div>
              )}

              {entitlement.elevenLabsEnabled && (
                <div className="flex flex-col justify-between gap-3 rounded-xl border border-gold/50 bg-gold/10 p-3.5">
                  <div className="space-y-1">
                    <p className="flex items-center gap-1 text-xs font-extrabold text-ink">
                      <Sparkles className="h-3.5 w-3.5 text-gold" />
                      Premium · ElevenLabs + Pocket TTS
                    </p>
                    <p className="text-[11px] text-ink-500">
                      Studio-grade ElevenLabs Instant Voice Cloning with multilingual support plus Pocket TTS fallback.
                    </p>
                    <p className="text-sm font-black text-ink">
                      {entitlement.elevenLabsPriceUgx.toLocaleString()} UGX{" "}
                      <span className="text-[11px] font-medium text-ink-500">/ {entitlement.durationDays} days</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={checkingOut !== null}
                    onClick={() => void handleCheckout("premium")}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-gold px-3 text-xs font-extrabold text-ink-gold disabled:opacity-50"
                  >
                    {checkingOut === "premium" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    <span>
                      {entitlement.activeTier === "standard" ? "Upgrade to Premium" : "Activate Premium"} (Wallet)
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Clone New Voice Form */}
      <form
        onSubmit={(e) => void handleCloneSubmit(e)}
        className="space-y-4 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-extrabold text-ink">Create a cloned voice</h4>
          <div className="inline-flex rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-0.5">
            <button
              type="button"
              onClick={() => setEngine("pocket-tts")}
              className={`rounded-lg px-3 py-1 text-[11px] font-bold transition ${
                engine === "pocket-tts" ? "bg-gold text-ink-gold" : "text-ink-500 hover:text-ink"
              }`}
            >
              Pocket TTS (Standard)
            </button>
            <button
              type="button"
              onClick={() => setEngine("elevenlabs")}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-[11px] font-bold transition ${
                engine === "elevenlabs" ? "bg-gold text-ink-gold" : "text-ink-500 hover:text-ink"
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span>ElevenLabs (Premium)</span>
            </button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-xs font-bold text-ink-500">
            <span>Voice name</span>
            <input
              required
              minLength={2}
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Coach Sarah"
              className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-sm text-ink"
            />
          </label>
          <label className="block space-y-1 text-xs font-bold text-ink-500">
            <span>Style / tone</span>
            <input
              maxLength={100}
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              placeholder="e.g. Warm & encouraging tutor"
              className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-sm text-ink"
            />
          </label>
          <label className="block space-y-1 text-xs font-bold text-ink-500">
            <span>Gender</span>
            <select
              value={gender}
              onChange={(e) => setGender(e.target.value)}
              className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-sm text-ink"
            >
              <option value="Neutral">Neutral</option>
              <option value="Female">Female</option>
              <option value="Male">Male</option>
            </select>
          </label>
          <label className="block space-y-1 text-xs font-bold text-ink-500">
            <span>Primary language</span>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-sm text-ink"
            >
              <option value="en">English</option>
              <option value="sw">Swahili</option>
              <option value="fr">French</option>
            </select>
          </label>
        </div>

        {/* Record or Upload Sample */}
        <div className="space-y-2.5 rounded-xl border border-dashed border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/60 p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            {!recording ? (
              <button
                type="button"
                onClick={() => void startRecording()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-gold px-3.5 text-xs font-bold text-ink-gold"
              >
                <Mic className="h-3.5 w-3.5" />
                <span>Record mic (5–20s)</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-red-600 px-3.5 text-xs font-bold text-white"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Stop ({recordSeconds}s / {MAX_RECORD_SECONDS}s)</span>
              </button>
            )}

            <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3.5 text-xs font-bold text-ink">
              <Upload className="h-3.5 w-3.5 text-gold" />
              <span>Upload audio</span>
              <input
                type="file"
                accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm"
                className="sr-only"
                onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
              />
            </label>

            <span className="text-[11px] text-ink-500">WAV, MP3, M4A, OGG, or WebM · max 15 MB</span>
          </div>

          {samplePreviewUrl && (
            <audio controls src={samplePreviewUrl} className="h-9 w-full" />
          )}
        </div>

        <label className="flex items-start gap-2 text-xs text-ink">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-0.5 rounded border-[var(--border-faint)]"
          />
          <span>
            I confirm this is my own voice or I have explicit permission to clone it for Peebee course narration.
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-ink-500">
            {!canUseSelectedEngine
              ? engine === "elevenlabs"
                ? entitlement?.elevenLabsConfigured
                  ? "Upgrade to Premium above to unlock ElevenLabs voice cloning."
                  : "ElevenLabs API key is not configured on this server."
                : "Activate a Voice Cloning plan above to compile custom voices."
              : engine === "elevenlabs"
                ? "Will clone via ElevenLabs Instant Voice Cloning."
                : "Will compile via Peebee Railway Pocket TTS (trimmed to first 10s)."}
          </span>
          <button
            type="submit"
            disabled={submitting || !canUseSelectedEngine || !sampleBlob || !consent}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-gold px-4 text-xs font-extrabold text-ink-gold disabled:opacity-50"
          >
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5" />}
            <span>{submitting ? "Cloning voice…" : "Clone & Save Voice"}</span>
          </button>
        </div>
      </form>

      {/* Voice Library */}
      <section className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-extrabold text-ink">Your cloned voices ({voices.length})</h4>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-ink-500 hover:text-ink"
          >
            <RefreshCw className="h-3 w-3" /> Refresh
          </button>
        </div>

        {voices.length === 0 ? (
          <p className="rounded-xl bg-[rgb(var(--surface-muted))] p-4 text-center text-xs text-ink-500">
            No cloned voices yet. Record or upload a short sample above to create your first custom narrator.
          </p>
        ) : (
          <div className="space-y-2.5">
            {voices.map((v) => (
              <div
                key={v.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-extrabold text-ink">{v.name}</span>
                    <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-ink">
                      {v.engine === "elevenlabs" ? "ElevenLabs" : "Pocket TTS"}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        v.status === "compiled"
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : v.status === "error"
                            ? "bg-red-500/15 text-red-600 dark:text-red-400"
                            : "bg-amber-500/15 text-amber-700"
                      }`}
                    >
                      {v.status}
                    </span>
                    {!v.isActive && (
                      <span className="rounded-full bg-black/10 px-2 py-0.5 text-[10px] font-bold text-ink-500">
                        Paused
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-500">
                    {v.gender} · {v.style}
                    {v.sampleDurationSec ? ` · ${v.sampleDurationSec.toFixed(1)}s` : ""}
                  </p>
                  {v.compileError && <p className="text-[11px] text-red-600">{v.compileError}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {v.status === "compiled" && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handlePreview(v)}
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-2.5 text-[11px] font-bold text-ink"
                    >
                      {busyId === `preview:${v.id}` ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Play className="h-3 w-3 text-gold" />
                      )}
                      <span>Preview</span>
                    </button>
                  )}
                  {v.status !== "compiled" && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handleRecompile(v.id)}
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-2.5 text-[11px] font-bold text-ink"
                    >
                      <RefreshCw className={`h-3 w-3 ${busyId === `recompile:${v.id}` ? "animate-spin" : ""}`} />
                      <span>Recompile</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void handleToggleActive(v)}
                    className="inline-flex min-h-8 items-center rounded-lg border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-2.5 text-[11px] font-bold text-ink"
                  >
                    {v.isActive ? "Pause" : "Enable"}
                  </button>
                  <button
                    type="button"
                    disabled={busyId !== null}
                    onClick={() => void handleDelete(v)}
                    aria-label={`Delete ${v.name}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-500/30 bg-red-500/10 text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
