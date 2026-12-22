"use client";

import { ClarionLink as Link } from "../../lib/clarion-web-surface";
import { ArrowRight, Cake, Check, ChevronDown, FolderHeart, HandHeart, MapPin, Megaphone, PiggyBank, ScrollText, UsersRound, X } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import type { ClarionSection } from "../../lib/clarion-nav";
import "./clarion-landing.css";

type Start = Exclude<ClarionSection, "dsla">;
const practicePath = (path: string, start = false) => path + "?practice=ui" + (start ? "&start=1" : "");
const actions = [
  { label: "Start a campaign", detail: "Rally people around a shared goal.", icon: Megaphone, path: "/clarion/campaigns/new", start: "campaigns" as const, live: "publish" },
  { label: "Start a project", detail: "Ask for supplies, skills or time.", icon: FolderHeart, path: "/clarion/projects", start: "projects" as const, live: "practice" },
  { label: "Celebrate someone", detail: "Send wishes or share an invitation.", icon: Cake, path: "/clarion/celebrations", live: "practice" },
  { label: "Raise funds", detail: "Explain who benefits and what the money does.", icon: HandHeart, path: "/clarion/campaigns/new", start: "campaigns" as const, live: "publish" },
  { label: "Sign a petition", detail: "Support a change your community needs.", icon: ScrollText, path: "/clarion/petitions", live: "practice" },
  { label: "Find a group", detail: "Meet people working on the same things.", icon: UsersRound, path: "/clarion/groups", live: "practice" },
  { label: "Explore Circles", detail: "See how a private, member-run Circle works.", icon: PiggyBank, path: "/clarion/circles", live: "practice" },
] as const;

export function ClarionLanding({ practice, canPublish = false, onStart }: { practice: boolean; canPublish?: boolean; onStart?: (type: Start) => void }) {
  return <>
    <section className="clarion-hero" aria-labelledby="clarion-hero-title">
      <div className="clarion-hero-copy">
        <p className="clarion-hero-brand"><span aria-hidden /> Clarion{practice ? " · Practice" : ""}</p>
        <h1 id="clarion-hero-title">Good things happen together.</h1>
        <p>Get a local project moving. Give what you can, rally support, or show up for someone.</p>
        <div className="clarion-hero-actions">
          <a className="clarion-hero-primary" href="#clarion-start">Start something <ArrowRight size={17} aria-hidden /></a>
          <a className="clarion-hero-secondary" href="#clarion-discover">Find ways to help</a>
        </div>
      </div>
    </section>
    <section id="clarion-start" className="clarion-start" aria-labelledby="clarion-start-title">
      <h2 id="clarion-start-title">What would you like to do?</h2>
      <ul className="clr-rail clarion-action-rail">
        {actions.map(item => {
          const Icon = item.icon;
          const inPractice = practice || item.live === "practice" || !canPublish;
          const starter = "start" in item ? item.start : undefined;
          const label = <><span className="clarion-action-icon"><Icon size={22} aria-hidden /></span><strong>{item.label}</strong><span>{item.detail}</span>{!practice && inPractice && <small>Try in Practice</small>}</>;
          return <li key={item.label}>{practice && onStart && starter
            ? <button type="button" className="clarion-action-card" onClick={() => onStart(starter)}>{label}</button>
            : <Link className="clarion-action-card" href={inPractice ? practicePath(item.path, starter === "projects") : item.path}>{label}</Link>}
          </li>;
        })}
      </ul>
    </section>
  </>;
}

export const CLARION_PRACTICE_AREAS = ["Entebbe", "Kigungu", "Nakiwogo", "Katabi", "Kitoro"] as const;
export const practiceAreaMatches = (area: string, selected: string) => !selected || area.toLowerCase().split(",").some(part => part.trim() === selected.toLowerCase());

function PracticeAreaPicker({ area, setArea }: { area: string; setArea: (area: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  return <>
    <button ref={trigger} type="button" className="clarion-area-trigger" aria-haspopup="dialog" aria-controls={id}
      onClick={() => {
        const panel = dialog.current;
        if (!panel || panel.open) return;
        panel.showModal();
        panel.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
      }}>
      <span><small>Practice area</small><strong>{area || "All example areas"}</strong></span>
      <ChevronDown size={18} aria-hidden />
    </button>
    <dialog id={id} ref={dialog} className="clarion-area-dialog" aria-labelledby={id + "-title"}
      aria-describedby={id + "-hint"} onClose={() => trigger.current?.focus({ preventScroll: true })}>
      <div className="clarion-area-heading">
        <span className="clarion-discover-icon"><MapPin size={20} aria-hidden /></span>
        <div><h3 id={id + "-title"}>Choose a practice area</h3><p id={id + "-hint"}>Only the sample feed changes.</p></div>
        <button type="button" className="clarion-area-close" aria-label="Close area picker" onClick={() => dialog.current?.close()}><X size={20} aria-hidden /></button>
      </div>
      <ul className="clarion-area-options">
        {["", ...CLARION_PRACTICE_AREAS].map(name => (
          <li key={name}><button type="button" aria-pressed={name === area} onClick={() => {
            setArea(name);
            dialog.current?.close();
          }}><span>{name || "All example areas"}</span>{name === area && <Check size={18} aria-hidden />}</button></li>
        ))}
      </ul>
    </dialog>
  </>;
}

export function ClarionDiscoveryHeading({ practice, area, setArea }: { practice?: boolean; area?: string; setArea?: (area: string) => void }) {
  return <section id="clarion-discover" className="clarion-discover" aria-labelledby="clarion-discover-title">
    <div><span className="clarion-discover-icon"><MapPin size={20} aria-hidden /></span>
      <div><h2 id="clarion-discover-title">{practice ? "Around your community" : "Find a way to help"}</h2>
      <p>{practice ? "Pick an example area to see local projects, campaigns and petitions." : "Browse public fundraisers and see how you can take part."}</p></div>
    </div>
    {practice && setArea && <PracticeAreaPicker area={area ?? ""} setArea={setArea} />}
  </section>;
}

export function ClarionDiscoveryRail({ title, href, children, more = "See all" }: { title: string; href: string; children: ReactNode; more?: string }) {
  return <section aria-label={title}><div className="clr-sec"><h2>{title}</h2><Link href={href}>{more} <span aria-hidden>›</span></Link></div>
    <ul className="clr-rail">{children}</ul>
  </section>;
}
