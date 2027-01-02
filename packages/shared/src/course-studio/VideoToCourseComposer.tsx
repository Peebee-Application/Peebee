"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Clock,
  CloudUpload,
  FileText,
  Film,
  FolderOpen,
  ListVideo,
  Loader2,
  RotateCcw,
  Scissors,
  Sparkles,
  Subtitles,
  Trash2,
  X,
  Youtube,
} from "lucide-react";
import type {
  CourseStudioAdapter,
  StudioVideoConfig,
  VideoToCourseMode,
} from "./types";
import {
  StudioCard,
  StudioObsidianSurface,
  formatMMSS,
  studioStatusChipClass,
} from "./studio-ui";

type StagedAssetStatus = "ready" | "processing" | "uploading" | "failed";

type StagedAsset = {
  id: string;
  label: string;
  provider: string;
  durationSeconds?: number | null;
  status: StagedAssetStatus;
  progressPct?: number;
  hasTranscript: boolean;
  captionFileName?: string;
  errorMessage?: string;
  fileRef?: File;
};

const THUMB_GRADIENTS = [
  "from-[#8C7120] via-[#4D3F18] to-[#1D1B14]",
  "from-[#336D4B] via-[#214231] to-[#121E18]",
  "from-[#9D562E] via-[#59301B] to-[#1E140F]",
  "from-[#394E7A] via-[#25314C] to-[#141923]",
  "from-[#6A4A7C] via-[#3E2C49] to-[#1A151D]",
];

export function VideoToCourseComposer({
  adapter,
  onCourseDraftReady,
  onCancel,
  settingsHref,
}: {
  adapter: CourseStudioAdapter;
  onCourseDraftReady?: (courseId: string) => void;
  onCancel?: () => void;
  settingsHref?: string;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const captionInputRef = useRef<HTMLInputElement | null>(null);

  const [config, setConfig] = useState<StudioVideoConfig | null>(null);
  const [mode, setMode] = useState<VideoToCourseMode>("single_long");
  const [title, setTitle] = useState("");
  const [category] = useState("Practical Skills");
  const [difficulty] = useState("Beginner");
  const [language] = useState("English");
  const [monetizationType] = useState<"free" | "paid" | "certificate_paid">("free");
  const [priceAmount] = useState(0);
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [captionMode, setCaptionMode] = useState<"upload" | "paste">("upload");
  const [captionFileName, setCaptionFileName] = useState<string | null>(null);
  const [transcriptText, setTranscriptText] = useState("");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [assets, setAssets] = useState<StagedAsset[]>([]);
  const [stageLog, setStageLog] = useState<Array<{ stage: string; label: string; at: string }>>([]);
  const [progressPct, setProgressPct] = useState(0);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    adapter
      .getVideoConfig()
      .then((cfg) => {
        if (!active) return;
        setConfig(cfg);
        if (!cfg.allowYoutubeCuration) {
          setMode((m) => (m === "youtube_embed" ? "single_long" : m));
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load video studio config.");
        }
      });
    return () => {
      active = false;
    };
  }, [adapter]);

  const waitingCount = useMemo(
    () => assets.filter((a) => a.status === "processing" || a.status === "uploading").length,
    [assets],
  );
  const readyCount = useMemo(
    () => assets.filter((a) => a.status === "ready").length,
    [assets],
  );
  const effectiveProgress = useMemo(() => {
    if (progressPct > 0) return progressPct;
    if (assets.length === 0) return 0;
    return Math.round((readyCount / assets.length) * 100);
  }, [assets.length, progressPct, readyCount]);

  function normalizeAssetStatus(raw?: string): StagedAssetStatus {
    const s = (raw ?? "").toLowerCase();
    if (s === "ready" || s === "completed") return "ready";
    if (s === "failed" || s === "error") return "failed";
    if (s === "uploading") return "uploading";
    return "processing";
  }

  async function handleCaptionFile(file: File | null) {
    if (!file) return;
    try {
      const text = await file.text();
      setTranscriptText(text);
      setCaptionFileName(file.name);
      setCaptionMode("upload");
      setStatusNote(`Loaded caption file "${file.name}" (${text.length.toLocaleString()} chars).`);
      setError(null);
    } catch {
      setError("Could not read that caption file.");
    }
  }

  async function handleRegisterYouTube() {
    if (!rightsConfirmed) {
      setError("Confirm you own the rights or have permission to curate this video first.");
      return;
    }
    setBusy(true);
    setError(null);
    setStatusNote("Registering YouTube video...");
    try {
      const res = await adapter.registerYouTubeVideo({
        url: youtubeUrl,
        title: title.trim() || "YouTube Course Video",
        transcript: transcriptText.trim() || undefined,
        transcriptFormat: "auto",
        rightsConfirmed: true,
      });
      setAssets((prev) => [
        ...prev,
        {
          id: res.asset.id,
          label: res.asset.title || "YouTube video",
          provider: "YouTube",
          durationSeconds: res.asset.duration_seconds,
          status: normalizeAssetStatus(res.asset.status || "ready"),
          hasTranscript: res.chunkCount > 0,
          captionFileName: captionFileName ?? undefined,
        },
      ]);
      setYoutubeUrl("");
      setStatusNote(`Added YouTube video (${res.chunkCount} transcript chunks indexed).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add YouTube link.");
      setStatusNote(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(file: File | null, existingTempId?: string) {
    if (!file) return;
    if (!rightsConfirmed) {
      setError("Confirm you own the rights or have permission to upload this video first.");
      return;
    }
    const tempId = existingTempId ?? `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const providerLabel = config?.activeMediaProvider === "cloudinary" ? "Cloudinary" : "Stream";

    setError(null);
    setBusy(true);
    setAssets((prev) => {
      if (existingTempId) {
        return prev.map((a) =>
          a.id === existingTempId
            ? { ...a, status: "uploading", progressPct: 24, errorMessage: undefined }
            : a,
        );
      }
      return [
        ...prev,
        {
          id: tempId,
          label: file.name,
          provider: providerLabel,
          durationSeconds: null,
          status: "uploading",
          progressPct: 24,
          hasTranscript: false,
          fileRef: file,
        },
      ];
    });

    try {
      const session = await adapter.startVideoUpload({
        title: title.trim() || file.name.replace(/\.[^.]+$/, ""),
        isPaidCourse: monetizationType === "paid",
        protectedPlayback: monetizationType === "paid",
        fileSizeBytes: file.size,
        rightsConfirmed: true,
      });

      const form = new FormData();
      if (session.upload.fields) {
        for (const [k, v] of Object.entries(session.upload.fields)) {
          form.append(k, v);
        }
      }
      form.append("file", file);

      setAssets((prev) =>
        prev.map((a) => (a.id === tempId ? { ...a, progressPct: 58, provider: session.provider === "cloudinary" ? "Cloudinary" : "Stream" } : a)),
      );

      const upRes = await fetch(session.upload.uploadUrl, {
        method: session.upload.method || "POST",
        body: form,
      });
      if (!upRes.ok) {
        throw new Error(`Direct upload to ${session.provider} failed (${upRes.status}).`);
      }

      setAssets((prev) =>
        prev.map((a) => (a.id === tempId ? { ...a, status: "processing", progressPct: 82 } : a)),
      );

      const fin = await adapter.finalizeVideoUpload(session.assetId);
      if (fin.asset.status === "failed") {
        throw new Error(fin.asset.error_message || "Uploaded video failed provider checks.");
      }

      let hasTranscript = false;
      if (transcriptText.trim()) {
        const cap = await adapter.attachVideoCaptions(session.assetId, {
          transcript: transcriptText,
          format: "auto",
          language,
        });
        hasTranscript = cap.chunkCount > 0;
      }

      setAssets((prev) =>
        prev.map((a) =>
          a.id === tempId
            ? {
                id: session.assetId,
                label: fin.asset.title || file.name,
                provider: session.provider === "cloudinary" ? "Cloudinary" : "Stream",
                durationSeconds: fin.asset.duration_seconds,
                status: normalizeAssetStatus(fin.asset.status || "ready"),
                progressPct: 100,
                hasTranscript,
                captionFileName: captionFileName ?? undefined,
              }
            : a,
        ),
      );
      setStatusNote(`Uploaded "${file.name}" via ${session.provider}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed.";
      setAssets((prev) =>
        prev.map((a) =>
          a.id === tempId ? { ...a, status: "failed", progressPct: 0, errorMessage: msg } : a,
        ),
      );
      setError(msg);
    } finally {
      setBusy(false);
    }
  }

  function moveAsset(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= assets.length) return;
    const next = [...assets];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setAssets(next);
  }

  function suggestOrder() {
    setAssets((prev) =>
      [...prev].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
    );
    setStatusNote("Clips sorted into suggested lesson order.");
  }

  async function pollJobUntilDone(jobId: string): Promise<string | null> {
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      const { job } = await adapter.getVideoCourseJob(jobId);
      setProgressPct(job.progressPct);
      setStageLog(job.stageLog ?? []);
      setStatusNote(`Drafting course (${job.stage} · ${job.progressPct}%)...`);
      if (job.status === "completed") return job.courseId ?? null;
      if (job.status === "failed") {
        throw new Error(job.errorMessage || "Video-to-Course generation failed.");
      }
    }
    throw new Error("Course generation is still running in the background. Check your drafts shortly.");
  }

  async function handleGenerate() {
    const readyIds = assets.filter((a) => a.status === "ready").map((a) => a.id);
    if (!readyIds.length) {
      setError("Add or upload at least one ready video first.");
      return;
    }
    setBusy(true);
    setError(null);
    setProgressPct(15);
    setStageLog([]);
    setStatusNote("Drafting modules, virtual chapters, quick review quizzes & final exam...");
    try {
      const res = await adapter.createVideoCourseJob({
        mode,
        assetIds: readyIds,
        wait: true,
        options: {
          title: title.trim() || undefined,
          category,
          difficulty,
          language,
          monetizationType,
          priceAmount: monetizationType === "free" ? 0 : Math.max(0, Math.round(priceAmount)),
        },
      });

      let courseId = res.courseId ?? null;
      if (res.status === 202 && !courseId) {
        courseId = await pollJobUntilDone(res.jobId);
      }
      setProgressPct(100);
      setStatusNote("Draft course ready for review, timestamp adjustment, and publishing.");
      if (courseId) onCourseDraftReady?.(courseId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate course draft.");
      setStatusNote(null);
    } finally {
      setBusy(false);
    }
  }

  if (config && !config.ready) {
    return (
      <div className="rounded-2xl border border-amber-400/50 bg-amber-500/10 p-5 text-sm text-ink">
        Peebee Learn Video-to-Course is awaiting D1 migration <code>0386_learn_video_to_course.sql</code>.
      </div>
    );
  }

  const providerName =
    config?.activeMediaProvider === "cloudinary" ? "Cloudinary Video" : "Cloudflare Stream";
  const maxMinutes = config?.maxVideoMinutesPerJob ?? 120;
  const rightsLabel =
    mode === "multi_video"
      ? "I own these videos or have the rights to use them"
      : "I own this video or have the rights to use it";

  const subModes: Array<{
    id: VideoToCourseMode;
    title: string;
    subtitle: string;
    icon: typeof Film;
    disabled?: boolean;
  }> = [
    {
      id: "single_long",
      title: "Single long video",
      subtitle: `30–${maxMinutes} min`,
      icon: Film,
    },
    {
      id: "multi_video",
      title: "Multi-video clips",
      subtitle: "Reorder lessons",
      icon: ListVideo,
    },
    {
      id: "youtube_embed",
      title: "YouTube link",
      subtitle: "Embed only",
      icon: Youtube,
      disabled: config ? !config.allowYoutubeCuration : false,
    },
  ];

  return (
    <div className="space-y-4">
      {/* 3 Sub-mode selector cards (Screens 03 & 04) */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {subModes.map((item) => {
          const Icon = item.icon;
          const active = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={item.disabled}
              onClick={() => setMode(item.id)}
              className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${
                active
                  ? "border-gold bg-[rgb(var(--surface-card))] shadow-sm ring-1 ring-gold/30"
                  : "border-[var(--border-faint)] bg-[rgb(var(--surface-card))] hover:border-gold/40"
              }`}
            >
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                  active ? "bg-gold/15 text-gold" : "bg-[rgb(var(--surface-muted))] text-gold"
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-extrabold text-ink">{item.title}</span>
                <span className="block truncate text-xs text-ink-500">{item.subtitle}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Status pill badges row */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-2 rounded-full bg-[#0A0A0A] px-3.5 py-1.5 text-xs font-bold text-white dark:bg-[rgb(var(--surface-card))] dark:text-ink dark:ring-1 dark:ring-[var(--border-faint)]">
          <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden />
          <span>{providerName}</span>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/25 bg-gold/15 px-3.5 py-1.5 text-xs font-bold text-[#7A5E08] dark:text-[#F0CF65]">
          <Clock className="h-3.5 w-3.5" aria-hidden />
          <span>Max {maxMinutes} min per job</span>
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 py-1.5 text-xs font-semibold text-ink-500">
          <Scissors className="h-3.5 w-3.5" aria-hidden />
          <span>Virtual chapters · no cutting</span>
        </span>
        {settingsHref && (
          <a
            href={settingsHref}
            className="ml-auto rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-1.5 text-xs font-bold text-ink hover:border-gold"
          >
            Media settings
          </a>
        )}
      </div>

      {/* Rights confirmation box (unchecked by default, gold border when checked) */}
      <label
        className={`flex cursor-pointer items-center gap-3.5 rounded-2xl border px-4 py-3.5 transition ${
          rightsConfirmed
            ? "border-gold bg-gold/10"
            : "border-dashed border-[var(--border-faint)] bg-[rgb(var(--surface-card))] hover:border-gold/50"
        }`}
      >
        <input
          type="checkbox"
          checked={rightsConfirmed}
          onChange={(e) => setRightsConfirmed(e.target.checked)}
          className="sr-only"
        />
        <span
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 transition ${
            rightsConfirmed
              ? "border-gold bg-gold text-[#0A0A0A]"
              : "border-ink-500/40 bg-transparent"
          }`}
        >
          {rightsConfirmed && <Check className="h-4 w-4 stroke-[3]" aria-hidden />}
        </span>
        <span className="text-sm font-bold text-ink">{rightsLabel}</span>
      </label>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs font-semibold text-ink">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      {/* Staged clips & Captions layout (Screen 04) OR Empty dropzone / YouTube input (Screen 03) */}
      {assets.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Clips list */}
          <StudioCard className="space-y-3 p-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ListVideo className="h-4 w-4 text-gold" aria-hidden />
                <h3 className="text-sm font-extrabold text-ink">Clips</h3>
                <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-[11px] font-bold text-ink-500">
                  {assets.length}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={!rightsConfirmed || busy}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-bold text-ink hover:border-gold disabled:opacity-45"
                >
                  <CloudUpload className="h-3.5 w-3.5" aria-hidden />
                  <span>Add clip</span>
                </button>
                <button
                  type="button"
                  onClick={suggestOrder}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink hover:border-gold"
                >
                  <Sparkles className="h-3.5 w-3.5 text-gold" aria-hidden />
                  <span>AI suggest order</span>
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {assets.map((clip, idx) => {
                const grad = THUMB_GRADIENTS[idx % THUMB_GRADIENTS.length];
                return (
                  <div
                    key={clip.id}
                    className="flex items-center gap-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/55 p-2.5"
                  >
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveAsset(idx, -1)}
                        aria-label="Move clip up"
                        className="rounded p-0.5 text-ink-500 hover:text-ink disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === assets.length - 1}
                        onClick={() => moveAsset(idx, 1)}
                        aria-label="Move clip down"
                        className="rounded p-0.5 text-ink-500 hover:text-ink disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div
                      className={`relative h-14 w-20 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br ${grad}`}
                    >
                      <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
                        {clip.durationSeconds ? formatMMSS(clip.durationSeconds) : "–"}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="truncate text-xs font-extrabold text-ink sm:text-sm">
                        {idx + 1}. {clip.label}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-[rgb(var(--surface-card))] px-1.5 py-0.5 text-[10px] font-bold text-ink-500 ring-1 ring-[var(--border-faint)]">
                          {clip.provider}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${studioStatusChipClass(
                            clip.status,
                          )}`}
                        >
                          {clip.status === "ready" && <CheckCircle2 className="h-3 w-3" />}
                          {clip.status === "processing" && <Loader2 className="h-3 w-3 animate-spin" />}
                          {clip.status === "uploading" && <CloudUpload className="h-3 w-3" />}
                          {clip.status === "failed" && <AlertCircle className="h-3 w-3" />}
                          <span>
                            {clip.status === "uploading"
                              ? `Uploading ${clip.progressPct ?? 0}%`
                              : clip.status.charAt(0).toUpperCase() + clip.status.slice(1)}
                          </span>
                        </span>
                      </div>
                      {(clip.status === "processing" || clip.status === "uploading") && (
                        <div className="h-1 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
                          <div
                            className="h-full rounded-full bg-gold transition-all"
                            style={{ width: `${clip.progressPct ?? 55}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {clip.status === "failed" && clip.fileRef && (
                        <button
                          type="button"
                          onClick={() => void handleFileUpload(clip.fileRef!, clip.id)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-2.5 text-xs font-bold text-ink hover:border-gold"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                          <span className="hidden sm:inline">Retry</span>
                        </button>
                      )}
                      {clip.durationSeconds ? (
                        <span className="hidden text-xs font-semibold tabular-nums text-ink-500 sm:inline">
                          {formatMMSS(clip.durationSeconds)}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setAssets((prev) => prev.filter((item) => item.id !== clip.id))}
                        aria-label="Remove clip"
                        className="flex h-8 w-8 items-center justify-center rounded-xl border border-red-500/20 bg-red-500/10 text-red-500 transition hover:bg-red-500/20 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </StudioCard>

          {/* Captions panel */}
          <StudioCard className="space-y-3 p-4 lg:col-span-5">
            <div className="flex items-center gap-2">
              <Subtitles className="h-4 w-4 text-gold" aria-hidden />
              <h3 className="text-sm font-extrabold text-ink">Captions</h3>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setCaptionMode("upload");
                  captionInputRef.current?.click();
                }}
                className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition ${
                  captionMode === "upload"
                    ? "border-gold bg-gold/10 text-ink"
                    : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink-500"
                }`}
              >
                <FileText className="h-3.5 w-3.5" aria-hidden />
                <span>Upload .vtt / .srt</span>
              </button>
              <button
                type="button"
                onClick={() => setCaptionMode("paste")}
                className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition ${
                  captionMode === "paste"
                    ? "border-gold bg-gold/10 text-ink"
                    : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink-500"
                }`}
              >
                <Subtitles className="h-3.5 w-3.5" aria-hidden />
                <span>Paste transcript</span>
              </button>
            </div>

            {captionFileName && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/60 px-3 py-2 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <Subtitles className="h-4 w-4 shrink-0 text-gold" aria-hidden />
                  <span className="truncate font-bold text-ink">{captionFileName}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                    Matched
                  </span>
                  <button
                    type="button"
                    aria-label="Clear caption file"
                    onClick={() => {
                      setCaptionFileName(null);
                      setTranscriptText("");
                    }}
                    className="rounded-lg p-1 text-red-500 hover:bg-red-500/10"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            <textarea
              rows={5}
              value={transcriptText}
              onChange={(e) => setTranscriptText(e.target.value)}
              placeholder={"00:12:40 Aisha opens the MoMo menu…\n00:13:05 She picks \"Send money\"."}
              className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2.5 font-mono text-xs text-ink outline-none focus:border-gold"
            />
          </StudioCard>
        </div>
      ) : mode === "youtube_embed" ? (
        <StudioCard className="space-y-4 p-5">
          <div className="space-y-1">
            <h3 className="text-sm font-extrabold text-ink">Add YouTube video (embed only)</h3>
            <p className="text-xs text-ink-500">
              Peebee Learn embeds the official player and creates virtual chapters with quizzes without downloading the video.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              className="min-h-11 flex-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 text-sm text-ink outline-none focus:border-gold"
            />
            <button
              type="button"
              disabled={busy || !youtubeUrl.trim() || !rightsConfirmed}
              onClick={() => void handleRegisterYouTube()}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gold px-5 text-sm font-extrabold text-[#0A0A0A] disabled:opacity-45"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Youtube className="h-4 w-4" />}
              <span>Add YouTube link</span>
            </button>
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Course title (optional — auto-suggested from transcript)"
            className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 text-xs text-ink outline-none focus:border-gold"
          />
        </StudioCard>
      ) : (
        /* Dashed gold dropzone (Screen 03) */
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (rightsConfirmed) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const f = e.dataTransfer.files?.[0] ?? null;
            if (f) void handleFileUpload(f);
          }}
          className={`flex min-h-[260px] flex-col items-center justify-center rounded-3xl border-2 border-dashed p-8 text-center transition ${
            isDragging
              ? "border-gold bg-gold/15"
              : "border-gold/55 bg-gold/[0.06] dark:bg-gold/[0.04]"
          }`}
        >
          <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gold/15 text-gold">
            <CloudUpload className="h-7 w-7" aria-hidden />
          </span>
          <p className="text-lg font-extrabold text-ink">
            {mode === "multi_video" ? "Drop your video clips here" : "Drop your video here"}
          </p>
          <p className="mt-1 text-xs font-medium text-ink-500">
            MP4 · MOV · {mode === "multi_video" ? "multiple clips" : `30–${maxMinutes} min`}
          </p>
          <button
            type="button"
            disabled={!rightsConfirmed || busy}
            onClick={() => fileInputRef.current?.click()}
            className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-black/55 px-5 text-sm font-bold text-white transition hover:bg-black/75 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-white/15 dark:text-ink dark:hover:bg-white/25"
          >
            <FolderOpen className="h-4 w-4" aria-hidden />
            <span>Browse files</span>
          </button>
        </div>
      )}

      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          e.target.value = "";
          if (f) void handleFileUpload(f);
        }}
      />
      <input
        ref={captionInputRef}
        type="file"
        accept=".vtt,.srt,.txt,text/vtt,text/plain"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          e.target.value = "";
          if (f) void handleCaptionFile(f);
        }}
      />

      {statusNote && (
        <div className="space-y-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3.5 py-2.5 text-xs font-medium text-ink">
          <p>{statusNote}</p>
          {stageLog.length > 0 && (
            <ul className="space-y-0.5 text-[11px] text-ink-500">
              {stageLog.slice(-4).map((s, idx) => (
                <li key={idx}>• {s.label}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Footer action bar: Obsidian Course draft bar when clips staged (Screen 04) OR Cancel / Upload (Screen 03) */}
      {assets.length > 0 ? (
        <StudioObsidianSurface className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div>
              <p className="text-sm font-extrabold text-white">Course draft</p>
              <p className="text-xs text-white/60">
                {waitingCount > 0
                  ? `Waiting for ${waitingCount} ${waitingCount === 1 ? "clip" : "clips"} · chaptering ${effectiveProgress}%`
                  : `${readyCount} ${readyCount === 1 ? "clip" : "clips"} ready · ${effectiveProgress}%`}
              </p>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-gold transition-all"
                style={{ width: `${Math.max(8, effectiveProgress)}%` }}
              />
            </div>
          </div>
          <button
            type="button"
            disabled={busy || readyCount === 0}
            onClick={() => void handleGenerate()}
            className="inline-flex min-h-12 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-gold px-6 text-sm font-extrabold text-[#0A0A0A] transition hover:brightness-105 disabled:opacity-45 sm:w-auto"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            <span>{busy ? "Generating…" : "Generate course draft"}</span>
          </button>
        </StudioObsidianSurface>
      ) : (
        <div className="flex items-center justify-end gap-2.5">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-5 text-sm font-bold text-ink hover:bg-[rgb(var(--surface-muted))]"
            >
              <X className="h-4 w-4" aria-hidden />
              <span>Cancel</span>
            </button>
          )}
          <button
            type="button"
            disabled={!rightsConfirmed || busy || mode === "youtube_embed"}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-gold px-6 text-sm font-extrabold text-[#0A0A0A] transition disabled:cursor-not-allowed disabled:opacity-45"
          >
            <CloudUpload className="h-4 w-4" aria-hidden />
            <span>Upload video</span>
          </button>
        </div>
      )}
    </div>
  );
}
