"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export type ChapterTranscriptChunk = {
  startSeconds: number;
  endSeconds: number;
  text: string;
};

export type VideoChapterPlayback =
  | {
      kind: "youtube_embed";
      provider: "youtube_embed";
      videoId: string;
      posterUrl?: string | null;
      startSeconds: number | null;
      endSeconds: number | null;
      transcriptSlice?: ChapterTranscriptChunk[];
    }
  | {
      kind: "stream";
      provider: "cloudflare_stream" | "cloudinary";
      hlsUrl?: string;
      mp4Url?: string;
      posterUrl?: string;
      startSeconds: number | null;
      endSeconds: number | null;
      transcriptSlice?: ChapterTranscriptChunk[];
    };

function formatTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * Virtual chaptering player for Peebee Learn.
 * Seeks directly to `startSeconds`, displays a relative progress bar (`00:00`..chapter duration),
 * pauses automatically at `endSeconds` to trigger `onChapterComplete()`, and includes a
 * low-bandwidth "Read & Quiz" toggle that renders the chapter transcript slice.
 */
export function VideoChapterPlayer({
  playback,
  title,
  summary,
  onChapterComplete,
}: {
  playback: VideoChapterPlayback;
  title?: string;
  summary?: string;
  onChapterComplete?: () => void;
}) {
  const [readMode, setReadMode] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [chapterDone, setChapterDone] = useState(false);
  const [playbackError, setPlaybackError] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const completedRef = useRef(false);
  const soughtRef = useRef(false);

  const startSec = Math.max(0, playback.startSeconds ?? 0);
  const endSec = playback.endSeconds !== null && playback.endSeconds > startSec ? playback.endSeconds : null;
  const chapterDuration = endSec !== null ? endSec - startSec : null;

  useEffect(() => {
    completedRef.current = false;
    soughtRef.current = false;
    setChapterDone(false);
    setPlaybackError(false);
    setCurrentTime(0);
    if (videoRef.current && startSec > 0) {
      try {
        videoRef.current.currentTime = startSec;
        soughtRef.current = true;
      } catch {
        /* wait for loadedmetadata / canplay */
      }
    }
  }, [playback, startSec]);

  const relativePct = useMemo(() => {
    if (!chapterDuration || chapterDuration <= 0) return 0;
    return Math.max(0, Math.min(100, (currentTime / chapterDuration) * 100));
  }, [currentTime, chapterDuration]);

  const youtubeSrc = useMemo(() => {
    if (playback.kind !== "youtube_embed") return "";
    const params = new URLSearchParams({
      rel: "0",
      modestbranding: "1",
      start: String(Math.floor(startSec)),
      ...(endSec !== null ? { end: String(Math.ceil(endSec)) } : {}),
      enablejsapi: "1",
    });
    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(playback.videoId)}?${params.toString()}`;
  }, [playback, startSec, endSec]);

  const ensureStartSeek = () => {
    if (!soughtRef.current && videoRef.current && startSec > 0) {
      try {
        videoRef.current.currentTime = startSec;
        soughtRef.current = true;
      } catch {
        /* browser not ready yet */
      }
    }
  };

  const handleTimeUpdate = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.currentTime < startSec) {
      el.currentTime = startSec;
      return;
    }
    setCurrentTime(Math.max(0, el.currentTime - startSec));
    if (endSec !== null && el.currentTime >= endSec) {
      el.pause();
      if (!completedRef.current) {
        completedRef.current = true;
        setChapterDone(true);
        onChapterComplete?.();
      }
    }
  };

  const handleEnded = () => {
    if (!completedRef.current) {
      completedRef.current = true;
      setChapterDone(true);
      onChapterComplete?.();
    }
  };

  const transcript = playback.transcriptSlice ?? [];

  return (
    <div className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-950">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          {title && <p className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">{title}</p>}
          {chapterDuration !== null && (
            <p className="text-xs text-neutral-500">
              Chapter {formatTime(startSec)} – {formatTime(endSec!)} ({formatTime(chapterDuration)})
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setReadMode((v) => !v)}
          className="rounded-full border border-neutral-300 px-3 py-1 text-xs font-semibold text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-900"
        >
          {readMode ? "Watch video" : "Read & Quiz (low data)"}
        </button>
      </div>

      {readMode ? (
        <div className="space-y-3 rounded-xl bg-neutral-50 p-4 text-sm text-neutral-800 dark:bg-neutral-900 dark:text-neutral-200">
          {summary && <p className="font-medium leading-relaxed">{summary}</p>}
          {transcript.length > 0 ? (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {transcript.map((chunk, idx) => (
                <p key={idx} className="leading-relaxed">
                  <span className="mr-2 font-mono text-xs text-neutral-500">{formatTime(chunk.startSeconds)}</span>
                  <span>{chunk.text}</span>
                </p>
              ))}
            </div>
          ) : (
            <p className="text-xs text-neutral-500">No transcript attached to this chapter yet.</p>
          )}
          <button
            type="button"
            onClick={() => {
              setChapterDone(true);
              onChapterComplete?.();
            }}
            className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600"
          >
            Continue to Quick Review Quiz
          </button>
        </div>
      ) : playback.kind === "youtube_embed" ? (
        <div className="space-y-2">
          <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
            <iframe
              src={youtubeSrc}
              title={title ?? "YouTube video lesson"}
              className="h-full w-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setChapterDone(true);
                onChapterComplete?.();
              }}
              className="rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-600"
            >
              Mark chapter watched &amp; take quiz
            </button>
          </div>
        </div>
      ) : playbackError ? (
        <div className="space-y-2 rounded-xl bg-amber-50 p-4 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <p className="font-semibold">This video stream could not play on this browser.</p>
          <p>Switch to Read &amp; Quiz mode to study the transcript and complete this chapter without losing progress.</p>
          <button
            type="button"
            onClick={() => setReadMode(true)}
            className="rounded-lg bg-amber-600 px-3 py-1.5 font-bold text-white"
          >
            Open Read &amp; Quiz
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <video
            ref={videoRef}
            controls
            playsInline
            poster={playback.posterUrl}
            src={playback.mp4Url ?? playback.hlsUrl}
            onLoadedMetadata={ensureStartSeek}
            onCanPlay={ensureStartSeek}
            onError={() => setPlaybackError(true)}
            onTimeUpdate={handleTimeUpdate}
            onEnded={handleEnded}
            className="aspect-video w-full rounded-xl bg-black object-contain"
          />
          {chapterDuration !== null && (
            <div className="space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
                <div className="h-full bg-amber-500 transition-all" style={{ width: `${relativePct}%` }} />
              </div>
              <div className="flex justify-between text-[11px] font-mono text-neutral-500">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(chapterDuration)}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {chapterDone && (
        <div className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
          Chapter complete — finish the Quick Review quiz below to unlock the next lesson.
        </div>
      )}
    </div>
  );
}
