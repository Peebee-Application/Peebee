"use client";

import { useEffect, useState } from "react";

type VideoStudioConfig = {
  ready: boolean;
  activeMediaProvider: string;
  paidCourseProviderOverride: string;
  allowYoutubeCuration: boolean;
  maxVideoMinutesPerJob: number;
};

type Mode = "multi_video" | "single_long" | "youtube_embed";
type StagedAsset = { id: string; label: string; provider: string };

export function VideoToCoursePanel({
  apiBase = "",
  authToken,
  onCourseDraftReady,
}: {
  apiBase?: string;
  authToken?: string | null;
  onCourseDraftReady?: (courseId: string) => void;
}) {
  const [config, setConfig] = useState<VideoStudioConfig | null>(null);
  const [mode, setMode] = useState<Mode>("single_long");
  const [title, setTitle] = useState("");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [transcriptText, setTranscriptText] = useState("");
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [assets, setAssets] = useState<StagedAsset[]>([]);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const headers = (): Record<string, string> => ({
    "Content-Type": "application/json",
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  });

  useEffect(() => {
    fetch(`${apiBase}/v1/learn-studio/video-studio/config`, { headers: headers() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        const cfg = d as VideoStudioConfig;
        setConfig(cfg);
        if (!cfg.allowYoutubeCuration) {
          setMode((m) => (m === "youtube_embed" ? "single_long" : m));
        }
      })
      .catch(() => setConfig(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, authToken]);

  async function registerYouTube() {
    if (!rightsConfirmed) {
      setStatusNote("Please confirm you have rights or permission to curate this video.");
      return;
    }
    setBusy(true);
    setStatusNote(null);
    try {
      const res = await fetch(`${apiBase}/v1/learn-studio/video-studio/youtube`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          url: youtubeUrl,
          title: title || "YouTube Course Video",
          transcript: transcriptText || undefined,
          transcriptFormat: "auto",
          rightsConfirmed: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Could not add YouTube link.");
      setAssets((prev) => [...prev, { id: data.asset.id, label: data.asset.title || "YouTube video", provider: "youtube_embed" }]);
      setYoutubeUrl("");
      setStatusNote(`Added YouTube video (${data.chunkCount} transcript chunks indexed).`);
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : "Failed to add YouTube video.");
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(file: File | null) {
    if (!file) return;
    if (!rightsConfirmed) {
      setStatusNote("Please confirm you own or have rights to upload this video first.");
      return;
    }
    setBusy(true);
    setStatusNote("Starting provider upload session...");
    try {
      const startRes = await fetch(`${apiBase}/v1/learn-studio/video-studio/uploads`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          title: title || file.name.replace(/\.[^.]+$/, ""),
          fileSizeBytes: file.size,
          rightsConfirmed: true,
        }),
      });
      const session = await startRes.json();
      if (!startRes.ok) throw new Error(session.message || "Could not start upload.");

      const form = new FormData();
      if (session.upload.fields) {
        for (const [k, v] of Object.entries(session.upload.fields as Record<string, string>)) {
          form.append(k, v);
        }
      }
      form.append("file", file);

      setStatusNote(`Uploading directly to ${session.provider}...`);
      const upRes = await fetch(session.upload.uploadUrl, { method: session.upload.method || "POST", body: form });
      if (!upRes.ok) throw new Error("Direct upload to media provider failed.");

      const finRes = await fetch(`${apiBase}/v1/learn-studio/video-studio/uploads/${session.assetId}/finalize`, {
        method: "POST",
        headers: headers(),
      });
      const finData = await finRes.json().catch(() => ({}));
      if (!finRes.ok) throw new Error(finData.message || "Could not finalize uploaded video.");
      if (finData.asset?.status === "failed") {
        throw new Error(finData.asset.error_message || "Uploaded video failed provider checks.");
      }

      if (transcriptText.trim()) {
        const capRes = await fetch(`${apiBase}/v1/learn-studio/video-studio/uploads/${session.assetId}/captions`, {
          method: "POST",
          headers: headers(),
          body: JSON.stringify({ transcript: transcriptText, format: "auto" }),
        });
        if (!capRes.ok) {
          const capErr = await capRes.json().catch(() => ({}));
          throw new Error(capErr.message || "Video uploaded, but transcript could not be saved.");
        }
      }

      setAssets((prev) => [...prev, { id: session.assetId, label: file.name, provider: session.provider }]);
      setStatusNote(`Uploaded "${file.name}" via ${session.provider}.`);
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function pollJobUntilDone(jobId: string): Promise<string | null> {
    for (let attempt = 0; attempt < 30; attempt++) {
      await new Promise((r) => setTimeout(r, 3000));
      const res = await fetch(`${apiBase}/v1/learn-studio/video-studio/jobs/${encodeURIComponent(jobId)}`, {
        headers: headers(),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const job = data.job;
      if (!job) continue;
      setStatusNote(`Drafting course (${job.stage} · ${job.progressPct}%)...`);
      if (job.status === "completed") return job.courseId ?? null;
      if (job.status === "failed") throw new Error(job.errorMessage || "Video-to-Course job failed.");
    }
    throw new Error("Course generation is still running in the background. Check My Courses shortly.");
  }

  async function generateCourseDraft() {
    if (!assets.length) {
      setStatusNote("Add or upload at least one video first.");
      return;
    }
    setBusy(true);
    setStatusNote("Generating course draft, chapters, quizzes, and final assessment...");
    try {
      const res = await fetch(`${apiBase}/v1/learn-studio/video-studio/jobs`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          mode,
          assetIds: assets.map((a) => a.id),
          wait: true,
          options: { title: title || undefined },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Could not generate course draft.");

      let courseId: string | null = data.courseId ?? null;
      if (res.status === 202 && data.jobId && !courseId) {
        courseId = await pollJobUntilDone(data.jobId);
      }

      setStatusNote("Course draft is ready for review.");
      if (courseId) onCourseDraftReady?.(courseId);
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : "Generation failed.");
    } finally {
      setBusy(false);
    }
  }

  if (config && !config.ready) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        Video-to-Course is awaiting D1 migration <code>0386_learn_video_to_course.sql</code>.
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
      <div>
        <h3 className="text-base font-bold text-neutral-900">From Videos (Video-to-Course)</h3>
        <p className="text-xs text-neutral-500">
          Turn one long recording, multiple clips, or a curated YouTube video into an editable course draft with virtual chapters, quick review quizzes, and a final exam.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["single_long", "Single long video"],
            ["multi_video", "Multi-video clips"],
            ...(config?.allowYoutubeCuration ? ([["youtube_embed", "YouTube link"]] as const) : []),
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMode(key)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
              mode === key ? "bg-neutral-900 text-white" : "border border-neutral-300 text-neutral-700"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Course title (optional — AI suggests one if blank)"
          className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-amber-500"
        />

        <textarea
          rows={4}
          value={transcriptText}
          onChange={(e) => setTranscriptText(e.target.value)}
          placeholder="Optional: paste .vtt, .srt captions, or plain transcript text for higher-precision quizzes"
          className="w-full rounded-xl border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-amber-500"
        />

        <label className="flex items-start gap-2 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700">
          <input
            type="checkbox"
            checked={rightsConfirmed}
            onChange={(e) => setRightsConfirmed(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          <span>I confirm that I own the rights or have explicit permission to use this video content in a Peebee Learn course.</span>
        </label>

        {mode === "youtube_embed" ? (
          <div className="flex gap-2">
            <input
              type="url"
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              className="flex-1 rounded-xl border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-amber-500"
            />
            <button
              type="button"
              disabled={busy || !youtubeUrl.trim() || !rightsConfirmed}
              onClick={registerYouTube}
              className="rounded-xl bg-neutral-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              Add link
            </button>
          </div>
        ) : (
          <label className={`block cursor-pointer rounded-xl border border-dashed border-neutral-300 p-4 text-center text-xs text-neutral-600 ${rightsConfirmed ? "hover:bg-neutral-50" : "opacity-60"}`}>
            <span className="font-semibold text-neutral-900">Choose video file</span>{" "}
            <span>(routed to {config?.activeMediaProvider ?? "active provider"}, max {config?.maxVideoMinutesPerJob ?? 120} min)</span>
            <input
              type="file"
              accept="video/*"
              className="sr-only"
              disabled={busy || !rightsConfirmed}
              onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
            />
          </label>
        )}
      </div>

      {assets.length > 0 && (
        <ul className="space-y-1.5">
          {assets.map((a) => (
            <li key={a.id} className="flex items-center justify-between rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <span className="truncate font-semibold">{a.label} ({a.provider})</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => setAssets((prev) => prev.filter((item) => item.id !== a.id))}
                className="ml-2 font-bold text-emerald-700 hover:underline"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {statusNote && (
        <p className="rounded-xl bg-neutral-100 px-3 py-2 text-xs text-neutral-700">{statusNote}</p>
      )}

      <button
        type="button"
        disabled={busy || assets.length === 0}
        onClick={generateCourseDraft}
        className="w-full rounded-xl bg-amber-500 py-2.5 text-sm font-bold text-white hover:bg-amber-600 disabled:opacity-50"
      >
        {busy ? "Working..." : "Generate Course Draft"}
      </button>
    </div>
  );
}
