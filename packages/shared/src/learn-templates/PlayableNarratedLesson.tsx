"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Info,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";
import type {
  NarratedSegment,
  PlayableNarratedLessonData,
  TemplateEvidenceEvent,
} from "./types.js";

export interface PlayableNarratedLessonProps {
  data: PlayableNarratedLessonData;
  blockId?: string;
  attemptId?: string;
  onEvidence?: (event: TemplateEvidenceEvent) => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

export const PlayableNarratedLesson: React.FC<PlayableNarratedLessonProps> = ({
  data,
  blockId = "block-narrated-01",
  attemptId = "local-attempt",
  onEvidence,
}) => {
  const segments = data.segments;
  const totalSec = useMemo(
    () =>
      Math.max(
        1,
        data.totalDurationSec ||
          segments.reduce((acc, s) => Math.max(acc, s.endSec), 0) ||
          segments.length * 12,
      ),
    [data.totalDurationSec, segments],
  );

  const [currentSec, setCurrentSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.25 | 1.5>(1);
  const [mobilePanel, setMobilePanel] = useState<"chapters" | "transcript" | "notes">("chapters");
  const [visitedIds, setVisitedIds] = useState<string[]>(() => (segments[0] ? [segments[0].id] : []));
  const [checkpointAnswers, setCheckpointAnswers] = useState<Record<string, string>>({});
  const [activeCheckpointSegId, setActiveCheckpointSegId] = useState<string | null>(null);
  const [privateNote, setPrivateNote] = useState("");
  const [markedStudied, setMarkedStudied] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hasRealAudio = Boolean(data.audioUrl);

  const activeSegmentIndex = useMemo(() => {
    const idx = segments.findIndex((s) => currentSec >= s.startSec && currentSec < s.endSec);
    if (idx !== -1) return idx;
    return currentSec >= totalSec ? Math.max(0, segments.length - 1) : 0;
  }, [currentSec, segments, totalSec]);

  const activeSegment: NarratedSegment | undefined = segments[activeSegmentIndex];

  const emitEvidence = useCallback(
    (stage: TemplateEvidenceEvent["stage"], payload?: Record<string, unknown>) => {
      onEvidence?.({
        eventId: `${blockId}-${stage}-${Date.now()}`,
        attemptId,
        blockId,
        templateId: "playable_narrated_lesson",
        templateVersion: "1.0.0",
        stage,
        timestamp: new Date().toISOString(),
        privacyScope: "learner_private",
        progressAnchor: activeSegment?.id,
        payload,
      });
    },
    [activeSegment?.id, attemptId, blockId, onEvidence],
  );

  useEffect(() => {
    emitEvidence("visited", { totalSegments: segments.length });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blockId]);

  useEffect(() => {
    if (!activeSegment) return;
    setVisitedIds((prev) => (prev.includes(activeSegment.id) ? prev : [...prev, activeSegment.id]));
  }, [activeSegment]);

  // Caption-driven playback timer when no audio file is attached (or offline)
  useEffect(() => {
    if (!isPlaying || hasRealAudio) return;
    const tickMs = 250;
    const timer = window.setInterval(() => {
      setCurrentSec((prev) => {
        const next = Math.min(totalSec, prev + (tickMs / 1000) * playbackRate);
        const seg = segments.find((s) => prev < s.endSec && next >= s.endSec);
        if (seg?.checkpoint && !checkpointAnswers[seg.checkpoint.id]) {
          setIsPlaying(false);
          setActiveCheckpointSegId(seg.id);
          return seg.endSec - 0.1;
        }
        if (next >= totalSec) {
          setIsPlaying(false);
          return totalSec;
        }
        return next;
      });
    }, tickMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, hasRealAudio, playbackRate, totalSec, segments, checkpointAnswers]);

  // Sync optional real <audio> element when present
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !hasRealAudio) return;
    audio.muted = muted;
    audio.playbackRate = playbackRate;
    if (isPlaying) {
      audio.play().catch(() => setIsPlaying(false));
    } else {
      audio.pause();
    }
  }, [isPlaying, muted, playbackRate, hasRealAudio]);

  const seekTo = (sec: number) => {
    const clamped = Math.max(0, Math.min(totalSec, sec));
    setCurrentSec(clamped);
    setActiveCheckpointSegId(null);
    if (audioRef.current && hasRealAudio) {
      audioRef.current.currentTime = clamped;
    }
  };

  const jumpToSegment = (index: number) => {
    const seg = segments[index];
    if (!seg) return;
    seekTo(seg.startSec);
    emitEvidence("interacted", { action: "jump_chapter", segmentId: seg.id });
  };

  const togglePlay = () => {
    if (currentSec >= totalSec) {
      seekTo(0);
    }
    setActiveCheckpointSegId(null);
    setIsPlaying((p) => !p);
    emitEvidence("interacted", { action: isPlaying ? "pause" : "play", timeSec: Math.round(currentSec) });
  };

  const handleAnswerCheckpoint = (checkpointId: string, optionId: string) => {
    setCheckpointAnswers((prev) => ({ ...prev, [checkpointId]: optionId }));
    emitEvidence("interacted", { action: "checkpoint_answer", checkpointId, optionId });
  };

  const handleMarkStudied = () => {
    setMarkedStudied(true);
    emitEvidence("studied", {
      visitedSegments: visitedIds.length,
      totalSegments: segments.length,
      completedCheckpoints: Object.keys(checkpointAnswers).length,
    });
  };

  const progressPct = Math.min(100, Math.max(0, (currentSec / totalSec) * 100));
  const checkpointSeg = activeCheckpointSegId
    ? segments.find((s) => s.id === activeCheckpointSegId)
    : activeSegment?.checkpoint
      ? activeSegment
      : undefined;

  const showImage =
    Boolean(activeSegment?.imageUrl) && !failedImages[activeSegment?.id ?? ""];

  return (
    <section
      aria-label={data.title}
      className="pb-tpl-shell w-full text-[rgb(var(--color-ink,10_10_10))]"
    >
      {hasRealAudio && data.audioUrl && (
        <audio
          ref={audioRef}
          src={data.audioUrl}
          onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
          onEnded={() => setIsPlaying(false)}
          className="hidden"
        />
      )}

      {/* Header bar */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
              01 · Narrated Lesson
            </span>
            <span className="text-xs font-semibold text-[rgb(var(--color-ink-500,92_102_112))]">
              {visitedIds.length}/{segments.length} chapters explored
            </span>
          </div>
          <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">{data.title}</h2>
          {data.subtitle && (
            <p className="max-w-2xl text-sm leading-relaxed text-[rgb(var(--color-ink-500,92_102_112))]">
              {data.subtitle}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={handleMarkStudied}
          aria-pressed={markedStudied}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-full border px-4 py-2 text-xs font-extrabold transition ${
            markedStudied
              ? "border-[#1B7A4E] bg-[#1B7A4E]/15 text-[#1B7A4E]"
              : "border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-card,255_255_255))] hover:border-[#C9A227]"
          }`}
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden />
          <span>{markedStudied ? "Marked Studied" : "Mark Studied"}</span>
        </button>
      </div>

      {/* Adaptive 3-breakpoint composition:
          - Phone: vertical player + mobile drawer tabs
          - Tablet (md): player + 2-column chapter/transcript split below
          - Desktop (lg): 3-column [Chapters | Player Center | Transcript & Notes] */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        {/* Desktop Left Rail: Chapters */}
        <aside
          aria-label="Lesson chapters"
          className="hidden rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-3.5 shadow-[var(--shadow-card)] lg:col-span-3 lg:block"
        >
          <div className="mb-2.5 flex items-center justify-between px-1">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
              Chapters
            </h3>
            <span className="font-mono-tabular text-[11px] font-bold text-[rgb(var(--color-ink-500,92_102_112))]">
              {formatClock(totalSec)}
            </span>
          </div>
          <ol className="space-y-1.5">
            {segments.map((seg, idx) => {
              const active = idx === activeSegmentIndex;
              const visited = visitedIds.includes(seg.id);
              return (
                <li key={seg.id}>
                  <button
                    type="button"
                    onClick={() => jumpToSegment(idx)}
                    aria-current={active ? "step" : undefined}
                    className={`w-full rounded-2xl border px-3 py-2.5 text-left transition ${
                      active
                        ? "border-[#C9A227] bg-[#C9A227]/12 font-bold"
                        : "border-transparent hover:bg-[rgb(var(--surface-muted,242_242_242))]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-bold">{seg.chapterTitle}</span>
                      <span className="font-mono-tabular shrink-0 text-[11px] opacity-70">
                        {formatClock(seg.startSec)}
                      </span>
                    </div>
                    {visited && !active && (
                      <div className="mt-0.5 text-[11px] font-semibold text-[#1B7A4E]">Visited</div>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        </aside>

        {/* Center: Visual Player, Caption Overlay, Scrubber & Controls */}
        <div className="space-y-3.5 lg:col-span-6">
          <div className="overflow-hidden rounded-[24px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] shadow-[var(--shadow-card)]">
            {/* 16:10 Media Frame */}
            <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#141414]">
              {showImage && activeSegment?.imageUrl ? (
                <img
                  src={activeSegment.imageUrl}
                  alt={activeSegment.imageAlt}
                  onError={() =>
                    setFailedImages((prev) => ({ ...prev, [activeSegment.id]: true }))
                  }
                  className={`h-full w-full object-cover transition-opacity duration-500 ${
                    isPlaying ? "animate-ken-burns" : ""
                  }`}
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#1C1912] via-[#141414] to-[#26200F] px-6 pb-20 pt-10 text-center text-[#F7F3EE]">
                  <BookOpen className="h-9 w-9 text-[#C9A227]" aria-hidden />
                  <p className="max-w-md text-sm font-extrabold sm:text-base">
                    {activeSegment?.chapterTitle}
                  </p>
                </div>
              )}

              {/* Subtle top chapter pill */}
              <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1 text-[11px] font-bold text-[#F7F3EE] backdrop-blur-sm">
                <span>
                  Chapter {activeSegmentIndex + 1} of {segments.length}
                </span>
                <span aria-hidden>·</span>
                <span className="max-w-[200px] truncate sm:max-w-[280px]">
                  {activeSegment?.chapterTitle}
                </span>
              </div>

              {/* Synced Caption Overlay on Tablet/Desktop */}
              {activeSegment && (
                <div className="hidden sm:block sm:absolute sm:inset-x-0 sm:bottom-0 bg-gradient-to-t from-black/90 via-black/65 to-transparent px-4 pb-3.5 pt-10 text-[#F7F3EE]">
                  <p className="text-[15px] font-semibold leading-snug">
                    {activeSegment.caption}
                  </p>
                </div>
              )}
            </div>

            {/* Dedicated Non-Overlapping Caption Bar on Phone */}
            {activeSegment && (
              <div className="border-t border-white/10 bg-[#141414] px-4 py-3 text-[#F7F3EE] sm:hidden">
                <p className="text-sm font-semibold leading-snug">
                  {activeSegment.caption}
                </p>
              </div>
            )}

            {/* Scrubber & Primary Transport Controls */}
            <div className="space-y-3 p-4">
              {/* Timeline scrubber */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-[rgb(var(--color-ink-500,92_102_112))]">
                  <span className="font-mono-tabular">{formatClock(currentSec)}</span>
                  <span className="text-[11px]">
                    {hasRealAudio ? "Synced audio narration" : "Caption-paced lesson playback"}
                  </span>
                  <span className="font-mono-tabular">{formatClock(totalSec)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={totalSec}
                  step={0.5}
                  value={currentSec}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  aria-label="Lesson playback timeline"
                  className="h-2 w-full cursor-pointer accent-[#C9A227]"
                />
                {/* Chapter markers */}
                <div className="flex gap-1">
                  {segments.map((seg, idx) => (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => jumpToSegment(idx)}
                      aria-label={`Jump to ${seg.chapterTitle}`}
                      className={`h-1.5 flex-1 rounded-full transition ${
                        idx < activeSegmentIndex
                          ? "bg-[#1B7A4E]"
                          : idx === activeSegmentIndex
                            ? "bg-[#C9A227]"
                            : "bg-[rgb(var(--surface-muted,242_242_242))]"
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* Transport buttons — single dominant gold CTA */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => jumpToSegment(Math.max(0, activeSegmentIndex - 1))}
                    disabled={activeSegmentIndex === 0}
                    aria-label="Previous chapter"
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-muted,242_242_242))] disabled:opacity-40"
                  >
                    <ChevronLeft className="h-5 w-5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="inline-flex h-11 min-w-[128px] items-center justify-center gap-2 rounded-full bg-[#C9A227] px-5 text-sm font-extrabold text-[#0A0A0A] shadow-sm transition active:scale-[0.98]"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="h-4 w-4" aria-hidden />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4" aria-hidden />
                        <span>{currentSec >= totalSec ? "Replay" : "Play"}</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToSegment(Math.min(segments.length - 1, activeSegmentIndex + 1))}
                    disabled={activeSegmentIndex === segments.length - 1}
                    aria-label="Next chapter"
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-muted,242_242_242))] disabled:opacity-40"
                  >
                    <ChevronRight className="h-5 w-5" aria-hidden />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setPlaybackRate((r) => (r === 1 ? 1.25 : r === 1.25 ? 1.5 : 1))
                    }
                    aria-label={`Playback speed ${playbackRate}x`}
                    className="h-9 rounded-full border border-[var(--border-faint,rgba(10,10,10,0.1))] px-3 font-mono-tabular text-xs font-extrabold"
                  >
                    {playbackRate}x
                  </button>
                  <button
                    type="button"
                    onClick={() => seekTo(0)}
                    aria-label="Restart lesson"
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-faint,rgba(10,10,10,0.1))]"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden />
                  </button>
                  {hasRealAudio && (
                    <button
                      type="button"
                      onClick={() => setMuted((m) => !m)}
                      aria-label={muted ? "Unmute audio" : "Mute audio"}
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-faint,rgba(10,10,10,0.1))]"
                    >
                      {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                    </button>
                  )}
                </div>
              </div>

              {/* Key point & image attribution */}
              {activeSegment?.keyPoint && (
                <div className="rounded-2xl bg-[rgb(var(--surface-muted,242_242_242))] px-3.5 py-2.5 text-xs leading-relaxed">
                  <span className="font-extrabold text-[#9A7815] dark:text-[#E0B93D]">Key takeaway: </span>
                  <span>{activeSegment.keyPoint}</span>
                </div>
              )}
              {activeSegment?.imageAttribution && (
                <div className="flex items-center gap-1.5 text-[11px] text-[rgb(var(--color-ink-500,92_102_112))]">
                  <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>
                    Source: {activeSegment.imageAttribution}
                    {activeSegment.imageLicense ? ` · ${activeSegment.imageLicense}` : ""}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Interactive Mid-Lesson Checkpoint */}
          {checkpointSeg?.checkpoint && (
            <div className="rounded-[22px] border border-[#C9A227]/45 bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
                  Chapter Checkpoint
                </span>
                <span className="text-[11px] font-semibold text-[rgb(var(--color-ink-500,92_102_112))]">
                  Formative check · Not graded
                </span>
              </div>
              <p className="text-sm font-bold leading-snug">{checkpointSeg.checkpoint.prompt}</p>
              <div className="space-y-2">
                {checkpointSeg.checkpoint.options.map((opt) => {
                  const picked = checkpointAnswers[checkpointSeg.checkpoint!.id] === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleAnswerCheckpoint(checkpointSeg.checkpoint!.id, opt.id)}
                      aria-pressed={picked}
                      className={`w-full rounded-2xl border px-3.5 py-3 text-left text-sm font-semibold transition ${
                        picked
                          ? opt.isCorrect
                            ? "border-[#1B7A4E] bg-[#1B7A4E]/12 text-[#1B7A4E]"
                            : "border-rose-500 bg-rose-500/12 text-rose-600 dark:text-rose-400"
                          : "border-[var(--border-faint,rgba(10,10,10,0.1))] hover:border-[#C9A227]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span>{opt.label}</span>
                        {picked &&
                          (opt.isCorrect ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                          ) : (
                            <XCircle className="h-4 w-4 shrink-0" />
                          ))}
                      </div>
                      {picked && <p className="mt-1.5 text-xs font-normal opacity-90">{opt.feedback}</p>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Phone & Tablet Drawer (uses shared .filter-bar standard) */}
          <div className="space-y-3 lg:hidden">
            <div className="filter-bar" role="tablist" aria-label="Lesson support panels">
              {(
                [
                  { id: "chapters", label: `Chapters (${segments.length})` },
                  { id: "transcript", label: "Transcript" },
                  { id: "notes", label: "Private Notes" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={mobilePanel === tab.id}
                  onClick={() => setMobilePanel(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {mobilePanel === "chapters" && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {segments.map((seg, idx) => {
                  const active = idx === activeSegmentIndex;
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => jumpToSegment(idx)}
                      className={`rounded-2xl border p-3 text-left transition ${
                        active
                          ? "border-[#C9A227] bg-[#C9A227]/12"
                          : "border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-bold">
                        <span>{seg.chapterTitle}</span>
                        <span className="font-mono-tabular opacity-70">{formatClock(seg.startSec)}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-[rgb(var(--color-ink-500,92_102_112))]">
                        {seg.caption}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            {mobilePanel === "transcript" && (
              <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 space-y-3">
                {segments.map((seg, idx) => (
                  <div
                    key={seg.id}
                    className={`rounded-xl p-2.5 text-sm leading-relaxed ${
                      idx === activeSegmentIndex
                        ? "bg-[#C9A227]/12 font-medium"
                        : "text-[rgb(var(--color-ink-500,92_102_112))]"
                    }`}
                  >
                    <div className="mb-1 text-xs font-extrabold">{seg.chapterTitle}</div>
                    <p>{seg.script}</p>
                  </div>
                ))}
              </div>
            )}

            {mobilePanel === "notes" && (
              <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 space-y-2">
                <label htmlFor={`${blockId}-mobile-notes`} className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
                  Private Study Notes (only visible to you)
                </label>
                <div className="field-box rounded-2xl border border-[var(--border-faint,rgba(10,10,10,0.12))] p-3">
                  <textarea
                    id={`${blockId}-mobile-notes`}
                    rows={4}
                    value={privateNote}
                    onChange={(e) => setPrivateNote(e.target.value)}
                    placeholder="Jot down key dates, questions, or ideas from this chapter..."
                    className="w-full resize-none text-sm outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Desktop Right Rail: Synced Transcript & Private Study Notes */}
        <aside
          aria-label="Transcript and private notes"
          className="hidden space-y-3.5 lg:col-span-3 lg:block"
        >
          <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)] space-y-3">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#C9A227]" aria-hidden />
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
                Synced Transcript
              </h3>
            </div>
            <div className="max-h-[300px] space-y-2.5 overflow-y-auto studio-scroll pr-1">
              {segments.map((seg, idx) => (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => jumpToSegment(idx)}
                  className={`w-full rounded-xl p-2.5 text-left text-xs leading-relaxed transition ${
                    idx === activeSegmentIndex
                      ? "bg-[#C9A227]/14 font-semibold"
                      : "text-[rgb(var(--color-ink-500,92_102_112))] hover:bg-[rgb(var(--surface-muted,242_242_242))]"
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between text-[11px] font-extrabold">
                    <span>{seg.chapterTitle}</span>
                    <span className="font-mono-tabular">{formatClock(seg.startSec)}</span>
                  </div>
                  <p>{seg.script}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)] space-y-2">
            <label
              htmlFor={`${blockId}-desktop-notes`}
              className="block text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]"
            >
              Private Study Notes
            </label>
            <div className="field-box rounded-2xl border border-[var(--border-faint,rgba(10,10,10,0.12))] p-3">
              <textarea
                id={`${blockId}-desktop-notes`}
                rows={4}
                value={privateNote}
                onChange={(e) => setPrivateNote(e.target.value)}
                placeholder="Your notes stay private to your account..."
                className="w-full resize-none text-xs leading-relaxed outline-none"
              />
            </div>
            <p className="text-[11px] text-[rgb(var(--color-ink-500,92_102_112))]">
              Progress: {Math.round(progressPct)}% · Stored privately
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
};
