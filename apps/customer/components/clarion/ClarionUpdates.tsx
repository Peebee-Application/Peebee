"use client";

/* eslint-disable @next/next/no-img-element */
import {
  CLARION_CELEBRATE_REACTION, friendlyErrorMessage,
  type ClarionEntityType, type ClarionReactionCount, type ClarionUpdateMediaView, type ClarionUpdateView,
} from "@peebee/shared";
import { ChevronLeft, ChevronRight, ImageIcon, Images, Megaphone, NotebookPen, Pause, Play, SmilePlus, Sparkles, Trophy, Video, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { api } from "../../lib/api";
import "./clarion-updates.css";

/* ------------------------------------------------------------------ data source */

export type UpdatesSource =
  | { mode: "practice"; key: string; seed: () => { updates: ClarionUpdateView[]; reactions: string[] } }
  | { mode: "live"; entityType: ClarionEntityType; id: string };

type TargetType = "update" | "media";
type State = { status: "idle" | "loading" | "ready" | "error"; updates: ClarionUpdateView[]; reactions: string[]; message?: string };

const practiceStore = new Map<string, { updates: ClarionUpdateView[]; reactions: string[] }>();

function toggleLocal(list: ClarionReactionCount[], mine: string[], emoji: string) {
  const had = mine.includes(emoji);
  const next = list.map(r => (r.emoji === emoji ? { ...r, count: r.count + (had ? -1 : 1) } : r)).filter(r => r.count > 0);
  if (!had && !list.some(r => r.emoji === emoji)) next.push({ emoji, count: 1 });
  return { reactions: next, mine: had ? mine.filter(e => e !== emoji) : [...mine, emoji] };
}

function applyReaction(updates: ClarionUpdateView[], type: TargetType, id: string, fn: (r: ClarionReactionCount[], m: string[]) => { reactions: ClarionReactionCount[]; mine: string[] }) {
  return updates.map(u => {
    if (type === "update" && u.id === id) return { ...u, ...fn(u.reactions, u.mine) };
    if (type === "media" && u.media.some(m => m.id === id)) return { ...u, media: u.media.map(m => (m.id === id ? { ...m, ...fn(m.reactions, m.mine) } : m)) };
    return u;
  });
}

/** Loads a call's updates (practice or live) and keeps reactions in step, optimistically. */
export function useClarionUpdates(source: UpdatesSource | null) {
  const [state, setState] = useState<State>({ status: "idle", updates: [], reactions: [] });
  const [toast, setToast] = useState<string | null>(null);
  const sourceKey = source ? (source.mode === "practice" ? "p:" + source.key : "l:" + source.entityType + ":" + source.id) : "";
  const sourceRef = useRef(source);
  sourceRef.current = source;

  const load = useCallback(async () => {
    const s = sourceRef.current;
    if (!s) return;
    if (s.mode === "practice") {
      const hit = practiceStore.get(s.key) ?? s.seed();
      practiceStore.set(s.key, hit);
      setState({ status: "ready", ...hit });
      return;
    }
    setState(cur => ({ ...cur, status: cur.updates.length ? "ready" : "loading" }));
    try {
      const r = await api.clarionUpdates(s.entityType, s.id);
      setState({ status: "ready", updates: r.updates, reactions: r.reactions });
    } catch (err) {
      setState(cur => ({ ...cur, status: cur.updates.length ? "ready" : "error", message: friendlyErrorMessage(err) }));
    }
  }, []);

  useEffect(() => { void load(); }, [load, sourceKey]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const react = useCallback(async (type: TargetType, id: string, emoji: string) => {
    const s = sourceRef.current;
    if (!s) return;
    setState(cur => {
      const updates = applyReaction(cur.updates, type, id, (r, m) => toggleLocal(r, m, emoji));
      if (s.mode === "practice") practiceStore.set(s.key, { updates, reactions: cur.reactions });
      return { ...cur, updates };
    });
    if (s.mode === "practice") return;
    try {
      const r = await api.reactToClarion(type, id, emoji);
      setState(cur => ({ ...cur, updates: applyReaction(cur.updates, type, id, () => ({ reactions: r.reactions, mine: r.mine })) }));
    } catch (err) {
      setState(cur => ({ ...cur, updates: applyReaction(cur.updates, type, id, (rr, m) => toggleLocal(rr, m, emoji)) }));
      const msg = friendlyErrorMessage(err);
      setToast(/sign in|401|unauthori/i.test(String((err as Error)?.message ?? msg)) ? "Sign in to react" : msg);
    }
  }, []);

  return { ...state, toast, react, reload: load };
}

/* ---------------------------------------------------------------- formatting */

const toDate = (sql: string) => new Date(sql.includes("T") ? sql : sql.replace(" ", "T") + "Z");
export const shortDate = (sql: string) => {
  const d = toDate(sql);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "Africa/Kampala" });
};
const clock = (s: number) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const isFileVideo = (url: string) => !/\.(webp|jpe?g|png|gif|avif)(\?|$)/i.test(url);
const plural = (n: number, one: string, many: string) => n + " " + (n === 1 ? one : many);

/* ------------------------------------------------------------------ reactions */

export function ReactionRow({ reactions, mine, choices, onReact, celebrate, label }: {
  reactions: ClarionReactionCount[]; mine: string[]; choices: string[]; onReact: (emoji: string) => void; celebrate?: boolean; label: string;
}) {
  const [open, setOpen] = useState(false);
  const core = choices.filter(e => e !== CLARION_CELEBRATE_REACTION).slice(0, 6);
  const cat = choices.filter(e => e !== CLARION_CELEBRATE_REACTION).slice(6);
  const shown = [...reactions].sort((a, b) => b.count - a.count).slice(0, 4);
  const pick = (emoji: string) => { onReact(emoji); setOpen(false); };
  return (
    <div>
      <div className="cup-rx" role="group" aria-label={"Reactions to " + label}>
        {shown.map(r => (
          <button key={r.emoji} type="button" className={"rx" + (mine.includes(r.emoji) ? " on" : "")} aria-pressed={mine.includes(r.emoji)} aria-label={r.emoji + " " + r.count} onClick={() => onReact(r.emoji)}>
            <span className="cup-e" aria-hidden>{r.emoji}</span>{r.count}
          </button>
        ))}
        <button type="button" className="rx add" aria-label="Add reaction" aria-expanded={open} onClick={() => setOpen(v => !v)}><SmilePlus aria-hidden /></button>
      </div>
      {open && (
        <div className="cup-picker" role="menu" aria-label="Pick a reaction">
          {celebrate && <button type="button" role="menuitem" className={"pk" + (mine.includes(CLARION_CELEBRATE_REACTION) ? " on" : "")} onClick={() => pick(CLARION_CELEBRATE_REACTION)}><span className="cup-e">{CLARION_CELEBRATE_REACTION}</span></button>}
          {core.map(e => <button key={e} type="button" role="menuitem" className={"pk" + (mine.includes(e) ? " on" : "")} onClick={() => pick(e)}><span className="cup-e">{e}</span></button>)}
          {cat.length > 0 && <i className="sep" aria-hidden />}
          {cat.map(e => <button key={e} type="button" role="menuitem" className={"pk cat" + (mine.includes(e) ? " on" : "")} onClick={() => pick(e)}><span className="cup-e">{e}</span></button>)}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------- achievement */

function Detail({ text }: { text: string }) {
  const m = /^(.+?)( raised| of .+)$/.exec(text);
  return m ? <><b>{m[1]}</b>{m[2]}</> : <>{text}</>;
}

export function MilestoneAchievementCard({ label, detail, percent, date, large, children }: { label: string; detail: string; percent: number; date?: string; large?: boolean; children?: ReactNode }) {
  return (
    <div className={"cup-ach" + (large ? " cup-ach--lg" : "")}>
      <div className="cup-ach__top">
        <span className="cup-medal" aria-hidden><Trophy /></span>
        <div className="cup-ach__tx">
          <span className="cup-ach__k"><Sparkles aria-hidden />Milestone</span>
          <p className="cup-ach__t">{label}</p>
          <span className="cup-ach__s"><Detail text={detail} /></span>
        </div>
      </div>
      {date && <span className="cup-ach__d">{date}</span>}
      <div className="cup-ach__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Progress"><i style={{ width: Math.max(4, Math.min(100, percent)) + "%" }} /></div>
      {children}
    </div>
  );
}

/* ---------------------------------------------------------------- the sheet */

const KIND_PILL: Record<string, { icon: typeof Megaphone; label: string }> = {
  announcement: { icon: Megaphone, label: "Announcement" },
  meeting: { icon: NotebookPen, label: "Meeting note" },
  text: { icon: Sparkles, label: "Update" },
};

type Lightbox = { update: ClarionUpdateView; items: ClarionUpdateMediaView[]; index: number } | null;

function useBodyLock(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [on]);
}

export function ClarionUpdatesSheet({ open, onClose, title, source }: { open: boolean; onClose: () => void; title: string; source: UpdatesSource | null }) {
  const data = useClarionUpdates(open ? source : null);
  const [lightbox, setLightbox] = useState<Lightbox>(null);
  useBodyLock(open);
  const close = useCallback(() => { setLightbox(null); onClose(); }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { if (lightbox) setLightbox(null); else close(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, lightbox]);

  // Keep the open lightbox showing live reaction counts.
  const lightboxItems = lightbox ? (data.updates.find(u => u.id === lightbox.update.id)?.media ?? lightbox.items) : [];
  const singleMedia = lightbox && lightbox.update.kind === "media";

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <>
      <div className="cup-scrim" onClick={close} aria-hidden />
      <section className="cup-sheet" role="dialog" aria-modal="true" aria-labelledby="cup-title">
        <span className="cup-handle" aria-hidden />
        <header className="cup-head">
          <span className="cup-head__ico" aria-hidden><Megaphone /></span>
          <div className="cup-head__tx"><h2 id="cup-title">Updates</h2><span>{title}</span></div>
          <button type="button" className="cup-x" aria-label="Close" onClick={close}><X aria-hidden /></button>
        </header>
        {data.toast && <p role="status" className="cup-toast">{data.toast}</p>}
        <div className="cup-feed">
          {data.status === "loading" && <p role="status" className="cup-empty">Loading…</p>}
          {data.status === "error" && <p className="cup-empty">{data.message ?? "Updates couldn’t load."} <button type="button" className="font-semibold underline" onClick={() => void data.reload()}>Try again</button></p>}
          {data.status === "ready" && !data.updates.length && <p className="cup-empty">No updates yet</p>}
          {data.updates.map(u => (
            <div key={u.id} className="cup-item">
              <div className="cup-rail" aria-hidden><i className={u.kind === "milestone" ? "gold" : ""} /></div>
              <UpdateCard update={u} choices={data.reactions} onReact={data.react}
                onOpenMedia={(index) => setLightbox({ update: u, index, items: u.kind === "gallery" ? u.media : [singleItem(u)] })} />
            </div>
          ))}
        </div>
      </section>
      {lightbox && (
        <ClarionGalleryLightbox
          title={lightbox.update.title ?? "Gallery"} subtitle={title}
          items={singleMedia ? [singleItem(data.updates.find(u => u.id === lightbox.update.id) ?? lightbox.update)] : lightboxItems}
          initial={lightbox.index} choices={data.reactions}
          onReact={(item, emoji) => singleMedia ? data.react("update", lightbox.update.id, emoji) : data.react("media", item.id, emoji)}
          onClose={() => setLightbox(null)} />
      )}
    </>,
    document.body,
  );
}

/** A single photo or video update, shaped as a one-item gallery so the lightbox can show it. */
function singleItem(u: ClarionUpdateView): ClarionUpdateMediaView {
  return { id: u.id, position: 0, mediaType: u.mediaType ?? "image", url: u.mediaUrl ?? "", thumbnailUrl: u.mediaType === "video" && !isFileVideo(u.mediaUrl ?? "") ? u.mediaUrl : null, caption: u.body, durationSec: u.mediaDurationSec, reactions: u.reactions, mine: u.mine };
}

function UpdateCard({ update: u, choices, onReact, onOpenMedia }: { update: ClarionUpdateView; choices: string[]; onReact: (t: TargetType, id: string, e: string) => void; onOpenMedia: (index: number) => void }) {
  const date = shortDate(u.createdAt);
  const label = u.title ?? u.milestoneLabel ?? "update";
  const reactions = <ReactionRow reactions={u.reactions} mine={u.mine} choices={choices} onReact={e => onReact("update", u.id, e)} celebrate={u.kind === "milestone"} label={label} />;

  if (u.kind === "milestone") return (
    <MilestoneAchievementCard label={u.milestoneLabel ?? "Milestone reached"} detail={u.milestoneDetail ?? ""} percent={u.milestonePercent ?? 100} date={date}>{reactions}</MilestoneAchievementCard>
  );

  if (u.kind === "gallery") {
    const photos = u.media.filter(m => m.mediaType === "image").length;
    const videos = u.media.length - photos;
    const pics = u.media.slice(0, 3).map(m => m.thumbnailUrl ?? (m.mediaType === "image" ? m.url : null));
    return (
      <article className="cup-card cup-gal">
        <button type="button" className="cup-pile" aria-label={"Open " + label + ", " + u.media.length + " items"} onClick={() => onOpenMedia(0)}>
          {pics[1] !== undefined && <span className="pc back-l">{pics[1] && <img src={pics[1]} alt="" loading="lazy" />}</span>}
          {pics[2] !== undefined && <span className="pc back-r">{pics[2] && <img src={pics[2]} alt="" loading="lazy" />}</span>}
          <span className="pc front">{pics[0] && <img src={pics[0]} alt="" loading="lazy" />}</span>
          <span className="cnt">
            {photos > 0 && <><Images aria-hidden />{plural(photos, "photo", "photos")}</>}
            {photos > 0 && videos > 0 && <i aria-hidden />}
            {videos > 0 && <><Video aria-hidden />{plural(videos, "video", "videos")}</>}
          </span>
        </button>
        <div className="cup-titlerow"><h3 className="cup-title">{u.title}</h3><span className="cup-date">{date}</span></div>
        {u.body && <p className="cup-desc">{u.body}</p>}
        <div className="cup-rxline">{reactions}</div>
      </article>
    );
  }

  if (u.kind === "media") {
    const video = u.mediaType === "video";
    const thumb = video && u.mediaUrl && isFileVideo(u.mediaUrl) ? null : u.mediaUrl;
    return (
      <article className="cup-card">
        <button type="button" className="cup-tap cup-row" onClick={() => onOpenMedia(0)} aria-label={(video ? "Play " : "Open ") + label}>
          <span className="th">
            {thumb ? <img src={thumb} alt="" loading="lazy" /> : u.mediaUrl ? <video src={u.mediaUrl} muted playsInline preload="metadata" /> : null}
            {video && <span className="cup-play" aria-hidden><Play /></span>}
            {video && u.mediaDurationSec ? <span className="cup-dur">{clock(u.mediaDurationSec)}</span> : null}
          </span>
          <span className="tx">
            <span className="cup-meta"><span className="cup-pill">{video ? <Video aria-hidden /> : <ImageIcon aria-hidden />}{video ? "Video" : "Photo"}</span><span className="cup-date">{date}</span></span>
            <span className="cup-title" style={{ display: "block" }}>{u.title}</span>
            {u.body && <span className="cup-desc">{u.body}</span>}
          </span>
        </button>
        <div className="cup-rxline">{reactions}</div>
      </article>
    );
  }

  const pill = KIND_PILL[u.kind] ?? KIND_PILL.text!;
  const Icon = pill.icon;
  return (
    <article className="cup-card">
      <div className="cup-body">
        <div className="cup-meta"><span className="cup-pill"><Icon aria-hidden />{pill.label}</span><span className="cup-date">{date}</span></div>
        {u.title && <h3 className="cup-title">{u.title}</h3>}
        {u.body && <p className="cup-desc">{u.body}</p>}
      </div>
      <div className="cup-rxline">{reactions}</div>
    </article>
  );
}

/* --------------------------------------------------------------- lightbox */

export function ClarionGalleryLightbox({ title, subtitle, items, initial, choices, onReact, onClose }: {
  title: string; subtitle: string; items: ClarionUpdateMediaView[]; initial: number; choices: string[];
  onReact: (item: ClarionUpdateMediaView, emoji: string) => void; onClose: () => void;
}) {
  const [index, setIndex] = useState(Math.min(initial, Math.max(0, items.length - 1)));
  const stage = useRef<HTMLDivElement>(null);
  const thumbs = useRef<HTMLDivElement>(null);
  const item = items[index];

  const scrollTo = useCallback((i: number, smooth: boolean) => {
    const card = stage.current?.children[i] as HTMLElement | undefined;
    if (card && stage.current) stage.current.scrollTo({ left: card.offsetLeft - (stage.current.clientWidth - card.clientWidth) / 2, behavior: smooth ? "smooth" : "auto" });
  }, []);
  const go = useCallback((next: number) => {
    const i = Math.max(0, Math.min(items.length - 1, next));
    scrollTo(i, true);
    setIndex(i);
  }, [items.length, scrollTo]);
  const first = useRef(index);
  useEffect(() => { scrollTo(first.current, false); }, [scrollTo]);
  useEffect(() => {
    const th = thumbs.current?.children[index] as HTMLElement | undefined;
    th?.scrollIntoView?.({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [index]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "ArrowRight") go(index + 1); if (e.key === "ArrowLeft") go(index - 1); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, index]);

  // Swiping the stage picks the card nearest the middle.
  const onScroll = () => {
    const el = stage.current;
    if (!el) return;
    const mid = el.scrollLeft + el.clientWidth / 2;
    let best = 0; let dist = Infinity;
    Array.from(el.children).forEach((c, i) => {
      const h = c as HTMLElement;
      const d = Math.abs(h.offsetLeft + h.clientWidth / 2 - mid);
      if (d < dist) { dist = d; best = i; }
    });
    if (best !== index) setIndex(best);
  };

  const typeIndex = item ? items.slice(0, index + 1).filter(m => m.mediaType === item.mediaType).length : 0;
  return (
    <div className="clb" role="dialog" aria-modal="true" aria-label={title}>
      <div className="clb-top">
        <button type="button" className="clb-x" aria-label="Close" onClick={onClose}><X aria-hidden /></button>
        <div className="clb-tt"><b>{title}</b><span>{subtitle}</span></div>
        {items.length > 1 && <span className="clb-count" aria-live="polite">{index + 1}<em>/ {items.length}</em></span>}
      </div>
      <div className="clb-stagewrap">
        <div className="clb-stage" ref={stage} onScroll={onScroll}>
          {items.map((m, i) => <LightboxCard key={m.id} item={m} active={i === index} onTap={() => go(i)} />)}
        </div>
        {index > 0 && <button type="button" className="clb-nav l" aria-label="Previous" onClick={() => go(index - 1)}><ChevronLeft aria-hidden /></button>}
        {index < items.length - 1 && <button type="button" className="clb-nav r" aria-label="Next" onClick={() => go(index + 1)}><ChevronRight aria-hidden /></button>}
      </div>
      {item && (
        <div className="clb-info">
          <span className="n">{item.mediaType === "video" ? <Video aria-hidden /> : <ImageIcon aria-hidden />}{item.mediaType === "video" ? "Video" : "Photo"} {typeIndex}</span>
          {item.caption && <p>{item.caption}</p>}
          <ReactionRow key={item.id} reactions={item.reactions} mine={item.mine} choices={choices} onReact={e => onReact(item, e)} label={(item.mediaType === "video" ? "video " : "photo ") + typeIndex} />
        </div>
      )}
      {items.length > 1 && (
        <div className="clb-dots" role="tablist" aria-label="Photos and videos">
          {items.map((m, i) => <button key={m.id} type="button" role="tab" aria-selected={i === index} aria-label={(m.mediaType === "video" ? "Video " : "Photo ") + (i + 1)} className={(m.mediaType === "video" ? "vid" : "") + (i === index ? " on" : "")} onClick={() => go(i)} />)}
        </div>
      )}
      {items.length > 1 && (
        <div className="clb-thumbs" ref={thumbs}>
          {items.map((m, i) => (
            <button key={m.id} type="button" className={"clb-th" + (i === index ? " on" : "")} aria-label={"Show " + (m.mediaType === "video" ? "video " : "photo ") + (i + 1)} onClick={() => go(i)}>
              {m.thumbnailUrl || m.mediaType === "image" ? <img src={m.thumbnailUrl ?? m.url} alt="" loading="lazy" /> : <video src={m.url} muted playsInline preload="metadata" />}
              {m.mediaType === "video" && <span className="vp" aria-hidden><Play /></span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function LightboxCard({ item, active, onTap }: { item: ClarionUpdateMediaView; active: boolean; onTap: () => void }) {
  if (item.mediaType !== "video") return <div className={"clb-card" + (active ? " on" : "")} onClick={active ? undefined : onTap}><img src={item.url} alt={item.caption ?? ""} /></div>;
  return <div className={"clb-card" + (active ? " on" : "")} onClick={active ? undefined : onTap}><VideoPlayer item={item} active={active} /></div>;
}

/** A video with Peebee's own controls. Practice videos have a poster only, so their playback is simulated. */
function VideoPlayer({ item, active }: { item: ClarionUpdateMediaView; active: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const real = isFileVideo(item.url);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(item.durationSec ?? 0);

  // Swiping away pauses the video.
  useEffect(() => { if (!active) ref.current?.pause(); }, [active]);
  const running = playing && active;

  useEffect(() => {
    if (real || !running) return;
    const t = window.setInterval(() => setTime(cur => {
      const next = cur + 0.25;
      if (next >= (duration || 30)) { setPlaying(false); return 0; }
      return next;
    }), 250);
    return () => window.clearInterval(t);
  }, [real, running, duration]);

  const toggle = () => {
    setStarted(true);
    if (real && ref.current) { if (ref.current.paused) void ref.current.play().catch(() => {}); else ref.current.pause(); return; }
    setPlaying(!running);
  };
  const seek = (e: React.MouseEvent<HTMLSpanElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * (duration || 0);
    if (real && ref.current) ref.current.currentTime = t;
    setTime(t);
  };
  const pct = duration ? Math.min(100, (time / duration) * 100) : 0;
  const poster = item.thumbnailUrl ?? undefined;
  return (
    <>
      {real
        ? <video ref={ref} src={item.url} poster={poster} playsInline preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
            onTimeUpdate={e => setTime(e.currentTarget.currentTime)} onLoadedMetadata={e => { if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration); }} onClick={active ? toggle : undefined} />
        : <img src={item.url} alt={item.caption ?? ""} onClick={active ? toggle : undefined} />}
      <span className="clb-vtag"><Video aria-hidden />Video</span>
      {active && !running && <button type="button" className="clb-bigplay" aria-label="Play" onClick={toggle}><Play aria-hidden /></button>}
      {active && (started || running) && (
        <div className="clb-ctrl">
          <button type="button" aria-label={running ? "Pause" : "Play"} onClick={toggle}>{running ? <Pause aria-hidden /> : <Play aria-hidden />}</button>
          <span className="t">{clock(time)}</span>
          <span className="track" onClick={seek} role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(time)} tabIndex={0}><i style={{ width: pct + "%" }} /><b style={{ left: pct + "%" }} /></span>
          <span className="t">{clock(duration)}</span>
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------ latest card */

/** The detail screen's "Latest update" card: tapping it opens the Updates sheet. */
export function LatestUpdateCard({ image, text, onOpen }: { image?: string | null; text: string; onOpen: () => void }) {
  return (
    <button type="button" className="clr-update" onClick={onOpen} aria-haspopup="dialog" aria-label={"Latest update: " + text + ". Show all updates"}>
      {image && <img className="clr-update-img" src={image} alt="" loading="lazy" />}
      <div><b>Latest update</b><p>{text}</p></div>
      <ChevronRight size={20} className="clr-update-go" aria-hidden />
    </button>
  );
}

/** State for a detail screen's Updates sheet. */
export function useUpdatesSheet() {
  const [open, setOpen] = useState(false);
  return useMemo(() => ({ open, show: () => setOpen(true), hide: () => setOpen(false) }), [open]);
}
