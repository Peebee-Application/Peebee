"use client";

import { HIRE_CATEGORIES } from "@peebee/shared";
import { ArrowRight, BadgeCheck, Briefcase, FilePlus2, LayoutGrid, Search, UserRound } from "lucide-react";
import Link from "next/link";
import {
  activeFilterCount, DISTANCES, HIRE_LENGTHS, NO_FILTERS, planEndLabel, planStartLabel, RATE_CAPS, startDays, dayKey,
  type HireFilters, type HirePlan,
} from "../../lib/hire-home";
import { shortUgx } from "../../lib/hive-home";
import { BottomDrawer } from "../BottomDrawer";
import { hireIcon } from "./hire-icons";

/** Start day and length, as one bottom sheet. */
export function HireWhenSheet({ open, onClose, plan, onChange }: { open: boolean; onClose: () => void; plan: HirePlan; onChange: (p: HirePlan) => void }) {
  const days = startDays(new Date(), 14);
  return (
    <BottomDrawer isOpen={open} onClose={onClose} title="Dates">
      <div className="hr-sheet">
        <section aria-labelledby="hr-start">
          <div className="hr-sheet-head"><h3 id="hr-start">Start</h3><span>{days[0].toLocaleDateString("en-UG", { month: "long" })}</span></div>
          <div className="lp-days">
            {days.map((d) => {
              const k = dayKey(d);
              return (
                <button key={k} type="button" className="lp-day" aria-pressed={plan.start === k} aria-label={d.toLocaleDateString("en-UG", { weekday: "long", day: "numeric", month: "long" })} onClick={() => onChange({ ...plan, start: k })}>
                  <span>{d.toLocaleDateString("en-UG", { weekday: "short" })}</span><b>{d.getDate()}</b>
                </button>
              );
            })}
          </div>
        </section>
        <section aria-labelledby="hr-length">
          <div className="hr-sheet-head"><h3 id="hr-length">Length</h3></div>
          <div className="hr-durs">
            {HIRE_LENGTHS.map((l) => (
              <button key={l.id} type="button" className={`hr-dur${plan.days === l.days ? " is-on" : ""}`} aria-pressed={plan.days === l.days} onClick={() => onChange({ ...plan, days: l.days })}>
                <b>{l.n}</b><span>{l.unit}</span>
              </button>
            ))}
          </div>
          <div className="hr-dates" style={{ marginTop: 12 }}>
            <div className="hr-date"><small>From</small><b>{planStartLabel(plan)}</b></div>
            <ArrowRight size={18} aria-hidden />
            <div className="hr-date"><small>To</small><b>{planEndLabel(plan)}</b></div>
          </div>
        </section>
        <button type="button" className="ph-primary" onClick={onClose}>Done</button>
      </div>
    </BottomDrawer>
  );
}

/** The kind of work, distance and price. Everything applies as it is tapped; tapping a chosen tile again clears it. */
export function HireFilterSheet({ open, onClose, filters, onChange, count }: { open: boolean; onClose: () => void; filters: HireFilters; onChange: (f: HireFilters) => void; count: number }) {
  const set = (patch: Partial<HireFilters>) => onChange({ ...filters, ...patch });
  const kindId = filters.kind?.type === "category" ? filters.kind.id : null;
  const n = activeFilterCount(filters);
  return (
    <BottomDrawer isOpen={open} onClose={onClose} title="Filter">
      <div className="hr-sheet">
        <section aria-labelledby="hr-kind">
          <div className="hr-sheet-head"><h3 id="hr-kind">Kind of work</h3>{filters.kind?.type === "role" ? <span>{filters.kind.role}</span> : null}</div>
          <div className="hr-tiles">
            {HIRE_CATEGORIES.map((c) => {
              const Icon = hireIcon(c.icon);
              const on = kindId === c.id;
              return (
                <button key={c.id} type="button" className={`hr-tile${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => set({ kind: on ? null : { type: "category", id: c.id } })}>
                  <span className="hr-chip"><Icon size={20} strokeWidth={1.75} aria-hidden /></span>
                  <span>{c.label}</span>
                </button>
              );
            })}
          </div>
        </section>
        <section aria-labelledby="hr-dist">
          <div className="hr-sheet-head"><h3 id="hr-dist">Distance</h3></div>
          <div className="hr-durs">
            {DISTANCES.map((km) => (
              <button key={km} type="button" className={`hr-dur${filters.maxKm === km ? " is-on" : ""}`} aria-pressed={filters.maxKm === km} onClick={() => set({ maxKm: filters.maxKm === km ? null : km })}>
                <b>{km}</b><span>km</span>
              </button>
            ))}
          </div>
        </section>
        <section aria-labelledby="hr-rate">
          <div className="hr-sheet-head"><h3 id="hr-rate">Price up to</h3><span>UGX</span></div>
          <div className="hr-durs" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
            {RATE_CAPS.map((cap) => (
              <button key={cap} type="button" className={`hr-dur${filters.maxRateUgx === cap ? " is-on" : ""}`} aria-pressed={filters.maxRateUgx === cap} onClick={() => set({ maxRateUgx: filters.maxRateUgx === cap ? null : cap })}>
                <b>{shortUgx(cap)}</b><span>max</span>
              </button>
            ))}
          </div>
        </section>
        <section>
          <button type="button" className={`hr-tile${filters.verifiedOnly ? " is-on" : ""}`} style={{ width: "100%", minHeight: 64 }} aria-pressed={filters.verifiedOnly} onClick={() => set({ verifiedOnly: !filters.verifiedOnly })}>
            <span className="hr-chip"><BadgeCheck size={20} strokeWidth={1.75} aria-hidden /></span>
            <span>ID verified only</span>
          </button>
        </section>
        <div className="hr-sheet-foot">
          <button type="button" className="ph-primary" onClick={onClose}>{count === 1 ? "Show 1 person" : `Show ${count} people`}</button>
          {n > 0 ? <button type="button" className="hr-link" onClick={() => onChange(NO_FILTERS)}>Clear filters</button> : null}
        </div>
      </div>
    </BottomDrawer>
  );
}

const MENU = [
  { href: "/services/hire/find", icon: Search, label: "Find jobs", sub: "Gigs and projects to apply for" },
  { href: "/services/hire/post", icon: FilePlus2, label: "Post a job", sub: "Describe the work, then invite people" },
  { href: "/services/hire/mine", icon: Briefcase, label: "Jobs I posted", sub: "" },
  { href: "/services/hire/work", icon: UserRound, label: "My work", sub: "" },
  { href: "/services/hire/hub", icon: LayoutGrid, label: "All Hire tools", sub: "Profile, plans and more" },
];

/** The old Hire hub stays reachable from here, so nothing is lost. */
export function HireMenuSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <BottomDrawer isOpen={open} onClose={onClose} title="Hire">
      <div className="hr-rows">
        {MENU.map(({ href, icon: Icon, label, sub }) => (
          <Link key={href} href={href} className="hr-row" onClick={onClose}>
            <span className="hr-chip"><Icon size={20} strokeWidth={1.75} aria-hidden /></span>
            <span className="hr-txt">
              <span className="hr-suggest-text">{label}</span>
              {sub ? <span className="hr-sub">{sub}</span> : null}
            </span>
          </Link>
        ))}
      </div>
    </BottomDrawer>
  );
}
