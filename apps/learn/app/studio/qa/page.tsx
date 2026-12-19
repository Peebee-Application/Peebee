"use client";

import { useEffect, useState } from "react";
import { getStoredToken } from "../../../lib/api";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";

type InboxQuestion = {
  id: string;
  courseId: string;
  courseTitle: string;
  lessonId: string | null;
  authorName: string;
  title: string;
  body: string;
  status: string;
  answerCount: number;
  isPinnedToLesson: boolean;
  createdAt: string;
};

/**
 * Cross-course Instructor Q&A Inbox with unanswered filter, staff reply, accept answer & pin to lesson.
 */
export default function InstructorQaInboxPage() {
  const [filter, setFilter] = useState<"open" | "answered" | "all">("open");
  const [items, setItems] = useState<InboxQuestion[]>([]);
  const [replyByQ, setReplyByQ] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const getToken = () => getStoredToken() || "";

  const loadInbox = () => {
    fetch(`${API_BASE}/v1/learn/studio/qa/inbox?status=${filter}`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d: { items?: InboxQuestion[] }) => setItems(d.items ?? []))
      .catch(() => undefined);
  };

  useEffect(() => {
    loadInbox();
  }, [filter]);

  const sendAnswer = async (q: InboxQuestion, pinAfter = false) => {
    const body = (replyByQ[q.id] || "").trim();
    if (!body) return;
    const res = await fetch(
      `${API_BASE}/v1/learn/courses/${encodeURIComponent(q.courseId)}/qa/questions/${encodeURIComponent(q.id)}/answers`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ body }),
      },
    );
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.answerId) {
      await fetch(
        `${API_BASE}/v1/learn/courses/${encodeURIComponent(q.courseId)}/qa/questions/${encodeURIComponent(q.id)}/accept-answer`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
          body: JSON.stringify({ answerId: data.answerId }),
        },
      );
      if (pinAfter) {
        await fetch(
          `${API_BASE}/v1/learn/courses/${encodeURIComponent(q.courseId)}/qa/questions/${encodeURIComponent(q.id)}/pin`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
            body: JSON.stringify({ pinned: true }),
          },
        );
      }
      setReplyByQ((prev) => ({ ...prev, [q.id]: "" }));
      setStatusMsg(pinAfter ? "Answer posted, accepted, and pinned to lesson." : "Answer posted and marked accepted.");
      loadInbox();
    }
  };

  return (
    <main className="mx-auto max-w-4xl space-y-5 p-4 text-ink sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-ink-500">Peebee Provider Studio</p>
          <h1 className="text-2xl font-black">Instructor Q&amp;A Inbox</h1>
        </div>
        <div className="flex gap-2">
          {(["open", "answered", "all"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`min-h-9 rounded-full px-3.5 text-xs font-bold ${
                filter === tab ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink-500"
              }`}
            >
              {tab === "open" ? "Unanswered" : tab === "answered" ? "Answered" : "All"}
            </button>
          ))}
        </div>
      </header>

      {statusMsg && (
        <div className="rounded-2xl bg-[rgb(var(--surface-muted))] px-4 py-2.5 text-xs font-bold">{statusMsg}</div>
      )}

      {items.length === 0 ? (
        <p className="rounded-3xl border border-[var(--border-faint)] p-6 text-sm text-ink-500">
          No questions match this filter right now.
        </p>
      ) : (
        <div className="space-y-3">
          {items.map((q) => (
            <article key={q.id} className="space-y-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-ink-500">
                  {q.courseTitle} · Asked by {q.authorName}
                </span>
                <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2.5 py-0.5 font-bold uppercase">
                  {q.status}
                </span>
              </div>
              <h2 className="text-base font-black">{q.title}</h2>
              <p className="text-sm text-ink-500">{q.body}</p>
              <textarea
                rows={2}
                value={replyByQ[q.id] || ""}
                onChange={(e) => setReplyByQ((prev) => ({ ...prev, [q.id]: e.target.value }))}
                placeholder="Write a clear staff answer..."
                className="w-full rounded-xl border border-[var(--border-faint)] p-2.5 text-sm"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => sendAnswer(q, false)}
                  className="min-h-9 rounded-xl bg-gold px-4 text-xs font-black text-ink-gold"
                >
                  Reply &amp; mark accepted
                </button>
                <button
                  type="button"
                  onClick={() => sendAnswer(q, true)}
                  className="min-h-9 rounded-xl border border-[var(--border-faint)] px-4 text-xs font-bold"
                >
                  Reply, accept &amp; pin to lesson
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
