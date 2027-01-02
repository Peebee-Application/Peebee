"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Minus,
  Pencil,
  Plus,
  Subtitles,
  X,
} from "lucide-react";
import {
  VideoChapterPlayer,
  type ChapterTranscriptChunk,
  type VideoChapterPlayback,
} from "../VideoChapterPlayer";
import type { CourseStudioAdapter, StudioChapterLesson } from "./types";
import {
  StudioCard,
  StudioObsidianSurface,
  StudioToggle,
  formatMMSS,
} from "./studio-ui";

/**
 * Virtual Chaptering Editor (Screen 07 — Desktop & Mobile, Light & Dark).
 * Matches the Peebee Learn Course Studio mockups:
 * - Video chapter preview with Chapter badge
 * - Dual-handle range slider + Start/End -/+ steppers
 * - Obsidian Chapter length readout (00:00 → 12:40)
 * - Read & Quiz (low data) toggle
 * - Right Transcript slice panel ("before X hidden" / "after Y hidden", Saved badge)
 */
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
  const [endSeconds, setEndSeconds] = useState(
    Math.max((lesson.startSeconds ?? 0) + 10, lesson.endSeconds ?? 760),
  );
  const [readQuizMode, setReadQuizMode] = useState(false);
  const [playback, setPlayback] = useState<VideoChapterPlayback | null>(null);
  const [transcriptLines, setTranscriptLines] = useState<ChapterTranscriptChunk[]>(
    lesson.transcriptSlice ?? [],
  );
  const [editingLineIdx, setEditingLineIdx] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    adapter
      .getLessonVideoPlayback(lesson.id)
      .then((res) => {
        if (!active) return;
        setPlayback(res.playback);
        if ((lesson.transcriptSlice?.length ?? 0) === 0 && res.playback.transcriptSlice?.length) {
          setTranscriptLines(res.playback.transcriptSlice);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Could not load chapter playback.");
        }
      });
    return () => {
      active = false;
    };
  }, [adapter, lesson.id, lesson.transcriptSlice]);

  const totalDuration = useMemo(() => {
    const raw =
      playback && "durationSeconds" in playback && typeof playback.durationSeconds === "number"
        ? playback.durationSeconds
        : 0;
    return Math.max(endSeconds + 60, raw, 3600);
  }, [endSeconds, playback]);

  const chapterLength = Math.max(0, endSeconds - startSeconds);
  const startPct = Math.min(100, (startSeconds / totalDuration) * 100);
  const endPct = Math.min(100, (endSeconds / totalDuration) * 100);

  async function save() {
    if (endSeconds <= startSeconds) {
      setError("End time must be greater than start time.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await adapter.saveLessonChapter(lesson.courseId, lesson.id, {
        startSeconds,
        endSeconds,
      });
      setNotice("Saved");
      onSaved?.({ startSeconds: res.startSeconds, endSeconds: res.endSeconds });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save chapter range.");
    } finally {
      setSaving(false);
    }
  }

  const previewPlayback: VideoChapterPlayback | null = playback
    ? {
        ...playback,
        startSeconds,
        endSeconds,
        transcriptSlice: transcriptLines,
      }
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Virtual chaptering editor"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 sm:p-5"
    >
      <div className="max-h-[92dvh] w-full max-w-5xl space-y-4 overflow-y-auto rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--color-cream))] p-4 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-gold">
              Virtual chaptering
            </p>
            <h3 className="text-lg font-black text-ink">{lesson.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chapter editor"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink hover:bg-[rgb(var(--surface-muted))]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Player + Range Slider + Start/End Steppers + Length + Read & Quiz */}
          <div className="space-y-4 lg:col-span-7">
            {previewPlayback && !readQuizMode ? (
              <div className="overflow-hidden rounded-2xl border border-[var(--border-faint)] bg-[#0A0A0A]">
                <VideoChapterPlayer
                  playback={previewPlayback}
                  title={lesson.title}
                  summary={lesson.summary}
                />
              </div>
            ) : (
              <div className="flex aspect-video flex-col items-center justify-center rounded-2xl border border-[var(--border-faint)] bg-[#0A0A0A] p-6 text-center text-white">
                <BookOpen className="mb-2 h-8 w-8 text-gold" aria-hidden />
                <p className="text-sm font-extrabold">
                  {readQuizMode ? "Read & Quiz (low data) preview" : "Loading chapter preview…"}
                </p>
                <p className="mt-1 text-xs text-white/60">
                  {formatMMSS(startSeconds)} → {formatMMSS(endSeconds)}
                </p>
              </div>
            )}

            <StudioCard className="space-y-4 p-4">
              {/* Dual-handle visual range track */}
              <div className="space-y-2">
                <div className="relative h-6 flex items-center">
                  <div className="h-2 w-full rounded-full bg-[rgb(var(--surface-muted))]" />
                  <div
                    className="absolute h-2 rounded-full bg-gold"
                    style={{
                      left: `${startPct}%`,
                      width: `${Math.max(2, endPct - startPct)}%`,
                    }}
                  />
                  <input
                    type="range"
                    aria-label="Chapter start time"
                    min={0}
                    max={Math.max(1, endSeconds - 5)}
                    value={startSeconds}
                    onChange={(e) => setStartSeconds(Math.min(endSeconds - 5, Number(e.target.value)))}
                    className="pointer-events-auto absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                  <div
                    className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 rounded-full border-2 border-gold bg-white shadow"
                    style={{ left: `${startPct}%` }}
                  />
                  <div
                    className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 rounded-full border-2 border-gold bg-white shadow"
                    style={{ left: `${endPct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] font-semibold tabular-nums text-ink-500">
                  <span>0:00</span>
                  <span>{formatMMSS(totalDuration / 2)}</span>
                  <span>{formatMMSS(totalDuration)}</span>
                </div>
              </div>

              {/* Start / End steppers */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-ink-500">Start</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setStartSeconds((s) => Math.max(0, s - 5))}
                      aria-label="Decrease start by 5 seconds"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink hover:border-gold"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <input
                      type="text"
                      readOnly
                      value={formatMMSS(startSeconds)}
                      className="h-10 min-w-0 flex-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] text-center text-sm font-extrabold tabular-nums text-ink"
                    />
                    <button
                      type="button"
                      onClick={() => setStartSeconds((s) => Math.min(endSeconds - 5, s + 5))}
                      aria-label="Increase start by 5 seconds"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink hover:border-gold"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-ink-500">End</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEndSeconds((e) => Math.max(startSeconds + 5, e - 5))}
                      aria-label="Decrease end by 5 seconds"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink hover:border-gold"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <input
                      type="text"
                      readOnly
                      value={formatMMSS(endSeconds)}
                      className="h-10 min-w-0 flex-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] text-center text-sm font-extrabold tabular-nums text-ink"
                    />
                    <button
                      type="button"
                      onClick={() => setEndSeconds((e) => Math.min(totalDuration, e + 5))}
                      aria-label="Increase end by 5 seconds"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink hover:border-gold"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Obsidian Chapter Length Readout */}
              <StudioObsidianSurface className="flex items-center justify-between px-4 py-3">
                <span className="text-xs font-semibold text-white/70">Chapter length</span>
                <span className="text-base font-black tabular-nums text-[#E6C554]">
                  00:00 → {formatMMSS(chapterLength)}
                </span>
              </StudioObsidianSurface>

              {/* Read & Quiz (low data) toggle */}
              <div className="flex items-center justify-between rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/60 px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-sm font-bold text-ink">
                  <BookOpen className="h-4 w-4 text-gold" aria-hidden />
                  <span>Read &amp; Quiz (low data)</span>
                </div>
                <StudioToggle
                  checked={readQuizMode}
                  onChange={setReadQuizMode}
                  ariaLabel="Toggle Read & Quiz low data preview"
                />
              </div>
            </StudioCard>
          </div>

          {/* Right: Transcript Slice Panel */}
          <StudioCard className="flex flex-col space-y-3 p-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Subtitles className="h-4 w-4 shrink-0 text-gold" aria-hidden />
                <h4 className="text-sm font-extrabold text-ink">Transcript</h4>
                <span className="truncate rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-ink-500">
                  {formatMMSS(startSeconds)} – {formatMMSS(endSeconds)}
                </span>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" aria-hidden />
                <span>{notice ?? "Saved"}</span>
              </span>
            </div>

            <div className="flex items-center gap-2 text-[11px] font-semibold text-ink-500">
              <span className="h-px flex-1 border-t border-dashed border-[var(--border-faint)]" />
              <span>before {formatMMSS(startSeconds)} hidden</span>
              <span className="h-px flex-1 border-t border-dashed border-[var(--border-faint)]" />
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto pr-1">
              {transcriptLines.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--border-faint)] p-4 text-center text-xs text-ink-500">
                  No transcript lines inside this range yet. Upload a .vtt/.srt file or paste notes in From Videos.
                </p>
              ) : (
                transcriptLines.map((line, idx) => {
                  const isEditing = editingLineIdx === idx;
                  return (
                    <div
                      key={idx}
                      className={`flex items-start gap-2.5 rounded-xl border p-2.5 transition ${
                        isEditing
                          ? "border-gold bg-gold/10"
                          : "border-transparent hover:border-[var(--border-faint)] hover:bg-[rgb(var(--surface-muted))]/55"
                      }`}
                    >
                      <span className="mt-0.5 shrink-0 font-mono text-[11px] font-bold tabular-nums text-gold">
                        {formatMMSS(line.startSeconds)}
                      </span>
                      {isEditing ? (
                        <textarea
                          rows={2}
                          value={line.text}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTranscriptLines((prev) =>
                              prev.map((l, i) => (i === idx ? { ...l, text: val } : l)),
                            );
                          }}
                          className="min-w-0 flex-1 rounded-lg border border-gold/50 bg-[rgb(var(--surface-input))] p-1.5 text-xs text-ink outline-none"
                        />
                      ) : (
                        <p className="min-w-0 flex-1 text-xs leading-relaxed text-ink">{line.text}</p>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditingLineIdx(isEditing ? null : idx)}
                        aria-label={isEditing ? "Finish editing line" : "Edit transcript line"}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500 hover:border-gold hover:text-ink"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center gap-2 text-[11px] font-semibold text-ink-500">
              <span className="h-px flex-1 border-t border-dashed border-[var(--border-faint)]" />
              <span>after {formatMMSS(endSeconds)} hidden</span>
              <span className="h-px flex-1 border-t border-dashed border-[var(--border-faint)]" />
            </div>
          </StudioCard>
        </div>

        {error && (
          <p className="rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs font-semibold text-ink">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-faint)] pt-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-5 text-sm font-bold text-ink"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className="inline-flex min-h-11 items-center rounded-xl bg-gold px-6 text-sm font-extrabold text-[#0A0A0A] disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save chapter"}
          </button>
        </div>
      </div>
    </div>
  );
}
