"use client";

/* eslint-disable @next/next/no-img-element */
import { ClarionLink as Link } from "../../lib/clarion-web-surface";
import { ArrowRight, Briefcase, Cake, Check, ChevronDown, FolderHeart, MapPin, Megaphone, PiggyBank, ScrollText, UsersRound, X } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import type { ClarionSection } from "../../lib/clarion-nav";
import "./clarion-landing.css";

type Start = Exclude<ClarionSection, "dsla">;
const practicePath = (path: string, start = false) => path + "?practice=ui" + (start ? "&start=1" : "");
const modules = [
  { label: "Campaigns", detail: "Rally people around a goal", icon: Megaphone, path: "/clarion/campaigns", start: "campaigns" as const, live: "publish" },
  { label: "Projects", detail: "Supplies, skills or time", icon: FolderHeart, path: "/clarion/projects", start: "projects" as const, live: "publish" },
  { label: "Groups", detail: "Work together locally", icon: UsersRound, path: "/clarion/groups", live: "practice" },
  { label: "Petitions", detail: "Support community change", icon: ScrollText, path: "/clarion/petitions", live: "practice" },
  { label: "Circles", detail: "Private savings circles", icon: PiggyBank, path: "/clarion/circles", live: "practice" },
  { label: "Celebrations", detail: "Birthdays & weddings", icon: Cake, path: "/clarion/celebrations", live: "practice" },
  { label: "Enterprise Tools", detail: "Cashbook, passbook & USSD PIN", icon: Briefcase, path: "/clarion/enterprise", live: "publish" },
] as const;

export function ClarionLanding({ practice, canPublish = false, onStart }: { practice: boolean; canPublish?: boolean; onStart?: (type: Start) => void }) {
  const startHref = practice ? practicePath("/clarion/campaigns/new") : canPublish ? "/clarion/campaigns/new" : "/give";
  return <>
    <section className="clarion-hero" aria-labelledby="clarion-hero-title">
      <img src="/clarion/clarion-home-hero.webp" alt="" />
      <span className="clarion-hero-shade" aria-hidden />
      <div className="clarion-hero-copy">
        <h2 id="clarion-hero-title">Good things happen together.</h2>
        <p>Get a local project moving, rally support, or show up for someone.</p>
      </div>
      <div className="clarion-hero-actions">
        {practice && onStart ? (
          <button type="button" className="ph-primary" onClick={() => onStart("campaigns")}>
            Start a Campaign <ArrowRight size={18} aria-hidden />
          </button>
        ) : (
          <Link className="ph-primary" href={startHref}>
            {canPublish ? "Start a Campaign" : "Find ways to help"} <ArrowRight size={18} aria-hidden />
          </Link>
        )}
      </div>
    </section>
    <section id="clarion-start" className="clarion-start" aria-labelledby="clarion-start-title">
      <div className="ph-section-heading">
        <h2 id="clarion-start-title">Explore Clarion</h2>
      </div>
      <div className="clarion-module-grid">
        {modules.map(item => {
          const Icon = item.icon;
          const inPractice = practice || item.live === "practice";
          return (
            <Link key={item.label} className="clarion-module-tile" href={inPractice ? practicePath(item.path) : item.path}>
              <span className="ph-icon-chip"><Icon size={24} strokeWidth={2} aria-hidden /></span>
              <span className="clarion-module-copy">
                <strong>{item.label}</strong>
                <span>{item.detail}</span>
              </span>
            </Link>
          );
        })}
      </div>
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
