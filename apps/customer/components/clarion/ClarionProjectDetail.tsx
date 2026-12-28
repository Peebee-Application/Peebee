"use client";

import { donationCountLabel } from "../../lib/fundraiser-count";

/* eslint-disable @next/next/no-img-element */
import {
  ArrowUpDown,
  Bell,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Expand,
  Flag,
  HandCoins,
  Heart,
  Info,
  MapPin,
  MessageCircle,
  Share2,
  ShieldCheck,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ClarionCommentsDrawer, useClarionEngagement, type ShareInfo } from "./ClarionEngagement";
import { ClarionUpdatesSheet, useUpdatesSheet, type UpdatesSource } from "./ClarionUpdates";

export type ProjectStage = {
  n: number;
  name: string;
  budgetUgx: number;
  status: "done" | "active" | "upcoming";
  note: string;
};

export type ProjectGalleryPhoto = {
  id: string;
  url: string;
  title: string;
  date: string;
  tag: string;
  caption?: string;
};

export type ProjectContributor = {
  id: string;
  seq: number;
  name: string;
  amountUgx: number;
  message: string | null;
  timeLabel: string;
  repeat?: boolean;
};

export type ProjectDetailModel = {
  id: string;
  entityType: "cause" | "project";
  title: string;
  category: string;
  location: string;
  image: string | null;
  stage: string;
  step: readonly [number, number];
  lead: string;
  leadVerified: boolean;
  leadBadge: string;
  contractor: string | null;
  goalUgx: number;
  raisedUgx: number;
  releasedUgx: number;
  releasedLabel?: string;
  contributorCount: number;
  daysLeft: number;
  aboutParagraphs: string[];
  stages: ProjectStage[];
  gallery: ProjectGalleryPhoto[];
  contributors: ProjectContributor[];
  volunteerCount?: number;
  canVolunteer?: boolean;
};

const ugx = (n: number) => `UGX ${Math.round(n).toLocaleString("en-UG")}`;
const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "?";

type FilterKey = "recent" | "top" | "repeat" | "order" | "alpha";

/** Pushes the customer app shell left while the Right Info Drawer slides in (no tint on main space). */
function useInfoPagePush(open: boolean) {
  useEffect(() => {
    const el =
      document.querySelector<HTMLElement>(".customer-chrome-surface") ??
      document.querySelector<HTMLElement>(".app-stage__inner > main");
    if (!el) return;
    el.classList.add("clr-proj-push-shell");
    if (open) el.setAttribute("data-clr-proj-info", "open");
    else el.removeAttribute("data-clr-proj-info");
    return () => {
      el.removeAttribute("data-clr-proj-info");
      el.classList.remove("clr-proj-push-shell");
    };
  }, [open]);
}

export function ClarionProjectDetail({
  project,
  updatesSource,
  updatesCount,
  shareInfo,
  enabledFilters = ["recent", "top", "repeat", "order", "alpha"],
  onBack,
  onShare,
  onFund,
  onReport,
  onSignIn,
  onVolunteerToggle,
  volunteered = false,
  showDock = true,
  fundLabel = "Fund project",
  fundDisabled = false,
  extraContent,
}: {
  project: ProjectDetailModel;
  updatesSource: UpdatesSource;
  updatesCount: number;
  shareInfo: ShareInfo;
  enabledFilters?: string[];
  onBack?: () => void;
  onShare?: () => void;
  onFund?: () => void;
  onReport?: () => void;
  onSignIn?: () => void;
  onVolunteerToggle?: () => void;
  volunteered?: boolean;
  showDock?: boolean;
  fundLabel?: string;
  fundDisabled?: boolean;
  extraContent?: ReactNode;
}) {
  const engagement = useClarionEngagement(project.entityType, project.id);
  const updatesSheet = useUpdatesSheet();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [supportersOpen, setSupportersOpen] = useState(false);
  const [galleryMode, setGalleryMode] = useState<null | { kind: "grid" } | { kind: "single"; index: number }>(null);

  const allowed = useMemo(() => new Set(enabledFilters), [enabledFilters]);
  const [activeFilter, setActiveFilter] = useState<FilterKey>(() => {
    const first = (["recent", "top", "repeat", "order", "alpha"] as FilterKey[]).find((k) => allowed.has(k));
    return first ?? "recent";
  });
  const [orderAsc, setOrderAsc] = useState(false);
  const [alphaAsc, setAlphaAsc] = useState(true);

  useInfoPagePush(infoOpen);

  useEffect(() => {
    if (!infoOpen && !galleryMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (galleryMode) setGalleryMode(null);
      else setInfoOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [infoOpen, galleryMode]);

  const closeComments = useCallback(() => setCommentsOpen(false), []);

  const pct = project.goalUgx > 0 ? Math.min(100, Math.round((project.raisedUgx / project.goalUgx) * 100)) : 0;
  const ringR = 25;
  const ringCirc = 2 * Math.PI * ringR;

  const filteredContributors = useMemo(() => {
    let arr = [...project.contributors];
    if (activeFilter === "recent") arr.sort((a, b) => b.seq - a.seq);
    else if (activeFilter === "top") arr.sort((a, b) => b.amountUgx - a.amountUgx);
    else if (activeFilter === "repeat") arr = arr.filter((d) => d.repeat);
    else if (activeFilter === "order") arr.sort((a, b) => (orderAsc ? a.seq - b.seq : b.seq - a.seq));
    else if (activeFilter === "alpha") arr.sort((a, b) => (alphaAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)));
    return arr;
  }, [project.contributors, activeFilter, orderAsc, alphaAsc]);

  const selectFilter = (key: FilterKey) => {
    if (key === "order") {
      if (activeFilter === "order") setOrderAsc((v) => !v);
      else {
        setActiveFilter("order");
        setOrderAsc(true);
      }
    } else if (key === "alpha") {
      if (activeFilter === "alpha") setAlphaAsc((v) => !v);
      else {
        setActiveFilter("alpha");
        setAlphaAsc(true);
      }
    } else {
      setActiveFilter(key);
    }
  };

  const fullAbout = project.aboutParagraphs.join("\n\n");
  const isLongAbout = fullAbout.length > 170 || project.aboutParagraphs.length > 1;
  const e = engagement.engagement;
  const liked = !!e?.liked;
  const anyFilterEnabled = (["recent", "top", "repeat", "order", "alpha"] as FilterKey[]).some((k) => allowed.has(k));

  return (
    <article className="clr-proj-page" aria-labelledby="clr-proj-title">
      {/* 1. LONGER STANDALONE PROJECT THUMBNAIL CARD */}
      <section className="clr-proj-hero">
        {project.image ? (
          <img src={project.image} alt="" className="clr-proj-hero__img" />
        ) : (
          <div className="clr-proj-hero__fallback" aria-hidden />
        )}
        <div className="clr-proj-hero__grad" aria-hidden />

        {/* Top row: Location (left) + Info pill (right -> pushes page left & reveals Right Info Drawer) */}
        <div className="clr-proj-hero__top">
          <span className="clr-proj-glass-chip">
            <MapPin size={13} aria-hidden />
            <span>{project.location}</span>
          </span>
          <button
            type="button"
            className="clr-proj-info-pill"
            aria-haspopup="dialog"
            aria-expanded={infoOpen}
            onClick={() => setInfoOpen(true)}
          >
            <Info size={14} aria-hidden />
            <span>Info</span>
          </button>
        </div>

        {/* Bottom row: Translucent Gold Stage badge + Raised Amount + Backers/Days (left) & Circular Progress Ring (right) */}
        <div className="clr-proj-hero__bottom">
          <div className="clr-proj-hero__nums">
            <span className="clr-proj-stage-badge">
              Stage {project.step[0]} of {project.step[1]} · {project.stage}
            </span>
            <strong className="clr-proj-hero__amount">{ugx(project.raisedUgx)}</strong>
            <p className="clr-proj-hero__meta">
              of {ugx(project.goalUgx)} · <b>{project.entityType === "cause" ? donationCountLabel(project.contributorCount) : `${project.contributorCount} backers`}</b> · <b>{project.daysLeft}d</b> left
            </p>
          </div>
          <div className="clr-proj-ring" aria-label={`${pct}% funded`}>
            <svg viewBox="0 0 60 60" aria-hidden>
              <circle cx="30" cy="30" r={ringR} className="clr-proj-ring__track" />
              <circle
                cx="30"
                cy="30"
                r={ringR}
                className="clr-proj-ring__fill"
                strokeDasharray={`${(pct / 100) * ringCirc} ${ringCirc}`}
              />
            </svg>
            <b>{pct}%</b>
          </div>
        </div>
      </section>

      {/* 2. TITLE, FAINT HORIZONTAL RULE & EXPANDABLE ABOUT (Only below title, NOT in drawer) */}
      <section className="clr-proj-intro">
        <div className="clr-proj-title-block">
          <h1 id="clr-proj-title" className="clr-proj-title">
            {project.title}
          </h1>
          <p className="clr-proj-byline">
            By <b>{project.lead}</b> · {project.category}
          </p>
        </div>
        <hr className="clr-proj-hr" />
        <div className="clr-proj-about-wrap">
          <div className={`clr-proj-about-clamp ${aboutOpen || !isLongAbout ? "is-expanded" : ""}`}>
            <div className="clr-proj-about-text">
              {project.aboutParagraphs.map((para, idx) => (
                <p key={idx}>{para}</p>
              ))}
            </div>
            {isLongAbout && !aboutOpen && <div className="clr-proj-about-fade" aria-hidden />}
          </div>
          {isLongAbout && (
            <button
              type="button"
              className="clr-proj-readmore"
              aria-expanded={aboutOpen}
              onClick={() => setAboutOpen((v) => !v)}
            >
              <span>{aboutOpen ? "Show less" : "Read more"}</span>
              <ChevronDown size={16} className={aboutOpen ? "is-rot" : ""} aria-hidden />
            </button>
          )}
        </div>
      </section>

      {/* 3. 3-PILL ENGAGEMENT BAR: Updates | Likes | Comments (All pull up from bottom) */}
      <div className={`clr-proj-eng${showDock ? "" : " clr-proj-eng--share"}`} role="group" aria-label="Updates, likes and comments">
        <button type="button" className="clr-proj-eng-pill" aria-haspopup="dialog" onClick={updatesSheet.show}>
          <Bell size={16} className="is-gold-ico" aria-hidden />
          <span>Updates</span>
          <span className="clr-proj-eng-cnt">{updatesCount}</span>
        </button>

        <button
          type="button"
          className={`clr-proj-eng-pill clr-proj-eng-pill--like ${liked ? "is-liked" : ""}`}
          aria-pressed={liked}
          disabled={!e}
          onClick={() => {
            if (e && !e.signedIn && onSignIn) onSignIn();
            else void engagement.toggleLike();
          }}
        >
          <Heart size={16} fill={liked ? "currentColor" : "none"} aria-hidden />
          <span>{(e?.likes ?? 0).toLocaleString("en-UG")}</span>
        </button>

        <button type="button" className="clr-proj-eng-pill" aria-haspopup="dialog" onClick={() => setCommentsOpen(true)}>
          <MessageCircle size={16} aria-hidden />
          <span>Comments</span>
          <span className="clr-proj-eng-cnt">{(e?.comments ?? 0).toLocaleString("en-UG")}</span>
        </button>
        {!showDock && <button type="button" className="clr-proj-eng-pill" onClick={() => (onShare ? onShare() : void engagement.share(shareInfo))}>
          <Share2 size={16} aria-hidden /><span>{engagement.copied ? "Copied" : "Share"}</span>
        </button>}
      </div>

      {extraContent}

      {/* 4. CONTRIBUTORS INLINE DROP-DOWN CARD (Label left, profile circles right) */}
      <section className="clr-proj-panel clr-proj-supporters">
        <button
          type="button"
          className="clr-proj-supporters__head"
          aria-expanded={supportersOpen}
          onClick={() => setSupportersOpen((v) => !v)}
        >
          <div className="clr-proj-supporters__copy">
            <b>{project.entityType === "cause" ? "Recent donations" : "Contributors"}</b>
            <span>
              {project.entityType === "cause" ? donationCountLabel(project.contributorCount) : `${project.contributorCount} ${project.contributorCount === 1 ? "person" : "people"} backing this project`}
            </span>
          </div>
          <div className="clr-proj-supporters__right">
            <div className="clr-proj-avatars" aria-hidden>
              {project.contributors.slice(0, 3).map((c) => (
                <span key={c.id}>{initialsOf(c.name)}</span>
              ))}
              {project.entityType !== "cause" && project.contributorCount > 3 && <span className="is-gold">+{project.contributorCount - 3}</span>}
            </div>
            <ChevronDown size={18} className={`clr-proj-chev ${supportersOpen ? "is-rot" : ""}`} aria-hidden />
          </div>
        </button>

        {supportersOpen && (
          <div className="clr-proj-supporters__body">
            {anyFilterEnabled && (
              <div className="filter-bar clr-proj-filters" role="group" aria-label="Filter contributors">
                {allowed.has("recent") && (
                  <button
                    type="button"
                    aria-pressed={activeFilter === "recent"}
                    onClick={() => selectFilter("recent")}
                  >
                    Recent
                  </button>
                )}
                {allowed.has("top") && (
                  <button
                    type="button"
                    aria-pressed={activeFilter === "top"}
                    onClick={() => selectFilter("top")}
                  >
                    Top
                  </button>
                )}
                {allowed.has("repeat") && (
                  <button
                    type="button"
                    aria-pressed={activeFilter === "repeat"}
                    onClick={() => selectFilter("repeat")}
                  >
                    Repeat
                  </button>
                )}
                {allowed.has("order") && (
                  <button
                    type="button"
                    aria-pressed={activeFilter === "order"}
                    title={orderAsc ? "First to last" : "Last to first"}
                    aria-label="Sort by order of contribution"
                    onClick={() => selectFilter("order")}
                  >
                    <ArrowUpDown size={15} aria-hidden />
                  </button>
                )}
                {allowed.has("alpha") && (
                  <button
                    type="button"
                    aria-pressed={activeFilter === "alpha"}
                    onClick={() => selectFilter("alpha")}
                  >
                    {alphaAsc ? "A–Z" : "Z–A"}
                  </button>
                )}
              </div>
            )}

            {filteredContributors.length === 0 ? (
              <p className="clr-proj-empty">No contributors match this filter yet.</p>
            ) : (
              <div className="clr-proj-list">
                {filteredContributors.map((c) => (
                  <div key={c.id} className="clr-proj-row">
                    <div className="clr-proj-row__who">
                      <span className="clr-proj-row__av">{initialsOf(c.name)}</span>
                      <div className="clr-proj-row__tx">
                        <b>
                          {c.name}
                          {c.repeat && <span className="clr-proj-repeat">Repeat</span>}
                        </b>
                        <span>
                          #{c.seq} · {c.timeLabel}
                          {c.message ? ` · “${c.message}”` : ""}
                        </span>
                      </div>
                    </div>
                    <strong className="clr-proj-row__amt">{ugx(c.amountUgx)}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 5. REPORT ONLY */}
      {onReport && (
        <div className="clr-proj-report-wrap">
          <button type="button" className="clr-proj-report-btn" onClick={onReport}>
            <Flag size={14} aria-hidden />
            <span>Report this project</span>
          </button>
        </div>
      )}

      {/* 6. FLOATING BLACK BOTTOM DOCK */}
      {showDock && (
        <div className="clr-proj-dock" role="region" aria-label="Project actions">
          <button type="button" className="clr-proj-dock__back" aria-label="Back" onClick={onBack}>
            <ChevronLeft size={21} aria-hidden />
          </button>
          <button
            type="button"
            className="clr-proj-dock__share"
            onClick={() => (onShare ? onShare() : void engagement.share(shareInfo))}
          >
            <Share2 size={16} aria-hidden />
            <span>{engagement.copied ? "Copied" : "Share"}</span>
          </button>
          <button type="button" className="clr-proj-dock__fund" disabled={fundDisabled} onClick={onFund}>
            <HandCoins size={18} aria-hidden />
            <span>{fundLabel}</span>
          </button>
        </div>
      )}

      {/* BOTTOM POP-UP SHEETS: Updates & Comments */}
      <ClarionUpdatesSheet open={updatesSheet.open} onClose={updatesSheet.hide} title={project.title} source={updatesSource} />
      <ClarionCommentsDrawer
        open={commentsOpen}
        onClose={closeComments}
        title={project.title}
        kind="project"
        state={engagement}
        onAction={onFund}
        onSignIn={onSignIn}
      />

      {/* RIGHT INFO DRAWER (Page pushes left; drop shadow on drawer, clean main space) */}
      {typeof document !== "undefined" &&
        createPortal(
          <>
            {infoOpen && (
              <button
                type="button"
                className="clr-proj-info-catch"
                aria-label="Close project info"
                onClick={() => setInfoOpen(false)}
              />
            )}
            <aside
              className={`clr-proj-info-drawer ${infoOpen ? "is-open" : ""}`}
              role="dialog"
              aria-modal="true"
              aria-label={`Project info for ${project.title}`}
              aria-hidden={!infoOpen}
            >
              <header className="clr-proj-info-head">
                <div className="clr-proj-info-head__tx">
                  <span className="clr-proj-info-eyebrow">Project Info</span>
                  <h2>{project.title}</h2>
                </div>
                <button
                  type="button"
                  className="clr-proj-info-close"
                  aria-label="Close project info"
                  onClick={() => setInfoOpen(false)}
                >
                  <X size={18} aria-hidden />
                </button>
              </header>

              <div className="clr-proj-info-body">
                {/* Milestone Escrow Protected Card */}
                <section className="clr-proj-panel clr-proj-escrow">
                  <div className="clr-proj-escrow__top">
                    <div className="clr-proj-escrow__title">
                      <span className="clr-proj-escrow__ico">
                        <ShieldCheck size={16} aria-hidden />
                      </span>
                      <b>Milestone Escrow Protected</b>
                    </div>
                    <span className="clr-proj-badge-green">Tranche</span>
                  </div>

                  <div className="clr-proj-escrow__rows">
                    <div className="clr-proj-escrow__row">
                      <div>
                        <small>Project Lead</small>
                        <b>{project.lead}</b>
                      </div>
                      <span className="clr-proj-badge-green">
                        <Check size={11} aria-hidden />
                        {project.leadBadge}
                      </span>
                    </div>

                    {project.contractor && (
                      <div className="clr-proj-escrow__row">
                        <div>
                          <small>Verified Contractor</small>
                          <b>{project.contractor}</b>
                        </div>
                        <span className="clr-proj-badge-green">
                          <Check size={11} aria-hidden />
                          Stage Payout
                        </span>
                      </div>
                    )}

                    <div className="clr-proj-escrow__row">
                      <div>
                        <small>Amount Released</small>
                        <b className="is-gold">
                          {ugx(project.releasedUgx)}
                          {project.releasedLabel ? <span> · {project.releasedLabel}</span> : null}
                        </b>
                      </div>
                      <span className="clr-proj-audit">
                        Receipt <Check size={12} aria-hidden />
                      </span>
                    </div>
                  </div>
                </section>

                {/* Sleek Vertical Project Milestones Card with Connecting Stepper Lines */}
                {project.stages.length > 0 && (
                  <section className="clr-proj-panel clr-proj-ms-card">
                    <div className="clr-proj-ms-head">
                      <div>
                        <h3>Project Milestones</h3>
                        <span>
                          Stage {project.step[0]} of {project.step[1]} · {project.stage}
                        </span>
                      </div>
                      <span className="clr-proj-ms-pill">
                        <i aria-hidden />
                        In Progress
                      </span>
                    </div>

                    <div className="clr-proj-ms-list">
                      {project.stages.map((s) => (
                        <div
                          key={s.n}
                          className={`clr-proj-ms-row ${
                            s.status === "done" ? "is-done" : s.status === "active" ? "is-active" : ""
                          }`}
                        >
                          <div className="clr-proj-ms-rail" aria-hidden>
                            <span
                              className={`clr-proj-ms-node ${
                                s.status === "done"
                                  ? "is-done"
                                  : s.status === "active"
                                    ? "is-active"
                                    : "is-upcoming"
                              }`}
                            >
                              {s.status === "done" ? <Check size={13} strokeWidth={3} /> : s.n}
                            </span>
                          </div>
                          <div className="clr-proj-ms-copy">
                            <div className="clr-proj-ms-top">
                              <b className={s.status === "upcoming" ? "is-muted" : ""}>{s.name}</b>
                              <strong
                                className={
                                  s.status === "active"
                                    ? "is-gold"
                                    : s.status === "done"
                                      ? "is-green"
                                      : "is-muted"
                                }
                              >
                                {ugx(s.budgetUgx)}
                              </strong>
                            </div>
                            <p>{s.note}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Project Gallery with See All (opens frosted-blur 2-column scrollable lightbox) */}
                {project.gallery.length > 0 && (
                  <section className="clr-proj-gal-sec">
                    <div className="clr-proj-gal-head">
                      <h3>Project Gallery</h3>
                      <button
                        type="button"
                        className="clr-proj-gal-all"
                        onClick={() => setGalleryMode({ kind: "grid" })}
                      >
                        <span>See all ({project.gallery.length})</span>
                        <ChevronRight size={15} aria-hidden />
                      </button>
                    </div>
                    <div className="clr-proj-gal-grid">
                      {project.gallery.slice(0, 4).map((photo, idx) => (
                        <button
                          key={photo.id}
                          type="button"
                          className="clr-proj-gal-tile"
                          onClick={() => setGalleryMode({ kind: "single", index: idx })}
                        >
                          <img src={photo.url} alt={photo.title} loading="lazy" />
                          <span className="clr-proj-gal-tag">{photo.tag}</span>
                          {idx === 3 && project.gallery.length > 4 && (
                            <span className="clr-proj-gal-more">+{project.gallery.length - 4}</span>
                          )}
                          <span className="clr-proj-gal-cap">
                            <b>{photo.title}</b>
                            <small>{photo.date}</small>
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* On-site Volunteer RSVP */}
                {project.canVolunteer && onVolunteerToggle && (
                  <section className="clr-proj-panel clr-proj-vol">
                    <div>
                      <b>Volunteer on-site</b>
                      <span>
                        {(project.volunteerCount ?? 0) + (volunteered ? 1 : 0)} community members signed up
                      </span>
                    </div>
                    <button
                      type="button"
                      className={`clr-proj-vol-btn ${volunteered ? "is-going" : ""}`}
                      onClick={onVolunteerToggle}
                    >
                      {volunteered ? "Going" : "Join"}
                    </button>
                  </section>
                )}
              </div>
            </aside>
          </>,
          document.body,
        )}

      {/* HEADERLESS FROSTED-BLUR FULL-SCREEN GALLERY LIGHTBOX (2-Column Grid + Expandable Single Photo) */}
      {galleryMode &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="clr-proj-lb"
            role="dialog"
            aria-modal="true"
            aria-label="Project gallery"
            onClick={(ev) => {
              if (ev.target === ev.currentTarget) setGalleryMode(null);
            }}
          >
            {galleryMode.kind === "grid" ? (
              <>
                <button
                  type="button"
                  className="clr-proj-lb__close"
                  aria-label="Close gallery"
                  onClick={() => setGalleryMode(null)}
                >
                  <X size={18} aria-hidden />
                </button>
                <div
                  className="clr-proj-lb__scroll"
                  onClick={(ev) => {
                    if (ev.target === ev.currentTarget) setGalleryMode(null);
                  }}
                >
                  <div
                    className="clr-proj-lb__grid"
                    onClick={(ev) => {
                      if (ev.target === ev.currentTarget) setGalleryMode(null);
                    }}
                  >
                    {project.gallery.map((photo, idx) => (
                      <button
                        key={photo.id}
                        type="button"
                        className="clr-proj-lb__tile"
                        onClick={() => setGalleryMode({ kind: "single", index: idx })}
                      >
                        <img src={photo.url} alt={photo.title} loading="lazy" />
                        <span className="clr-proj-lb__tag">{photo.tag}</span>
                        <span className="clr-proj-lb__exp" aria-hidden>
                          <Expand size={13} />
                        </span>
                        <span className="clr-proj-lb__cap">
                          <b>{photo.title}</b>
                          <small>{photo.date}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              (() => {
                const idx = galleryMode.index;
                const photo = project.gallery[idx] ?? project.gallery[0];
                const prev = (idx - 1 + project.gallery.length) % project.gallery.length;
                const next = (idx + 1) % project.gallery.length;
                return (
                  <>
                    <button
                      type="button"
                      className="clr-proj-lb__back"
                      onClick={() => setGalleryMode({ kind: "grid" })}
                    >
                      <ChevronLeft size={16} aria-hidden />
                      <span>All ({project.gallery.length})</span>
                    </button>
                    <button
                      type="button"
                      className="clr-proj-lb__close"
                      aria-label="Close gallery"
                      onClick={() => setGalleryMode(null)}
                    >
                      <X size={18} aria-hidden />
                    </button>
                    <div
                      className="clr-proj-lb__single"
                      onClick={(ev) => {
                        if (ev.target === ev.currentTarget) setGalleryMode(null);
                      }}
                    >
                      <figure className="clr-proj-lb__fig">
                        <img src={photo.url} alt={photo.title} />
                        <div className="clr-proj-lb__figtop">
                          <span className="clr-proj-lb__tag">{photo.tag}</span>
                          <span className="clr-proj-lb__idx">
                            {idx + 1} / {project.gallery.length} · {photo.date}
                          </span>
                        </div>
                        <figcaption className="clr-proj-lb__figcap">
                          <b>{photo.title}</b>
                          {photo.caption && <p>{photo.caption}</p>}
                        </figcaption>
                      </figure>
                      {project.gallery.length > 1 && (
                        <div className="clr-proj-lb__nav">
                          <button
                            type="button"
                            className="clr-proj-lb__navbtn"
                            onClick={() => setGalleryMode({ kind: "single", index: prev })}
                          >
                            <ChevronLeft size={16} aria-hidden />
                            <span>Previous</span>
                          </button>
                          <button
                            type="button"
                            className="clr-proj-lb__navbtn is-gold"
                            onClick={() => setGalleryMode({ kind: "single", index: next })}
                          >
                            <span>Next</span>
                            <ChevronRight size={16} aria-hidden />
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                );
              })()
            )}
          </div>,
          document.body,
        )}
    </article>
  );
}
