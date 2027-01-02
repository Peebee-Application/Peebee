"use client";

import type { LearnStudioCourseDetail } from "@peebee/shared";
import { ChapterEditorModal, type StudioChapterLesson } from "@peebee/shared/course-studio";
import { VideoChapterPlayer, type VideoChapterPlayback } from "@peebee/shared/video-chapter-player";
import { useEffect, useMemo, useState } from "react";
import { learnCourseStudioAdapter } from "../../lib/course-studio-adapter";

export function CourseVideoChaptersDialog({
  course,
  onClose,
  onUpdated,
}: {
  course: LearnStudioCourseDetail;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const chapters = useMemo<StudioChapterLesson[]>(() => {
    return course.modules
      .flatMap((m) => m.lessons)
      .filter((l) => Boolean(l.sourceAssetId))
      .map((l) => ({
        id: l.id,
        courseId: course.id,
        title: l.title,
        sourceAssetId: String(l.sourceAssetId),
        startSeconds: l.startSeconds ?? 0,
        endSeconds: l.endSeconds ?? null,
        summary: l.content?.studyNotes || undefined,
        transcriptSlice: l.transcriptSlice,
      }));
  }, [course]);

  const [selectedId, setSelectedId] = useState<string>(chapters[0]?.id ?? "");
  const [playback, setPlayback] = useState<VideoChapterPlayback | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<StudioChapterLesson | null>(null);

  const selected = chapters.find((c) => c.id === selectedId) ?? chapters[0] ?? null;

  useEffect(() => {
    if (!selected) return;
    let active = true;
    setPlayback(null);
    setError(null);
    learnCourseStudioAdapter
      .getLessonVideoPlayback(selected.id)
      .then((res) => {
        if (active) setPlayback(res.playback);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Could not load video playback.");
      });
    return () => {
      active = false;
    };
  }, [selected]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Course video chapters"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center"
    >
      <div className="max-h-[90dvh] w-full max-w-3xl space-y-4 overflow-y-auto rounded-3xl bg-[rgb(var(--surface-base))] p-4 shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-ink">Video Chapters</h2>
            <p className="text-xs text-ink-500">Virtual segments — watch or switch to Read &amp; Quiz (low data).</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-[rgb(var(--surface-muted))] px-3 py-1 text-xs font-bold text-ink"
          >
            Close
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {chapters.map((ch, idx) => (
            <button
              key={ch.id}
              type="button"
              onClick={() => setSelectedId(ch.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                selected?.id === ch.id
                  ? "bg-gold text-ink-gold"
                  : "bg-[rgb(var(--surface-muted))] text-ink-500 hover:text-ink"
              }`}
            >
              {idx + 1}. {ch.title.slice(0, 32)}
            </button>
          ))}
        </div>

        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p>}

        {playback && selected && (
          <VideoChapterPlayer
            playback={playback}
            title={selected.title}
            summary={selected.summary}
          />
        )}

        {course.isOwner && selected && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setEditing(selected)}
              className="rounded-xl border border-[var(--border-faint)] px-3 py-1.5 text-xs font-bold text-ink"
            >
              Edit chapter timestamps
            </button>
          </div>
        )}

        {editing && (
          <ChapterEditorModal
            adapter={learnCourseStudioAdapter}
            lesson={editing}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              onUpdated();
            }}
          />
        )}
      </div>
    </div>
  );
}
