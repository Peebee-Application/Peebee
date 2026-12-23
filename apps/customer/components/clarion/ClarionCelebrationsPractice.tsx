"use client";

/* eslint-disable @next/next/no-img-element */
import {
  CELEBRATION_OCCASION_KEYS,
  CELEBRATION_OCCASION_LABELS,
  type CelebrationOccasionKey,
} from "@peebee/shared";
import { ClarionLink as Link, useClarionRouter as useRouter } from "../../lib/clarion-web-surface";
import {
  ArrowRight,
  Baby,
  Cake,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Flower2,
  Gift,
  GraduationCap,
  Heart,
  KeyRound,
  LockKeyhole,
  MapPin,
  MessageCircle,
  PartyPopper,
  RotateCcw,
  ScrollText,
  Share2,
  ShieldCheck,
  UserPlus,
  UsersRound,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { BottomDrawer } from "../BottomDrawer";
import { shareClarionLink } from "./ClarionEngagement";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { exitCustomerPractice, openCustomerPractice } from "../../lib/practice/mode";
import {
  readClarionPracticeSlice,
  resetClarionPracticeProgress,
  writeClarionPracticeSlice,
} from "../../lib/practice/clarion-session";
import { useClarionPracticeReview } from "./ClarionPracticeReview";
import { useClarionSingleView } from "./clarion-single-view";
import {
  CELEBRATION_PRACTICE_FIXTURES,
  findCelebrationPracticeFixture,
  type CelebrationPracticeFixture,
} from "./clarion-celebrations-practice-data";
import "./clarion-celebrations.css";

const PATH = "/clarion/celebrations";
const practiceHref = (open?: string) => PATH + "?practice=ui" + (open ? "&open=" + encodeURIComponent(open) : "");

type Panel = "Guestbook" | "Comments" | "Updates" | "Invitation" | "Optional Practice gift";
type GuestRow = { id: string; name: string; status: "confirmed" | "invited" | "declined" | "revoked"; checkedIn?: boolean };
type Result = {
  inviteAccepted?: boolean;
  verified?: boolean;
  rsvp?: "yes" | "no";
  admitted?: boolean;
  liked?: boolean;
  wishes?: { name: string; text: string }[];
  pledged?: boolean;
  paid?: number;
  gifts?: number;
  comments?: { name: string; text: string; hidden?: boolean }[];
  updates?: string[];
  guests?: GuestRow[];
  role?: "guest" | "organizer";
};

const format = (n: number) => "UGX " + n.toLocaleString("en-UG");

function OccasionIcon({ occasion, size = 14 }: { occasion: CelebrationOccasionKey; size?: number }) {
  switch (occasion) {
    case "birthday": return <Cake size={size} aria-hidden />;
    case "wedding":
    case "anniversary": return <Heart size={size} aria-hidden />;
    case "graduation": return <GraduationCap size={size} aria-hidden />;
    case "baby_shower": return <Baby size={size} aria-hidden />;
    case "retirement": return <Gift size={size} aria-hidden />;
    case "memorial": return <Flower2 size={size} aria-hidden />;
    default: return <PartyPopper size={size} aria-hidden />;
  }
}

export function ClarionPracticeCelebrationsEntry() {
  const featured = CELEBRATION_PRACTICE_FIXTURES.filter((item) =>
    ["birthday-public", "birthday-private", "wedding-public", "anniversary-public", "graduation-public"].includes(item.id),
  );
  return (
    <section aria-label="Celebrations" className="space-y-3">
      <div className="clr-sec">
        <h2><Cake aria-hidden />Celebrations</h2>
        <Link href={practiceHref()}>See all 16 <span aria-hidden>›</span></Link>
      </div>
      <p className="mb-2 text-sm text-ink-500">
        Explore public and private Practice examples across all 8 celebration types. Private invitations never expose real events.
      </p>
      <div className="clr-rail clr-rail--wide">
        {featured.map((item) => (
          <CelebrationCardItem key={item.id} item={item} />
        ))}
      </div>
    </section>
  );
}

function CelebrationCardItem({ item }: { item: CelebrationPracticeFixture }) {
  return (
    <Link href={practiceHref(item.id)} className="clr-card celebration-card">
      <div className="clr-cover">
        <img src={item.image} alt={item.alt} loading="lazy" />
        <span className="clr-glass-chip">
          <OccasionIcon occasion={item.occasion} size={14} />
          {CELEBRATION_OCCASION_LABELS[item.occasion]}
        </span>
        {item.visibility === "private" && (
          <span className="clr-glass-chip clr-glass-chip--right">
            <LockKeyhole size={12} aria-hidden />Invite-only
          </span>
        )}
      </div>
      <div className="clr-body">
        <span className="clr-title">{item.title}</span>
        <span className="clr-meta">{item.visibility === "private" ? "Invite-only Practice example" : item.host}</span>
        <span className="clr-meta"><CalendarDays size={14} aria-hidden />{item.schedule}</span>
      </div>
    </Link>
  );
}

export function ClarionCelebrationsUnavailable() {
  return (
    <div className="clr-screen-stack">
      <section className="celebration-hero" aria-labelledby="celebrations-unavailable-title">
        <img src="/clarion/practice-birthday-cover.webp" alt="" />
        <span className="celebration-hero-shade" aria-hidden />
        <div className="celebration-hero-copy">
          <h2 id="celebrations-unavailable-title">Celebrate the moments that matter.</h2>
          <p>Explore sample birthdays, weddings, graduations, anniversaries and more in Clarion Practice. No real invitations or gifts are sent.</p>
        </div>
        <button
          type="button"
          className="ph-primary"
          onClick={() => openCustomerPractice(window.location.pathname.startsWith("/clarion-web") ? "/clarion-web/celebrations" : PATH)}
        >
          <Cake size={18} aria-hidden /> Try Celebrations in Practice
        </button>
      </section>
    </div>
  );
}

export function ClarionCelebrationsPractice({ query, initialOpen }: { query: string; initialOpen?: string }) {
  const queryOpen = useSearchParams().get("open");
  const open = initialOpen ?? queryOpen;
  const fixture = findCelebrationPracticeFixture(open);
  const router = useRouter();
  useClarionSingleView(!!fixture);
  const review = useClarionPracticeReview();

  const [occasionFilter, setOccasionFilter] = useState<"all" | CelebrationOccasionKey>("all");
  const [visibilityFilter, setVisibilityFilter] = useState<"all" | "public" | "private">("all");
  const [results, setResults] = useState<Record<string, Result>>(() => {
    return readClarionPracticeSlice<Record<string, Result>>("celebrations") ?? {};
  });
  const [wish, setWish] = useState("");
  const [comment, setComment] = useState("");
  const [orgUpdate, setOrgUpdate] = useState("");
  const [inviteGuestName, setInviteGuestName] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState("");
  const [pass, setPass] = useState<string | null>(null);
  const [share, setShare] = useState("");
  const [panel, setPanel] = useState<Panel | null>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    writeClarionPracticeSlice("celebrations", results);
  }, [results]);

  const openPanel = (next: Panel) => {
    restoreFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setPanel(next);
  };
  const closePanel = (restore = true) => {
    setPanel(null);
    if (restore) requestAnimationFrame(() => restoreFocus.current?.focus({ preventScroll: true }));
  };

  useEffect(() => {
    if (!panel) return;
    const target =
      panel === "Guestbook"
        ? "practice-wish"
        : panel === "Comments"
          ? "practice-comment"
          : panel === "Invitation"
            ? "celebration-rsvp-yes"
            : "celebration-sheet-heading";
    const frame = requestAnimationFrame(() => document.getElementById(target)?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [panel]);

  const back = () => {
    if (panel) {
      closePanel();
      return;
    }
    setPass(null);
    setWish("");
    setComment("");
    setShare("");
    setCodeError("");
    router.push(practiceHref());
  };

  const state: Result = fixture ? (results[fixture.id] ?? {}) : {};
  const isPrivateLocked = Boolean(fixture && fixture.visibility === "private" && state.role !== "organizer" && !state.verified);

  useRegisterNavBack(!!fixture, back);
  useRegisterNavPrimaryAction(
    fixture
      ? isPrivateLocked
        ? {
            label: "Verify private invite",
            tone: "gold",
            icon: KeyRound,
            onClick: () => document.getElementById("practice-invite-code")?.focus(),
          }
        : fixture.occasion === "birthday"
          ? {
              label: "Write a birthday wish",
              tone: "gold",
              icon: Cake,
              onClick: () => openPanel("Guestbook"),
            }
          : {
              label: fixture.occasion === "wedding" ? "RSVP to the wedding" : `RSVP to ${CELEBRATION_OCCASION_LABELS[fixture.occasion].toLowerCase()}`,
              tone: "gold",
              icon: CalendarDays,
              onClick: () => openPanel("Invitation"),
            }
      : null,
    2,
  );

  if (!fixture) {
    const q = query.trim().toLowerCase();
    const rows = CELEBRATION_PRACTICE_FIXTURES.filter((item) => {
      if (occasionFilter !== "all" && item.occasion !== occasionFilter) return false;
      if (visibilityFilter !== "all" && item.visibility !== visibilityFilter) return false;
      if (!q) return true;
      return `${item.occasion} ${CELEBRATION_OCCASION_LABELS[item.occasion]} ${item.title} ${item.host} ${item.visibility}`
        .toLowerCase()
        .includes(q);
    });

    return (
      <div className="clr-screen-stack">
        <section className="celebration-hero" aria-labelledby="celebrations-hero-title">
          <img src="/clarion/practice-wedding-cover.webp" alt="" />
          <span className="celebration-hero-shade" aria-hidden />
          <div className="celebration-hero-copy">
            <h2 id="celebrations-hero-title">Celebrate together.</h2>
            <p>
              Try all 8 celebration types in Practice — both open public celebrations and invite-only private gatherings with passes and check-in.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link className="ph-primary" href={practiceHref("birthday-public")}>
              <Cake size={18} aria-hidden /> Explore a birthday
            </Link>
            <Link className="clr-btn" href={practiceHref("birthday-private")}>
              <LockKeyhole size={16} aria-hidden /> Try private party invite
            </Link>
          </div>
        </section>

        <section aria-label="Filter celebrations" className="space-y-2">
          <div className="filter-bar" role="tablist" aria-label="Celebration type">
            <button
              type="button"
              role="tab"
              aria-selected={occasionFilter === "all"}
              onClick={() => setOccasionFilter("all")}
            >
              All types ({CELEBRATION_PRACTICE_FIXTURES.length})
            </button>
            {CELEBRATION_OCCASION_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={occasionFilter === key}
                onClick={() => setOccasionFilter(key)}
              >
                {CELEBRATION_OCCASION_LABELS[key]}
              </button>
            ))}
          </div>
          <div className="filter-bar" role="group" aria-label="Access type">
            <button type="button" aria-pressed={visibilityFilter === "all"} onClick={() => setVisibilityFilter("all")}>
              All access
            </button>
            <button type="button" aria-pressed={visibilityFilter === "public"} onClick={() => setVisibilityFilter("public")}>
              Public examples
            </button>
            <button type="button" aria-pressed={visibilityFilter === "private"} onClick={() => setVisibilityFilter("private")}>
              Private invite-only
            </button>
          </div>
        </section>

        <section aria-label="Featured celebrations">
          <div className="ph-section-heading">
            <h2>Practice celebrations ({rows.length})</h2>
          </div>
          <div className="celebration-grid">
            {rows.map((item) => (
              <CelebrationCardItem key={item.id} item={item} />
            ))}
            {rows.length === 0 && <p className="clr-empty">No celebrations match.</p>}
          </div>
        </section>
      </div>
    );
  }

  const save = (update: (prior: Result) => Result) =>
    setResults((prior) => ({ ...prior, [fixture.id]: update(prior[fixture.id] ?? {}) }));

  const role = state.role ?? "guest";
  const expectedCode = fixture.inviteCode ?? "GUEST26";
  const guests: GuestRow[] = state.guests ?? fixture.guests.map((g) => ({ ...g }));
  const comments = state.comments ?? [{ name: fixture.host, text: fixture.initialComment }];
  const updates = [...(state.updates ?? []), fixture.update];

  const sendWish = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = wish.trim().slice(0, 240);
    if (!text) return;
    save((prior) => ({ ...prior, wishes: [{ name: "You (Practice)", text }, ...(prior.wishes ?? [])] }));
    setWish("");
  };

  async function shareExample() {
    const url = new URL(practiceHref(fixture?.id), window.location.origin).href;
    const result = await shareClarionLink({
      url,
      title: `${fixture!.title} · Practice Example`,
      text: "Fictional Peebee Clarion Practice celebration. No private guest details are shared.",
    });
    if (result === "copied") setShare("Practice link copied (includes demonstration label).");
    else if (result === "unavailable") setShare(url);
  }

  function verifyInvite(submitted: string) {
    const clean = submitted.trim().toUpperCase();
    if (!clean) {
      setCodeError("Enter the sample invitation code to verify guest permission.");
      return;
    }
    if (clean !== expectedCode) {
      setCodeError(`Code "${clean}" was rejected (permission denied). Use sample code ${expectedCode} to continue.`);
      return;
    }
    setCodeError("");
    save((prior) => ({ ...prior, inviteAccepted: true, verified: true }));
  }

  function resetProgress() {
    resetClarionPracticeProgress();
    setResults({});
    setPass(null);
    setCodeInput("");
    setCodeError("");
    setShare("Practice progress reset to default.");
  }

  const remaining = Math.max(0, 100_000 - (state.paid ?? 0));
  const isBirthday = fixture.occasion === "birthday";
  const isWedding = fixture.occasion === "wedding";

  function tryGift(amount: number) {
    closePanel(false);
    review({
      type: "payment",
      name: fixture!.title,
      purpose: `Simulated ${CELEBRATION_OCCASION_LABELS[fixture!.occasion].toLowerCase()} gift`,
      amount,
      description: "Practice only. No money moves.",
      onConfirm: () => save((prior) => ({ ...prior, gifts: (prior.gifts ?? 0) + amount })),
    });
  }

  const guestbook = (
    <section id="celebration-guestbook" className="cp-card space-y-3 celebration-guestbook" aria-label="Guestbook">
      <h2 className="cp-card-title">Guestbook</h2>
      <ul className="celebration-notes">
        {[...(state.wishes ?? []), ...fixture.wishes].map((item, i) => (
          <li key={i}>
            <strong>{item.name}</strong>
            <p>{item.text}</p>
          </li>
        ))}
      </ul>
      <form className="space-y-2" onSubmit={sendWish}>
        <label htmlFor="practice-wish">Leave a Practice wish</label>
        <textarea
          id="practice-wish"
          className="clr-field celebration-textarea"
          value={wish}
          onChange={(e) => setWish(e.target.value)}
          maxLength={240}
          required
        />
        <button className="clr-btn clr-btn--gold" type="submit">
          Add wish
        </button>
      </form>
    </section>
  );

  return (
    <article
      className={`celebration-page celebration-page--${fixture.occasion}`}
      aria-label={fixture.title}
      data-clarion-immersive=""
    >
      <header className="clr-panel celebration-header">
        <div className="clr-detail-cover celebration-image">
          <img src={fixture.image} alt={fixture.alt} />
        </div>
        <div className="celebration-identity">
          <div className="flex flex-wrap items-center gap-2">
            <span className="celebration-kind">
              <OccasionIcon occasion={fixture.occasion} size={16} />
              {CELEBRATION_OCCASION_LABELS[fixture.occasion]}
            </span>
            <span className="clr-mini-chip">
              {fixture.visibility === "private" ? "Private invite-only · Practice" : "Public · Practice Example"}
            </span>
          </div>
          <h1 className="clr-h2">{fixture.title}</h1>
          <p>Hosted by {fixture.host}</p>
          <p className="celebration-disclaimer">
            <strong>Practice</strong> Fictional celebration. No real invitations, passes, messages, or payments.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <div className="filter-bar" role="group" aria-label="Experience perspective">
              <button type="button" aria-pressed={role === "guest"} onClick={() => save((p) => ({ ...p, role: "guest" }))}>
                Guest view
              </button>
              <button type="button" aria-pressed={role === "organizer"} onClick={() => save((p) => ({ ...p, role: "organizer" }))}>
                Organizer view
              </button>
            </div>
            <button type="button" className="clr-btn" onClick={resetProgress}>
              <RotateCcw size={14} aria-hidden /> Reset Practice
            </button>
            <button type="button" className="clr-btn" onClick={() => exitCustomerPractice()}>
              Exit Practice
            </button>
          </div>
        </div>
      </header>

      <div className="celebration-content">
        {isPrivateLocked ? (
          <section className="cp-card space-y-3" aria-label="Private invitation verification">
            <div className="flex items-center gap-2">
              <LockKeyhole size={18} aria-hidden />
              <h2 className="cp-card-title">Private invitation received (Practice)</h2>
            </div>
            <p className="text-sm text-ink-500">
              Private celebration details, venue directions, and guest passes stay hidden until your invitation is verified.
              No real invitation or SMS is sent.
            </p>
            <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-sm space-y-1">
              <p className="font-semibold text-ink">Simulated invite from {fixture.host}</p>
              <p className="text-xs text-ink-500">Sample verification code for Practice: <strong>{expectedCode}</strong></p>
            </div>
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                verifyInvite(codeInput);
              }}
            >
              <label htmlFor="practice-invite-code" className="block text-sm font-semibold text-ink">
                Invitation verification code
              </label>
              <input
                id="practice-invite-code"
                className="clr-field w-full"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder={`Enter ${expectedCode}`}
                maxLength={24}
              />
              <div className="flex flex-wrap gap-2">
                <button type="submit" className="clr-btn clr-btn--gold">
                  <ShieldCheck size={16} aria-hidden /> Verify &amp; open invite
                </button>
                <button
                  type="button"
                  className="clr-btn"
                  onClick={() => {
                    setCodeInput(expectedCode);
                    verifyInvite(expectedCode);
                  }}
                >
                  Use sample code ({expectedCode})
                </button>
                <button
                  type="button"
                  className="clr-btn"
                  onClick={() => {
                    setCodeInput("WRONG99");
                    verifyInvite("WRONG99");
                  }}
                >
                  Test invalid code
                </button>
              </div>
            </form>
            {codeError && (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {codeError}
              </p>
            )}
          </section>
        ) : (
          <>
            <div className="cp-eng-bar celebration-engagement" role="group" aria-label="Celebration reactions and sharing">
              <button
                className="cp-eng-pill"
                type="button"
                aria-pressed={!!state.liked}
                onClick={() => save((prior) => ({ ...prior, liked: !prior.liked }))}
              >
                <Heart aria-hidden />
                {state.liked ? 9 : 8} likes
              </button>
              <button className="cp-eng-pill" type="button" aria-haspopup="dialog" onClick={() => openPanel("Guestbook")}>
                <Heart aria-hidden />Guestbook
              </button>
              <button className="cp-eng-pill" type="button" aria-haspopup="dialog" onClick={() => openPanel("Comments")}>
                <MessageCircle aria-hidden />Comments
              </button>
              <button className="cp-eng-pill" type="button" aria-haspopup="dialog" onClick={() => openPanel("Updates")}>
                <ScrollText aria-hidden />Updates
              </button>
              <button className="cp-eng-pill" type="button" onClick={() => void shareExample()}>
                <Share2 aria-hidden />Share<span className="sr-only"> Practice link</span>
              </button>
            </div>
            {share && <p role="status" className="celebration-share break-all text-sm text-ink-500">{share}</p>}

            <section className="cp-card celebration-intro" aria-label="About the celebration">
              <h2 className="cp-card-title">
                {isBirthday ? "Cake, stories and an afternoon together" : "You’re invited"}
              </h2>
              <p>{fixture.invitation}</p>
              <p className="flex items-center gap-2 text-sm text-ink-500">
                <CalendarDays size={16} aria-hidden />
                {fixture.schedule}
              </p>
              {fixture.dressCode && (
                <p className="text-sm text-ink-500">
                  <strong>Dress code:</strong> {fixture.dressCode}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" className="clr-btn clr-btn--gold" aria-haspopup="dialog" onClick={() => openPanel("Invitation")}>
                  Invitation and RSVP
                </button>
                <button type="button" className="clr-btn" aria-haspopup="dialog" onClick={() => openPanel("Optional Practice gift")}>
                  <Gift size={16} aria-hidden />Optional gift
                </button>
              </div>
              {!!state.gifts && <p role="status">{format(state.gifts)} in simulated gifts sent.</p>}
              {!!state.pledged && (
                <p role="status">
                  {format(state.paid ?? 0)} simulated received · {format(remaining)} outstanding
                </p>
              )}
            </section>

            {fixture.giftsFeatured && fixture.giftOptions && (
              <section className="cp-card space-y-3" aria-label="Birthday gift wishlist (Practice)">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="cp-card-title flex items-center gap-2"><Gift size={18} aria-hidden />Birthday gift wishlist (Optional)</h2>
                  <span className="clr-mini-chip">Simulated · No real money</span>
                </div>
                <p className="text-sm text-ink-500">Pick a simulated gift option to test the birthday gifting checkout flow (including decline &amp; retry).</p>
                <div className="flex flex-wrap gap-2">
                  {fixture.giftOptions.map((opt) => (
                    <button key={opt.label} type="button" className="clr-btn clr-btn--gold" onClick={() => tryGift(opt.amount)}>
                      {opt.label} · {format(opt.amount)}
                    </button>
                  ))}
                </div>
              </section>
            )}

            {fixture.attachedCampaign && (
              <section className="cp-card space-y-2" aria-label="Attached fundraising campaign">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="cp-card-title flex items-center gap-2"><Heart size={18} aria-hidden />Attached fundraising campaign</h2>
                  <span className="clr-mini-chip">Separate campaign · Practice</span>
                </div>
                <p className="font-semibold text-ink">{fixture.attachedCampaign.title}</p>
                <p className="text-sm text-ink-500">{fixture.attachedCampaign.summary}</p>
                <p className="text-xs font-semibold text-ink-500">{fixture.attachedCampaign.metric}</p>
                <Link href={fixture.attachedCampaign.href} className="clr-btn clr-btn--gold inline-flex items-center gap-2">
                  Open attached campaign in Practice <ArrowRight size={16} aria-hidden />
                </Link>
              </section>
            )}

            {fixture.linkedProjectHref && (
              <section className="cp-card space-y-2" aria-label="Linked Wedding Ceremony Project Plan">
                <div className="flex items-center gap-2">
                  <ClipboardList size={18} aria-hidden />
                  <h2 className="cp-card-title">Wedding Ceremony Project Plan</h2>
                </div>
                <p className="text-sm text-ink-500">
                  Explore how the wedding organizing committee coordinates venue, catering, décor, photography milestones, and deposits in Clarion Projects.
                </p>
                <Link href={fixture.linkedProjectHref} className="clr-btn clr-btn--gold inline-flex items-center gap-2">
                  {fixture.linkedProjectLabel ?? "Open Wedding Ceremony Project Plan"} <ArrowRight size={16} aria-hidden />
                </Link>
              </section>
            )}

            {role === "organizer" && (
              <section className="cp-card space-y-4" aria-label="Organizer controls (Practice)">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="cp-card-title flex items-center gap-2">
                    <UsersRound size={18} aria-hidden />Organizer controls (Practice)
                  </h2>
                  <span className="clr-mini-chip">Simulated · No real messages</span>
                </div>

                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = inviteGuestName.trim();
                    if (!name) return;
                    save((prior) => ({
                      ...prior,
                      guests: [{ id: `g-${Date.now()}`, name, status: "invited" }, ...(prior.guests ?? guests)],
                    }));
                    setInviteGuestName("");
                  }}
                >
                  <label htmlFor="org-invite-name" className="sr-only">Guest name</label>
                  <input
                    id="org-invite-name"
                    className="clr-field min-w-0 flex-1"
                    value={inviteGuestName}
                    onChange={(e) => setInviteGuestName(e.target.value)}
                    placeholder="Add simulated guest invite (e.g. Sarah N.)"
                    maxLength={60}
                  />
                  <button type="submit" className="clr-btn clr-btn--gold">
                    <UserPlus size={15} aria-hidden /> Send Practice invite
                  </button>
                </form>

                <ul className="space-y-2">
                  {guests.map((g) => (
                    <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-sm">
                      <div>
                        <strong className="text-ink">{g.name}</strong>
                        <p className="text-xs text-ink-500">
                          Status: {g.status}{g.checkedIn ? " · Checked in" : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {g.status !== "revoked" && !g.checkedIn && (
                          <button
                            type="button"
                            className="clr-btn"
                            onClick={() =>
                              save((p) => ({
                                ...p,
                                guests: (p.guests ?? guests).map((row) =>
                                  row.id === g.id ? { ...row, status: "confirmed", checkedIn: true } : row,
                                ),
                              }))
                            }
                          >
                            <CheckCircle2 size={14} aria-hidden /> Check in
                          </button>
                        )}
                        <button
                          type="button"
                          className="clr-btn"
                          onClick={() =>
                            save((p) => ({
                              ...p,
                              guests: (p.guests ?? guests).map((row) =>
                                row.id === g.id
                                  ? { ...row, status: row.status === "revoked" ? "invited" : "revoked", checkedIn: false }
                                  : row,
                              ),
                            }))
                          }
                        >
                          {g.status === "revoked" ? "Reissue invite" : "Revoke"}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                <form
                  className="space-y-2 border-t border-[var(--border-faint)] pt-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = orgUpdate.trim();
                    if (!text) return;
                    save((p) => ({ ...p, updates: [text, ...(p.updates ?? [])] }));
                    setOrgUpdate("");
                  }}
                >
                  <label htmlFor="org-update-text" className="block text-sm font-semibold text-ink">
                    Post an organizer update (Practice)
                  </label>
                  <textarea
                    id="org-update-text"
                    className="clr-field celebration-textarea"
                    value={orgUpdate}
                    onChange={(e) => setOrgUpdate(e.target.value)}
                    placeholder="Share a timing or venue note with guests..."
                    maxLength={240}
                  />
                  <button type="submit" className="clr-btn">Publish Practice update</button>
                </form>
              </section>
            )}
          </>
        )}
      </div>

      {panel &&
        createPortal(
          <BottomDrawer
            isOpen
            onClose={() => closePanel()}
            title={panel}
            overlayClassName="z-[95]"
            className="clarion-celebration-sheet"
          >
            <div id="celebration-sheet-heading" tabIndex={-1} className="text-sm text-ink-500">
              {fixture.title} · Practice
            </div>
            {panel === "Invitation" && (
              <section id="celebration-invitation" aria-label="Invitation" className="cp-card space-y-3 celebration-invite">
                <h2 className="cp-card-title">
                  {isBirthday ? "Cake, stories and an afternoon together" : "You’re invited"}
                </h2>
                <p className="text-ink">{fixture.invitation}</p>
                <p className="flex items-center gap-2 text-sm text-ink-500">
                  <CalendarDays size={16} aria-hidden />
                  {fixture.schedule}
                </p>
                <p className="flex items-center gap-2 text-sm text-ink-500">
                  <MapPin size={16} aria-hidden />
                  {state.rsvp === "yes" ? fixture.venue : "Sample venue appears after RSVP."}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    id="celebration-rsvp-yes"
                    className="clr-btn clr-btn--gold"
                    type="button"
                    aria-pressed={state.rsvp === "yes"}
                    onClick={() => save((prior) => ({ ...prior, rsvp: "yes" }))}
                  >
                    I’m coming
                  </button>
                  <button
                    className="clr-btn"
                    type="button"
                    aria-pressed={state.rsvp === "no"}
                    onClick={() => {
                      setPass(null);
                      save((prior) => ({ ...prior, rsvp: "no", admitted: false }));
                    }}
                  >
                    Can’t make it
                  </button>
                  {state.rsvp === "yes" && (
                    <button
                      className="clr-btn"
                      type="button"
                      aria-expanded={pass === fixture.id}
                      onClick={() => setPass(pass === fixture.id ? null : fixture.id)}
                    >
                      My Practice pass
                    </button>
                  )}
                </div>
                <p role="status" className="text-sm text-ink-500">
                  {state.rsvp === "yes"
                    ? "Your Practice RSVP is confirmed."
                    : state.rsvp === "no"
                      ? "Your Practice decline is saved."
                      : "Send a Practice RSVP to see what happens next."}
                </p>
                {pass === fixture.id && state.rsvp === "yes" && (
                  <div className="rounded-2xl border border-[var(--border-faint)] p-4 space-y-2">
                    <strong>Practice pass · Not valid for entry</strong>
                    <p className="text-xs text-ink-500">Pass ID: PRC-{fixture.id.toUpperCase()}-001</p>
                    <p role="status">
                      {state.admitted
                        ? "Checked in. A second check-in is not allowed."
                        : "Ready for a simulated check-in."}
                    </p>
                    <button
                      className="cp-eng-pill"
                      type="button"
                      disabled={state.admitted}
                      onClick={() => save((prior) => (prior.admitted ? prior : { ...prior, admitted: true }))}
                    >
                      Simulate check-in
                    </button>
                  </div>
                )}
              </section>
            )}
            {panel === "Guestbook" && guestbook}
            {panel === "Comments" && (
              <section id="celebration-comments" className="cp-card space-y-3 celebration-comments" aria-label="Comments">
                <h2 className="cp-card-title">Comments</h2>
                <p>Ask the host a question or join the conversation.</p>
                <ul className="celebration-notes">
                  {comments.map((item, i) => (
                    <li key={i} className="flex items-start justify-between gap-2">
                      <div>
                        <strong>{item.name}</strong>
                        <p>{item.hidden ? "(Hidden by organizer in Practice)" : item.text}</p>
                      </div>
                      {role === "organizer" && (
                        <button
                          type="button"
                          className="clr-btn shrink-0"
                          onClick={() =>
                            save((prior) => ({
                              ...prior,
                              comments: (prior.comments ?? comments).map((c, idx) =>
                                idx === i ? { ...c, hidden: !c.hidden } : c,
                              ),
                            }))
                          }
                        >
                          {item.hidden ? "Restore" : "Hide"}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                <form
                  className="space-y-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const text = comment.trim();
                    if (!text) return;
                    save((prior) => ({
                      ...prior,
                      comments: [{ name: "You (Practice)", text }, ...(prior.comments ?? comments)],
                    }));
                    setComment("");
                  }}
                >
                  <label htmlFor="practice-comment">Write a Practice comment</label>
                  <textarea
                    id="practice-comment"
                    className="clr-field celebration-textarea"
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                    maxLength={240}
                    required
                  />
                  <button className="clr-btn" type="submit">
                    Post comment
                  </button>
                </form>
              </section>
            )}
            {panel === "Updates" && (
              <section id="celebration-updates" className="cp-card space-y-2" aria-label="Host update">
                <h2 className="cp-card-title">Updates</h2>
                {updates.map((text, idx) => (
                  <p key={idx} className="rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-sm text-ink">
                    {text}
                  </p>
                ))}
              </section>
            )}
            {panel === "Optional Practice gift" && (
              <section id="celebration-gift" className="cp-card space-y-3" aria-label="Optional Practice gift">
                <h2 className="cp-card-title">Optional Practice gift</h2>
                <p>Gifts are optional and never required to RSVP. This is a simulated Practice flow; no real money moves.</p>
                {fixture.supportsPledge || isWedding ? (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {!state.pledged ? (
                        <button
                          className="clr-btn clr-btn--gold"
                          type="button"
                          onClick={() => save((prior) => ({ ...prior, pledged: true }))}
                        >
                          Practice pledge of UGX 100,000
                        </button>
                      ) : (
                        <>
                          {remaining > 0 && (
                            <button
                              className="clr-btn clr-btn--gold"
                              type="button"
                              onClick={() => {
                                closePanel(false);
                                review({
                                  type: "payment",
                                  name: fixture.title,
                                  purpose: "Simulated wedding gift installment",
                                  amount: Math.min(40_000, remaining),
                                  description: "Practice only. No money moves.",
                                  onConfirm: () =>
                                    save((prior) => ({
                                      ...prior,
                                      paid: Math.min(100_000, (prior.paid ?? 0) + 40_000),
                                    })),
                                });
                              }}
                            >
                              Try a simulated UGX 40,000 installment
                            </button>
                          )}
                          <button
                            className="clr-btn"
                            type="button"
                            onClick={() => save((prior) => ({ ...prior, pledged: false, paid: 0 }))}
                          >
                            Cancel Practice pledge
                          </button>
                        </>
                      )}
                    </div>
                    {state.pledged && (
                      <p role="status">
                        {format(state.paid ?? 0)} simulated received · {format(remaining)} outstanding
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {[10_000, 25_000, 50_000].map((amount) => (
                        <button key={amount} className="clr-btn" type="button" onClick={() => tryGift(amount)}>
                          {format(amount)}
                        </button>
                      ))}
                    </div>
                    {!!state.gifts && <p role="status">{format(state.gifts)} in simulated gifts sent.</p>}
                  </>
                )}
              </section>
            )}
          </BottomDrawer>,
          document.body,
        )}
    </article>
  );
}
