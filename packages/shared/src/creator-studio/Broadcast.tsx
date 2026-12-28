"use client";

import type { MyAiring, PublisherView } from "../index.js";
import { ArrowDown, ArrowUp, CalendarClock, CalendarPlus, Clock, ExternalLink, MessagesSquare, Minus, Plus, Radio, Trash2, Tv, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { countdownText, KIND_LABEL, whenText, airingContentLabel } from "./airing-format.js";
import { CsField, CsLoading, CsNotice } from "./kit.js";
import { useMyChannel } from "./useMyChannel.js";
import { useStudio, useStudioNavAction, StudioLink } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";

type Video = { id: string; title: string | null; durationSeconds: number | null; posterUrl: string | null; createdAt: string };

const mmss = (total: number) => {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.round(total % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
};
/** A date for a datetime-local field, in the phone's own time. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const videoName = (v: Video) => v.title?.trim() || `Video from ${new Date(v.createdAt.replace(" ", "T") + "Z").toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;

/** A video's poster, or a gold placeholder when it has none or it fails to load. */
function Poster({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return <span className="cs-vid-ph"><Radio aria-hidden /></span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" onError={() => setFailed(true)} />;
}

/**
 * A broadcast: pick videos you have already uploaded, put them in order, choose when it goes on air. Everyone who
 * tunes in watches the same moment, with live chat, like a TV channel. Below are your upcoming and past airings.
 * "Schedule broadcast" is the bottom-nav action.
 */
export default function BroadcastPage() {
  const { api } = useStudio();
  const { config, identities, loading } = useMyChannel();
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState<"soon" | "pick">("soon");
  const [at, setAt] = useState("");
  const [loops, setLoops] = useState(1);
  const [identityKey, setIdentityKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [airings, setAirings] = useState<MyAiring[] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [editing, setEditing] = useState<{ id: string; at: string } | null>(null);
  const ctaRef = useRef<() => void>(() => undefined);

  const live = config?.live;
  const usable: PublisherView[] = useMemo(
    () => identities.filter((i) => (i.type === "personal" ? config?.publishing?.personalPosting : config?.publishing?.publishers.includes(i.type))),
    [identities, config],
  );
  const identity = usable.find((i) => `${i.type}:${i.id}` === identityKey) ?? usable[0] ?? null;
  const byId = useMemo(() => new Map((videos ?? []).map((v) => [v.id, v])), [videos]);
  const total = picked.reduce((n, id) => n + (byId.get(id)?.durationSeconds ?? 0), 0);
  const maxLoops = Math.max(1, live?.maxLoops ?? 1);
  const repeat = Math.min(loops, maxLoops);

  const loadAirings = useCallback(() => { api.myAirings().then((r) => setAirings(r.airings)).catch(() => setAirings([])); }, []);
  useEffect(() => {
    if (!live?.broadcastsEnabled && !live?.premieresEnabled) return;
    api.myReadyVideos().then((r) => setVideos(r.assets)).catch((e) => { setVideos([]); setError(errorMessage(e)); });
    loadAirings();
  }, [live?.broadcastsEnabled, live?.premieresEnabled, loadAirings]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  const inNav = useStudioNavAction(!loading && live?.broadcastsEnabled ? { label: busy ? "Scheduling…" : "Schedule broadcast", icon: CalendarPlus, busy, disabled: busy, onClick: () => ctaRef.current() } : null);

  if (loading) return <CsLoading />;
  if (!live?.broadcastsEnabled && !live?.premieresEnabled) {
    return (
      <div className="space-y-3 px-4 py-12 text-center">
        <Radio className="mx-auto h-10 w-10 text-gold" aria-hidden />
        <h1 className="text-lg font-bold text-ink">Broadcasts are coming soon</h1>
        <p className="text-sm text-ink-500">They are not open yet. Check back shortly.</p>
      </div>
    );
  }

  const maxItems = live.maxProgramItems ?? 12;
  const move = (i: number, d: -1 | 1) => setPicked((p) => { const n = [...p]; const j = i + d; if (j < 0 || j >= n.length) return p; [n[i], n[j]] = [n[j]!, n[i]!]; return n; });
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(0, maxItems)));
  const whenOk = when === "soon" || at !== "";
  const canSend = !!identity && title.trim().length > 0 && picked.length > 0 && whenOk && !busy;

  async function schedule() {
    if (!identity) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const r = await api.createBroadcast({ publisherType: identity.type, publisherId: identity.id, title: title.trim(), assetIds: picked, startsAt: when === "pick" ? new Date(at).toISOString() : null, loops: repeat });
      setDone(`“${r.airing.title}” is set for ${whenText(r.airing.startsAt)}.`);
      setPicked([]);
      setTitle("");
      setLoops(1);
      loadAirings();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  ctaRef.current = () => {
    if (busy) return;
    if (canSend) { void schedule(); return; }
    if (!title.trim()) { document.getElementById("bc-title")?.focus(); return; }
    if (picked.length === 0) { setError("Choose at least one video."); return; }
    if (!whenOk) document.getElementById("bc-at")?.focus();
  };

  async function cancel(id: string) {
    setError(null);
    try { await api.cancelAiring(id); loadAirings(); } catch (err) { setError(errorMessage(err)); }
  }
  async function saveTime() {
    if (!editing) return;
    setError(null);
    try { await api.rescheduleAiring(editing.id, new Date(editing.at).toISOString()); setEditing(null); loadAirings(); } catch (err) { setError(errorMessage(err)); }
  }
  const upcoming = (airings ?? []).filter((a) => a.status === "scheduled").length;

  return (
    <div className="cs">
      <h1 className="page-title">Broadcast</h1>

      {live.broadcastsEnabled && (
        <>
          <section className="cs-card">
            <h2 className="cs-h"><span className="cs-num">1</span>Name your broadcast</h2>
            <CsField id="bc-title" label="Name" value={title} onChange={setTitle} maxLength={140} placeholder="Sunday Cooking Hour" />
            {usable.length > 1 && (
              <div className="cs-opts" role="group" aria-label="Broadcast as">
                {usable.map((i) => { const key = `${i.type}:${i.id}`; const on = !!identity && key === `${identity.type}:${identity.id}`; return <button key={key} type="button" aria-pressed={on} onClick={() => setIdentityKey(key)} className={on ? "cs-opt is-on" : "cs-opt"}>{i.name}</button>; })}
              </div>
            )}
          </section>

          <section className="cs-card">
            <h2 className="cs-h"><span className="cs-num">2</span>Choose the videos<span className="cs-right">Up to {maxItems}</span></h2>
            {videos === null && <p className="cs-muted" aria-busy>Loading your videos…</p>}
            {videos?.length === 0 && <p className="cs-empty">No ready videos yet. <StudioLink href="/studio/new">Upload one</StudioLink></p>}
            {videos && videos.length > 0 && (
              <ul className="cs-vids">
                {videos.map((v) => {
                  const on = picked.includes(v.id);
                  return (
                    <li key={v.id}>
                      <button type="button" aria-pressed={on} onClick={() => toggle(v.id)} className={on ? "cs-vid is-on" : "cs-vid"}>
                        <Poster url={v.posterUrl} />
                        <span className="cs-vid-copy"><b>{videoName(v)}</b><small>{mmss(v.durationSeconds ?? 0)}</small></span>
                        <span className="cs-vid-pick">{on ? picked.indexOf(v.id) + 1 : <Plus aria-hidden />}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {picked.length > 0 && (
              <div className="cs-order">
                <p className="cs-label">Playing order · {mmss(total)} in all</p>
                <ul>
                  {picked.map((id, i) => (
                    <li key={id} className="cs-ord">
                      <span className="cs-ord-n">{i + 1}</span>
                      <b>{byId.get(id) ? videoName(byId.get(id)!) : id}</b>
                      <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="cs-ico"><ArrowUp aria-hidden /></button>
                      <button type="button" aria-label="Move down" disabled={i === picked.length - 1} onClick={() => move(i, 1)} className="cs-ico"><ArrowDown aria-hidden /></button>
                      <button type="button" aria-label="Remove" onClick={() => toggle(id)} className="cs-ico cs-ico--danger"><Trash2 aria-hidden /></button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {maxLoops > 1 && (
            <section className="cs-card">
              <h2 className="cs-h"><span className="cs-num">3</span>Repeat it?<span className="cs-right">Up to {maxLoops} times</span></h2>
              <div className="cs-step">
                <button type="button" aria-label="Fewer times" disabled={repeat <= 1} onClick={() => setLoops(repeat - 1)} className="cs-step-btn"><Minus aria-hidden /></button>
                <b aria-live="polite">{repeat === 1 ? "Plays once" : `Plays ${repeat} times`}</b>
                <button type="button" aria-label="More times" disabled={repeat >= maxLoops} onClick={() => setLoops(repeat + 1)} className="cs-step-btn"><Plus aria-hidden /></button>
              </div>
              {total > 0 && repeat > 1 && <p className="cs-muted">Scheduled content: {mmss(total * repeat)} across {repeat} plays. Actual playback may differ.</p>}
            </section>
          )}

          <section className="cs-card">
            <h2 className="cs-h"><span className="cs-num">{maxLoops > 1 ? 4 : 3}</span>When does it go on air?</h2>
            <div className="cs-opts" role="group" aria-label="When">
              <button type="button" aria-pressed={when === "soon"} onClick={() => setWhen("soon")} className={when === "soon" ? "cs-opt is-on" : "cs-opt"}><Clock aria-hidden />{live.minLeadMinutes ? `In ${live.minLeadMinutes} minutes` : "Right away"}</button>
              <button type="button" aria-pressed={when === "pick"} onClick={() => setWhen("pick")} className={when === "pick" ? "cs-opt is-on" : "cs-opt"}><CalendarClock aria-hidden />Pick a time</button>
            </div>
            {when === "pick" && <CsField id="bc-at" label="On air at" type="datetime-local" value={at} onChange={setAt} min={localInput(new Date())} hint={`Up to ${live.maxLeadDays ?? 30} days ahead.`} />}
          </section>

          {error && <CsNotice tone="error">{error}</CsNotice>}
          {done && <CsNotice tone="ok">{done}</CsNotice>}
          {!inNav && <button type="button" disabled={!canSend} onClick={() => void schedule()} className="cs-btn cs-btn--gold cs-full"><CalendarPlus aria-hidden />{busy ? "Scheduling…" : "Schedule broadcast"}</button>}
        </>
      )}
      {!live.broadcastsEnabled && error && <CsNotice tone="error">{error}</CsNotice>}

      <h2 className="cs-sec"><Tv aria-hidden />Your broadcasts and premieres{upcoming > 0 && <span className="cs-count">{upcoming} scheduled</span>}</h2>
      <section className="cs-card cs-airs">
        {airings === null && <p className="cs-muted" aria-busy>Loading…</p>}
        {airings?.length === 0 && <p className="cs-muted">Nothing scheduled yet.</p>}
        {airings && airings.length > 0 && (
          <ul>
            {airings.map((a) => {
              const left = new Date(a.startsAt).getTime() - now;
              return (
                <li key={a.id} className="cs-air">
                  <div className="cs-air-top">
                    <div className="cs-air-copy">
                      <b>{a.title}</b>
                      <small>{KIND_LABEL[a.kind]} · {whenText(a.startsAt)}</small>
                      {airingContentLabel(a)&&<small>{airingContentLabel(a)} (planned, not actual viewing)</small>}
                      <small>{a.status === "scheduled" ? `Starts in ${countdownText(left)} · ${a.reminders} reminder${a.reminders === 1 ? "" : "s"}` : a.status === "on_air" ? "On air now" : `Ended · most watching ${a.peakViewers}`}</small>
                    </div>
                    <span className={a.status === "on_air" ? "cs-pill cs-pill--live" : a.status === "scheduled" ? "cs-pill" : "cs-pill cs-pill--muted"}>{a.status === "scheduled" ? "Scheduled" : a.status === "on_air" ? "On air" : "Ended"}</span>
                  </div>
                  {editing?.id === a.id && (
                    <>
                      <CsField id={`bc-edit-${a.id}`} label="New time" type="datetime-local" value={editing.at} onChange={(v) => setEditing({ id: a.id, at: v })} min={localInput(new Date())} />
                      <div className="cs-pair">
                        <button type="button" onClick={() => setEditing(null)} className="cs-btn cs-btn--sm">Cancel</button>
                        <button type="button" onClick={() => void saveTime()} disabled={!editing.at} className="cs-btn cs-btn--sm cs-btn--gold">Save</button>
                      </div>
                    </>
                  )}
                  <div className="cs-air-acts">
                    <StudioLink href={`/post/${a.postId}`} className="cs-btn cs-btn--sm"><ExternalLink aria-hidden />Open</StudioLink>
                    {a.status === "on_air" && <StudioLink href="/live/helper" className="cs-btn cs-btn--sm cs-btn--gold"><MessagesSquare aria-hidden />Chat</StudioLink>}
                    {a.status === "scheduled" && editing?.id !== a.id && <button type="button" onClick={() => setEditing({ id: a.id, at: localInput(new Date(a.startsAt)) })} className="cs-btn cs-btn--sm"><Clock aria-hidden />Change time</button>}
                    {a.status === "scheduled" && <button type="button" onClick={() => void cancel(a.id)} className="cs-btn cs-btn--sm cs-btn--danger"><X aria-hidden />{a.kind === "premiere" ? "Skip premiere" : "Cancel"}</button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
