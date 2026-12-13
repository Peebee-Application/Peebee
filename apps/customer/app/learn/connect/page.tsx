"use client";

import type { ConnectCourse, ConnectTopic, LearnerLesson } from "@peebee/shared";
import { BadgeCheck, ChevronRight, MessagesSquare, Plus, Send } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { homeFont } from "../../../components/home/home-font";
import { FilterSearchBar, FilterSearchDock } from "../../../components/learn/FilterSearchBar";
import { api, errorMessage } from "../../../lib/api";
import { Select } from "@peebee/shared/select";

const MAX_CHARS = 1500;

function ago(stamp: string): string {
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(stamp) ? stamp : `${stamp.replace(" ", "T")}Z`);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString("en-UG", { day: "numeric", month: "short" });
}

function TutorBadge() {
  return (
    <span className="inline-flex items-center gap-0.5 rounded-full bg-gold px-2 py-0.5 text-[10px] font-extrabold text-ink-gold">
      <BadgeCheck className="h-3 w-3" aria-hidden /> Tutor
    </span>
  );
}

function Avatar({ name, teacher }: { name: string; teacher: boolean }) {
  return (
    <span
      aria-hidden
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${teacher ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink"}`}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Composer({ courses, initialCourse, onPosted, onCancel }: { courses: ConnectCourse[]; initialCourse: string; onPosted: () => void; onCancel: () => void }) {
  const [courseId, setCourseId] = useState(initialCourse || courses[0]?.id || "");
  const [lessonId, setLessonId] = useState("");
  const [lessons, setLessons] = useState<{ id: string; title: string }[]>([]);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLessonId("");
    setLessons([]);
    if (!courseId) return;
    let cancelled = false;
    api
      .learnCourse(courseId)
      .then((res) => {
        if (cancelled) return;
        const all: LearnerLesson[] = res.course.modules.flatMap((m) => m.lessons);
        setLessons(all.map((l) => ({ id: l.id, title: l.title })));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!courseId || body.trim().length < 3) return setError("Write at least a few words.");
    setBusy(true);
    setError(null);
    try {
      await api.learnAsk(courseId, body.trim(), lessonId || null);
      setBody("");
      onPosted();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="ln-card" aria-label="Ask a question">
      <strong className="text-base font-bold text-ink">Start a discussion</strong>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-xs font-semibold text-ink-500">
          Course
          <div className="field-box ln-field !min-h-[48px]">
            <Select sizing="stretch" aria-label="Course" value={courseId} onValueChange={(v) => setCourseId(v)}>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
          </div>
        </label>
        <label className="block space-y-1 text-xs font-semibold text-ink-500">
          Lesson (optional)
          <div className="field-box ln-field !min-h-[48px]">
            <Select sizing="stretch" aria-label="Lesson" value={lessonId} onValueChange={(v) => setLessonId(v)}>
              <option value="">Whole course</option>
              {lessons.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </Select>
          </div>
        </label>
      </div>
      <div className="field-box ln-field !items-start">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value.slice(0, MAX_CHARS))}
          rows={4}
          aria-label="Your question or topic"
          placeholder="What would you like to ask or discuss?"
        />
      </div>
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs tabular-nums text-ink-500">
          {body.length}/{MAX_CHARS}
        </span>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onCancel} className="rounded-full px-4 py-2.5 text-sm font-semibold text-ink-500">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="ln-pill-gold !px-5 !py-2.5 !text-sm disabled:opacity-50">
            {busy ? "Posting…" : "Post"}
          </button>
        </div>
      </div>
    </form>
  );
}

function Topic({ topic, onChanged }: { topic: ConnectTopic; onChanged: () => void }) {
  const [open, setOpen] = useState(topic.answers.length > 0 && topic.answers.length <= 2);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (reply.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      await api.learnAnswer(topic.id, reply.trim());
      setReply("");
      setOpen(true);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(kind: "question" | "answer", id: string) {
    if (confirm !== id) return setConfirm(id);
    try {
      await (kind === "question" ? api.learnDeleteQuestion(id) : api.learnDeleteAnswer(id));
      setConfirm(null);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const count = topic.answers.length;
  return (
    <li className="ln-card">
      <div className="flex items-center gap-3">
        <Avatar name={topic.askedBy} teacher={!!topic.askedByTeacher} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-ink">
            {topic.askedBy}
            {topic.askedByTeacher && <TutorBadge />}
          </p>
          <p className="text-xs text-ink-500">{ago(topic.createdAt)}</p>
        </div>
        <Link href={`/learn/course/${topic.courseId}`} className="ln-pill-soft max-w-[140px] truncate">
          {topic.courseTitle}
        </Link>
      </div>

      {topic.lessonTitle && <span className="ln-pill-muted self-start">{topic.lessonTitle}</span>}

      <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">{topic.body}</p>

      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1.5 text-xs font-bold text-gold">
          <MessagesSquare className="h-3.5 w-3.5" aria-hidden /> {count === 0 ? "Reply" : `${count} ${count === 1 ? "reply" : "replies"}`}
        </button>
        {topic.canDelete && (
          <button type="button" onClick={() => remove("question", topic.id)} className="text-xs font-semibold text-ink-500">
            {confirm === topic.id ? "Tap again to delete" : "Delete"}
          </button>
        )}
      </div>

      {open && (
        <div className="flex flex-col gap-3 border-t border-[var(--border-faint)] pt-3">
          {topic.answers.map((a) => (
            <div key={a.id} className="flex gap-2.5">
              <Avatar name={a.by} teacher={a.byTeacher} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-ink">
                  {a.by}
                  {a.byTeacher && <TutorBadge />}
                  <span className="font-normal text-ink-500">{ago(a.createdAt)}</span>
                </p>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-500">{a.body}</p>
                {a.canDelete && (
                  <button type="button" onClick={() => remove("answer", a.id)} className="mt-1 text-xs font-semibold text-ink-500">
                    {confirm === a.id ? "Tap again to delete" : "Delete"}
                  </button>
                )}
              </div>
            </div>
          ))}
          <form onSubmit={send} className="field-box ln-field !min-h-[48px]">
            <input
              value={reply}
              onChange={(e) => setReply(e.target.value.slice(0, MAX_CHARS))}
              aria-label="Write a reply"
              placeholder="Write a reply…"
            />
            <button type="submit" disabled={busy || reply.trim().length < 2} aria-label="Send reply" className="shrink-0 text-gold disabled:opacity-40">
              <Send size={18} aria-hidden />
            </button>
          </form>
          {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        </div>
      )}
    </li>
  );
}

export default function ConnectPage() {
  const [data, setData] = useState<{ enabled: boolean; courses: ConnectCourse[]; topics: ConnectTopic[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [course, setCourse] = useState<string>("");
  const [query, setQuery] = useState("");
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.learnConnect(course || undefined);
      setData({ enabled: res.enabled, courses: res.courses, topics: res.topics });
      setError(null);
    } catch (err) {
      setData((d) => d ?? { enabled: true, courses: [], topics: [] });
      setError(errorMessage(err));
    }
  }, [course]);

  useEffect(() => {
    void load();
  }, [load]);

  const courses = useMemo(() => data?.courses ?? [], [data]);
  const hasCourses = courses.length > 0;
  const tabs = useMemo(
    () => [
      { id: "", label: "All courses" },
      ...courses.map((c) => ({ id: c.id, label: c.title })),
    ],
    [courses],
  );

  const visibleTopics = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data?.topics ?? [];
    if (!q) return list;
    return list.filter(
      (t) =>
        t.body.toLowerCase().includes(q) ||
        t.askedBy.toLowerCase().includes(q) ||
        t.courseTitle.toLowerCase().includes(q) ||
        (t.lessonTitle?.toLowerCase().includes(q) ?? false) ||
        t.answers.some((a) => a.body.toLowerCase().includes(q) || a.by.toLowerCase().includes(q)),
    );
  }, [data?.topics, query]);

  return (
    <div className={`ln-page ${homeFont.className}`}>
      <header>
        <h1 className="page-title">Connect</h1>
      </header>

      {error && (
        <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">
          {error}
        </p>
      )}

      {data === null ? (
        <div className="flex flex-col gap-3">
          <div className="ph-skeleton h-16" />
          <div className="ph-skeleton h-36" />
        </div>
      ) : !data.enabled ? (
        <div className="ph-empty">
          <span className="ph-icon-chip" aria-hidden>
            <MessagesSquare size={22} />
          </span>
          <strong className="text-base font-bold text-ink">Connect is switched off right now</strong>
          <p className="max-w-xs text-sm text-ink-500">Questions and replies will return when it is switched back on.</p>
        </div>
      ) : !hasCourses ? (
        <div className="ph-empty">
          <span className="ph-icon-chip" aria-hidden>
            <MessagesSquare size={22} />
          </span>
          <strong className="text-base font-bold text-ink">Join a course to start talking</strong>
          <p className="max-w-xs text-sm text-ink-500">Connect brings together questions from every course you have joined.</p>
          <Link href="/learn" className="ph-primary !min-h-[48px] !text-base">
            Discover courses
          </Link>
        </div>
      ) : (
        <>
          {asking ? (
            <Composer
              courses={courses}
              initialCourse={course}
              onCancel={() => setAsking(false)}
              onPosted={() => {
                setAsking(false);
                void load();
              }}
            />
          ) : (
            <button type="button" onClick={() => setAsking(true)} className="ln-alert-row is-quiet">
              <span className="ph-icon-chip" aria-hidden>
                <Plus size={20} />
              </span>
              <span className="ln-alert-copy">
                <strong>Ask a question or start a topic</strong>
                <small>About a course or one of its lessons</small>
              </span>
              <ChevronRight size={20} className="shrink-0 text-ink-500" aria-hidden />
            </button>
          )}

          <FilterSearchDock>
            <FilterSearchBar
              tabs={tabs}
              activeId={course}
              onSelect={setCourse}
              query={query}
              onQueryChange={setQuery}
              placeholder="Search questions or topics"
              ariaLabel="Filter by course"
              searchAriaLabel="Search questions"
            />
          </FilterSearchDock>

          {visibleTopics.length === 0 ? (
            <div className="ph-empty">
              <span className="ph-icon-chip" aria-hidden>
                <MessagesSquare size={22} />
              </span>
              <strong className="text-base font-bold text-ink">{query.trim() ? "No matching questions" : "No questions yet"}</strong>
              <p className="max-w-xs text-sm text-ink-500">
                {query.trim() ? "Try another search term or switch course." : "Be the first to ask something about your course."}
              </p>
            </div>
          ) : (
            <ul className="flex flex-col gap-3">
              {visibleTopics.map((t) => (
                <Topic key={t.id} topic={t} onChanged={() => void load()} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
