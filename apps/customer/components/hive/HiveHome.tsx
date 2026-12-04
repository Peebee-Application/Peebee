"use client";

import type { WorkJob, WorkPublicSettings, WorkService } from "@peebee/shared";
import { Briefcase, ChevronRight, ClipboardList, HardHat, Sparkles, WashingMachine, Wrench } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { activeHiveJob, tradePrice, tradePriceLabel, type HiveTrade } from "../../lib/hive-home";
import { useHireAvailability, useHomeMenu } from "../../lib/home-menu";
import { homeFont } from "../home/home-font";
import { StatusBadge } from "../work/WorkUI";
import { workFailure } from "../work/work-utils";

const TRADE: Record<HiveTrade, { icon: LucideIcon; href: string }> = {
  clean: { icon: Sparkles, href: "/services/clean" },
  laundry: { icon: WashingMachine, href: "/services/laundry" },
  fix: { icon: Wrench, href: "/services/fix" },
};
const PERSON: Record<"workers" | "hire", { icon: LucideIcon; href: string; sublabel: string }> = {
  workers: { icon: HardHat, href: "/services/hire/workers?segment=informal", sublabel: "Odd jobs nearby" },
  hire: { icon: Briefcase, href: "/services/hire", sublabel: "Projects & contracts" },
};
const isTrade = (id: string): id is HiveTrade => id === "clean" || id === "laundry" || id === "fix";

type Catalog = { services: WorkService[]; settings: WorkPublicSettings };
type CatalogState = { kind: "loading" } | { kind: "ready"; data: Catalog } | { kind: "closed"; message: string } | { kind: "error" };
type ServiceCard = { id: string; label: string; sublabel: string; href: string; icon: LucideIcon };

/** Work home (/services): mirrors PersonalizedHome's simplicity, hero, and card rhythm. */
export function HiveHome() {
  const menu = useHomeMenu();
  const availability = useHireAvailability();
  const { hive } = menu;

  const [catalog, setCatalog] = useState<CatalogState>({ kind: "loading" });
  const [job, setJob] = useState<WorkJob | null>(null);

  useEffect(() => {
    let live = true;
    api
      .workCatalog()
      .then((data) => live && setCatalog(data.settings.enabled ? { kind: "ready", data } : { kind: "closed", message: "Work bookings aren't open right now. Please check back soon." }))
      .catch((err) => {
        if (!live) return;
        const f = workFailure(err);
        setCatalog(f.disabled || f.upgradePending ? { kind: "closed", message: f.upgradePending ? f.message : "Work bookings aren't open right now. Please check back soon." } : { kind: "error" });
      });
    api
      .workMyJobs()
      .then((r) => live && setJob(activeHiveJob(r.jobs)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const settings = catalog.kind === "ready" ? catalog.data.settings : null;
  const services = catalog.kind === "ready" ? catalog.data.services : [];
  const open = catalog.kind !== "closed";

  const cards: ServiceCard[] = [];
  for (const s of hive.shortcuts) {
    if (!s.enabled) continue;
    if (isTrade(s.id)) {
      if (!open || (settings && !settings.serviceTypes.includes(s.id))) continue;
      cards.push({
        id: s.id,
        label: s.label,
        sublabel: catalog.kind === "loading" ? "…" : tradePriceLabel(tradePrice(services, s.id)),
        href: TRADE[s.id].href,
        icon: TRADE[s.id].icon,
      });
    } else if (hive.hireBanner.enabled && (s.id === "workers" ? availability.workers : s.id === "hire" ? availability.hire : false)) {
      const meta = PERSON[s.id];
      cards.push({
        id: s.id,
        label: s.label,
        sublabel: meta.sublabel,
        href: meta.href,
        icon: meta.icon,
      });
    }
  }

  const people = hive.shortcuts.filter((s): s is typeof s & { id: "workers" | "hire" } => s.enabled && (s.id === "workers" ? availability.workers : s.id === "hire" ? availability.hire : false));
  const showHireCta = hive.hireBanner.enabled && people.length > 0;
  const hireHref = people.some((p) => p.id === "hire") ? PERSON.hire.href : people[0] ? PERSON[people[0].id].href : PERSON.hire.href;
  const firstTrade = cards.find((c) => isTrade(c.id));
  const primaryHref = firstTrade?.href ?? (showHireCta ? hireHref : null);
  const primaryLabel = firstTrade ? "Book a service" : "Explore Hire";
  const LiveJobIcon = job ? (TRADE[job.service.type as HiveTrade]?.icon ?? ClipboardList) : ClipboardList;

  return (
    <div className={`ph-home ${homeFont.className}`}>
      <header className="ph-greeting">
        <p className="wh-eyebrow">{hive.eyebrow}</p>
        <h1>{menu.clusters.hive.label}</h1>
      </header>

      {job && (
        <Link href={`/services/work/${encodeURIComponent(job.id)}`} data-testid="hive-live-job" className="wh-live-job">
          <span className="ph-icon-chip" aria-hidden>
            <LiveJobIcon size={22} strokeWidth={2} />
          </span>
          <span className="wh-live-job-copy">
            <strong>{job.service.name}</strong>
            <small>{job.provider?.name ? `${job.provider.name} · ` : ""}Live job</small>
          </span>
          <StatusBadge status={job.status} />
          <ChevronRight size={20} className="shrink-0 text-ink-500" aria-hidden />
        </Link>
      )}

      <section className="ph-hero ph-hero--photographic" aria-label="Book a work service">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/home-hero/cleaning-laundry.webp" alt="" fetchPriority="high" />
        <div className="ph-hero-shade" />
        <div className="ph-hero-copy">
          <h2>What needs doing?</h2>
          <p className="ph-hero-reason">Clear prices. Paid when you confirm.</p>
        </div>
        {primaryHref && (
          <Link className="ph-primary" href={primaryHref}>
            {primaryLabel}
          </Link>
        )}
      </section>

      <section aria-label="Services">
        <h2 className="ph-section-title">Services</h2>
        {cards.length > 0 && (
          <div className="wh-service-grid">
            {cards.map((card) => {
              const Icon = card.icon;
              return (
                <Link key={card.id} href={card.href} data-testid={`hive-tile-${card.id}`}>
                  <span className="ph-icon-chip" aria-hidden>
                    <Icon size={22} strokeWidth={2} />
                  </span>
                  <span className="wh-service-copy">
                    <strong>{card.label}</strong>
                    <small>{card.sublabel}</small>
                  </span>
                </Link>
              );
            })}
          </div>
        )}
        {!open && (
          <p role="status" className="ph-empty mt-3 text-ink-500">
            {catalog.kind === "closed" ? catalog.message : null}
          </p>
        )}
      </section>

      {showHireCta && (
        <section aria-label="Hire someone">
          <h2 className="ph-section-title">Hire someone</h2>
          <div className="wh-hire-cta">
            <div className="wh-hire-cta-copy">
              <h3>Need a person for a project?</h3>
              <p>Browse verified people nearby for short or long-term work.</p>
            </div>
            <Link className="ph-primary" href={hireHref}>
              Explore Hire
            </Link>
          </div>
        </section>
      )}

      <section aria-label="Your work">
        <h2 className="ph-section-title">Your work</h2>
        <Link href="/services/work" className="wh-bookings-row">
          <span className="ph-icon-chip" aria-hidden>
            <ClipboardList size={22} strokeWidth={2} />
          </span>
          <span>My bookings</span>
          <ChevronRight size={22} className="shrink-0 text-ink-500" aria-hidden />
        </Link>
      </section>
    </div>
  );
}
