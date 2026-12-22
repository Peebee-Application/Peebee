"use client";

/* eslint-disable @next/next/no-img-element */
import { ClarionLink as Link, useClarionRouter as useRouter } from "../../lib/clarion-web-surface";
import { CalendarDays, Cake, Gift, Heart, MapPin, MessageCircle, ScrollText, Share2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { BottomDrawer } from "../BottomDrawer";
import { shareClarionLink } from "./ClarionEngagement";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { openCustomerPractice } from "../../lib/practice/mode";
import { useClarionPracticeReview } from "./ClarionPracticeReview";
import { useClarionSingleView } from "./clarion-single-view";
import "./clarion-celebrations.css";

const PATH = "/clarion/celebrations";
const practiceHref = (open?: string) => PATH + "?practice=ui" + (open ? "&open=" + encodeURIComponent(open) : "");
const examples = {
  birthday: {
    title: "Amina’s garden birthday", host: "Amina, with friends from Kitoro", image: "/clarion/practice-birthday-cover.webp",
    alt: "Amina and friends laughing beside a birthday cake in a garden",
    invitation: "Bring a story about the year we met, not a present. We’ll share cake in the garden and add everyone’s stories to the guestbook.",
    schedule: "Saturday · 3:00 to 5:00 p.m.", venue: "Fictional garden venue, Entebbe",
    update: "We’re moving the cake table under the veranda. The start time stays the same.",
    wishes: [{ name: "Grace A.", text: "Happy birthday, Amina! I’ve still got our first garden photo." }, { name: "Brian K.", text: "I’ll bring that lemon cake you liked." }],
  },
  wedding: {
    title: "Maya and Daniel’s garden wedding", host: "Maya and Daniel", image: "/clarion/practice-wedding-cover.webp",
    alt: "Maya and Daniel walking through the garden after the ceremony",
    invitation: "We’re gathering our family and friends for a small garden ceremony, then supper together. Your RSVP is the only thing we need; gifts are optional.",
    schedule: "Saturday · 2:30 p.m. arrival", venue: "Fictional lakeside garden, Entebbe",
    update: "The ceremony starts at 3:00 p.m. Please check your invite again before travelling.",
    wishes: [{ name: "Dorothy N.", text: "So happy for you both. Thank you for keeping gifts optional." }, { name: "Hassan M.", text: "Wishing you both a joyful day and many more." }],
  },
} as const;
type Key = keyof typeof examples;
type Panel = "Guestbook" | "Comments" | "Updates" | "Invitation" | "Optional Practice gift";
type Result = { rsvp?: "yes" | "no"; admitted?: boolean; liked?: boolean; wishes?: { name: string; text: string }[]; pledged?: boolean; paid?: number; gifts?: number; comments?: { name: string; text: string }[] };
const format = (n: number) => "UGX " + n.toLocaleString("en-UG");

export function ClarionPracticeCelebrationsEntry() {
  return <section aria-label="Celebrations" className="space-y-3">
    <div className="clr-sec"><h2><Cake aria-hidden />Celebrations</h2><Link href={practiceHref()}>See all <span aria-hidden>›</span></Link></div>
    <p className="mb-2 text-sm text-ink-500">A sample of how birthdays and weddings look. Private invitations are not listed here.</p>
    <CelebrationCards horizontal />
  </section>;
}

function CelebrationCards({ query = "", horizontal = false }: { query?: string; horizontal?: boolean }) {
  const rows = (Object.keys(examples) as Key[]).filter(key => (key + " " + examples[key].title).toLowerCase().includes(query.trim().toLowerCase()));
  return <div className={horizontal ? "clr-rail clr-rail--wide" : "celebration-grid"}>{rows.map(key => {
    const item = examples[key];
    return <Link key={key} href={practiceHref(key)} className="clr-card celebration-card">
      <div className="clr-cover">
        <img src={item.image} alt={item.alt} />
        <span className="clr-glass-chip">{key === "birthday" ? <Cake size={14} aria-hidden /> : <Heart size={14} aria-hidden />}{key === "birthday" ? "Birthday" : "Wedding"}</span>
      </div>
      <div className="clr-body">
        <span className="clr-title">{item.title}</span>
        <span className="clr-meta">{item.host}</span>
        <span className="clr-meta"><CalendarDays size={14} aria-hidden />{item.schedule}</span>
      </div>
    </Link>;
  })}{rows.length === 0 && <p className="clr-empty">No celebrations match.</p>}</div>;
}

export function ClarionCelebrationsUnavailable() {
  return (
    <div className="clr-screen-stack">
      <section className="celebration-hero" aria-labelledby="celebrations-unavailable-title">
        <img src="/clarion/practice-birthday-cover.webp" alt="" />
        <span className="celebration-hero-shade" aria-hidden />
        <div className="celebration-hero-copy">
          <h2 id="celebrations-unavailable-title">Celebrate the moments that matter.</h2>
          <p>Explore sample birthdays and weddings in Clarion Practice. No real invitations or gifts are sent.</p>
        </div>
        <button type="button" className="ph-primary" onClick={() => openCustomerPractice(window.location.pathname.startsWith("/clarion-web") ? "/clarion-web/celebrations" : PATH)}>
          <Cake size={18} aria-hidden /> Try Celebrations in Practice
        </button>
      </section>
    </div>
  );
}

export function ClarionCelebrationsPractice({ query, initialOpen }: { query: string; initialOpen?: string }) {
  const queryOpen = useSearchParams().get("open");
  const open = initialOpen ?? queryOpen;
  const kind = open === "birthday" || open === "wedding" ? open : null;
  const router = useRouter();
  useClarionSingleView(!!kind);
  const review = useClarionPracticeReview();
  const [results, setResults] = useState<Partial<Record<Key, Result>>>({});
  const [wish, setWish] = useState("");
  const [comment, setComment] = useState("");
  const [pass, setPass] = useState<Key | null>(null);
  const [share, setShare] = useState("");
  const [panel, setPanel] = useState<Panel | null>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);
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
    const target = panel === "Guestbook" ? "practice-wish" : panel === "Comments" ? "practice-comment"
      : panel === "Invitation" ? "celebration-rsvp-yes" : "celebration-sheet-heading";
    const frame = requestAnimationFrame(() => document.getElementById(target)?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [panel]);
  const back = () => {
    if (panel) { closePanel(); return; }
    setPass(null); setWish(""); setComment(""); setShare(""); router.push(practiceHref());
  };
  useRegisterNavBack(!!kind, back);
  useRegisterNavPrimaryAction(kind === "birthday" ? {
    label: "Write a birthday wish", tone: "gold", icon: Cake,
    onClick: () => openPanel("Guestbook"),
  } : kind === "wedding" ? {
    label: "RSVP to the wedding", tone: "gold", icon: CalendarDays,
    onClick: () => openPanel("Invitation"),
  } : null, 2);

  if (!kind) return (
    <div className="clr-screen-stack">
      <section className="celebration-hero" aria-labelledby="celebrations-hero-title">
        <img src="/clarion/practice-wedding-cover.webp" alt="" />
        <span className="celebration-hero-shade" aria-hidden />
        <div className="celebration-hero-copy">
          <h2 id="celebrations-hero-title">Celebrate together.</h2>
          <p>Share invitations, collect guestbook wishes, and keep everyone updated in one place.</p>
        </div>
        <Link className="ph-primary" href={practiceHref("birthday")}>
          <Cake size={18} aria-hidden /> Explore a birthday
        </Link>
      </section>
      <section aria-label="Featured celebrations">
        <div className="ph-section-heading"><h2>Featured celebrations</h2></div>
        <CelebrationCards query={query} />
      </section>
    </div>
  );
  const data = examples[kind];
  const state = results[kind] ?? {};
  const save = (update: (prior: Result) => Result) => setResults(prior => ({ ...prior, [kind]: update(prior[kind] ?? {}) }));
  const sendWish = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = wish.trim().slice(0, 240);
    if (!text) return;
    save(prior => ({ ...prior, wishes: [{ name: "You (Practice)", text }, ...(prior.wishes ?? [])] }));
    setWish("");
  };
  async function shareExample() {
    const url = new URL(practiceHref(kind ?? undefined), window.location.origin).href;
    const result = await shareClarionLink({ url, title: data.title, text: "Fictional Peebee Clarion Practice celebration." });
    if (result === "copied") setShare("Practice link copied.");
    else if (result === "unavailable") setShare(url);
  }
  const remaining = Math.max(0, 100_000 - (state.paid ?? 0));
  const birthday = kind === "birthday";
  function tryBirthdayGift(amount: number) {
    closePanel(false);
    review({ type: "payment", name: data.title, purpose: "Simulated birthday gift", amount,
      description: "Practice only. No money moves.", onConfirm: () => save(prior => ({ ...prior, gifts: (prior.gifts ?? 0) + amount })),
    });
  }
  const guestbook = <section id="celebration-guestbook" className="cp-card space-y-3 celebration-guestbook" aria-label="Guestbook">
      <h2 className="cp-card-title">Guestbook</h2>
      <ul className="celebration-notes">{[...(state.wishes ?? []), ...data.wishes].map((item, i) => <li key={i}><strong>{item.name}</strong><p>{item.text}</p></li>)}</ul>
      <form className="space-y-2" onSubmit={sendWish}>
        <label htmlFor="practice-wish">Leave a Practice wish</label>
        <textarea id="practice-wish" className="clr-field celebration-textarea" value={wish} onChange={e => setWish(e.target.value)} maxLength={240} required />
        <button className="clr-btn clr-btn--gold" type="submit">Add wish</button>
      </form>
    </section>;
  return <article className={`celebration-page celebration-page--${kind}`} aria-label={data.title} data-clarion-immersive="">
    <header className="clr-panel celebration-header">
      <div className="clr-detail-cover celebration-image"><img src={data.image} alt={data.alt} /></div>
      <div className="celebration-identity">
        <span className="celebration-kind">{birthday ? <Cake size={16} aria-hidden /> : <Heart size={16} aria-hidden />}{birthday ? "Birthday" : "Wedding"}</span>
        <h1 className="clr-h2">{data.title}</h1>
        <p>Hosted by {data.host}</p>
        <p className="celebration-disclaimer"><strong>Practice</strong> Fictional celebration. No real invitations, passes, or payments.</p>
      </div>
    </header>
    <div className="celebration-content">
    <div className="cp-eng-bar celebration-engagement" role="group" aria-label="Celebration reactions and sharing">
      <button className="cp-eng-pill" type="button" aria-pressed={!!state.liked} onClick={() => save(prior => ({ ...prior, liked: !prior.liked }))}><Heart aria-hidden />{state.liked ? 9 : 8} likes</button>
      <button className="cp-eng-pill" type="button" aria-haspopup="dialog" onClick={() => openPanel("Guestbook")}><Heart aria-hidden />Guestbook</button>
      <button className="cp-eng-pill" type="button" aria-haspopup="dialog" onClick={() => openPanel("Comments")}><MessageCircle aria-hidden />Comments</button>
      <button className="cp-eng-pill" type="button" aria-haspopup="dialog" onClick={() => openPanel("Updates")}><ScrollText aria-hidden />Updates</button>
      <button className="cp-eng-pill" type="button" onClick={() => void shareExample()}><Share2 aria-hidden />Share<span className="sr-only"> Practice link</span></button>
    </div>
    {share && <p role="status" className="celebration-share break-all text-sm text-ink-500">{share}</p>}
    <section className="cp-card celebration-intro" aria-label="About the celebration">
      <h2 className="cp-card-title">{birthday ? "Cake, stories and an afternoon together" : "You’re invited"}</h2>
      <p>{data.invitation}</p>
      <p className="flex items-center gap-2 text-sm text-ink-500"><CalendarDays size={16} aria-hidden />{data.schedule}</p>
      <div className="flex flex-wrap gap-2">
        {birthday && <button type="button" className="clr-btn" aria-haspopup="dialog" onClick={() => openPanel("Invitation")}>Invitation and RSVP</button>}
        <button type="button" className="clr-btn" aria-haspopup="dialog" onClick={() => openPanel("Optional Practice gift")}><Gift size={16} aria-hidden />Optional gift</button>
      </div>
      {!!state.gifts && <p role="status">{format(state.gifts)} in simulated gifts sent.</p>}
      {!!state.pledged && <p role="status">{format(state.paid ?? 0)} simulated received · {format(remaining)} outstanding</p>}
    </section>
    </div>
    {panel && createPortal(
      <BottomDrawer isOpen onClose={() => closePanel()} title={panel} overlayClassName="z-[95]" className="clarion-celebration-sheet">
        <div id="celebration-sheet-heading" tabIndex={-1} className="text-sm text-ink-500">{data.title} · Practice</div>
        {panel === "Invitation" && (
    <section id="celebration-invitation" aria-label="Invitation" className="cp-card space-y-3 celebration-invite">
      <h2 className="cp-card-title">{birthday ? "Cake, stories and an afternoon together" : "You’re invited"}</h2><p className="text-ink">{data.invitation}</p>
      <p className="flex items-center gap-2 text-sm text-ink-500"><CalendarDays size={16} aria-hidden />{data.schedule}</p>
      <p className="flex items-center gap-2 text-sm text-ink-500"><MapPin size={16} aria-hidden />{state.rsvp === "yes" ? data.venue : "Sample venue appears after RSVP."}</p>
      <div className="flex flex-wrap gap-2">
        <button id="celebration-rsvp-yes" className="clr-btn clr-btn--gold" type="button" aria-pressed={state.rsvp === "yes"} onClick={() => save(prior => ({ ...prior, rsvp: "yes" }))}>I’m coming</button>
        <button className="clr-btn" type="button" aria-pressed={state.rsvp === "no"} onClick={() => { setPass(null); save(prior => ({ ...prior, rsvp: "no", admitted: false })); }}>Can’t make it</button>
        {state.rsvp === "yes" && <button className="clr-btn" type="button" aria-expanded={pass === kind} onClick={() => setPass(pass === kind ? null : kind)}>My Practice pass</button>}
      </div>
      <p role="status" className="text-sm text-ink-500">{state.rsvp === "yes" ? "Your Practice RSVP is confirmed." : state.rsvp === "no" ? "Your Practice decline is saved." : "Send a Practice RSVP to see what happens next."}</p>
      {pass === kind && state.rsvp === "yes" && <div className="rounded-2xl border border-[var(--border-faint)] p-4">
        <strong>Practice pass · Not valid for entry</strong>
        <p role="status">{state.admitted ? "Checked in. A second check-in is not allowed." : "Ready for a simulated check-in."}</p>
        <button className="cp-eng-pill" type="button" disabled={state.admitted} onClick={() => save(prior => prior.admitted ? prior : { ...prior, admitted: true })}>Simulate check-in</button>
      </div>}
    </section>
        )}
        {panel === "Guestbook" && guestbook}
        {panel === "Comments" && (
    <section id="celebration-comments" className="cp-card space-y-3 celebration-comments" aria-label="Comments">
      <h2 className="cp-card-title">Comments</h2>
      <p>Ask the host a question or join the conversation.</p>
      <ul className="celebration-notes">{[...(state.comments ?? []), { name: data.host, text: birthday
        ? "Garden seating is limited. Let us know here if you need a chair reserved."
        : "We’ll post any timing changes here so guests can check before leaving." }].map((item, i) => <li key={i}><strong>{item.name}</strong><p>{item.text}</p></li>)}</ul>
      <form className="space-y-2" onSubmit={event => {
        event.preventDefault();
        const text = comment.trim();
        if (!text) return;
        save(prior => ({ ...prior, comments: [{ name: "You (Practice)", text }, ...(prior.comments ?? [])] }));
        setComment("");
      }}>
        <label htmlFor="practice-comment">Write a Practice comment</label>
        <textarea id="practice-comment" className="clr-field celebration-textarea" value={comment} onChange={event => setComment(event.target.value)} maxLength={240} required />
        <button className="clr-btn" type="submit">Post comment</button>
      </form>
    </section>
        )}
        {panel === "Updates" && <section aria-label="Host update"><h3 className="cp-card-title">Latest from {data.host}</h3><p>{data.update}</p></section>}
        {panel === "Optional Practice gift" && (
    <section id="celebration-gifts" className="cp-card space-y-3 celebration-gifts" aria-label="Optional Practice giving">
      <h2 className="cp-card-title flex items-center gap-2"><Gift aria-hidden />Optional Practice gift</h2>
      <p>A gift is never required to attend. No money moves.</p>
      {birthday ? <>
        <p>Try sending a little something for Amina’s next garden party.</p>
        <div className="celebration-gift-options">{[10000, 25000, 50000].map(amount => <button className="cp-eng-pill" key={amount} type="button" onClick={() => tryBirthdayGift(amount)}>{format(amount)}</button>)}</div>
      </> : !state.pledged ? <button className="cp-eng-pill" type="button" onClick={() => save(prior => ({ ...prior, pledged: true }))}>Practice pledge of UGX 100,000</button> : <>
        {remaining > 0 && <button className="cp-eng-pill" type="button" onClick={() => {
          const amount = Math.min(40_000, remaining);
          closePanel(false);
          review({ type: "payment", name: data.title, purpose: "Simulated wedding gift installment", amount,
            description: "Practice only. This updates the example, not a real wallet.",
            onConfirm: () => save(prior => ({ ...prior, paid: Math.min(100_000, (prior.paid ?? 0) + amount) })),
          });
        }}>Try a simulated {format(Math.min(40_000, remaining))} installment</button>}
      </>}
    </section>
        )}
      </BottomDrawer>, document.body
    )}
  </article>;
}
