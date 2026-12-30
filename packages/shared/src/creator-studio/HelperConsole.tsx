"use client";

import { ArrowRightToLine, Radio, Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStudio } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { LiveCommentInput, LiveCommentList } from "./LiveChat.js";
import { useLiveFeed } from "./useLiveFeed.js";

type Stream = { id: string; title: string | null; mine: boolean };

/** Helper device (Screens 28 & 29): 6-box code entry, stream list, and light-themed chat moderation console. */
export function HelperConsole() {
  const { api } = useStudio();
  const [streams, setStreams] = useState<Stream[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const boxRefs = useRef<Array<HTMLInputElement | null>>([]);

  const apply = (list: Stream[]) => {
    setStreams(list);
    if (list.length === 1) setActiveId((cur) => cur ?? list[0]!.id);
  };
  const load = () => api.liveMine().then((r) => apply(r.streams)).catch((err) => { setError(errorMessage(err)); setStreams([]); });
  useEffect(() => {
    let off = false;
    api.liveMine().then((r) => { if (!off) apply(r.streams); }).catch((err) => { if (!off) { setError(errorMessage(err)); setStreams([]); } });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    if (code.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.liveJoinHelper(code);
      setActiveId(r.id);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function setDigit(idx: number, raw: string) {
    const clean = raw.replace(/\D/g, "");
    if (!clean) {
      const arr = code.padEnd(6, " ").split("");
      arr[idx] = " ";
      setCode(arr.join("").trimEnd());
      return;
    }
    const chars = code.padEnd(6, " ").split("");
    let pos = idx;
    for (const ch of clean) {
      if (pos >= 6) break;
      chars[pos] = ch;
      pos++;
    }
    const next = chars.join("").replace(/ /g, "").slice(0, 6);
    setCode(next);
    if (pos < 6) boxRefs.current[pos]?.focus();
  }

  if (activeId) return <Console streamId={activeId} onLeave={() => { setActiveId(null); void load(); }} />;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 bg-[rgb(var(--color-cream))] px-5 py-6 text-ink">
      <h1 className="page-title">Helper device</h1>

      {streams !== null && streams.length === 0 && (
        <p className="cs-post-banner flex items-center gap-2 rounded-2xl px-4 py-3 text-sm">
          <Radio className="h-4 w-4 shrink-0" aria-hidden />None of your streams is live
        </p>
      )}

      <form onSubmit={join} className="space-y-4">
        <div className="space-y-2">
          <label htmlFor="hc-0" className="cs-label">Code from the host</label>
          <div className="cs-code-boxes">
            {[0, 1, 2].map((i) => (
              <input
                key={i}
                id={`hc-${i}`}
                ref={(el) => { boxRefs.current[i] = el; }}
                inputMode="numeric"
                maxLength={6}
                value={code[i] ?? ""}
                onChange={(e) => setDigit(i, e.target.value)}
                onKeyDown={(e) => { if (e.key === "Backspace" && !code[i] && i > 0) boxRefs.current[i - 1]?.focus(); }}
                className="cs-code-box"
                aria-label={`Code digit ${i + 1}`}
              />
            ))}
            <span aria-hidden />
            {[3, 4, 5].map((i) => (
              <input
                key={i}
                id={`hc-${i}`}
                ref={(el) => { boxRefs.current[i] = el; }}
                inputMode="numeric"
                maxLength={6}
                value={code[i] ?? ""}
                onChange={(e) => setDigit(i, e.target.value)}
                onKeyDown={(e) => { if (e.key === "Backspace" && !code[i] && i > 0) boxRefs.current[i - 1]?.focus(); }}
                className="cs-code-box"
                aria-label={`Code digit ${i + 1}`}
              />
            ))}
          </div>
        </div>
        {error && <p role="alert" className="cs-notice cs-notice--error">{error}</p>}
        <button type="submit" disabled={busy || code.length !== 6} className="cs-btn cs-btn--gold cs-full">
          <ArrowRightToLine aria-hidden />{busy ? "Joining…" : "Join as helper"}
        </button>
      </form>

      {streams && streams.length > 0 && (
        <div className="space-y-2.5">
          <h2 className="cs-sec"><Radio aria-hidden />Your streams</h2>
          {streams.map((s) => (
            <button key={s.id} type="button" onClick={() => setActiveId(s.id)} className="cs-action-row w-full text-left">
              <span className="cs-action-row-ico" aria-hidden><Radio /></span>
              <span className="cs-action-row-copy">
                <b>{s.title || "Live stream"}</b>
                <small>{s.mine ? "Host" : "Helping"}</small>
              </span>
              <span className="cs-pill cs-pill--live">Live</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Console({ streamId, onLeave }: { streamId: string; onLeave: () => void }) {
  const { api } = useStudio();
  const feed = useLiveFeed(api, streamId);
  const s = feed.state;
  return (
    <div className="relative flex h-dvh w-full flex-col bg-[rgb(var(--color-cream))] text-ink">
      <div className="space-y-2 px-5 pb-3" style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={s?.status === "live" ? "cs-pill cs-pill--live" : "cs-pill cs-pill--muted"}>
            <Radio aria-hidden />{s?.status === "live" ? "LIVE" : s?.status === "ended" ? "Ended" : "Connecting…"}
          </span>
          {s && <span className="cs-pill">{s.role === "host" ? "Host" : "Helping"}</span>}
        </div>
        <h1 className="page-title !text-[22px]">{s?.title || "Live stream"}</h1>
      </div>

      <div className="flex-1 overflow-y-auto px-5 pb-3">
        {s?.status === "ended" ? (
          <div className="cs-empty-card mt-6">
            <span className="cs-empty-ico" aria-hidden><Radio /></span>
            <b>This stream has ended</b>
            <button type="button" onClick={onLeave} className="cs-btn cs-btn--gold cs-btn--sm">Done</button>
          </div>
        ) : (
          <LiveCommentList api={api} comments={feed.comments} pinned={s?.pinned ?? null} canModerate streamId={streamId} max={40} className="[&>div:last-child]:max-h-none"
            onChanged={(id, change) => feed.patch((prev) => prev.map((c) => (c.id === id ? { ...c, hidden: change === "hide" ? true : c.hidden, pinned: change === "pin" } : c)))} />
        )}
        {s && s.status === "live" && feed.comments.length === 0 && (
          <p className="py-10 text-center text-sm text-ink-500">No comments yet. They will appear here.</p>
        )}
      </div>

      {s?.status === "live" && (
        <div className="space-y-3 border-t border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-5 pt-3" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
          <div className="cs-wstats">
            <div className="cs-wstat"><small>Watching</small><b>{(s.viewers ?? 0).toLocaleString()}</b></div>
            <div className="cs-wstat"><small>Comments</small><b>{feed.comments.length.toLocaleString()}</b></div>
          </div>
          <div className="flex items-center gap-2 rounded-full bg-[#0a1b30] p-1.5 pl-4 text-white">
            <div className="min-w-0 flex-1">
              <LiveCommentInput api={api} streamId={streamId} maxChars={s.maxCommentChars} placeholder="Reply as the host" onSent={feed.refresh} />
            </div>
            <Send className="sr-only" aria-hidden />
          </div>
        </div>
      )}
    </div>
  );
}
