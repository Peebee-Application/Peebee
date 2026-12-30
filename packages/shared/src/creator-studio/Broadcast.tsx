"use client";

import type { MyAiring, PublisherView } from "../index.js";
import { ArrowDown, ArrowUp, CalendarClock, CalendarPlus, Clapperboard, Clock, ExternalLink, MessagesSquare, Minus, Plus, Radio, Trash2, Tv, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { countdownText, KIND_LABEL, whenText, airingContentLabel } from "./airing-format.js";
import { CsField, CsLoading, CsNotice, CsSegmented } from "./kit.js";
import { useMyChannel } from "./useMyChannel.js";
import { useStudio, useStudioNavAction, StudioLink } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { Select } from "@peebee/shared/select";

type Video = { id: string; title: string | null; durationSeconds: number | null; posterUrl: string | null; createdAt: string };
type Tab = "schedule" | "list";

const mmss = (total: number) => {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.round(total % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
};
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const videoName = (v: Video) => v.title?.trim() || `Video from ${new Date(v.createdAt.replace(" ", "T") + "Z").toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;

function Poster({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return <span className="cs-vid-ph"><Radio aria-hidden /></span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" onError={() => setFailed(true)} />;
}

/** Broadcasts (Screens 30–32): Schedule / Your broadcasts segmented switch, clean single-column form & airing cards. */
export default function BroadcastPage() {
  const { api } = useStudio();
  const { config, identities, loading } = useMyChannel();
  const [tab, setTab] = useState<Tab>("schedule");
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

  const loadAirings = useCallback(() => { api.myAirings().then((r) => setAirings(r.airings)).catch(() => setAirings([])); }, [api]);
  useEffect(() => {
    if (!live?.broadcastsEnabled && !live?.premieresEnabled) return;
    api.myReadyVideos().then((r) => setVideos(r.assets)).catch((e) => { setVideos([]); setError(errorMessage(e)); });
    loadAirings();
  }, [api, live?.broadcastsEnabled, live?.premieresEnabled, loadAirings]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (!loading && !live?.broadcastsEnabled) setTab("list"); }, [loading, live?.broadcastsEnabled]);

  const inNav = useStudioNavAction(!loading && live?.broadcastsEnabled ? { label: busy ? "Scheduling…" : "Schedule broadcast", icon: CalendarPlus, busy, disabled: busy, onClick: () => { if (tab !== "schedule") setTab("schedule"); else ctaRef.current(); } } : null);

  if (loading) return <CsLoading />;
  if (!live?.broadcastsEnabled && !live?.premieresEnabled) {
    return (
      <div className="cs-empty-card">
        <span className="cs-empty-ico" aria-hidden><Tv /></span>
        <b>Broadcasts are coming soon</b>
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
      setTab("list");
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

  const unpicked = (videos ?? []).filter((v) => !picked.includes(v.id));

  return (
    <div className="cs">
      <h1 className="page-title">Broadcast</h1>

      {live.broadcastsEnabled && (
        <CsSegmented<Tab>
          ariaLabel="Broadcast views"
          value={tab}
          onChange={setTab}
          options={[
            { id: "schedule", label: "Schedule" },
            { id: "list", label: "Your broadcasts" },
          ]}
        />
      )}

      {error && <CsNotice tone="error">{error}</CsNotice>}
      {done && <CsNotice tone="ok">{done}</CsNotice>}

      {tab === "schedule" && live.broadcastsEnabled && (
        <div className="space-y-4">
          <CsField id="bc-title" label="Name" value={title} onChange={setTitle} maxLength={140} placeholder="Sunday Cooking Hour" />

          {usable.length > 1 && identity && (
            <label className="cs-field">
              <span className="cs-label">Broadcast as</span>
              <span className="cs-box field-box">
                <span className="cs-pre" aria-hidden><Clapperboard /></span>
                <Select sizing="stretch" value={`${identity.type}:${identity.id}`} onValueChange={setIdentityKey} className="h-12 w-full text-sm font-bold text-ink outline-none">
                  {usable.map((i) => <option key={`${i.type}:${i.id}`} value={`${i.type}:${i.id}`}>{i.name}</option>)}
                </Select>
              </span>
            </label>
          )}

          {maxLoops > 1 && (
            <div className="space-y-2">
              <span className="cs-label mb-0">Plays</span>
              <div className="cs-step">
                <button type="button" aria-label="Fewer times" disabled={repeat <= 1} onClick={() => setLoops(repeat - 1)} className="cs-step-btn"><Minus aria-hidden /></button>
                <b aria-live="polite">{repeat === 1 ? "1 time" : `${repeat} times`}</b>
                <button type="button" aria-label="More times" disabled={repeat >= maxLoops} onClick={() => setLoops(repeat + 1)} className="cs-step-btn"><Plus aria-hidden /></button>
              </div>
              {total > 0 && repeat > 1 && <p className="cs-muted">Scheduled content: {mmss(total * repeat)} across {repeat} plays.</p>}
            </div>
          )}

          <div className="space-y-2.5">
            <span className="cs-label mb-0">When</span>
            <div className="cs-opts" role="group" aria-label="When">
              <button type="button" aria-pressed={when === "soon"} onClick={() => setWhen("soon")} className={when === "soon" ? "cs-opt cs-opt--stack is-on" : "cs-opt cs-opt--stack"}>
                <span className="cs-opt-ico" aria-hidden><Clock /></span>
                <span>{live.minLeadMinutes ? `In ${live.minLeadMinutes} min` : "Right away"}</span>
              </button>
              <button type="button" aria-pressed={when === "pick"} onClick={() => setWhen("pick")} className={when === "pick" ? "cs-opt cs-opt--stack is-on" : "cs-opt cs-opt--stack"}>
                <span className="cs-opt-ico" aria-hidden><CalendarClock /></span>
                <span>Pick a time</span>
              </button>
            </div>
            {when === "pick" && <CsField id="bc-at" label="On air at" type="datetime-local" value={at} onChange={setAt} min={localInput(new Date())} hint={`Up to ${live.maxLeadDays ?? 30} days ahead.`} />}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="cs-label mb-0">Videos · {picked.length} picked</span>
              <span className="text-xs font-semibold text-ink-500">Up to {maxItems}</span>
            </div>
            {videos === null && <p className="cs-muted" aria-busy>Loading your videos…</p>}
            {videos?.length === 0 && <div className="cs-empty-card"><span className="cs-empty-ico" aria-hidden><Tv /></span><b>No ready videos yet</b><StudioLink href="/studio/new" className="cs-btn cs-btn--gold cs-btn--sm">Upload one</StudioLink></div>}
            {picked.length > 0 && (
              <ul className="cs-vids">
                {picked.map((id, i) => {
                  const v = byId.get(id);
                  return (
                    <li key={id} className="cs-vid is-on">
                      <span className="cs-vid-badge">{i + 1}</span>
                      <Poster url={v?.posterUrl ?? null} />
                      <button type="button" onClick={() => toggle(id)} className="cs-vid-copy text-left">
                        <b>{v ? videoName(v) : id}</b>
                        <small>{mmss(v?.durationSeconds ?? 0)}</small>
                      </button>
                      <div className="cs-vid-move">
                        <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="cs-ico"><ArrowUp aria-hidden /></button>
                        <button type="button" aria-label="Move down" disabled={i === picked.length - 1} onClick={() => move(i, 1)} className="cs-ico"><ArrowDown aria-hidden /></button>
                        <button type="button" aria-label="Remove" onClick={() => toggle(id)} className="cs-ico cs-ico--danger"><Trash2 aria-hidden /></button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {unpicked.length > 0 && (
              <ul className="cs-vids">
                {unpicked.map((v) => (
                  <li key={v.id}>
                    <button type="button" aria-pressed="false" onClick={() => toggle(v.id)} className="cs-vid">
                      <Poster url={v.posterUrl} />
                      <span className="cs-vid-copy"><b>{videoName(v)}</b><small>{mmss(v.durationSeconds ?? 0)}</small></span>
                      <span className="cs-ico" aria-hidden><Plus /></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {!inNav && <button type="button" disabled={!canSend} onClick={() => void schedule()} className="cs-btn cs-btn--gold cs-full"><CalendarPlus aria-hidden />{busy ? "Scheduling…" : "Schedule broadcast"}</button>}
        </div>
      )}

      {tab === "list" && (
        <div className="cs-airs">
          {airings === null && <p className="cs-empty" aria-busy>Loading…</p>}
          {airings?.length === 0 && (
            <div className="cs-empty-card">
              <span className="cs-empty-ico" aria-hidden><Tv /></span>
              <b>Nothing scheduled yet</b>
            </div>
          )}
          {airings?.map((a) => {
            const left = new Date(a.startsAt).getTime() - now;
            return (
              <article key={a.id} className="cs-air">
                <div className="cs-air-top">
                  <span className="cs-vid-ph"><Tv aria-hidden /></span>
                  <div className="cs-air-copy">
                    <b>{a.title}</b>
                    <small>{KIND_LABEL[a.kind]} · {whenText(a.startsAt)}</small>
                    {airingContentLabel(a) && <small>{airingContentLabel(a)}</small>}
                    <small>{a.status === "scheduled" ? `Starts in ${countdownText(left)} · ${a.reminders} reminder${a.reminders === 1 ? "" : "s"}` : a.status === "on_air" ? "On air now" : `Most watching ${a.peakViewers}`}</small>
                  </div>
                  <span className={a.status === "on_air" ? "cs-pill cs-pill--live" : a.status === "scheduled" ? "cs-pill" : "cs-pill cs-pill--muted"}>
                    {a.status === "scheduled" ? "Scheduled" : a.status === "on_air" ? "On air" : "Ended"}
                  </span>
                </div>
                {editing?.id === a.id && (
                  <div className="space-y-2.5 pt-1">
                    <CsField id={`bc-edit-${a.id}`} label="New time" type="datetime-local" value={editing.at} onChange={(v) => setEditing({ id: a.id, at: v })} min={localInput(new Date())} />
                    <div className="cs-pair">
                      <button type="button" onClick={() => setEditing(null)} className="cs-btn cs-btn--outline cs-btn--sm">Cancel</button>
                      <button type="button" onClick={() => void saveTime()} disabled={!editing.at} className="cs-btn cs-btn--gold cs-btn--sm">Save</button>
                    </div>
                  </div>
                )}
                <div className="cs-air-acts">
                  <StudioLink href={`/post/${a.postId}`} className="cs-btn cs-btn--outline cs-btn--sm"><ExternalLink aria-hidden />Open</StudioLink>
                  {a.status === "on_air" && <StudioLink href="/live/helper" className="cs-btn cs-btn--outline cs-btn--sm"><MessagesSquare aria-hidden />Chat</StudioLink>}
                  {a.status === "scheduled" && editing?.id !== a.id && <button type="button" onClick={() => setEditing({ id: a.id, at: localInput(new Date(a.startsAt)) })} className="cs-btn cs-btn--outline cs-btn--sm"><Clock aria-hidden />Change time</button>}
                  {a.status === "scheduled" && <button type="button" onClick={() => void cancel(a.id)} className="cs-btn cs-btn--outline cs-btn--sm"><X aria-hidden />{a.kind === "premiere" ? "Skip" : "Cancel"}</button>}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
