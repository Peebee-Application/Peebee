"use client";

import type { AttachedItem, LiveHostView, PublisherView } from "../index.js";
import { CheckCircle2, Clapperboard, Eye, Hourglass, Loader2, Mic, MicOff, Paperclip, Pencil, Play, Radio, Square, SwitchCamera, UsersRound, UtensilsCrossed, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CsConfirm } from "./kit.js";
import { useMyChannel } from "./useMyChannel.js";
import { useStudio, StudioLink } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { LiveCommentInput, LiveCommentList } from "./LiveChat.js";
import { HelperSheet } from "./HelperSheet.js";
import { AttachPicker, toAttachmentRefs } from "./AttachPicker.js";
import { useCamera } from "./useCamera.js";
import { useLiveFeed } from "./useLiveFeed.js";
import { publishWhip, whenConnected } from "./whip.js";

const KIND_LABEL: Record<string, string> = { channel: "My channel", personal: "Me", store: "Store", restaurant: "Restaurant", learn: "School", driver: "Driver" };
type Phase = "setup" | "connecting" | "live" | "ended";

const clock = (totalSeconds: number) => {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
};

/**
 * Going live, as simple as it gets: the camera opens, the person types what is happening and taps Go live.
 * While live they see how many are watching, read and answer comments, flip the camera, mute, and can open the
 * stream on a second phone to help. No stream addresses, no encoder.
 */
export function LiveHost() {
  const { api, exitHref, provider } = useStudio();
  const router = useRouter();
  const { config, identities, loading } = useMyChannel();
  const cam = useCamera();
  const [phase, setPhase] = useState<Phase>("setup");
  const [title, setTitle] = useState("");
  const [identityKey, setIdentityKey] = useState("");
  const [live, setLive] = useState<LiveHostView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [helperOpen, setHelperOpen] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [summary, setSummary] = useState<{ seconds: number; peakViewers: number; comments: number } | null>(null);
  const [leftover, setLeftover] = useState<LiveHostView | null>(null);
  const [attached, setAttached] = useState<AttachedItem[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null);

  const pub = config?.publishing;
  const usable: PublisherView[] = useMemo(
    () => identities.filter((i) => i.type !== "store" && (i.type === "personal" ? pub?.personalPosting : pub?.publishers.includes(i.type))),
    [identities, pub],
  );
  const identity = usable.find((i) => `${i.type}:${i.id}` === identityKey) ?? usable[0] ?? null;

  const feed = useLiveFeed(api, phase === "live" && live ? live.id : null);

  // Open the camera as soon as the screen opens, and pick up a stream left open from earlier.
  useEffect(() => {
    if (!config?.live?.enabled) return;
    void cam.start();
    api.liveMine().then((r) => { if (r.live) setLeftover(r.live); }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config?.live?.enabled]);

  // The preview element can appear after the camera is ready (the screen waits for the rules to load), so it is attached by ref.
  const attachPreview = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
    if (el && cam.stream) { el.srcObject = cam.stream; void el.play().catch(() => undefined); }
  }, [cam.stream]);

  // The timer, and keep the screen on while live.
  useEffect(() => {
    if (phase !== "live") return;
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    void nav.wakeLock?.request("screen").then((l) => { wakeRef.current = l; }).catch(() => undefined);
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => { clearInterval(timer); window.removeEventListener("beforeunload", warn); void wakeRef.current?.release().catch(() => undefined); };
  }, [phase]);

  // If the server closed the stream (time limit, lost connection), show the end screen.
  useEffect(() => {
    if (phase === "live" && feed.state?.status === "ended") void finish(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed.state?.status, phase]);

  const closeConnection = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
  }, []);

  async function connect(l: LiveHostView, media: MediaStream) {
    if (l.mock || !l.publishUrl) return; // the demo provider has no camera connection
    const pc = await publishWhip(l.publishUrl, media);
    pcRef.current = pc;
    await whenConnected(pc);
    pc.addEventListener("connectionstatechange", () => {
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        setNotice("Your connection dropped. Trying again…");
        void retry(l, media);
      } else if (pc.connectionState === "connected") setNotice(null);
    });
  }

  async function retry(l: LiveHostView, media: MediaStream, attempt = 1) {
    closeConnection();
    try {
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      await connect(l, media);
      setNotice(null);
    } catch {
      if (attempt < 4) await retry(l, media, attempt + 1);
      else setNotice("Could not reconnect. End the stream and start again when your network is better.");
    }
  }

  async function goLive() {
    if (!identity || busy) return;
    setBusy(true);
    setError(null);
    const media = cam.stream ?? (await cam.start());
    if (!media) { setBusy(false); return; }
    setPhase("connecting");
    let started: LiveHostView | null = null;
    try {
      started = (await api.liveStart({ publisherType: identity.type, publisherId: identity.id, title: title.trim() || undefined })).live;
      if (attached.length) {
        const pinned = started;
        await api.setLiveAttachments(pinned.id, toAttachmentRefs(attached)).then((r) => setAttached(r.attachments)).catch(() => setNotice("Your items could not be attached. Tap the clip to try again."));
      }
      await connect(started, media);
      const went = (await api.liveGo(started.id)).live;
      setLive(went);
      setPhase("live");
    } catch (err) {
      closeConnection();
      if (started) await api.liveEnd(started.id).catch(() => undefined);
      setPhase("setup");
      setError(err instanceof Error && !("status" in err) && /^(timeout|failed|The stream address)/.test(err.message)
        ? "Could not connect your camera to the stream. Check your network and try again."
        : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function reconnectLeftover() {
    if (!leftover || busy) return;
    setBusy(true);
    setError(null);
    const media = cam.stream ?? (await cam.start());
    if (!media) { setBusy(false); return; }
    try {
      setPhase("connecting");
      await connect(leftover, media);
      const went = (await api.liveGo(leftover.id)).live;
      setLive(went);
      setLeftover(null);
      setPhase("live");
    } catch (err) {
      setPhase("setup");
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function discardLeftover() {
    if (!leftover) return;
    await api.liveEnd(leftover.id).catch(() => undefined);
    setLeftover(null);
  }

  async function finish(callApi = true) {
    if (!live) return;
    setBusy(true);
    try {
      const res = callApi ? await api.liveEnd(live.id) : { seconds: elapsed, peakViewers: feed.state?.peakViewers ?? 0, comments: feed.comments.length };
      setSummary({ seconds: res.seconds, peakViewers: res.peakViewers, comments: res.comments });
    } catch (err) {
      setError(errorMessage(err));
      setSummary({ seconds: elapsed, peakViewers: feed.state?.peakViewers ?? 0, comments: feed.comments.length });
    } finally {
      closeConnection();
      cam.stop();
      setPhase("ended");
      setConfirmEnd(false);
      setBusy(false);
    }
  }

  /** Before the live the choice waits for the stream; while live it is saved at once and viewers see it on their next poll. */
  async function attachItems(items: AttachedItem[]) {
    const stream = phase === "live" ? live : null;
    if (stream) setAttached((await api.setLiveAttachments(stream.id, toAttachmentRefs(items))).attachments);
    else setAttached(items);
  }

  async function flipCamera() {
    await cam.flip(async (track) => {
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === "video");
      await sender?.replaceTrack(track);
    });
  }

  useEffect(() => () => { pcRef.current?.close(); }, []);

  if (loading) return <Shell><p className="m-auto text-sm text-white/70">Loading…</p></Shell>;
  if (!config?.enabled || !config.live?.enabled) {
    return (
      <div className="cs-ended">
        <div className="cs-empty-card w-full max-w-sm">
          <span className="cs-empty-ico" aria-hidden><Hourglass /></span>
          <b>Going live is coming soon</b>
          <StudioLink href="/spotlight" className="cs-btn cs-btn--gold cs-btn--sm">{provider ? "Back to Studio" : "Back to Spotlight"}</StudioLink>
        </div>
      </div>
    );
  }
  if (!usable.length) {
    return (
      <div className="cs-ended">
        <div className="cs-empty-card w-full max-w-sm">
          <span className="cs-live-ico h-14 w-14 rounded-2xl" aria-hidden><Radio className="h-7 w-7" /></span>
          <b>Open a channel first</b>
          <StudioLink href="/studio" className="cs-btn cs-btn--gold cs-btn--sm"><Clapperboard aria-hidden />Open a channel</StudioLink>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------ the end screen (Screen 26)
  if (phase === "ended") {
    return (
      <div className="cs-ended">
        <span className="cs-ended-ico" aria-hidden><CheckCircle2 /></span>
        <div className="space-y-1">
          <h1 className="text-2xl font-extrabold">Your live has ended</h1>
          {title.trim() && <p className="text-sm text-ink-500">{title.trim()}</p>}
        </div>
        <div className="cs-ended-grid">
          <div className="cs-ended-stat"><small>Time</small><b>{clock(summary?.seconds ?? 0)}</b></div>
          <div className="cs-ended-stat"><small>Most watching</small><b>{String(summary?.peakViewers ?? 0)}</b></div>
          <div className="cs-ended-stat cs-ended-stat--full"><small>Comments</small><b>{String(summary?.comments ?? 0)}</b></div>
        </div>
        {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
        <button type="button" onClick={() => router.push(exitHref)} className="cs-btn cs-btn--gold w-full max-w-sm">Done</button>
      </div>
    );
  }

  const live_ = phase === "live" && live;
  return (
    <Shell>
      <video ref={attachPreview} muted playsInline autoPlay aria-label="Your camera" className="absolute inset-0 h-full w-full object-cover" style={{ transform: cam.facing === "user" ? "scaleX(-1)" : undefined }} />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/60 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] bg-gradient-to-t from-black/80 via-black/30 to-transparent" />

      {/* top bar */}
      <div className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 px-4" style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}>
        {live_ ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3 py-1.5 text-xs font-extrabold tracking-wide"><span className="h-2 w-2 animate-pulse rounded-full bg-white" />{live_.mock ? "DEMO" : "LIVE"} {clock(elapsed)}</span>
            {live_.mock && <span className="inline-flex items-center rounded-full bg-amber-500/90 px-2.5 py-1 text-[11px] font-extrabold text-black">Practice mode · not broadcasting</span>}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/50 px-3 py-1.5 text-xs font-bold backdrop-blur-md"><Eye className="h-3.5 w-3.5" aria-hidden />{(feed.state?.viewers ?? 0).toLocaleString()}</span>
          </div>
        ) : (
          <button type="button" onClick={() => router.back()} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-full bg-black/40 backdrop-blur-md"><X className="h-5 w-5" aria-hidden /></button>
        )}
        {live_ ? (
          <button type="button" onClick={() => setConfirmEnd(true)} className="rounded-full bg-red-600 px-4 py-2 text-xs font-extrabold text-white">End</button>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-black/45 px-3 py-1.5 text-xs font-bold text-white backdrop-blur-md"><Radio className="h-3.5 w-3.5" aria-hidden />Go live</span>
        )}
      </div>

      {/* side buttons */}
      <div className="absolute right-3 z-20 flex flex-col items-center gap-3" style={{ top: "calc(max(0.75rem, env(safe-area-inset-top)) + 3.5rem)" }}>
        <RoundButton label="Flip camera" onClick={() => void flipCamera()}><SwitchCamera className="h-5 w-5" aria-hidden /></RoundButton>
        <RoundButton label={cam.micOn ? "Mute microphone" : "Unmute microphone"} onClick={cam.toggleMic}>{cam.micOn ? <Mic className="h-5 w-5" aria-hidden /> : <MicOff className="h-5 w-5 text-red-400" aria-hidden />}</RoundButton>
        {live_ && config.live.helperEnabled && <RoundButton label="Add a helper device" onClick={() => setHelperOpen(true)}><UsersRound className="h-5 w-5" aria-hidden /></RoundButton>}
        <span className="relative">
          <RoundButton label="Attach to stream" onClick={() => setAttachOpen(true)}><Paperclip className="h-5 w-5" aria-hidden /></RoundButton>
          {attached.length > 0 && <span className="pointer-events-none absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-gold px-1 text-[11px] font-extrabold text-ink-gold ring-2 ring-black/40" data-testid="live-attach-count">{attached.length}</span>}
        </span>
      </div>

      {/* bottom */}
      <div className="absolute inset-x-0 bottom-0 z-20 space-y-3 px-4 pr-4" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
        {notice && <p role="status" className="rounded-2xl bg-gold px-4 py-2 text-xs font-bold text-ink-gold">{notice}</p>}
        {live_ ? (
          <>
            {feed.state?.commentsEnabled !== false && (
              <>
                <LiveCommentList api={api} comments={feed.comments} pinned={feed.state?.pinned ?? null} canModerate streamId={live.id} max={6} className="pr-14"
                  onChanged={(id, change) => feed.patch((prev) => prev.map((c) => (c.id === id ? { ...c, hidden: change === "hide" ? true : c.hidden, pinned: change === "pin" } : c)))}
                />
                <LiveCommentInput api={api} streamId={live.id} maxChars={feed.state?.maxCommentChars ?? 200} placeholder="Reply to viewers" onSent={feed.refresh} />
              </>
            )}
          </>
        ) : (
          <>
            {(cam.error || error) && <p role="alert" className="rounded-2xl bg-red-600/90 px-4 py-3 text-sm font-semibold">{cam.error ?? error}</p>}
            <div className="space-y-3 rounded-[26px] bg-black/55 p-4 backdrop-blur-md">
              {usable.length > 1 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-white/85">Go live as</p>
                  <div className="grid grid-cols-2 gap-2.5" role="group" aria-label="Go live as">
                    {usable.map((i) => {
                      const key = `${i.type}:${i.id}`;
                      const on = !!(identity && key === `${identity.type}:${identity.id}`);
                      const Icon = i.type === "restaurant" ? UtensilsCrossed : Clapperboard;
                      return (
                        <button key={key} type="button" aria-pressed={on} onClick={() => setIdentityKey(key)}
                          className={`flex flex-col items-center justify-center gap-2 rounded-2xl border-[1.5px] px-3 py-3 text-xs font-extrabold transition ${on ? "border-gold bg-gold/15 text-white" : "border-white/15 bg-white/5 text-white/85"}`}>
                          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gold/20 text-gold-400" aria-hidden><Icon className="h-5 w-5" /></span>
                          <span className="truncate">{KIND_LABEL[i.type] ?? i.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="flex items-center gap-2.5 rounded-2xl bg-white/10 px-3.5 text-white">
                <Pencil className="h-4 w-4 shrink-0 text-white/60" aria-hidden />
                <input id="live-title" aria-label="What are you going live about?" value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} placeholder="What's happening?" className="h-11 w-full bg-transparent text-sm font-semibold text-white outline-none placeholder:text-white/55" />
              </div>
            </div>
            {cam.error
              ? <button type="button" onClick={() => void cam.start()} className="min-h-14 w-full rounded-full bg-gold px-6 text-base font-extrabold text-ink-gold">Try the camera again</button>
              : <button type="button" disabled={busy || phase === "connecting" || !cam.stream} onClick={() => void goLive()} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-gold px-6 text-base font-extrabold text-ink-gold transition active:scale-[0.98] disabled:opacity-60">
                {phase === "connecting" ? <><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Connecting…</> : <><Radio className="h-5 w-5" aria-hidden />Go live</>}
              </button>}
          </>
        )}
      </div>

      {/* Screen 22: Stream still open sheet */}
      {!live_ && leftover && (
        <div className="cs-overlay" role="dialog" aria-modal="true" aria-label="Stream still open">
          <button type="button" className="cs-overlay-bg" aria-label="Close" onClick={() => setLeftover(null)} />
          <div className="cs-sheet">
            <div className="cs-sheet-handle" aria-hidden><span /></div>
            <div className="cs-sheet-head">
              <h2>Stream still open</h2>
              <button type="button" onClick={() => setLeftover(null)} aria-label="Close" className="cs-sheet-x"><X aria-hidden /></button>
            </div>
            <div className="cs-sheet-body">
              <div className="cs-action-row">
                <span className="cs-live-ico" aria-hidden><Radio /></span>
                <div className="cs-action-row-copy">
                  <b>{leftover.title || "Live stream"}</b>
                  <small>Waiting to reconnect</small>
                </div>
              </div>
              <button type="button" disabled={busy} onClick={() => void discardLeftover()} className="cs-btn cs-btn--danger-outline cs-full">
                <Square className="h-4 w-4" aria-hidden />End it
              </button>
            </div>
            <div className="cs-sheet-foot">
              <button type="button" disabled={busy} onClick={() => void reconnectLeftover()} className="cs-btn cs-btn--gold cs-full">
                <Play className="h-4 w-4" aria-hidden />Carry on
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Screen 25: End confirm dialog */}
      <CsConfirm
        open={confirmEnd}
        onClose={() => setConfirmEnd(false)}
        icon={<Radio />}
        tone="danger"
        title="End your live?"
        body="Everyone watching sees it ended."
        cancelLabel="Keep going"
        confirmLabel="End live"
        busy={busy}
        onConfirm={() => void finish()}
      />

      <AttachPicker open={attachOpen} onClose={() => setAttachOpen(false)} value={attached} max={config.attachments?.maxStreamAttachments} onAttach={attachItems} />
      {live && <HelperSheet open={helperOpen} onClose={() => setHelperOpen(false)} streamId={live.id} />}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-black text-white">{children}</div>;
}

function RoundButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-label={label} onClick={onClick} className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md transition active:scale-95">{children}</button>;
}
