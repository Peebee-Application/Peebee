"use client";
import { useEffect, useState } from "react";
import type { learningCreatorMethods } from "./learn-creator.js";

type Api = ReturnType<typeof learningCreatorMethods>;

export function LearningMessages({ api }: { api: Api }) {
  const [messages, setMessages] = useState<
      Awaited<ReturnType<Api["learningSharedInbox"]>>["messages"]
    >([]),
    [error, setError] = useState(""),
    [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .learningSharedInbox()
      .then((r) => {
        if (active) setMessages(r.messages);
      })
      .catch((e) => {
        if (active)
          setError(
            e instanceof Error ? e.message : "Messages could not be loaded.",
          );
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [api]);

  return (
    <section className="flex flex-col gap-4 text-ink">
      <header>
        <h1 className="page-title">Learn messages</h1>
      </header>
      {error && (
        <p
          role="alert"
          className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink"
        >
          {error}
        </p>
      )}
      {!loaded && !error && (
        <div className="h-24 animate-pulse rounded-[24px] bg-[rgb(var(--surface-muted))]" />
      )}
      {loaded && !messages.length && !error && (
        <div className="rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-center">
          <p className="text-base font-bold text-ink">No shared courses yet</p>
          <p className="mt-1 text-sm text-ink-500">
            Courses and paths shared with you will appear here.
          </p>
        </div>
      )}
      {messages.length > 0 && (
        <ul className="flex flex-col gap-3">
          {messages.map((m) => (
            <li key={m.id}>
              <a
                href={`/learn/study/${encodeURIComponent(m.courseId)}`}
                className="flex flex-col gap-2 rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-[var(--shadow-card)] transition hover:border-gold"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-ink-500">
                  <span className="truncate font-semibold text-ink">
                    {m.sender}
                  </span>
                  <span className="shrink-0">{m.createdAt}</span>
                </div>
                <strong className="text-base font-bold text-ink">
                  {m.title}
                </strong>
                {m.note && (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-500">
                    {m.note}
                  </p>
                )}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
