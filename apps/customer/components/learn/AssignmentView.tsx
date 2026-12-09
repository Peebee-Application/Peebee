"use client";

import type { LearnerLessonDetail } from "@peebee/shared";
import { CheckCircle2, Clock, FileCheck2, Link2, Paperclip, Pause, Play, Upload, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";

const when = (iso: string) =>
  new Date(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`).toLocaleString("en-UG", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const SPEEDS = [1, 1.25, 1.5, 2];

/** Optional compact tutor voice brief when an assignment lesson has audio media attached. */
function OptionalVoiceBrief({ lessonId }: { lessonId: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    let cancelled = false;
    api
      .learnLessonMediaUrl(lessonId)
      .then((res) => !cancelled && setUrl(res.url))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [lessonId]);

  if (!url) return null;

  function toggle() {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) void a.play();
    else a.pause();
  }

  function nextSpeed() {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  }

  return (
    <div className="flex items-center gap-3 rounded-2xl bg-[rgb(var(--color-cream-100))] px-3 py-2.5">
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause voice brief" : "Play voice brief"}
        className="ph-icon-chip is-gold !h-10 !w-10 !min-w-[40px] !basis-10"
      >
        {playing ? <Pause size={17} aria-hidden /> : <Play size={17} className="translate-x-0.5" aria-hidden />}
      </button>
      <div className="min-w-0 flex-1">
        <strong className="block truncate text-sm font-bold text-ink">
          Voice brief <span className="font-normal text-ink-500">(optional)</span>
        </strong>
        <small className="block text-xs text-ink-500">Tutor audio instructions</small>
      </div>
      <button type="button" onClick={nextSpeed} className="ln-pill-soft">
        {speed}×
      </button>
    </div>
  );
}

/**
 * Assignment screen: instructions (with optional tutor voice brief),
 * submission via written response or file attachment/link, and main BottomNav primary CTA.
 */
export function AssignmentView({
  lesson,
  onChanged,
  onClose,
}: {
  lesson: LearnerLessonDetail;
  onChanged: () => void;
  onClose?: () => void;
}) {
  const a = lesson.assignment!;
  const sub = a.submission;
  const [mode, setMode] = useState<"response" | "attachment">(() => (sub?.link && !sub.body ? "attachment" : "response"));
  const [body, setBody] = useState(sub?.body ?? "");
  const [link, setLink] = useState(sub?.link ?? "");
  const [attachedFileName, setAttachedFileName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(!sub);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const graded = sub?.status === "graded";
  const percent = graded && sub!.score !== null ? Math.round((sub!.score / a.maxPoints) * 100) : null;
  const passed = percent !== null && percent >= a.passPercent;

  async function onPickFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const res = await api.learnUploadSubmissionAttachment(lesson.id, file);
      setLink(res.url);
      setAttachedFileName(res.fileName);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  const submit = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await api.learnSubmitWork(lesson.id, { body, link });
      setEditing(false);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [lesson.id, body, link, onChanged]);

  const navAction = useMemo(() => {
    if (editing) {
      return {
        tone: "gold" as const,
        label: busy ? "Sending…" : sub ? "Hand in again" : "Hand in work",
        sublabel: `${a.maxPoints} pts${a.dueAt ? ` · Due ${when(a.dueAt)}` : ""}`,
        disabled: busy || uploading || (!body.trim() && !link.trim()),
        busy: busy || uploading,
        onClick: (): void => {
          void submit();
        },
      };
    }
    if (sub && onClose) {
      return {
        tone: "gold" as const,
        label: "Close session",
        sublabel: graded && percent !== null ? `${sub.score}/${a.maxPoints} · ${percent}%` : "Back to course",
        onClick: (): void => {
          onClose();
        },
      };
    }
    return null;
  }, [editing, busy, uploading, sub, graded, percent, a.maxPoints, a.dueAt, body, link, submit, onClose]);

  useRegisterNavPrimaryAction(navAction, 20);

  return (
    <div className="flex flex-col gap-5">
      <div className="ln-card">
        <div className="flex items-center justify-between gap-2">
          <strong className="text-base font-bold text-ink">Instructions</strong>
          <span className="ln-pill-soft">
            {a.maxPoints} pts · pass {a.passPercent}%
          </span>
        </div>
        {a.dueAt && <p className="text-xs font-semibold text-ink-500">Due {when(a.dueAt)}</p>}
        {lesson.body && <article className="whitespace-pre-line text-sm leading-relaxed text-ink">{lesson.body}</article>}
        {lesson.hasMedia && <OptionalVoiceBrief lessonId={lesson.id} />}
      </div>

      {graded && (
        <section
          className={`ln-alert-row ${passed ? "!border-[rgb(var(--color-green)/0.45)]" : ""}`}
          aria-label="Your mark"
        >
          <span className={`ph-icon-chip ${passed ? "is-green" : ""}`}>
            <CheckCircle2 size={20} aria-hidden />
          </span>
          <div className="ln-alert-copy">
            <strong>
              {sub!.score}/{a.maxPoints} · {percent}% {passed ? "· Passed" : "· Not yet at pass mark"}
            </strong>
            {sub!.feedback && <small className="whitespace-pre-line">{sub!.feedback}</small>}
          </div>
        </section>
      )}

      {sub && !graded && (
        <div className="ln-alert-row is-quiet">
          <span className="ph-icon-chip">
            <Clock size={20} aria-hidden />
          </span>
          <div className="ln-alert-copy">
            <strong>Handed in {when(sub.submittedAt)}</strong>
            <small>Your tutor will mark it and share feedback here.</small>
          </div>
        </div>
      )}

      {editing ? (
        <div className="ln-card">
          <div className="flex items-center justify-between gap-2">
            <strong className="text-base font-bold text-ink">Your submission</strong>
            {sub && (
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="text-xs font-bold text-ink-500"
              >
                Cancel
              </button>
            )}
          </div>

          <div role="tablist" aria-label="Submission type" className="ln-seg-track is-equal">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "response"}
              onClick={() => setMode("response")}
              className={`ln-seg-tab ${mode === "response" ? "is-on" : ""}`}
            >
              Written response
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "attachment"}
              onClick={() => setMode("attachment")}
              className={`ln-seg-tab ${mode === "attachment" ? "is-on" : ""}`}
            >
              <Paperclip size={15} aria-hidden /> Attachment
            </button>
          </div>

          {mode === "response" ? (
            <>
              <div className="field-box ln-field !items-start">
                <textarea
                  id="work"
                  rows={7}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  aria-label="Your written answer"
                  placeholder="Write your answer here…"
                />
              </div>
              {link && (
                <div className="flex items-center justify-between gap-2 rounded-2xl bg-[rgb(var(--color-cream-100))] px-3.5 py-2.5 text-xs font-semibold text-ink">
                  <span className="flex min-w-0 items-center gap-2 truncate">
                    <FileCheck2 size={15} className="shrink-0 text-gold" aria-hidden />
                    <span className="truncate">{attachedFileName || link}</span>
                  </span>
                  <button
                    type="button"
                    aria-label="Remove attachment"
                    onClick={() => {
                      setLink("");
                      setAttachedFileName(null);
                    }}
                    className="shrink-0 text-ink-500"
                  >
                    <X size={15} />
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
                className="sr-only"
                onChange={(e) => {
                  void onPickFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="ln-upload-zone w-full text-left disabled:opacity-60"
              >
                <span className="ph-icon-chip">
                  <Upload size={20} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <strong className="block text-sm font-bold text-ink">
                    {uploading ? "Uploading attachment…" : attachedFileName ? attachedFileName : "Attach PDF, photo, or sheet"}
                  </strong>
                  <small className="block text-xs text-ink-500">
                    {attachedFileName ? "Tap to replace file (up to 15 MB)" : "Tap to choose file from device (up to 15 MB)"}
                  </small>
                </span>
              </button>

              <div className="field-box ln-field !min-h-[48px]">
                <Link2 size={17} className="shrink-0 text-ink-500" aria-hidden />
                <input
                  id="work-link"
                  type="url"
                  inputMode="url"
                  value={link}
                  onChange={(e) => {
                    setLink(e.target.value);
                    setAttachedFileName(null);
                  }}
                  aria-label="Link to your work"
                  placeholder="Or paste an https:// link to your work…"
                />
              </div>

              <div className="field-box ln-field !items-start">
                <textarea
                  rows={3}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  aria-label="Optional written notes"
                  placeholder="Add optional written notes…"
                />
              </div>
            </>
          )}

          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        </div>
      ) : sub ? (
        <section className="ln-card">
          <strong className="text-sm font-bold text-ink-500">What you handed in</strong>
          {sub.body && <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{sub.body}</p>}
          {sub.link && (
            <a href={sub.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-bold text-gold underline">
              <Paperclip size={15} aria-hidden /> Open submitted attachment
            </a>
          )}
          {a.open && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="ph-secondary mt-1 !min-h-[46px] !text-sm"
            >
              Resubmit
            </button>
          )}
          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        </section>
      ) : (
        <p className="ph-empty text-sm text-ink-500">The deadline for this assignment has passed.</p>
      )}
    </div>
  );
}
