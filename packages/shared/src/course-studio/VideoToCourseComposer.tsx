"use client";

import { useEffect, useState } from "react";
import type { CourseStudioAdapter, StudioVideoConfig, VideoToCourseMode } from "./types";

type StagedAsset = {
  id: string;
  label: string;
  provider: string;
  durationSeconds?: number | null;
  status: string;
  hasTranscript: boolean;
};

export function VideoToCourseComposer({
  adapter,
  onCourseDraftReady,
  settingsHref,
}: {
  adapter: CourseStudioAdapter;
  onCourseDraftReady?: (courseId: string) => void;
  settingsHref?: string;
}) {
  const [config, setConfig] = useState<StudioVideoConfig | null>(null);
  const [mode, setMode] = useState<VideoToCourseMode>("single_long");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Practical Skills");
  const [difficulty, setDifficulty] = useState("Beginner");
  const [language, setLanguage] = useState("English");
  const [monetizationType, setMonetizationType] = useState<"free" | "paid" | "certificate_paid">("free");
  const [priceAmount, setPriceAmount] = useState(0);
  const [targetChapters, setTargetChapters] = useState<string>("");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [transcriptText, setTranscriptText] = useState("");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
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
        if (active) setError(err instanceof Error ? err.message : "Could not load video studio config.");
      });
    return () => {
      active = false;
    };
  }, [adapter]);

  async function handleCaptionFile(file: File | null) {
    if (!file) return;
    try {
      const text = await file.text();
      setTranscriptText(text);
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
          provider: "youtube_embed",
          durationSeconds: res.asset.duration_seconds,
          status: res.asset.status,
          hasTranscript: res.chunkCount > 0,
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

  async function handleFileUpload(file: File | null) {
    if (!file) return;
    if (!rightsConfirmed) {
      setError("Confirm you own the rights or have permission to upload this video first.");
      return;
    }
    setBusy(true);
    setError(null);
    setStatusNote("Starting provider-locked upload session...");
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

      setStatusNote(`Uploading directly to ${session.provider}${session.usedFallback ? " (fallback)" : ""}...`);
      const upRes = await fetch(session.upload.uploadUrl, {
        method: session.upload.method || "POST",
        body: form,
      });
      if (!upRes.ok) {
        throw new Error(`Direct upload to ${session.provider} failed (${upRes.status}).`);
      }

      setStatusNote("Finalizing media metadata...");
      const fin = await adapter.finalizeVideoUpload(session.assetId);
      if (fin.asset.status === "failed") {
        throw new Error(fin.asset.error_message || "Uploaded video failed provider checks.");
      }

      let hasTranscript = false;
      if (transcriptText.trim()) {
        setStatusNote("Indexing transcript chunks...");
        const cap = await adapter.attachVideoCaptions(session.assetId, {
          transcript: transcriptText,
          format: "auto",
          language,
        });
        hasTranscript = cap.chunkCount > 0;
      }

      setAssets((prev) => [
        ...prev,
        {
          id: session.assetId,
          label: fin.asset.title || file.name,
          provider: session.provider,
          durationSeconds: fin.asset.duration_seconds,
          status: fin.asset.status,
          hasTranscript,
        },
      ]);
      setStatusNote(`Uploaded "${file.name}" via ${session.provider}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
      setStatusNote(null);
    } finally {
      setBusy(false);
    }
  }

  async function pollJobUntilDone(jobId: string): Promise<string | null> {
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      const { job } = await adapter.getVideoCourseJob(jobId);
      setProgressPct(job.progressPct);
      setStageLog(job.stageLog ?? []);
      setStatusNote(`Drafting course (${job.stage} · ${job.progressPct}%)...`);
      if (job.status === "completed") return job.courseId ?? null;
      if (job.status === "failed") throw new Error(job.errorMessage || "Video-to-Course generation failed.");
    }
    throw new Error("Course generation is still running in the background. Check your drafts shortly.");
  }

  async function handleGenerate() {
    if (!assets.length) {
      setError("Add or upload at least one video first.");
      return;
    }
    setBusy(true);
    setError(null);
    setProgressPct(10);
    setStageLog([]);
    setStatusNote("Drafting modules, virtual chapters, quick review quizzes & final exam...");
    try {
      const parsedChapters = Number(targetChapters);
      const res = await adapter.createVideoCourseJob({
        mode,
        assetIds: assets.map((a) => a.id),
        wait: true,
        options: {
          title: title.trim() || undefined,
          category,
          difficulty,
          language,
          monetizationType,
          priceAmount: monetizationType === "free" ? 0 : Math.max(0, Math.round(priceAmount)),
          ...(Number.isFinite(parsedChapters) && parsedChapters >= 1 && parsedChapters <= 12
            ? { targetChapters: Math.round(parsedChapters) }
            : {}),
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
      <div className="rounded-3xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-900">
        Peebee Learn Video-to-Course is awaiting D1 migration <code>0386_learn_video_to_course.sql</code>.
      </div>
    );
  }

  return (
    <div className="space-y-5 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">From Videos — Peebee Learn Studio</h2>
          <p className="text-xs text-ink-500">
            Creates an editable private draft with virtual chapters, per-lesson Quick Review quizzes, a final exam, and an SVG certificate preview.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
          <span className="rounded-full bg-[rgb(var(--surface-muted))] px-3 py-1 text-ink-500">
            Upload provider: <strong className="text-ink">{config?.activeMediaProvider ?? "loading"}</strong>
          </span>
          <span className="rounded-full bg-[rgb(var(--surface-muted))] px-3 py-1 text-ink-500">
            Cap: <strong className="text-ink">{config?.maxVideoMinutesPerJob ?? 120} min</strong>
          </span>
          {settingsHref && (
            <a
              href={settingsHref}
              className="rounded-full border border-[var(--border-faint)] px-3 py-1 text-ink hover:bg-[rgb(var(--surface-muted))]"
            >
              Media settings
            </a>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["single_long", "Single long video"],
            ["multi_video", "Multi-video clips"],
            ...(config?.allowYoutubeCuration ? ([["youtube_embed", "YouTube link (embed)"]] as const) : []),
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMode(key)}
            className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
              mode === key
                ? "bg-gold text-ink"
                : "border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink-500 hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <label className="block space-y-1 text-xs font-bold text-ink-500">
          <span>Course title (optional)</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Auto-suggested from transcript if blank"
            className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink outline-none"
          />
        </label>

        <label className="block space-y-1 text-xs font-bold text-ink-500">
          <span>Category</span>
          <input
            type="text"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink outline-none"
          />
        </label>

        <label className="block space-y-1 text-xs font-bold text-ink-500">
          <span>Difficulty</span>
          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
            className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink outline-none"
          >
            <option value="Beginner">Beginner</option>
            <option value="Intermediate">Intermediate</option>
            <option value="Advanced">Advanced</option>
          </select>
        </label>

        <label className="block space-y-1 text-xs font-bold text-ink-500">
          <span>Language</span>
          <input
            type="text"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink outline-none"
          />
        </label>

        <label className="block space-y-1 text-xs font-bold text-ink-500">
          <span>Pricing model</span>
          <select
            value={monetizationType}
            onChange={(e) => setMonetizationType(e.target.value as "free" | "paid" | "certificate_paid")}
            className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink outline-none"
          >
            <option value="free">Free</option>
            <option value="paid">Paid course (signed playback)</option>
            <option value="certificate_paid">Free course, paid certificate</option>
          </select>
        </label>

        {monetizationType !== "free" ? (
          <label className="block space-y-1 text-xs font-bold text-ink-500">
            <span>Price (UGX)</span>
            <input
              type="number"
              min={0}
              step={500}
              value={priceAmount}
              onChange={(e) => setPriceAmount(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink outline-none"
            />
          </label>
        ) : mode === "single_long" ? (
          <label className="block space-y-1 text-xs font-bold text-ink-500">
            <span>Target chapters (optional, 1–12)</span>
            <input
              type="number"
              min={1}
              max={12}
              value={targetChapters}
              onChange={(e) => setTargetChapters(e.target.value)}
              placeholder="Auto by duration"
              className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink outline-none"
            />
          </label>
        ) : null}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-ink-500">Transcript or captions (.vtt / .srt / plain text, optional)</span>
          <label className="cursor-pointer rounded-lg border border-[var(--border-faint)] px-2.5 py-1 text-[11px] font-semibold text-ink hover:bg-[rgb(var(--surface-muted))]">
            Load .vtt / .srt file
            <input
              type="file"
              accept=".vtt,.srt,.txt,text/vtt,text/plain"
              className="sr-only"
              onChange={(e) => handleCaptionFile(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>
        <textarea
          rows={4}
          value={transcriptText}
          onChange={(e) => setTranscriptText(e.target.value)}
          placeholder="Paste WebVTT, SRT, or transcript notes for sharper chapter summaries and quiz questions..."
          className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink outline-none"
        />
      </div>

      <label className="flex items-start gap-2.5 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3 text-xs text-ink">
        <input
          type="checkbox"
          checked={rightsConfirmed}
          onChange={(e) => setRightsConfirmed(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0"
        />
        <span>
          I confirm that I own the rights or have explicit permission to use this video content in a Peebee Learn course.
        </span>
      </label>

      {mode === "youtube_embed" ? (
        <div className="flex flex-wrap gap-2">
          <input
            type="url"
            value={youtubeUrl}
            onChange={(e) => setYoutubeUrl(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=..."
            className="min-w-[220px] flex-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink outline-none"
          />
          <button
            type="button"
            disabled={busy || !youtubeUrl.trim() || !rightsConfirmed}
            onClick={handleRegisterYouTube}
            className="rounded-xl bg-ink px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            Add YouTube link
          </button>
        </div>
      ) : (
        <label
          className={`block cursor-pointer rounded-2xl border border-dashed border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-5 text-center text-xs text-ink-500 transition ${
            rightsConfirmed ? "hover:border-gold" : "opacity-60"
          }`}
        >
          <span className="font-bold text-ink">Click to upload video</span>{" "}
          <span>(direct to {config?.activeMediaProvider ?? "active provider"})</span>
          <input
            type="file"
            accept="video/*"
            className="sr-only"
            disabled={busy || !rightsConfirmed}
            onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
          />
        </label>
      )}

      {assets.length > 0 && (
        <ul className="space-y-2">
          {assets.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[rgb(var(--surface-muted))] px-3.5 py-2.5 text-xs"
            >
              <div className="min-w-0">
                <p className="truncate font-bold text-ink">{a.label}</p>
                <p className="text-ink-500">
                  {a.provider} · {a.status}
                  {a.durationSeconds ? ` · ${Math.round(a.durationSeconds / 60)} min` : ""}
                  {a.hasTranscript ? " · transcript indexed" : ""}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setAssets((prev) => prev.filter((item) => item.id !== a.id))}
                className="font-bold text-red-600 hover:underline"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">{error}</p>
      )}

      {statusNote && (
        <div className="space-y-2 rounded-xl bg-[rgb(var(--surface-muted))] px-3 py-2 text-xs text-ink">
          <p>{statusNote}</p>
          {busy && progressPct > 0 && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-300 dark:bg-neutral-700">
              <div className="h-full bg-gold transition-all" style={{ width: `${progressPct}%` }} />
            </div>
          )}
          {stageLog.length > 0 && (
            <ul className="space-y-0.5 text-[11px] text-ink-500">
              {stageLog.slice(-4).map((s, idx) => (
                <li key={idx}>• {s.label}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <button
        type="button"
        disabled={busy || assets.length === 0}
        onClick={handleGenerate}
        className="w-full rounded-2xl bg-gold py-3 text-sm font-bold text-ink disabled:opacity-50"
      >
        {busy ? "Generating course draft..." : "Generate Course Draft"}
      </button>
    </div>
  );
}
