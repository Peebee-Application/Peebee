"use client";

/* eslint-disable @next/next/no-img-element */
import { ClarionLink as Link, useClarionRouter as useRouter } from "../../lib/clarion-web-surface";
import { CalendarDays, Cake, Gift, Heart, MapPin, MessageCircle, Share2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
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
  return <div className={horizontal ? "clr-rail clr-rail--wide" : "grid grid-cols-1 gap-4 sm:grid-cols-2"}>{rows.map(key => {
    const item = examples[key];
    return <Link key={key} href={practiceHref(key)} className="home-card block overflow-hidden rounded-3xl !p-0">
      <img src={item.image} alt={item.alt} className="aspect-[16/9] w-full object-cover" />
      <div className="p-4"><span className="text-sm font-semibold capitalize text-ink-500">{key} · Practice</span>
        <h3 className="mt-1 text-lg font-bold text-ink">{item.title}</h3><p className="text-sm text-ink-500">{item.host}</p>
      </div>
    </Link>;
  })}{rows.length === 0 && <p className="clr-empty">No celebrations match.</p>}</div>;
}

export function ClarionCelebrationsUnavailable() {
  return <section className="home-card space-y-3">
    <p>Celebrations are available to try in Clarion Practice. No real invitations or gifts are sent.</p>
    <button type="button" className="rounded-full border border-[var(--border-faint)] px-4 py-2 font-semibold" onClick={() => openCustomerPractice(window.location.pathname.startsWith("/clarion-web") ? "/clarion-web/celebrations" : PATH)}>Try Celebrations in Practice</button>
  </section>;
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
  const back = () => { setPass(null); setWish(""); setComment(""); setShare(""); router.push(practiceHref()); };
  useRegisterNavBack(!!kind, back);
  useRegisterNavPrimaryAction(kind === "birthday" ? {
    label: "Write a birthday wish", tone: "gold", icon: Cake,
    onClick: () => document.getElementById("practice-wish")?.focus(),
  } : kind === "wedding" ? {
    label: "RSVP to the wedding", tone: "gold", icon: CalendarDays,
    onClick: () => document.getElementById("celebration-rsvp-yes")?.focus(),
  } : null, 2);

  if (!kind) return <CelebrationCards query={query} />;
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
  async function copyLink() {
    const url = new URL(practiceHref(kind ?? undefined), window.location.origin).href;
    try { await navigator.clipboard.writeText(url); setShare("Practice link copied."); }
    catch { setShare(url); }
  }
  const remaining = Math.max(0, 100_000 - (state.paid ?? 0));
  const birthday = kind === "birthday";
  function tryBirthdayGift(amount: number) {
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
  return <article className={`celebration-page celebration-page--${kind}`} aria-label={data.title}>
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
    {birthday && guestbook}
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
    <div className="cp-eng-bar celebration-engagement" role="group" aria-label="Celebration reactions and sharing">
      <button className="cp-eng-pill" type="button" aria-pressed={!!state.liked} onClick={() => save(prior => ({ ...prior, liked: !prior.liked }))}><Heart aria-hidden />{state.liked ? 9 : 8} likes</button>
      <a className="cp-eng-pill" href="#celebration-guestbook"><MessageCircle aria-hidden />Guestbook</a>
      <button className="cp-eng-pill" type="button" onClick={() => void copyLink()}><Share2 aria-hidden />Share<span className="sr-only"> Practice link</span></button>
    </div>
    {share && <p role="status" className="celebration-share break-all text-sm text-ink-500">{share}</p>}
    <section className="cp-card celebration-update" aria-label="Host update"><h2 className="cp-card-title">Latest from {data.host}</h2><p>{data.update}</p></section>
    {!birthday && guestbook}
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
    <section id="celebration-gifts" className="cp-card space-y-3 celebration-gifts" aria-label="Optional Practice giving">
      <h2 className="cp-card-title flex items-center gap-2"><Gift aria-hidden />Optional Practice gift</h2>
      <p>A gift is never required to attend. No money moves.</p>
      {birthday ? <>
        <p>Try sending a little something for Amina’s next garden party.</p>
        <div className="celebration-gift-options">{[10000, 25000, 50000].map(amount => <button className="cp-eng-pill" key={amount} type="button" onClick={() => tryBirthdayGift(amount)}>{format(amount)}</button>)}</div>
        {!!state.gifts && <p role="status">{format(state.gifts)} in simulated gifts sent.</p>}
      </> : !state.pledged ? <button className="cp-eng-pill" type="button" onClick={() => save(prior => ({ ...prior, pledged: true }))}>Practice pledge of UGX 100,000</button> : <>
        <p role="status">{format(state.paid ?? 0)} simulated received · {format(remaining)} outstanding</p>
        {remaining > 0 && <button className="cp-eng-pill" type="button" onClick={() => {
          const amount = Math.min(40_000, remaining);
          review({ type: "payment", name: data.title, purpose: "Simulated wedding gift installment", amount,
            description: "Practice only. This updates the example, not a real wallet.",
            onConfirm: () => save(prior => ({ ...prior, paid: Math.min(100_000, (prior.paid ?? 0) + amount) })),
          });
        }}>Try a simulated {format(Math.min(40_000, remaining))} installment</button>}
      </>}
    </section>
    </div>
  </article>;
}
