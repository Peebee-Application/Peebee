"use client";

import type { StudioSchoolChatThread } from "@peebee/shared";
import { MessageSquare, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { EmptyState, Notice, Skeleton, cardCls } from "../../components/ui";
import { api } from "../../lib/api";
import { providerHosted } from "@peebee/shared/provider-path";

const POLL_MS = 15000;

function when(iso: string) {
  const d = new Date(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return "";
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString([], { day: "numeric", month: "short" });
}

/** Everyone who has written to one of the teacher's schools: learners, parents and others. */
export default function ChatPage() {
  const [threads, setThreads] = useState<StudioSchoolChatThread[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  // Inside Peebee Provider, Online / Offline sets whether learners see the educator as available to chat (migration 0196).
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    if (!providerHosted) return;
    api.studioAvailability().then((a) => setOffline(a.schools > 0 && a.online === false)).catch(() => setOffline(false));
  }, []);

  useEffect(() => {
    let alive = true;
    const run = () => {
      if (document.hidden) return;
      api
        .studioSchoolChats()
        .then((res) => {
          if (!alive) return;
          setThreads(res.threads);
          setUnavailable(false);
        })
        .catch(() => {
          if (!alive) return;
          setUnavailable(true);
          setThreads((t) => t ?? []);
        });
    };
    run();
    const timer = window.setInterval(run, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div className={providerHosted ? "pz-page" : "space-y-4 pb-6"}>
      {providerHosted ? <header className="pz-head"><div><p className="pz-kicker">Learn</p><h1 className="pz-title">Chat</h1></div></header> : <h1 className="flex items-center gap-2 text-2xl font-black text-ink">
        <MessageSquare className="h-7 w-7 text-gold" aria-hidden /> Chat
      </h1>}
      {providerHosted && offline && (
        <Notice tone="info">You're offline, so learners see you as unavailable to chat. Messages they send still arrive here.</Notice>
      )}
      {threads === null ? (
        <Skeleton className="h-24" />
      ) : unavailable && threads.length === 0 ? (
        <EmptyState icon={MessageSquare} title="Messages aren't ready yet" body="Try again shortly." />
      ) : threads.length === 0 ? (
        <EmptyState icon={MessageSquare} title="No messages yet" body="Learners, parents and others can message your school from the Peebee app. Their messages appear here." />
      ) : (
        <ul className={providerHosted ? "ln-threads" : "space-y-2"}>
          {threads.map((t) => (
            <li key={`${t.schoolId}-${t.customerId}`}>
              <Link
                href={`/chat/${encodeURIComponent(t.schoolId)}/${encodeURIComponent(t.customerId)}`}
                className={providerHosted ? "pv-card pv-card--interactive flex min-h-20 items-center gap-3 p-4" : `${cardCls} flex min-h-20 items-center gap-3 p-3`}
              >
                <span className={providerHosted ? "pv-well pv-well--gold" : "flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold"}>
                  <UserRound className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={providerHosted ? "block truncate text-base font-bold text-ink" : "block truncate text-xl font-bold text-ink"}>{t.customerName ?? "Someone"}</span>
                  <span className={providerHosted ? "block truncate text-sm text-ink-500" : "block truncate text-base text-ink-500"}>{t.schoolName}</span>
                  {t.lastMessagePreview && (
                    <span className={`block truncate ${providerHosted ? "text-sm" : "text-lg"} ${t.unread ? "font-bold text-ink" : "text-ink-500"}`}>{t.lastMessagePreview}</span>
                  )}
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className={providerHosted ? "text-xs font-semibold text-ink-500" : "text-base text-ink-500"}>{when(t.lastMessageAt)}</span>
                  {t.unread && <span className="h-2.5 w-2.5 rounded-full bg-gold" aria-label="Unread" />}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
