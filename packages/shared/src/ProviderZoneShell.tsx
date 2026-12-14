"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeftRight, ChevronRight, CircleHelp, Clapperboard, Home, LayoutGrid, Menu, Plus, Settings, ShieldCheck, X, type LucideIcon } from "lucide-react";
import type { ProviderDirectory, ProviderType } from "./provider-workspaces.js";
import { SERVICE_META, SERVICE_ORDER, accountsFor, initials, serviceTone, workspaceHref } from "./provider-services.js";
import { useProviderWorkspace } from "./ProviderHost.js";
import { GoldTrack } from "./ProviderNav.js";
import { AvailabilityToggle, Button, InfoBox, SkeletonRows, useAvailabilityControl, type AvailabilityAdapter } from "./ProviderUI.js";

/** Account lives only on the Provider hub: a zone's old /account URL sends people to Provider Account. */
export function RedirectToHubAccount() {
  useEffect(() => { window.location.replace("/?tab=account"); }, []);
  return <div className="pv-main"><SkeletonRows rows={3} label="Opening your Provider account…" /></div>;
}

/** The rail's brand block: the Peebee logo with "Provider" under it (desktop rail and the mobile drawer). */
export function RailBrand() {
  // eslint-disable-next-line @next/next/no-html-link-for-pages
  return <a href="/" className="pv-rail-brand" aria-label="Peebee Provider home">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/brand/peebee-logo-dark.svg?v=logo-6" width={44} height={44} alt="" />
    <span><strong>Peebee</strong><small>Provider</small></span>
  </a>;
}

/**
 * The Provider app's chrome for a hosted provider zone: the same dark header, side drawer, switch sheet, floating
 * bottom navigation and desktop rail as apps/provider/app/components/ProviderShell.tsx (styles in
 * @peebee/shared/provider-chrome.css), so moving between Provider and a zone feels like one app.
 *
 * - The zone's own sections sit in the gold track (and in the drawer, which is the rail on desktop). The gold track
 *   shows four at a time, the fourth cut off when there are more, and moves the selected section to the first slot.
 * - The black anchor is a toggle: "Home" (the zone's home) on any other screen, and on the zone's home it becomes
 *   "Provider" and opens the Provider hub. On the desktop rail the same toggle sits at the top.
 * - Links into the Provider root (hub, Account, Settings, other services) are full navigations so zone
 *   stores and watchers never leak between services.
 */
export type ZoneNavItem = { href: string; label: string; icon: LucideIcon; active: boolean };

type Props = {
  service: ProviderType;
  /** Short context under the wordmark, such as the open business. Defaults to the service name. */
  context?: string;
  /** The zone's sections, including its home (the item whose href is `homeHref`, which the anchor handles). */
  items: ZoneNavItem[];
  /** The zone's home path. Defaults to "/". */
  homeHref?: string;
  /** Hide the floating bottom navigation (full-screen flows that carry their own bottom bar). */
  nav?: boolean;
  /** The zone's online / offline state, shown as the one shared toggle in the header (desktop: top of the content). */
  availability?: AvailabilityAdapter | null;
  children: ReactNode;
};

const THEME_KEY = "peebee-provider-theme";

function StatusDot({ tone }: { tone: string }) {
  return <span className={`pv-dot pv-dot--${tone}`} aria-hidden />;
}

export function ProviderZoneShell({ service, context, items, homeHref = "/", nav = true, availability, children }: Props) {
  const control = useAvailabilityControl(availability);
  const toggle = availability ? <AvailabilityToggle online={availability.online} busy={control.busy} lockedReason={availability.lockedReason} onToggle={next => void control.toggle(next)} /> : null;
  const workspace = useProviderWorkspace();
  const directory = workspace?.directory ?? null;
  const user = workspace?.user ?? null;
  const meta = SERVICE_META[service];
  const [sideOpen, setSideOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const linked = SERVICE_ORDER.filter(key => accountsFor(directory, key).length > 0);
  // Studio has its own place in the rail footer, so it is not listed again among the services.
  const others = SERVICE_ORDER.filter(key => !linked.includes(key) && key !== "studio");
  // The zone's home is handled by the black anchor (and the top of the desktop rail); the gold track holds the rest.
  const onHome = items.some(item => item.href === homeHref && item.active);
  const sections = items.filter(item => item.href !== homeHref);

  function closeSide() { setSideOpen(false); requestAnimationFrame(() => opener.current?.focus()); }

  // Provider's Appearance setting (System / Light / Dark) applies inside the zone too; System follows the device live.
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      let pref: string | null = null;
      try { pref = localStorage.getItem(THEME_KEY); } catch { /* storage unavailable */ }
      const dark = pref === "dark" || (pref !== "light" && media.matches);
      document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    };
    sync();
    media.addEventListener("change", sync);
    window.addEventListener("storage", sync);
    return () => { media.removeEventListener("change", sync); window.removeEventListener("storage", sync); };
  }, []);

  useEffect(() => {
    if (!sideOpen) return;
    closer.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeSide(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sideOpen]);

  // Keep content clear of the floating nav, including the device's safe-area inset (as the customer nav does).
  useLayoutEffect(() => {
    const element = navRef.current;
    if (!element) return;
    const update = () => document.documentElement.style.setProperty("--customer-nav-content-gap", `${Math.ceil(window.innerHeight - element.getBoundingClientRect().top + 15)}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener("resize", update);
    return () => { observer.disconnect(); window.removeEventListener("resize", update); document.documentElement.style.removeProperty("--customer-nav-content-gap"); };
  }, [nav]);

  function syncEdges() {
    const element = pane.current, host = shellRef.current;
    if (!element || !host) return;
    host.dataset.edgeBottom = element.scrollHeight - element.clientHeight - element.scrollTop > 4 ? "true" : "false";
  }
  useEffect(() => {
    const element = pane.current;
    if (!element) return;
    syncEdges();
    const observer = new ResizeObserver(syncEdges);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  });

  const serviceLink = (key: ProviderType) => {
    const item = SERVICE_META[key]; const Icon = item.icon; const accounts = accountsFor(directory, key);
    const href = key === service ? undefined : accounts.length === 1 ? workspaceHref(key, accounts[0]) : `/?service=${key}`;
    const body = <><Icon size={20} aria-hidden /><span>{item.label}</span>{accounts.length > 0 && <><small>{accounts.length}</small><StatusDot tone={serviceTone(directory, key)} /></>}</>;
    return <li key={key}>{href
      // eslint-disable-next-line @next/next/no-html-link-for-pages
      ? <a className="pv-rail-item" href={href}>{body}</a>
      : <button type="button" className="pv-rail-item" aria-current="page" onClick={closeSide}>{body}</button>}</li>;
  };

  return <div className="provider-host pv-shell pv-zone customer-chrome" data-side-open={sideOpen} data-nav={nav ? "true" : "false"}>
    <a className="pv-skip" href="#main">Skip to content</a>
    <aside id="customer-side-drawer" className="customer-side-drawer pv-rail" role={sideOpen ? "dialog" : undefined} aria-modal={sideOpen || undefined} aria-label="Provider menu">
      <div className="customer-side-drawer-heading">
        <RailBrand />
        <button ref={closer} type="button" aria-label="Close sidebar" onClick={closeSide}><X size={22} aria-hidden /></button>
      </div>
      <nav aria-label="Provider destinations" className="pv-rail-scroll">
        {/* Desktop rail: the same Home / Provider toggle as the bottom bar's black button. On the drawer a Provider link stays too. */}
        <ul>
          <li>{onHome
            // eslint-disable-next-line @next/next/no-html-link-for-pages
            ? <a className="pv-rail-item" href="/" onClick={() => setSideOpen(false)}><LayoutGrid size={20} aria-hidden /><span>Provider</span></a>
            : <Link className="pv-rail-item" href={homeHref} onClick={() => setSideOpen(false)}><Home size={20} aria-hidden /><span>Home</span></Link>}</li>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          {!onHome && <li className="pv-rail-drawer-only"><a className="pv-rail-item" href="/"><LayoutGrid size={20} aria-hidden /><span>Provider home</span></a></li>}
        </ul>
        {sections.length > 0 && <p className="pv-label">{meta.label}</p>}
        {sections.length > 0 && <ul>{sections.map(item => { const Icon = item.icon; return <li key={item.href}><Link className="pv-rail-item" href={item.href} aria-current={item.active ? "page" : undefined} onClick={() => setSideOpen(false)}><Icon size={20} aria-hidden /><span>{item.label}</span></Link></li>; })}</ul>}
        {linked.length > 0 && <><p className="pv-label">Your workspaces</p><ul>{linked.map(serviceLink)}</ul></>}
        <p className="pv-label">{linked.length ? "Other services" : "Services"}</p>
        <ul>{others.map(serviceLink)}</ul>
      </nav>
      <div className="pv-rail-foot">
        {/* eslint-disable @next/next/no-html-link-for-pages */}
        <ul>
          <li><a className="pv-rail-item" href="/studio"><Clapperboard size={20} aria-hidden /><span>Studio</span></a></li>
          <li><a className="pv-rail-item" href="/verify"><ShieldCheck size={20} aria-hidden /><span>Verification</span></a></li>
          <li><a className="pv-rail-item" href="/help"><CircleHelp size={20} aria-hidden /><span>Help</span></a></li>
          <li><a className="pv-rail-item" href="/settings"><Settings size={20} aria-hidden /><span>Settings</span></a></li>
          <li><a className="pv-rail-item" href="/onboarding"><Plus size={20} aria-hidden /><span>Become a provider</span></a></li>
        </ul>
        {/* The one Provider profile lives on Provider Account. Profiles never show phone numbers. */}
        {user && <a className="pv-mini-profile" href="/?tab=account">
          <span className="pv-avatar" aria-hidden>{initials(user.name)}</span>
          <span><strong>{user.name}</strong><small>Provider profile</small></span>
          <ChevronRight size={16} aria-hidden />
        </a>}
        {/* eslint-enable @next/next/no-html-link-for-pages */}
      </div>
    </aside>

    <div className="customer-chrome-surface" inert={sideOpen}>
      <header className="customer-header sticky top-0 z-40">
        <div className="mx-auto flex h-16 max-w-lg items-center justify-between gap-3 px-4">
          <button ref={opener} type="button" className="customer-header-toggle customer-sidebar-toggle" aria-label="Open sidebar" aria-controls="customer-side-drawer" aria-expanded={sideOpen} onClick={() => setSideOpen(true)}>
            <Menu size={24} aria-hidden />
          </button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" aria-label="Peebee Provider home" className="min-w-0 flex shrink-0 items-start gap-1">
            <span className="peebee-header-brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/peebee-logo-dark.svg?v=logo-6" width={40} height={40} alt="" />
              <span className="peebee-header-brand-copy">
                <span className="peebee-header-brand-name">Peebee</span>
                <span className="peebee-header-brand-detail"><span>{context ?? meta.label}</span></span>
              </span>
            </span>
          </a>
          <div className="flex shrink-0 items-center gap-1">
            {toggle}
            <button type="button" aria-label="Switch service" aria-haspopup="dialog" onClick={() => setSwitching(true)} className="pv-switch-service customer-header-toggle relative flex h-11 w-11 items-center justify-center rounded-full">
              <ArrowLeftRight size={22} aria-hidden />
            </button>
          </div>
        </div>
      </header>

      <div ref={shellRef} className="customer-content-shell" data-edge-top="false" data-edge-bottom="false">
        <div ref={pane} id="main" className="customer-content-pane customer-nav-content-clearance" onScroll={syncEdges}>
          <div className="customer-chrome-content pv-zone-content">
            {/* Desktop: the header is hidden, so the context and the availability toggle sit at the top of the content. */}
            <div className="pv-deskbar"><span className="pv-deskbar-context"><strong>{meta.label}</strong>{context && context !== meta.label ? ` · ${context.replace(new RegExp(`^${meta.label} · `), "")}` : ""}</span>{toggle}</div>
            {control.error && <InfoBox tone="error" className="pv-availability-note" action={<Button size="sm" onClick={control.clearError}>Dismiss</Button>}>{control.error}</InfoBox>}
            {availability && availability.online === false && <InfoBox tone="note" className="pv-availability-note" title="You are offline"
              action={availability.lockedReason ? undefined : <Button size="sm" variant="primary" disabled={control.busy} onClick={() => void control.toggle(true)}>Go online</Button>}>
              {availability.lockedReason ?? availability.offlineNote}
            </InfoBox>}
            {children}
          </div>
        </div>
        <div className="customer-pane-edge customer-pane-edge--bottom" aria-hidden="true" />
      </div>

      {nav && <nav ref={navRef} id="customer-primary-navigation" aria-label="Primary navigation" className="customer-nav fixed inset-x-0 bottom-3 z-40 px-3 pointer-events-none pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-[640px] flex-col items-center gap-2">
          <div className="customer-nav-shell pointer-events-auto flex w-full items-stretch">
            <div className="customer-nav-anchor">
              {onHome
                // A full navigation keeps zone stores and watchers from leaking into the hub.
                // eslint-disable-next-line @next/next/no-html-link-for-pages
                ? <a href="/" aria-label="Provider hub" className="customer-nav-anchor-button"><LayoutGrid aria-hidden /><span>Provider</span></a>
                : <Link href={homeHref} aria-label={`${meta.label} home`} className="customer-nav-anchor-button"><Home aria-hidden /><span>Home</span></Link>}
            </div>
            <GoldTrack items={sections} label={`${meta.label} menu`}
              renderItem={(item, className, content) => <Link href={item.href} aria-current={item.active ? "page" : undefined} className={className}>{content}</Link>} />
          </div>
        </div>
      </nav>}
    </div>
    {sideOpen && <button type="button" className="customer-side-dismiss" aria-label="Close sidebar" tabIndex={-1} onClick={closeSide} />}
    {switching && <SwitchSheet service={service} linked={linked} onClose={() => setSwitching(false)} directory={directory} />}
  </div>;
}

function SwitchSheet({ service, linked, directory, onClose }: { service: ProviderType; linked: ProviderType[]; directory: ProviderDirectory | null; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [onClose]);
  const open = (key: ProviderType) => { if (key === service) onClose(); else window.location.assign(`/?service=${key}`); };
  const rest = SERVICE_ORDER.filter(key => !linked.includes(key));
  return <div className="pv-sheet-layer" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="pv-sheet" role="dialog" aria-modal="true" aria-labelledby="pv-switch-title" tabIndex={-1} ref={panel}>
      <span className="pv-grabber" aria-hidden />
      <div className="pv-sheet-head"><h2 id="pv-switch-title">Switch workspace</h2><button type="button" className="pv-icon-button" aria-label="Close" onClick={onClose}><X size={18} aria-hidden /></button></div>
      {linked.length > 0 && <><p className="pv-label">Your workspaces</p>
        <div className="pv-card pv-rows">{linked.map(key => {
          const item = SERVICE_META[key]; const Icon = item.icon; const count = accountsFor(directory, key).length;
          return <button type="button" key={key} className="pv-row" aria-current={key === service ? "true" : undefined} onClick={() => open(key)}>
            <span className="pv-well"><Icon size={20} aria-hidden /></span>
            <span className="pv-row-text"><strong>{item.label}</strong><small>{key === service ? "Open now" : `${count} linked ${count === 1 ? "workspace" : "workspaces"}`}</small></span>
            <StatusDot tone={serviceTone(directory, key)} /><ChevronRight size={18} aria-hidden className="pv-chevron" />
          </button>;
        })}</div></>}
      <p className="pv-label">{linked.length ? "Jump to" : "Services"}</p>
      <div className="pv-pills">{rest.map(key => { const item = SERVICE_META[key]; const Icon = item.icon; return <button type="button" key={key} className="pv-pill" onClick={() => open(key)}><Icon size={16} aria-hidden />{item.label}</button>; })}</div>
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <div className="pv-sheet-links"><a href="/">Provider home</a><a href="/?tab=account">Provider profile</a><a href="/help">Help</a></div>
    </div>
  </div>;
}
