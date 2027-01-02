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
  const [assetIds, setAssetIds] = useState<string[]>([]);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const headers = (): Record<string, string> => ({
    "Content-Type": "application/json",
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  });

  useEffect(() => {
    fetch(`${apiBase}/v1/learn-studio/video-studio/config`, { headers: headers() })
      .then((r) => r.json())
      .then((d) => setConfig(d as VideoStudioConfig))
      .catch(() => setConfig(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, authToken]);

  async function registerYouTube() {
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
      setAssetIds((prev) => [...prev, data.asset.id]);
      setStatusNote(`Added YouTube video (${data.chunkCount} transcript chunks indexed).`);
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : "Failed to add YouTube video.");
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(file: File | null) {
    if (!file) return;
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

      await fetch(`${apiBase}/v1/learn-studio/video-studio/uploads/${session.assetId}/finalize`, {
        method: "POST",
        headers: headers(),
      });

      if (transcriptText.trim()) {
        await fetch(`${apiBase}/v1/learn-studio/video-studio/uploads/${session.assetId}/captions`, {
          method: "POST",
          headers: headers(),
          body: JSON.stringify({ transcript: transcriptText, format: "auto" }),
        });
      }

      setAssetIds((prev) => [...prev, session.assetId]);
      setStatusNote(`Uploaded "${file.name}" via ${session.provider}.`);
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function generateCourseDraft() {
    if (!assetIds.length) {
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
          assetIds,
          wait: true,
          options: { title: title || undefined },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Could not generate course draft.");
      setStatusNote("Course draft is ready for review.");
      if (data.courseId) onCourseDraftReady?.(data.courseId);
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
              disabled={busy || !youtubeUrl.trim()}
              onClick={registerYouTube}
              className="rounded-xl bg-neutral-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              Add link
            </button>
          </div>
        ) : (
          <label className="block cursor-pointer rounded-xl border border-dashed border-neutral-300 p-4 text-center text-xs text-neutral-600 hover:bg-neutral-50">
            <span className="font-semibold text-neutral-900">Choose video file</span>{" "}
            <span>(routed to {config?.activeMediaProvider ?? "active provider"}, max {config?.maxVideoMinutesPerJob ?? 120} min)</span>
            <input
              type="file"
              accept="video/*"
              className="sr-only"
              disabled={busy}
              onChange={(e) => handleFileUpload(e.target.files?.[0] ?? null)}
            />
          </label>
        )}
      </div>

      {assetIds.length > 0 && (
        <p className="text-xs font-semibold text-emerald-700">
          {assetIds.length} video asset{assetIds.length === 1 ? "" : "s"} ready for course drafting.
        </p>
      )}

      {statusNote && (
        <p className="rounded-xl bg-neutral-100 px-3 py-2 text-xs text-neutral-700">{statusNote}</p>
      )}

      <button
        type="button"
        disabled={busy || assetIds.length === 0}
        onClick={generateCourseDraft}
        className="w-full rounded-xl bg-amber-500 py-2.5 text-sm font-bold text-white hover:bg-amber-600 disabled:opacity-50"
      >
        {busy ? "Working..." : "Generate Course Draft"}
      </button>
    </div>
  );
}
