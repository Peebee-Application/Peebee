"use client";

import { donationCountLabel } from "../../lib/fundraiser-count";

/* eslint-disable @next/next/no-img-element */
import { ClarionLink as Link } from "../../lib/clarion-web-surface";
import { CalendarClock, ChevronRight, LockKeyhole, MapPin, PenLine, UsersRound } from "lucide-react";
import type { ReactNode } from "react";

/** Shared shape for every Clarion card, from Practice listings or live data. */
export type ClarionCardData = {
  id: string;
  title: string;
  image: string;
  tag?: string;
  area?: string;
  organizer?: string;
  raised?: number;
  goal?: number;
  target?: number;
  supporters: number;
  countKind?: "donations";
  stage?: string;
  step?: readonly [number, number];
  daysLeft?: number;
  fee?: number;
  people?: readonly string[];
};

const ugx = (amount: number) => `UGX ${amount.toLocaleString("en-UG")}`;
/** Compact money for tight card rows: 2,450,000 → 2.45M, 920,000 → 920K. */
export function shortUgx(amount: number) {
  if (amount >= 1_000_000) return `UGX ${(amount / 1_000_000).toFixed(amount % 1_000_000 === 0 ? 0 : 2).replace(/\.?0+$/, "")}M`;
  if (amount >= 1_000) return `UGX ${Math.round(amount / 1_000)}K`;
  return ugx(amount);
}
const pct = (value: number, of: number) => (of > 0 ? Math.min(100, Math.round((value / of) * 100)) : 0);

function Shell({ className, href, onOpen, label, children }: { className: string; href?: string; onOpen?: () => void; label: string; children: ReactNode }) {
  return href
    ? <Link href={href} className={`clr-card ${className}`} aria-label={label}>{children}</Link>
    : <button type="button" className={`clr-card ${className}`} aria-label={label} onClick={onOpen}>{children}</button>;
}

export function AvatarStack({ people = [], count, size = "md" }: { people?: readonly string[]; count?: number; size?: "md" | "sm" }) {
  const shown = people.slice(0, 4);
  const extra = count !== undefined ? Math.max(0, count - shown.length) : 0;
  return (
    <span className={`clr-avatars clr-avatars--${size}`} aria-hidden>
      {shown.map((src, i) => src.startsWith("/") ? <img key={i} src={src} alt="" loading="lazy" /> : <span key={i} className="clr-avatar-initial">{src.slice(0, 1)}</span>)}
      {extra > 0 && <span className="clr-avatar-more">+{extra > 99 ? 99 : extra}</span>}
    </span>
  );
}

export function GoldBar({ value, label }: { value: number; label: string }) {
  return <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} className="clr-bar"><span style={{ width: `${Math.max(value, 3)}%` }} /></span>;
}

function Ring({ value }: { value: number }) {
  const r = 19, c = 2 * Math.PI * r;
  return (
    <span className="clr-ring" aria-hidden>
      <svg viewBox="0 0 48 48"><circle cx="24" cy="24" r={r} className="clr-ring-track" /><circle cx="24" cy="24" r={r} className="clr-ring-fill" strokeDasharray={`${(value / 100) * c} ${c}`} /></svg>
      <b>{value}%</b>
    </span>
  );
}

/** Campaigns: big cover, days-left pill, thick gold bar toward the goal. */
export function CampaignCard({ item, href, onOpen }: { item: ClarionCardData; href?: string; onOpen?: () => void }) {
  const value = pct(item.raised ?? 0, item.goal ?? 0);
  return (
    <Shell className="clr-campaign" href={href} onOpen={onOpen} label={item.title}>
      <span className="clr-cover clr-cover--tall">
        <img src={item.image} alt="" loading="lazy" />
        {item.tag && <span className="clr-glass-chip">{item.tag}</span>}
        {item.daysLeft !== undefined && <span className="clr-glass-chip clr-glass-chip--right"><CalendarClock aria-hidden />{item.daysLeft} days</span>}
      </span>
      <span className="clr-body">
        <span className="clr-title">{item.title}</span>
        {item.area && <span className="clr-meta"><MapPin aria-hidden />{item.area}</span>}
        {item.goal ? <>
          <GoldBar value={value} label="Funding progress" />
          <span className="clr-money-row"><span><b>{shortUgx(item.raised ?? 0)}</b> of {shortUgx(item.goal)}</span><b className="clr-pct">{value}%</b></span>
        </> : <span className="clr-meta"><UsersRound aria-hidden />{item.countKind === "donations" ? donationCountLabel(item.supporters) : `${item.supporters} supporters`}</span>}
      </span>
    </Shell>
  );
}

/** Projects: cover with a stage chip and step dots; funding row with a progress ring. */
export function ProjectCard({ item, href, onOpen }: { item: ClarionCardData; href?: string; onOpen?: () => void }) {
  const value = pct(item.raised ?? 0, item.goal ?? 0);
  return (
    <Shell className="clr-project" href={href} onOpen={onOpen} label={item.title}>
      <span className="clr-cover">
        <img src={item.image} alt="" loading="lazy" />
        {item.stage && <span className="clr-stage">
          <span>{item.stage}</span>
          {item.step && <span className="clr-steps" aria-label={`Stage ${item.step[0]} of ${item.step[1]}`}>{Array.from({ length: item.step[1] }, (_, i) => <i key={i} className={i < item.step![0] ? "is-on" : ""} />)}</span>}
        </span>}
      </span>
      <span className="clr-body">
        <span className="clr-title">{item.title}</span>
        {item.organizer && <span className="clr-meta">{item.organizer}</span>}
        <span className="clr-fund-row">
          <span className="clr-fund-copy"><b>{shortUgx(item.raised ?? 0)}</b><small>raised · {item.countKind === "donations" ? donationCountLabel(item.supporters) : `${item.supporters} donors`}</small></span>
          {item.goal ? <Ring value={value} /> : null}
        </span>
      </span>
    </Shell>
  );
}

/** Petitions: thumbnail row, signature count toward a target, Sign pill. */
export function PetitionCard({ item, href, onOpen, signed }: { item: ClarionCardData; href?: string; onOpen?: () => void; signed?: boolean }) {
  const target = item.target ?? 0;
  const value = pct(item.supporters, target);
  return (
    <Shell className="clr-petition" href={href} onOpen={onOpen} label={item.title}>
      <span className="clr-petition-top">
        <span className="clr-thumb"><img src={item.image} alt="" loading="lazy" /></span>
        <span className="clr-petition-copy">
          {item.tag && <span className="clr-mini-chip">{item.tag}</span>}
          <span className="clr-title">{item.title}</span>
        </span>
      </span>
      <span className="clr-sign-row">
        <span className="clr-sign-count"><b>{item.supporters.toLocaleString("en-UG")}</b> signed{target ? <small> of {target.toLocaleString("en-UG")}</small> : null}</span>
        <span className={`clr-sign-pill ${signed ? "is-done" : ""}`}><PenLine aria-hidden />{signed ? "Signed" : "Sign"}</span>
      </span>
      {target > 0 && <GoldBar value={value} label="Signatures" />}
    </Shell>
  );
}

/** Groups: cover with an overlapping avatar stack and member count. */
export function GroupCard({ item, href, onOpen }: { item: ClarionCardData; href?: string; onOpen?: () => void }) {
  return (
    <Shell className="clr-group" href={href} onOpen={onOpen} label={item.title}>
      <span className="clr-cover clr-cover--short"><img src={item.image} alt="" loading="lazy" /></span>
      <span className="clr-group-faces"><AvatarStack people={item.people} count={item.supporters} /></span>
      <span className="clr-body">
        <span className="clr-title">{item.title}</span>
        <span className="clr-group-row"><span className="clr-meta"><UsersRound aria-hidden />{item.supporters} members</span>{item.tag && <span className={`clr-mini-chip ${item.fee ? "is-gold" : ""}`}>{item.tag}</span>}</span>
      </span>
    </Shell>
  );
}

/** Circles: the Peebee Home hero look — dark photographic card, white type, gold pill. */
export function CircleCard({ name, cover, members, faces, saved, meets, onOpen }: { name: string; cover?: string; members: number; faces: readonly string[]; saved: number; meets?: string; onOpen: () => void }) {
  return (
    <button type="button" className="clr-card clr-circle" aria-label={name} onClick={onOpen}>
      <img src={cover ?? "/clarion/circle-katabi.webp"} alt="" loading="lazy" />
      <span className="clr-circle-shade" />
      <span className="clr-circle-top"><span className="clr-glass-chip clr-glass-chip--static"><LockKeyhole aria-hidden />Private</span><AvatarStack people={faces} count={members} size="sm" /></span>
      <span className="clr-circle-copy">
        <span className="clr-circle-title">{name}</span>
        <span className="clr-circle-detail">{members} members{meets ? ` · Meets ${meets}` : ""}</span>
        <span className="clr-circle-saved">{ugx(saved)} <small>saved</small></span>
      </span>
      <span className="clr-circle-cta">Open circle <ChevronRight aria-hidden /></span>
    </button>
  );
}
