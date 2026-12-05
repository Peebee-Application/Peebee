"use client";

import type { TalentPortfolioItem, TalentWorker } from "@peebee/shared";
import { ArrowLeft, BadgeCheck, CalendarDays, Flag, Handshake, Languages, Link2, MapPin, Phone, Play, Share2, Star, Video, X, ExternalLink, GraduationCap } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import { durationLabel, HIRE_HOME, mediaSrc, parsePlan, periodLabel, planEndLabel, planQuery, planStartLabel, rateDetail, workerPhotoSrc } from "../../lib/hire-home";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { EmptyState, FailureNote, secondaryBtn, BusyButton } from "./JobsUI";
import { jobsFailure, type JobsFailure } from "./jobs-utils";

type Review = { rating: number; comment: string; createdAt: string; from: string };
type Detail = { worker: TalentWorker; phoneLocked: boolean; reviews: Review[] };
type Tab = "work" | "about" | "experience" | "reviews";

/**
 * Hire person profile (D-hybrid): a full-bleed portrait with a slow parallax, the stats card over it,
 * then one segmented block: Work / About / Reviews, or About / Experience / Reviews when there are no photos or videos.
 * Customers only ever see the CV and a Verified badge; documents never reach this screen (the API doesn't send them).
 */
export function WorkerDetail({ id }: { id: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const forJob = search.get("forJob");
  const plan = parsePlan(search.toString());
  const [invited, setInvited] = useState(false);
  const [data, setData] = useState<Detail | null>(null);
  const [failure, setFailure] = useState<JobsFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [reported, setReported] = useState(false);
  const [tab, setTab] = useState<Tab | null>(null);
  const [open, setOpen] = useState<TalentPortfolioItem | null>(null);

  useEffect(() => {
    api.talentWorker(id).then(setData).catch((err) => setFailure(jobsFailure(err)));
  }, [id]);

  const w = data?.worker;
  const media = useMemo(() => (w?.portfolio ?? []).filter((p) => p.kind !== "link" || p.url), [w]);
  const photos = media.filter((p) => p.kind === "photo" && p.mediaUrl);
  const videos = media.filter((p) => p.kind === "video" && p.mediaUrl);
  const links = media.filter((p) => p.kind === "link");
  const hasMedia = photos.length + videos.length > 0;
  const tabs: { key: Tab; label: string; count?: number }[] = hasMedia
    ? [{ key: "work", label: "Work", count: photos.length + videos.length }, { key: "about", label: "About" }, { key: "reviews", label: "Reviews", count: w?.ratingCount || undefined }]
    : [{ key: "about", label: "About" }, { key: "experience", label: "Experience", count: w?.experience?.length || undefined }, { key: "reviews", label: "Reviews", count: w?.ratingCount || undefined }];
  const active: Tab = tab && tabs.some((t) => t.key === tab) ? tab : tabs[0].key;

  async function unlock() {
    setBusy(true);
    setFailure(null);
    try {
      const r = await api.talentUnlockContact(id);
      setData((d) => (d ? { ...d, phoneLocked: false, worker: { ...d.worker, phone: r.phone } } : d));
    } catch (err) {
      setFailure(jobsFailure(err));
    } finally {
      setBusy(false);
    }
  }

  async function report() {
    const reason = window.prompt("What is wrong with this profile?");
    if (!reason || reason.trim().length < 3) return;
    try {
      await api.talentReport({ targetType: "profile", targetId: id, reason: reason.trim() });
      setReported(true);
    } catch (err) {
      setFailure(jobsFailure(err));
    }
  }

  async function share() {
    const url = typeof window !== "undefined" ? window.location.href : "";
    try {
      if (navigator.share) await navigator.share({ title: w?.name ?? "Peebee Hire", url });
      else await navigator.clipboard?.writeText(url);
    } catch { /* closed */ }
  }

  // The main action lives in the bottom nav, with the rate on it. Hire invites to a job you posted, or posts a short job.
  async function hire() {
    if (!w) return;
    if (!forJob) {
      router.push(`/services/hire/post?invite=${encodeURIComponent(w.id)}${plan ? `&${planQuery(plan)}` : ""}`);
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await api.talentInvite(forJob, w.id);
      setInvited(true);
    } catch (err) {
      setFailure(jobsFailure(err));
    } finally {
      setBusy(false);
    }
  }
  useRegisterNavPrimaryAction(w ? { label: invited ? "Invited" : "Hire", detail: rateDetail(w), tone: "gold", icon: Handshake, disabled: invited, busy, onClick: hire } : null);

  if (!data) {
    return (
      <main className="hp" aria-busy={!failure}>
        {failure ? <div style={{ padding: 24 }}><EmptyState title="Not available" text={failure.message} action={<Link href={HIRE_HOME} className={secondaryBtn}>Back to Hire</Link>} /></div> : <div className="hp-skel" aria-label="Loading profile" />}
      </main>
    );
  }
  const worker = data.worker;
  const role = worker.headline || worker.categories[0] || "";
  const first = worker.name.split(" ")[0];

  return (
    <main className="hp">
      <Hero w={worker} role={role} onShare={share} />

      <section className="hp-card hp-stats" aria-label="At a glance">
        <div><b>{worker.experienceYears || "–"}</b><span>Years</span></div>
        <div><b>{worker.jobsCompleted}</b><span>Jobs done</span></div>
        <div><b>{worker.ratingCount}</b><span>Reviews</span></div>
      </section>

      <div className="filter-bar hp-tabs" role="tablist" aria-label="Profile">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={active === t.key} onClick={() => setTab(t.key)}>
            {t.label}{t.count ? <i>{t.count}</i> : null}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {active === "work" ? <WorkPanel photos={photos} videos={videos} links={links} onOpen={setOpen} /> : null}
        {active === "about" ? <AboutPanel w={worker} links={hasMedia ? [] : links} withExperience={hasMedia} /> : null}
        {active === "experience" ? <ExperiencePanel w={worker} /> : null}
        {active === "reviews" ? <ReviewsPanel reviews={data.reviews} /> : null}
      </div>

      <section className="hp-card hp-contact">
        <h3>{plan ? "Your dates" : `Contact ${first}`}</h3>
        {plan ? <p><CalendarDays size={18} className="hp-star" aria-hidden />{planStartLabel(plan)} to {planEndLabel(plan)}</p> : null}
        {data.phoneLocked ? (
          <BusyButton busy={busy} onClick={unlock} className="hp-btn"><Phone size={18} aria-hidden />Show phone number</BusyButton>
        ) : worker.phone ? (
          <a href={`tel:${worker.phone}`} className="hp-btn"><Phone size={18} aria-hidden />Call {worker.phone}</a>
        ) : null}
        <FailureNote failure={failure} />
      </section>

      <button type="button" onClick={report} disabled={reported} className="hp-report">
        <Flag size={14} aria-hidden />{reported ? "Reported. Thank you." : "Report this profile"}
      </button>

      {open ? <Viewer item={open} onClose={() => setOpen(null)} /> : null}
    </main>
  );
}

/** Full-bleed portrait. The photo drifts at ~0.45x the scroll and grows to 1.08x (transform only).
 *  Browsers with scroll-driven animations do it in CSS; others get one requestAnimationFrame per frame.
 *  Off when the phone asks for reduced motion. */
function Hero({ w, role, onShare }: { w: TalentWorker; role: string; onShare: () => void }) {
  const router = useRouter();
  const img = useRef<HTMLImageElement | null>(null);
  const photo = workerPhotoSrc(w) ?? mediaSrc(w.coverUrl);

  useEffect(() => {
    const el = img.current;
    if (!el || typeof window === "undefined") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const cssDriven = typeof CSS !== "undefined" && CSS.supports?.("animation-timeline: scroll()");
    if (cssDriven) return;
    const hero = el.parentElement as HTMLElement;
    // The nearest scrolling ancestor (the content pane in the app frame), else the window.
    let scroller: HTMLElement | null = hero.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    const target: HTMLElement | Window = scroller ?? window;
    const readY = () => (scroller ? scroller.scrollTop : window.scrollY);
    let frame = 0;
    const paint = () => {
      frame = 0;
      if (reduce.matches) { el.style.transform = ""; return; }
      const h = hero.offsetHeight || 548;
      const y = Math.min(Math.max(readY(), 0), h);
      el.style.transform = `translate3d(0, ${(y * 0.45).toFixed(1)}px, 0) scale(${(1 + (y / h) * 0.08).toFixed(4)})`;
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(paint); };
    target.addEventListener("scroll", onScroll, { passive: true });
    reduce.addEventListener?.("change", onScroll);
    paint();
    return () => {
      target.removeEventListener("scroll", onScroll);
      reduce.removeEventListener?.("change", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [photo]);

  return (
    <section className="hp-hero">
      {photo ? <img ref={img} className="hp-hero-img" src={photo} alt="" /> : <div className="hp-hero-fallback" aria-hidden>{w.name.slice(0, 1).toUpperCase()}</div>}
      <div className="hp-top">
        <button type="button" className="hp-circle" aria-label="Back" onClick={() => (window.history.length > 1 ? router.back() : router.push(HIRE_HOME))}><ArrowLeft size={20} aria-hidden /></button>
        <div><button type="button" className="hp-circle" aria-label="Share" onClick={onShare}><Share2 size={20} aria-hidden /></button></div>
      </div>
      <div className="hp-info">
        {w.verified ? <span className="hp-ver"><BadgeCheck size={16} strokeWidth={2.4} aria-hidden />Verified</span> : null}
        <h1>{w.name}</h1>
        <p className="hp-role">{[role, w.area].filter(Boolean).join(" · ")}</p>
        <div className="hp-meta">
          {w.rating != null && w.ratingCount > 0 ? <span><Star size={16} className="hp-star" aria-hidden />{w.rating.toFixed(1)} <span style={{ fontWeight: 600, opacity: .8 }}>({w.ratingCount})</span></span> : <span>New</span>}
          {w.distanceKm != null ? <span><MapPin size={16} aria-hidden />{w.distanceKm < 1 ? "Under 1" : w.distanceKm.toFixed(1).replace(/\.0$/, "")} km</span> : null}
        </div>
      </div>
    </section>
  );
}

const ASPECTS = ["3 / 4", "4 / 3", "1 / 1"];
function WorkPanel({ photos, videos, links, onOpen }: { photos: TalentPortfolioItem[]; videos: TalentPortfolioItem[]; links: TalentPortfolioItem[]; onOpen: (p: TalentPortfolioItem) => void }) {
  const cols: TalentPortfolioItem[][] = [[], []];
  photos.forEach((p, i) => cols[i % 2].push(p));
  return (
    <>
      {photos.length ? (
        <>
          <h2 className="hp-h2">Projects<small>{photos.length}</small></h2>
          <div className="hp-masonry">
            {cols.map((col, c) => (
              <div key={c}>
                {col.map((p, i) => (
                  <button key={p.id} type="button" className="hp-tile" style={{ aspectRatio: ASPECTS[(i * 2 + c) % 3] }} onClick={() => onOpen(p)} aria-label={p.title || "Open photo"}>
                    <img src={mediaSrc(p.mediaUrl) ?? ""} alt="" loading="lazy" />
                    {p.beforeUrl ? <em>Before · After</em> : null}
                    {p.title ? <span>{p.title}</span> : null}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </>
      ) : null}
      {videos.length ? (
        <>
          <h2 className="hp-h2">Reels<small>{videos.length}</small></h2>
          <div className="hp-edge">
            {videos.map((v) => (
              <button key={v.id} type="button" className="hp-reel" onClick={() => onOpen(v)} aria-label={v.title ? `Play ${v.title}` : "Play video"}>
                {v.posterUrl ? <img src={mediaSrc(v.posterUrl) ?? ""} alt="" loading="lazy" /> : <video src={`${mediaSrc(v.mediaUrl)}#t=0.5`} muted playsInline preload="metadata" />}
                <span className="hp-play"><Play size={22} aria-hidden /></span>
                {durationLabel(v.durationSeconds) ? <span className="hp-dur"><Video size={12} strokeWidth={2.4} aria-hidden />{durationLabel(v.durationSeconds)}</span> : null}
              </button>
            ))}
          </div>
        </>
      ) : null}
      <Links links={links} />
    </>
  );
}

function Links({ links }: { links: TalentPortfolioItem[] }) {
  if (!links.length) return null;
  return (
    <>
      <h2 className="hp-h2">Links</h2>
      {links.map((l) => (
        <a key={l.id} className="hp-card hp-link" href={l.url ?? "#"} target="_blank" rel="noopener noreferrer nofollow">
          <span className="hp-chip"><Link2 size={18} aria-hidden /></span>{l.title || l.url}<ExternalLink size={18} aria-hidden />
        </a>
      ))}
    </>
  );
}

function AboutPanel({ w, links, withExperience }: { w: TalentWorker; links: TalentPortfolioItem[]; withExperience: boolean }) {
  return (
    <>
      <h2 className="hp-h2">About</h2>
      {w.bio ? <div className="hp-card hp-block"><p className="hp-text" style={{ whiteSpace: "pre-line" }}>{w.bio}</p></div> : <p className="hp-empty">No details yet.</p>}
      {w.languages.length || w.area ? (
        <div className="hp-quick">
          {w.languages.length ? <div className="hp-card"><span className="hp-chip"><Languages size={18} aria-hidden /></span><div><b>{w.languages[0]}</b><small>{w.languages.slice(1).join(", ") || "Language"}</small></div></div> : null}
          {w.area ? <div className="hp-card"><span className="hp-chip"><MapPin size={18} aria-hidden /></span><div><b>{w.area}</b><small>{w.remote ? "Also remote" : `Up to ${w.radiusKm} km`}</small></div></div> : null}
        </div>
      ) : null}
      {w.skills.length ? (<><h2 className="hp-h2">Skills</h2><div className="hp-skills">{w.skills.map((s) => <span key={s} className="hp-pill">{s}</span>)}</div></>) : null}
      {withExperience ? <ExperiencePanel w={w} /> : null}
      <Links links={links} />
    </>
  );
}

function ExperiencePanel({ w }: { w: TalentWorker }) {
  const exp = w.experience ?? [];
  const edu = w.education ?? [];
  const certs = w.certifications ?? [];
  if (!exp.length && !edu.length && !certs.length) return null;
  return (
    <>
      {exp.length ? (
        <>
          <h2 className="hp-h2">Experience</h2>
          <ol className="hp-tl">
            {exp.map((e) => (
              <li key={e.id} className="hp-card"><b>{e.title}</b><span>{[e.organization, e.location].filter(Boolean).join(" · ")}</span><small>{[periodLabel(e.startDate, e.endDate, e.current), e.description].filter(Boolean).join(" · ")}</small></li>
            ))}
          </ol>
        </>
      ) : null}
      {edu.length || certs.length ? (
        <>
          <h2 className="hp-h2">Education</h2>
          <ol className="hp-tl">
            {edu.map((e) => (
              <li key={e.id} className="hp-card"><b>{e.qualification || e.field || e.school}</b><span>{e.school}</span>{e.startYear || e.endYear || e.ongoing ? <small>{[e.startYear, e.ongoing ? "now" : e.endYear].filter(Boolean).join(" – ")}</small> : null}</li>
            ))}
            {certs.map((c) => (
              <li key={c.id} className="hp-card"><b style={{ display: "flex", alignItems: "center", gap: 6 }}><GraduationCap size={18} aria-hidden />{c.name}</b><span>{[c.issuer, c.year].filter(Boolean).join(" · ")}</span></li>
            ))}
          </ol>
        </>
      ) : null}
    </>
  );
}

function ReviewsPanel({ reviews }: { reviews: Review[] }) {
  return (
    <>
      <h2 className="hp-h2">Reviews</h2>
      {reviews.length === 0 ? <p className="hp-empty">No reviews yet.</p> : (
        <div className="hp-rev-list">
          {reviews.map((r, i) => (
            <div key={i} className="hp-card hp-rev">
              <div className="top">
                <span className="av" aria-hidden>{r.from.slice(0, 2).toUpperCase()}</span>
                <div><div className="nm">{r.from}</div><div className="dt">{new Date(r.createdAt).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}</div></div>
                <span className="st"><Star size={14} className="hp-star" aria-hidden />{r.rating}</span>
              </div>
              {r.comment ? <p>{r.comment}</p> : null}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Viewer({ item, onClose }: { item: TalentPortfolioItem; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="hp-viewer" role="dialog" aria-modal="true" aria-label={item.title || "Work"} onClick={onClose}>
      <div className="hp-viewer-sheet" onClick={(e) => e.stopPropagation()}>
        <span className="grab" aria-hidden />
        <button type="button" className="hp-circle close" aria-label="Close" onClick={onClose}><X size={20} aria-hidden /></button>
        {item.kind === "video" ? (
          <video src={mediaSrc(item.mediaUrl) ?? ""} poster={mediaSrc(item.posterUrl) ?? undefined} controls autoPlay playsInline />
        ) : item.beforeUrl ? (
          <div className="hp-viewer-pair">
            <figure><img src={mediaSrc(item.beforeUrl) ?? ""} alt="Before" /><figcaption>Before</figcaption></figure>
            <figure><img src={mediaSrc(item.mediaUrl) ?? ""} alt="After" /><figcaption>After</figcaption></figure>
          </div>
        ) : (
          <img src={mediaSrc(item.mediaUrl) ?? ""} alt={item.title || ""} />
        )}
        {item.title ? <h3>{item.title}</h3> : null}
        {item.caption ? <p>{item.caption}</p> : null}
      </div>
    </div>
  );
}
