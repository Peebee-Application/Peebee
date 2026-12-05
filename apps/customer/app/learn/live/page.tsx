"use client";

import type { LiveMeetingConfig, LivePhoneMember, PhoneCue } from "@peebee/shared";
import { Check, Hand, Radio, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { homeFont } from "../../../components/home/home-font";
import { JitsiClassroom, LivePreJoinPreview } from "../../../components/learn/JitsiClassroom";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

const SESSION_KEY = "peebee_live_session";
const LETTERS = ["A", "B", "C", "D", "E", "F"];

type Joined = {
  id: string;
  title: string;
  hostName: string;
  pollSeconds: number;
  meeting?: LiveMeetingConfig | null;
};

function useSecondsLeft(endsAt: string | null | undefined, offsetMs: number): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!endsAt) return setLeft(null);
    const end = Date.parse(endsAt);
    const tick = () => setLeft(Math.max(0, Math.ceil((end - (Date.now() + offsetMs)) / 1000)));
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [endsAt, offsetMs]);
  return left;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function LessonMedia({ cue }: { cue: PhoneCue }) {
  const [media] = useState(cue.media ?? null);
  if (!media) return null;
  if (media.contentType.startsWith("audio/")) return <audio controls autoPlay preload="auto" src={media.url} className="w-full" />;
  return <video controls autoPlay muted playsInline preload="auto" src={media.url} className="aspect-video w-full rounded-2xl bg-black" />;
}

function Question({ cue, sessionId, left, onAnswered }: { cue: PhoneCue; sessionId: string; left: number | null; onAnswered: () => void }) {
  const [choice, setChoice] = useState<number | null>(cue.mine ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = cue.answered || choice !== null || !cue.open;

  async function pick(i: number) {
    if (locked) return;
    setChoice(i);
    setBusy(true);
    setError(null);
    try {
      await api.classroomRespond(sessionId, cue.id, [i]);
      onAnswered();
    } catch (err) {
      setChoice(null);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const reveal = cue.reveal;
  return (
    <div className="ln-card">
      <div className="flex items-center justify-between gap-3">
        <span className="ln-pill-soft">{cue.poll ? "Live poll" : "Live question"}</span>
        {left !== null && cue.open && <span className="ln-pill-gold font-mono">{clock(left)}</span>}
      </div>
      <h2 className="text-lg font-bold leading-snug text-ink">{cue.question}</h2>
      <ul className="flex flex-col gap-2.5">
        {(cue.options ?? []).map((option, i) => {
          const mine = (cue.mine ?? choice) === i;
          const right = reveal && reveal.correctIndex === i;
          const wrongMine = reveal && mine && reveal.correctIndex !== i && !cue.poll;
          return (
            <li key={i}>
              <button
                type="button"
                disabled={locked || busy}
                onClick={() => void pick(i)}
                aria-pressed={mine}
                className={`ln-choice ${right ? "is-right" : wrongMine ? "is-wrong" : mine ? "is-on" : ""} disabled:cursor-default`}
              >
                <span className="ln-choice-letter" aria-hidden>{LETTERS[i] ?? i + 1}</span>
                <span className="min-w-0 flex-1">{option}</span>
                {reveal && <span className="text-sm font-bold text-ink-500">{reveal.counts[i]}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!reveal && (cue.answered || choice !== null) && (
        <p role="status" className="flex items-center gap-1.5 text-sm font-semibold text-green">
          <Check className="h-4 w-4" aria-hidden /> Answer sent. Wait for your tutor to reveal it.
        </p>
      )}
      {!reveal && !cue.open && !cue.answered && choice === null && <p className="text-sm text-ink-500">Time&apos;s up for this one.</p>}
      {reveal && (
        <div role="status" className="space-y-1">
          {!cue.poll && (
            <p className={`text-sm font-bold ${reveal.correct ? "text-green" : "text-red-600 dark:text-red-400"}`}>
              {reveal.correct === null ? "You didn't answer" : reveal.correct ? "Correct!" : "Not this time"}
            </p>
          )}
          {reveal.explanation && <p className="text-sm text-ink-500">{reveal.explanation}</p>}
        </div>
      )}
    </div>
  );
}

function Exam({ cue, sessionId, left, onSubmitted }: { cue: PhoneCue; sessionId: string; left: number | null; onSubmitted: () => void }) {
  const questions = cue.questions ?? [];
  const [answers, setAnswers] = useState<number[]>(() => questions.map(() => -1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittedRef = useRef(false);
  const done = cue.answered || submittedRef.current;

  const submit = useCallback(
    async (auto: boolean) => {
      if (submittedRef.current || cue.answered) return;
      if (!auto && answers.some((a) => a < 0)) return setError("Answer every question before you hand in.");
      submittedRef.current = true;
      setBusy(true);
      setError(null);
      try {
        await api.classroomRespond(sessionId, cue.id, answers);
        onSubmitted();
      } catch (err) {
        submittedRef.current = false;
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [answers, cue.answered, cue.id, onSubmitted, sessionId],
  );

  useEffect(() => {
    if (left === 0 && !done && cue.open !== false) void submit(true);
  }, [left, done, cue.open, submit]);

  return (
    <div className="flex flex-col gap-4">
      <div className="ln-card !flex-row items-center justify-between">
        <div className="min-w-0">
          <span className="ln-pill-soft">Live exam</span>
          <h2 className="mt-1.5 truncate text-lg font-bold text-ink">{cue.title}</h2>
        </div>
        {left !== null && !cue.revealed && <span className="ln-pill-gold font-mono text-base">{clock(left)}</span>}
      </div>

      {cue.result && (
        <p role="status" className="ln-alert-row !border-[rgb(var(--color-green)/0.45)] text-sm font-semibold text-green">
          Handed in. {cue.revealed ? `You scored ${cue.result.score} out of ${cue.result.outOf}.` : "Your tutor will share the results."}
        </p>
      )}

      {questions.map((q, qi) => {
        const review = cue.review?.[qi];
        return (
          <fieldset key={qi} disabled={done || !cue.open} className="ln-card">
            <legend className="text-base font-bold text-ink">
              {qi + 1}. {q.question}
            </legend>
            <div className="flex flex-col gap-2">
              {q.options.map((option, oi) => (
                <button
                  key={oi}
                  type="button"
                  disabled={done || !cue.open}
                  onClick={() => setAnswers((prev) => prev.map((a, i) => (i === qi ? oi : a)))}
                  className={`ln-choice ${review && review.correctIndex === oi ? "is-right" : answers[qi] === oi ? "is-on" : ""}`}
                >
                  <span className="ln-choice-letter" aria-hidden>{LETTERS[oi] ?? oi + 1}</span>
                  <span className="min-w-0 flex-1">{option}</span>
                </button>
              ))}
            </div>
            {review?.explanation && <p className="text-sm text-ink-500">{review.explanation}</p>}
          </fieldset>
        );
      })}

      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!done && cue.open && (
        <button type="button" onClick={() => void submit(false)} disabled={busy} className="ph-primary disabled:opacity-50">
          {busy ? "Handing in…" : "Hand in my exam"}
        </button>
      )}
      {!done && !cue.open && <p className="text-sm text-ink-500">Time&apos;s up. This exam is closed.</p>}
    </div>
  );
}

function Attendance({ cue, sessionId, present, onDone }: { cue: PhoneCue; sessionId: string; present: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function mark() {
    setBusy(true);
    setError(null);
    try {
      await api.classroomRespond(sessionId, cue.id, []);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const here = present || cue.answered;
  return (
    <div className="ln-card items-center text-center">
      <span className="ln-pill-soft">Attendance</span>
      {here ? (
        <p role="status" className="flex items-center justify-center gap-2 text-lg font-bold text-green">
          <Check className="h-5 w-5" aria-hidden /> You&apos;re marked present
        </p>
      ) : (
        <button type="button" onClick={mark} disabled={busy || !cue.open} className="ph-primary disabled:opacity-50">
          {busy ? "Marking…" : "I'm here"}
        </button>
      )}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

export default function LiveClassPage() {
  const { user } = useAuth();
  const [joined, setJoined] = useState<Joined | null>(null);
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const codeRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [preMuted, setPreMuted] = useState<boolean | null>(null);
  const [preCamOff, setPreCamOff] = useState<boolean | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [cue, setCue] = useState<PhoneCue | null>(null);
  const [meeting, setMeeting] = useState<LiveMeetingConfig | null>(null);
  const [members, setMembers] = useState<LivePhoneMember[]>([]);
  const [memberCount, setMemberCount] = useState(1);
  const [activePanel, setActivePanel] = useState<"activity" | "people" | "info">("activity");
  const [status, setStatus] = useState<"live" | "ended">("live");
  const [present, setPresent] = useState(false);
  const [hand, setHand] = useState(false);
  const [title, setTitle] = useState("");
  const [hostName, setHostName] = useState("");
  const [offset, setOffset] = useState(0);
  const [lost, setLost] = useState<string | null>(null);
  const versionRef = useRef(0);
  const refreshNow = useRef<() => void>(() => undefined);
  const panelRef = useRef<HTMLDivElement>(null);

  const code = digits.join("");
  const effectiveMuted = preMuted ?? meeting?.startWithAudioMuted ?? true;
  const effectiveCamOff = preCamOff ?? meeting?.startWithVideoMuted ?? false;

  const join = useCallback(async (value: string) => {
    setJoining(true);
    setJoinError(null);
    try {
      const res = await api.classroomJoin(value.trim());
      try {
        window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(res.session));
      } catch {
        /* private mode */
      }
      versionRef.current = 0;
      setTitle(res.session.title);
      setHostName(res.session.hostName);
      setMeeting(res.session.meeting ?? null);
      setJoined(res.session);
    } catch (err) {
      setJoinError(errorMessage(err));
    } finally {
      setJoining(false);
    }
  }, []);

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("code");
    if (fromUrl && /^\d{6}$/.test(fromUrl)) {
      setDigits(fromUrl.split(""));
      void join(fromUrl);
      return;
    }
    try {
      const saved = window.sessionStorage.getItem(SESSION_KEY);
      if (saved) {
        const s = JSON.parse(saved) as Joined;
        setTitle(s.title);
        setHostName(s.hostName);
        setMeeting(s.meeting ?? null);
        setJoined(s);
      }
    } catch {
      /* ignore */
    }
  }, [join]);

  useEffect(() => {
    if (!joined) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const every = joined.pollSeconds;
    const tick = async () => {
      try {
        const res = await api.classroomState(joined.id, versionRef.current || undefined);
        if (cancelled) return;
        setLost(null);
        if (res.changed) {
          versionRef.current = res.version;
          setOffset(Date.parse(res.serverNow) - Date.now());
          setCue(res.cue);
          setStatus(res.status);
          setPresent(res.present);
          setHand(res.handRaised);
          setTitle(res.session.title);
          setHostName(res.session.hostName);
          if (res.meeting !== undefined) setMeeting(res.meeting ?? null);
          if (res.members) setMembers(res.members);
          if (typeof res.memberCount === "number") setMemberCount(res.memberCount);
          if (res.cue) setActivePanel("activity");
        }
      } catch (err) {
        if (cancelled) return;
        const message = errorMessage(err);
        if (/not found|wasn't found/i.test(message)) {
          try {
            window.sessionStorage.removeItem(SESSION_KEY);
          } catch {
            /* ignore */
          }
          setJoined(null);
          return;
        }
        setLost("Reconnecting…");
      }
      if (!cancelled) timer = setTimeout(tick, every * 1000);
    };
    refreshNow.current = () => {
      clearTimeout(timer);
      versionRef.current = 0;
      void tick();
    };
    void tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [joined]);

  const left = useSecondsLeft(cue?.endsAt, offset);

  const toggleHand = useCallback(async () => {
    if (!joined) return;
    const next = !hand;
    setHand(next);
    try {
      await api.classroomHand(joined.id, next);
    } catch {
      setHand(!next);
    }
  }, [joined, hand]);

  const leave = useCallback(() => {
    try {
      window.sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
    setJoined(null);
    setCue(null);
    setMeeting(null);
    setDigits(["", "", "", "", "", ""]);
  }, []);

  function setDigitAt(i: number, value: string) {
    const clean = value.replace(/\D/g, "");
    const next = [...digits];
    if (clean.length > 1) {
      clean.slice(0, 6).split("").forEach((d, k) => (next[k] = d));
      setDigits(next);
      codeRefs.current[Math.min(clean.length, 5)]?.focus();
      return;
    }
    next[i] = clean;
    setDigits(next);
    if (clean && i < 5) codeRefs.current[i + 1]?.focus();
  }

  if (!joined) {
    return (
      <div className={`ln-page ${homeFont.className}`}>
        <header>
          <h1 className="page-title">Join a live class</h1>
        </header>

        <LivePreJoinPreview
          displayName={user?.name ?? "You"}
          muted={effectiveMuted}
          camOff={effectiveCamOff}
          onToggleMute={() => setPreMuted((m) => !(m ?? true))}
          onToggleCam={() => setPreCamOff((c) => !(c ?? false))}
        />

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === 6) void join(code);
          }}
          className="ln-card"
        >
          <div className="flex items-center justify-between gap-2">
            <strong className="text-base font-bold text-ink">Class code</strong>
            <span className="text-xs text-ink-500">6 digits from tutor</span>
          </div>
          <div className="field-box ln-code-box" role="group" aria-label="6-digit class code">
            {digits.map((d, i) => (
              <input
                key={i}
                ref={(el) => {
                  codeRefs.current[i] = el;
                }}
                value={d}
                inputMode="numeric"
                autoComplete={i === 0 ? "one-time-code" : "off"}
                maxLength={6}
                placeholder="•"
                aria-label={`Class code digit ${i + 1}`}
                onChange={(e) => setDigitAt(i, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Backspace" && !digits[i] && i > 0) codeRefs.current[i - 1]?.focus();
                }}
              />
            ))}
          </div>
          {joinError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{joinError}</p>}
          <button type="submit" disabled={joining || code.length !== 6} className="ph-primary disabled:opacity-50">
            {joining ? "Joining…" : "Join live class"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className={`ln-page ${homeFont.className}`}>
      <header>
        <h1 className="page-title">{title || "Live class"}</h1>
      </header>

      {lost && (
        <p role="status" className="ln-alert-row text-sm font-semibold text-ink">
          {lost}
        </p>
      )}

      {status === "ended" ? (
        <div className="ln-card items-center py-8 text-center">
          <span className="ph-icon-chip" aria-hidden>
            <Radio size={22} />
          </span>
          <h2 className="text-xl font-bold text-ink">This class has ended</h2>
          <p className="max-w-xs text-sm text-ink-500">Thanks for joining. Your tutor will share any follow-up materials in your course.</p>
          <div className="mt-2 flex w-full flex-col gap-2.5">
            <Link href="/learn/my" className="ph-primary">
              Back to my learning
            </Link>
            <button type="button" onClick={leave} className="ph-secondary !min-h-[48px] !text-base">
              Join another class
            </button>
          </div>
        </div>
      ) : (
        <>
          <JitsiClassroom
            meeting={meeting}
            title={title}
            hostName={hostName}
            displayName={user?.name ?? "Learner"}
            initialMuted={effectiveMuted}
            initialCamOff={effectiveCamOff}
            handRaised={hand}
            onToggleHand={() => void toggleHand()}
            onLeave={leave}
            cueBadge={cue ? 1 : 0}
            onOpenPanel={() => {
              setActivePanel("activity");
              panelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }}
            memberCount={memberCount}
            members={members}
          />

          <div ref={panelRef} role="tablist" aria-label="Classroom sections" className="ln-seg-track is-three">
            <button
              type="button"
              role="tab"
              aria-selected={activePanel === "activity"}
              onClick={() => setActivePanel("activity")}
              className={`ln-seg-tab ${activePanel === "activity" ? "is-on" : ""}`}
            >
              {cue ? "Live (1)" : "Activity"}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activePanel === "people"}
              onClick={() => setActivePanel("people")}
              className={`ln-seg-tab ${activePanel === "people" ? "is-on" : ""}`}
            >
              People ({Math.max(1, memberCount)})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activePanel === "info"}
              onClick={() => setActivePanel("info")}
              className={`ln-seg-tab ${activePanel === "info" ? "is-on" : ""}`}
            >
              Details
            </button>
          </div>

          {activePanel === "activity" && (
            !cue ? (
              <div className="ln-card items-center py-6 text-center">
                <span className="ph-icon-chip" aria-hidden>
                  <Radio size={21} />
                </span>
                <strong className="text-base font-bold text-ink">You&apos;re in the classroom</strong>
                <p className="max-w-xs text-sm text-ink-500">
                  Live polls, quizzes, slides, and attendance checks appear right here as your tutor sends them.
                </p>
              </div>
            ) : (
              <div key={cue.id} className="flex flex-col gap-4">
                {cue.kind === "question" && <Question cue={cue} sessionId={joined.id} left={left} onAnswered={() => refreshNow.current()} />}
                {cue.kind === "exam" && <Exam cue={cue} sessionId={joined.id} left={left} onSubmitted={() => refreshNow.current()} />}
                {cue.kind === "attendance" && <Attendance cue={cue} sessionId={joined.id} present={present} onDone={() => refreshNow.current()} />}
                {(cue.kind === "slide" || cue.kind === "lesson") && (
                  <div className="ln-card">
                    <span className="ln-pill-soft self-start">{cue.kind === "lesson" ? "Now playing" : "Slide"}</span>
                    <h2 className="text-xl font-bold text-ink">{cue.title}</h2>
                    {cue.media && <LessonMedia cue={cue} />}
                    {cue.body && <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{cue.body}</p>}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {cue.imageUrl && <img src={cue.imageUrl} alt="" className="w-full rounded-2xl" />}
                  </div>
                )}
                {cue.kind === "announcement" && (
                  <div className="ln-alert-row">
                    <span className="ph-icon-chip" aria-hidden>
                      <Radio size={20} />
                    </span>
                    <div className="ln-alert-copy">
                      <strong>Announcement</strong>
                      <small className="text-base font-semibold text-ink">{cue.text}</small>
                    </div>
                  </div>
                )}
                {cue.kind === "timer" && (
                  <div className="ln-card items-center text-center">
                    {cue.label && <strong className="text-sm font-bold text-ink-500">{cue.label}</strong>}
                    <p className="font-mono text-5xl font-black text-ink">{left === null ? clock(cue.seconds ?? 0) : clock(left)}</p>
                  </div>
                )}
              </div>
            )
          )}

          {activePanel === "people" && (
            <ul className="ph-list-rows">
              {hostName && (
                <li className="flex min-h-[68px] items-center gap-3 px-4 py-3">
                  <span className="ph-icon-chip is-gold">
                    <Users size={19} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <strong className="block truncate text-base font-bold text-ink">{hostName}</strong>
                    <small className="block text-xs text-ink-500">Host · Tutor</small>
                  </div>
                  <span className="ln-pill-soft">Host</span>
                </li>
              )}
              {members.map((m, idx) => (
                <li key={`${m.name}-${idx}`} className="flex min-h-[64px] items-center gap-3 px-4 py-3">
                  <span className="ph-icon-chip">
                    <Users size={18} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <strong className="block truncate text-sm font-bold text-ink">{m.name}</strong>
                    <small className="block text-xs text-ink-500">{m.present ? "Marked present" : "In class"}</small>
                  </div>
                  {m.handRaised && (
                    <span className="ln-pill-gold">
                      <Hand size={13} aria-hidden /> Hand
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}

          {activePanel === "info" && (
            <div className="ln-card">
              <strong className="text-base font-bold text-ink">{title}</strong>
              {hostName && <p className="text-sm text-ink-500">Hosted by {hostName}</p>}
              <p className="text-xs text-ink-500">
                {meeting ? `Connected via Peebee Live Meetings (${meeting.domain})` : "Interactive live classroom mode"}
              </p>
              <button type="button" onClick={leave} className="ph-secondary !min-h-[48px] !text-base">
                Leave class
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
