"use client";

import type { Announcement, QaQuestion } from "@peebee/shared";
import { BadgeCheck, Megaphone, Trash2 } from "lucide-react";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { homeFont } from "../../../../../components/home/home-font";
import { api, errorMessage } from "../../../../../lib/api";

const ago = (iso: string) => new Date(iso.replace(" ", "T") + "Z").toLocaleDateString("en-UG", { day: "numeric", month: "short" });

function Avatar({ name, teacher }: { name: string; teacher?: boolean }) {
  return (
    <span
      aria-hidden
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${teacher ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink"}`}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Question({ q, onChanged, onError }: { q: QaQuestion; onChanged: () => void; onError: (m: string) => void }) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);

  async function answer() {
    if (reply.trim().length < 2) return;
    setBusy(true);
    try {
      await api.learnAnswer(q.id, reply);
      setReply("");
      onChanged();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="ln-card">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar name={q.askedBy} />
          <div className="min-w-0">
            <strong className="block truncate text-sm font-bold text-ink">{q.askedBy}</strong>
            <small className="block text-xs text-ink-500">{ago(q.createdAt)}</small>
          </div>
        </div>
        {q.canDelete && (
          <button
            type="button"
            aria-label="Delete question"
            onClick={() => window.confirm("Delete this question and its answers?") && api.learnDeleteQuestion(q.id).then(onChanged).catch((e) => onError(errorMessage(e)))}
            className="shrink-0 rounded-full p-2 text-ink-500 hover:text-red-600"
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>

      <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink">{q.body}</p>

      {q.answers.length > 0 && (
        <ul className="flex flex-col gap-3 border-t border-[var(--border-faint)] pt-3">
          {q.answers.map((a) => (
            <li key={a.id} className="flex gap-2.5">
              <Avatar name={a.by} teacher={a.byTeacher} />
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-ink">
                  {a.by}
                  {a.byTeacher && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-gold px-2 py-0.5 text-[10px] font-extrabold text-ink-gold">
                      <BadgeCheck className="h-3 w-3" aria-hidden /> Teacher
                    </span>
                  )}
                  <span className="font-normal text-ink-500">· {ago(a.createdAt)}</span>
                  {a.canDelete && (
                    <button type="button" className="font-semibold text-ink-500 underline" onClick={() => api.learnDeleteAnswer(a.id).then(onChanged).catch((e) => onError(errorMessage(e)))}>
                      Delete
                    </button>
                  )}
                </p>
                <p className="text-sm leading-relaxed text-ink-500">{a.body}</p>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="field-box ln-field !min-h-[48px]">
        <input aria-label="Write an answer" value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Write an answer" maxLength={1500} />
        <button type="button" onClick={answer} disabled={busy || reply.trim().length < 2} className="shrink-0 text-sm font-bold text-gold disabled:opacity-40">
          Reply
        </button>
      </div>
    </li>
  );
}

function Discuss() {
  const { id } = useParams<{ id: string }>();
  const lessonId = useSearchParams().get("lesson") ?? undefined;
  const [questions, setQuestions] = useState<QaQuestion[] | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api.learnQa(id, lessonId).then((r) => setQuestions(r.questions)).catch((e) => setError(errorMessage(e)));
    api.learnAnnouncements(id).then((r) => setAnnouncements(r.announcements)).catch(() => undefined);
  }, [id, lessonId]);

  useEffect(load, [load]);

  async function ask() {
    if (text.trim().length < 3) return;
    setBusy(true);
    setError(null);
    try {
      await api.learnAsk(id, text, lessonId ?? null);
      setText("");
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`ln-page ${homeFont.className}`}>
      <header>
        <h1 className="page-title">{lessonId ? "Questions about this lesson" : "Questions and announcements"}</h1>
      </header>

      {error && (
        <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">
          {error}
        </p>
      )}

      {!lessonId && announcements.length > 0 && (
        <section aria-label="Announcements" className="flex flex-col gap-3">
          {announcements.map((a) => (
            <article key={a.id} className="ln-alert-row !items-start">
              <span className="ph-icon-chip" aria-hidden>
                <Megaphone size={20} />
              </span>
              <div className="ln-alert-copy">
                <strong>{a.title}</strong>
                {a.body && <small className="mt-1 whitespace-pre-line">{a.body}</small>}
                <small className="mt-1.5">{ago(a.createdAt)}</small>
              </div>
            </article>
          ))}
        </section>
      )}

      <section className="ln-card">
        <label htmlFor="ask" className="text-base font-bold text-ink">
          Ask a question
        </label>
        <div className="field-box ln-field !items-start">
          <textarea id="ask" rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={1500} placeholder="What would you like to know?" />
        </div>
        <button type="button" onClick={ask} disabled={busy || text.trim().length < 3} className="ph-primary !min-h-[50px] !text-base disabled:opacity-50">
          {busy ? "Posting…" : "Post question"}
        </button>
      </section>

      <section className="ln-section">
        <h2 className="ln-section-title">Recent questions</h2>
        {questions === null ? (
          <div className="ph-skeleton h-28" />
        ) : questions.length === 0 ? (
          <p className="ln-card text-sm text-ink-500">No questions yet. Be the first to ask.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {questions.map((q) => (
              <Question key={q.id} q={q} onChanged={load} onError={setError} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function DiscussPage() {
  return (
    <Suspense fallback={<div className="ln-page"><div className="ph-skeleton h-28" /></div>}>
      <Discuss />
    </Suspense>
  );
}
