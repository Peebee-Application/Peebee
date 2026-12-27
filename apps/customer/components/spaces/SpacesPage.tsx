"use client";

import { BedDouble, Building2, CalendarCheck, ChevronRight, Home, Plus, ShieldCheck, Warehouse } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { isPracticeMode } from "@peebee/shared";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { getStoredToken } from "../../lib/api";
import { useRegisterNavBack } from "../../lib/nav-primary-action";
import { Reservations } from "./Reservations";
import { SpaceCatalogue } from "./SpaceCatalogue";
import { StayCatalogue } from "./StayCatalogue";
import { useHomeMenu, useSpacesEnabled, useStayCatalogueEnabled } from "../../lib/home-menu";
import { SPACE_PAGES } from "../../lib/nav-layout";
import "./spaces.css";

const subscribe = () => () => {};
const getAvailable = () => isCustomerUiPractice() || !isPracticeMode();

const CATEGORY_META = [
  { Icon: BedDouble, hint: "Hours or nights" },
  { Icon: Home, hint: "Monthly rentals" },
  { Icon: Building2, hint: "Desks & suites" },
  { Icon: Warehouse, hint: "Vetted units" },
] as const;

export function SpacesPage({ category }: { category?: string }) {
  const router = useRouter();
  const menu = useHomeMenu();
  const page = SPACE_PAGES.find((p) => p.id === category);
  const available = useSyncExternalStore(subscribe, getAvailable, () => false);
  const enabled = useSpacesEnabled(menu.navigation.spacesEnabled && available);
  const stayEnabled = useStayCatalogueEnabled((!page || page.id === "stay") && menu.navigation.spacesEnabled && available);
  const showStay = page?.id === "stay" && stayEnabled && enabled;
  const isHub = !page && menu.navigation.spacesEnabled;
  const queryRecovery = useSyncExternalStore(subscribe, () => new URLSearchParams(window.location.search).has("bookings"), () => false);
  const [panel, setPanel] = useState<"bookings" | "host" | null>(null);
  const [hosting, setHosting] = useState<string | null>(null);
  const recovery = panel === "bookings" || queryRecovery;
  useRegisterNavBack(recovery || (isHub && panel !== null), () => {
    if (queryRecovery) { router.replace(category ? "/spaces/"+category : "/spaces"); setPanel(null); return; }
    if (hosting) setHosting(null);
    else setPanel(null);
  }, -1);

  if (recovery || (isHub && panel !== null)) {
    return <section className="sp-page">
      <h1 className="page-title">{recovery ? "Bookings & viewings" : "List a space"}</h1>
      {recovery ? (
        getStoredToken() ? <Reservations low={false} cluster={page?.id} paused={!enabled} /> : <div className="ph-empty"><p>Sign in to view your Spaces bookings.</p><Link className="ph-primary" href="/login">Sign in</Link></div>
      ) : hosting === "stay" ? <StayCatalogue initialHost onHostClose={() => setHosting(null)} /> : hosting === "homes" || hosting === "offices" || hosting === "storage" ? (
        <SpaceCatalogue key={hosting} cluster={hosting} initialHost />
      ) : (
        <div className="ph-service-grid" aria-label="Choose a space to list">
          {SPACE_PAGES.map(({ id, label }, i) => {
            const { Icon } = CATEGORY_META[i];
            return <button key={id} type="button" disabled={id === "stay" ? !stayEnabled : !enabled} onClick={() => setHosting(id)} className="sp-listing-choice">
              <span className="ph-icon-chip"><Icon size={24} strokeWidth={2} aria-hidden /></span>
              <span>{label}</span>
            </button>;
          })}
        </div>
      )}
    </section>;
  }

  return (
    <section className="sp-page">
      <h1 className="page-title">{page?.label ?? menu.navigation.spacesLabel}</h1>

      {isHub && enabled && (
        <div className="sp-hero" aria-label="Spaces spotlight">
          <div className="sp-hero-meta">
            <span className="sp-hero-badge">
              <ShieldCheck size={14} aria-hidden /> Verified spaces
            </span>
            <span className="text-white/70">Uganda · EAT</span>
          </div>
          <div className="sp-stack-sm">
            <h2>Room for every plan</h2>
            <p>Short stays, rental homes, serviced offices, and secure storage — verified by Peebee.</p>
          </div>
          <Link href="/spaces/stay" className="ph-primary">
            Explore Stay
          </Link>
        </div>
      )}

      {showStay && <StayCatalogue />}

      {enabled && page ? (
        <SpaceCatalogue key={page.id} cluster={page.id} />
      ) : showStay || isHub ? null : (
        <div className="ph-empty">
          <span className="ph-icon-chip">
            <Building2 size={24} aria-hidden />
          </span>
          <h2 className="text-2xl font-bold">
            {menu.navigation.spacesEnabled ? "Coming soon" : "Currently unavailable"}
          </h2>
          <p className="text-sm text-ink-500">
            {menu.navigation.spacesEnabled
              ? "We’re making room for something new. Explore Peebee while we get Spaces ready."
              : "Explore the other services available on Peebee."}
          </p>
        </div>
      )}

      {menu.navigation.spacesEnabled && enabled && (
        <div className="sp-stack-sm">
          <h2 className="ph-section-title">{isHub ? "Browse categories" : "More in Spaces"}</h2>
          <div className="ph-service-grid" aria-label="Spaces categories">
            {SPACE_PAGES.map((p, i) => {
              const { Icon, hint } = CATEGORY_META[i];
              const active = page?.id === p.id;
              return (
                <Link
                  key={p.id}
                  href={`/spaces/${p.id}`}
                  aria-label={p.label}
                  aria-current={active ? "page" : undefined}
                  className={active ? "sp-tile--active" : undefined}
                >
                  <span className="ph-icon-chip">
                    <Icon size={24} strokeWidth={2} aria-hidden />
                  </span>
                  <span className="sp-tile-copy">
                    <span>{p.label}</span>
                    <small>{hint}</small>
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {(isHub || !enabled) && (
        <div className="sp-stack-sm">
          <h2 className="ph-section-title">Your spaces</h2>
          {!enabled && <p className="text-sm text-ink-500">New reservations are unavailable. Manage existing bookings, refunds and handovers here.</p>}
          <ul className="ph-list-rows">
            <li>
              <button type="button" onClick={() => setPanel("bookings")}>
                <span className="ph-icon-chip">
                  <CalendarCheck size={22} aria-hidden />
                </span>
                <span>
                  <strong>Bookings &amp; viewings</strong>
                  <small>Track requests, payments and handovers</small>
                </span>
                <ChevronRight size={20} className="text-ink-500" aria-hidden />
              </button>
            </li>
            {isHub && enabled && <li>
              <button type="button" onClick={() => setPanel("host")}>
                <span className="ph-icon-chip">
                  <Plus size={22} aria-hidden />
                </span>
                <span>
                  <strong>List a space</strong>
                  <small>Host a stay, home, office or storage unit</small>
                </span>
                <ChevronRight size={20} className="text-ink-500" aria-hidden />
              </button>
            </li>}
          </ul>
        </div>
      )}
    </section>
  );
}
