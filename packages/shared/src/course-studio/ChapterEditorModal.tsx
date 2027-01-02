"use client";

import { useEffect, useState } from "react";
import { VideoChapterPlayer, type VideoChapterPlayback } from "../VideoChapterPlayer";
import type { CourseStudioAdapter, StudioChapterLesson } from "./types";

export function ChapterEditorModal({
  adapter,
  lesson,
  onClose,
  onSaved,
}: {
  adapter: CourseStudioAdapter;
  lesson: StudioChapterLesson;
  onClose: () => void;
  onSaved?: (range: { startSeconds: number; endSeconds: number }) => void;
}) {
  const [startSeconds, setStartSeconds] = useState(Math.max(0, lesson.startSeconds ?? 0));
  const [endSeconds, setEndSeconds] = useState(Math.max((lesson.startSeconds ?? 0) + 10, lesson.endSeconds ?? 60));
  const [playback, setPlayback] = useState<VideoChapterPlayback | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    adapter
      .getLessonVideoPlayback(lesson.id)
      .then((res) => {
        if (active) setPlayback(res.playback);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Could not load chapter playback.");
      });
    return () => {
      active = false;
    };
  }, [adapter, lesson.id]);

  async function save() {
    if (endSeconds <= startSeconds) {
      setError("End time must be greater than start time.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adapter.saveLessonChapter(lesson.courseId, lesson.id, { startSeconds, endSeconds });
      setNotice("Chapter timestamps saved.");
      onSaved?.({ startSeconds: res.startSeconds, endSeconds: res.endSeconds });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save chapter range.");
    } finally {
      setSaving(false);
    }
  }

  const previewPlayback: VideoChapterPlayback | null = playback
    ? { ...playback, startSeconds, endSeconds, transcriptSlice: lesson.transcriptSlice ?? playback.transcriptSlice }
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-ink">Edit Virtual Chapter</h3>
            <p className="text-xs text-ink-500">{lesson.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--border-faint)] px-3 py-1 text-xs font-semibold text-ink"
          >
            Close
          </button>
        </div>

        {previewPlayback && (
          <VideoChapterPlayer playback={previewPlayback} title={lesson.title} summary={lesson.summary} />
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-xs font-bold text-ink-500">
            <span>Start (seconds)</span>
            <input
              type="number"
              min={0}
              step={1}
              value={startSeconds}
              onChange={(e) => setStartSeconds(Math.max(0, Number(e.target.value)))}
              className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink"
            />
          </label>
          <label className="block space-y-1 text-xs font-bold text-ink-500">
            <span>End (seconds)</span>
            <input
              type="number"
              min={startSeconds + 1}
              step={1}
              value={endSeconds}
              onChange={(e) => setEndSeconds(Math.max(startSeconds + 1, Number(e.target.value)))}
              className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink"
            />
          </label>
        </div>

        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}
        {notice && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{notice}</p>}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[var(--border-faint)] px-4 py-2 text-xs font-semibold text-ink"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={save}
            className="rounded-xl bg-gold px-5 py-2 text-xs font-bold text-ink disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save chapter range"}
          </button>
        </div>
      </div>
    </div>
  );
}
