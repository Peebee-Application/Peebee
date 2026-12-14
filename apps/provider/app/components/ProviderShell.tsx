"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeftRight, ArrowRight, ChevronLeft, ChevronRight, CircleHelp, Clapperboard, Home, LayoutGrid, Menu, Plus, Settings, ShieldCheck, UserRound, X, type LucideIcon } from "lucide-react";
import type { ProviderAccount, ProviderDirectory, ProviderType } from "@peebee/shared/provider-workspaces";
import { PROVIDER_WORKSPACE_KEY } from "@peebee/shared/provider-path";
import { api, TOKEN_KEY } from "../../lib/api";
import { watchSystemTheme } from "../../lib/theme";
import { SERVICE_META, SERVICE_ORDER, accountsFor, initials, serviceTone, statusChip, workspaceHref } from "./services";
import { StatusDot } from "./ui";
import "./chrome.css";

// The header, side drawer and bottom navigation below follow the customer app's chrome
// (apps/customer/components/{CustomerChrome,BrandHeader,BottomNav,NavAction}.tsx) class for class, so the
// shared look lives in one set of customer-* styles. They are copied rather than imported because the
// customer components are wired to customer-only stores (cart, chat, locations, order polling).

export type ShellUser = { name: string; emailVerifiedAt?: string | null; phoneVerifiedAt?: string | null };
export type ShellActive = ProviderType | "home" | "verify" | "help" | "onboarding" | "account" | "settings";
export type ShellNavItem = { href: string; label: string; icon: LucideIcon; active: boolean };

type Props = {
  /** Short context shown under the wordmark, such as the open workspace or page. */
  context: string;
  active?: ShellActive;
  /** Pass when the page already loaded them; otherwise the shell loads them once when signed in. */
  directory?: ProviderDirectory | null;
  user?: ShellUser | null;
  /** On Home, opening a service updates the URL in place. Elsewhere it navigates to /?service=… */
  onOpenService?: (key: ProviderType) => void;
  /** On Home, Services and Account switch in place and keep the URL in step. */
  onTab?: (tab: "services" | "account") => void;
  /** Replaces the default Services / Studio / Account items in the gold track (Studio's own tabs). */
  navItems?: ShellNavItem[];
  /** Show the centre call to action in the gold track instead of the destination items. */
  cta?: boolean;
  children: ReactNode;
  className?: string;
};

function useShellData(directory: ProviderDirectory | null | undefined, user: ShellUser | null | undefined) {
  const external = directory !== undefined;
  const [loaded, setLoaded] = useState<{ directory: ProviderDirectory | null; user: ShellUser | null }>({ directory: null, user: null });
  useEffect(() => {
    if (external) return;
    let active = true;
    if (!localStorage.getItem(TOKEN_KEY)) return;
    void Promise.all([api.me(), api.providerAccounts()]).then(([me, data]) => { if (active) setLoaded({ directory: data, user: me.user }); }).catch(() => undefined);
    return () => { active = false; };
  }, [external]);
  return external ? { directory: directory ?? null, user: user ?? null } : loaded;
}

const isVerified = (user: ShellUser | null) => !!user && (!!user.emailVerifiedAt || !!user.phoneVerifiedAt);

/** The workspace the person last opened, else their first approved one, else their first one. Real accounts only. */
function pickWorkspace(directory: ProviderDirectory | null): ProviderAccount | null {
  if (!directory?.providerEnabled || !directory.accounts.length) return null;
  const usable = directory.accounts.filter(account => directory.enabled[account.type]);
  try {
    const saved = JSON.parse(sessionStorage.getItem(PROVIDER_WORKSPACE_KEY) ?? "null") as { type?: ProviderType; id?: string; membership?: string } | null;
    const match = saved && usable.find(account => account.type === saved.type && account.id === saved.id && account.membership === saved.membership);
    if (match) return match;
  } catch { /* fall through to the default */ }
  return usable.find(account => statusChip(account.status).tone === "approved") ?? usable[0] ?? null;
}

function goBackOr(router: ReturnType<typeof useRouter>, fallback: string) {
  if (window.history.length > 1) router.back(); else router.push(fallback);
}

export function ProviderShell({ context, active, directory: given, user: givenUser, onOpenService, onTab, navItems, cta = false, children, className }: Props) {
  const { directory, user } = useShellData(given, givenUser);
  const router = useRouter();
  // System appearance follows the device's prefers-color-scheme while the app is open.
  useEffect(() => watchSystemTheme(), []);
  const [switching, setSwitching] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const linked = SERVICE_ORDER.filter(key => accountsFor(directory, key).length > 0);
  const others = SERVICE_ORDER.filter(key => !linked.includes(key) && key !== "studio");

  function closeSide() { setSideOpen(false); requestAnimationFrame(() => opener.current?.focus()); }
  function open(key: ProviderType) {
    setSwitching(false); setSideOpen(false);
    if (onOpenService) onOpenService(key);
    else router.push(`/?service=${key}`);
  }
  function tab(next: "services" | "account") {
    setSideOpen(false);
    if (onTab) onTab(next); else router.push(next === "account" ? "/?tab=account" : "/");
  }

  useEffect(() => {
    if (!sideOpen) return;
    closer.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeSide(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sideOpen]);

  // Keep content clear of the floating nav, including the device's safe-area inset (as the customer nav does).
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const update = () => document.documentElement.style.setProperty("--customer-nav-content-gap", `${Math.ceil(window.innerHeight - nav.getBoundingClientRect().top + 15)}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    return () => { observer.disconnect(); window.removeEventListener("resize", update); window.visualViewport?.removeEventListener("resize", update); document.documentElement.style.removeProperty("--customer-nav-content-gap"); };
  }, []);

  function syncEdges() {
    const element = pane.current, host = shellRef.current;
    if (!element || !host) return;
    host.dataset.edgeBottom = element.scrollHeight - element.clientHeight - element.scrollTop > 4 ? "true" : "false";
  }
  useEffect(() => {
    const element = pane.current;
    if (!element) return;
    syncEdges();
    const ro = new ResizeObserver(syncEdges);
    ro.observe(element);
    if (element.firstElementChild) ro.observe(element.firstElementChild);
    return () => ro.disconnect();
  });

  const verified = isVerified(user);
  const workspace = cta ? pickWorkspace(directory) : null;
  const ctaState = !cta || !directory || !user ? null
    : workspace ? { title: `Open ${workspace.name}`, meta: `${SERVICE_META[workspace.type].label} · ${statusChip(workspace.status).label}`, href: workspaceHref(workspace.type, workspace), plain: true }
    : !verified ? { title: "Finish setup", meta: "Verify your email or phone", href: "/verify", plain: false }
    : { title: "Become a provider", meta: "Register for a service", href: "/onboarding", plain: false };

  const subPage = active === "verify" || active === "help" || active === "onboarding" || active === "settings";
  const defaultItems: ShellNavItem[] = [
    { href: "/", label: "Services", icon: LayoutGrid, active: active === "home" || (!!active && SERVICE_ORDER.includes(active as ProviderType) && active !== "studio") },
    { href: "/studio", label: "Studio", icon: Clapperboard, active: active === "studio" },
    { href: "/?tab=account", label: "Account", icon: UserRound, active: active === "account" },
  ];
  const items = navItems ?? defaultItems;
  const homeActive = active === "home";

  const sideLink = (key: ProviderType) => {
    const meta = SERVICE_META[key]; const Icon = meta.icon; const count = accountsFor(directory, key).length;
    return <li key={key}><button type="button" className="pv-rail-item" aria-current={active === key ? "page" : undefined} onClick={() => open(key)}>
      <Icon size={20} aria-hidden /><span>{meta.label}</span>{count > 0 && <><small>{count}</small><StatusDot tone={serviceTone(directory, key)} /></>}
    </button></li>;
  };

  return <div className={`provider-host pv-shell customer-chrome${className ? " " + className : ""}`} data-side-open={sideOpen} data-nav="true">
    <a className="pv-skip" href="#main">Skip to content</a>
    <aside id="customer-side-drawer" className="customer-side-drawer pv-rail" role={sideOpen ? "dialog" : undefined} aria-modal={sideOpen || undefined} aria-label="Provider menu">
      <div className="customer-side-drawer-heading">
        <strong>Peebee <span className="pv-rail-tag">Provider</span></strong>
        <button ref={closer} type="button" aria-label="Close sidebar" onClick={closeSide}><X size={22} aria-hidden /></button>
      </div>
      <nav aria-label="Provider destinations" className="pv-rail-scroll">
        <ul>
          <li><button type="button" className="pv-rail-item" aria-current={active === "home" ? "page" : undefined} onClick={() => tab("services")}><LayoutGrid size={20} aria-hidden /><span>Services</span></button></li>
        </ul>
        {linked.length > 0 && <><p className="pv-label">Your workspaces</p><ul>{linked.map(sideLink)}</ul></>}
        <p className="pv-label">{linked.length ? "Other services" : "Services"}</p>
        <ul>{others.map(sideLink)}</ul>
      </nav>
      <div className="pv-rail-foot">
        <ul>
          <li><Link className="pv-rail-item" href="/studio" aria-current={active === "studio" ? "page" : undefined} onClick={() => setSideOpen(false)}><Clapperboard size={20} aria-hidden /><span>Studio</span></Link></li>
          <li><Link className="pv-rail-item" href="/verify" aria-current={active === "verify" ? "page" : undefined} onClick={() => setSideOpen(false)}><ShieldCheck size={20} aria-hidden /><span>Verification</span></Link></li>
          <li><Link className="pv-rail-item" href="/help" aria-current={active === "help" ? "page" : undefined} onClick={() => setSideOpen(false)}><CircleHelp size={20} aria-hidden /><span>Help</span></Link></li>
          <li><Link className="pv-rail-item" href="/settings" aria-current={active === "settings" ? "page" : undefined} onClick={() => setSideOpen(false)}><Settings size={20} aria-hidden /><span>Settings</span></Link></li>
          <li><Link className="pv-rail-item" href="/onboarding" aria-current={active === "onboarding" ? "page" : undefined} onClick={() => setSideOpen(false)}><Plus size={20} aria-hidden /><span>Become a provider</span></Link></li>
        </ul>
        {/* Profiles never show phone numbers. */}
        {user && <button type="button" className="pv-mini-profile" aria-current={active === "account" ? "page" : undefined} onClick={() => tab("account")}>
          <span className="pv-avatar" aria-hidden>{initials(user.name)}</span>
          <span><strong>{user.name}</strong><small>Peebee account</small></span>
          <ChevronRight size={16} aria-hidden />
        </button>}
      </div>
    </aside>

    <div className="customer-chrome-surface" inert={sideOpen}>
      <header className="customer-header sticky top-0 z-40">
        <div className="mx-auto flex h-16 max-w-lg items-center justify-between gap-3 px-4">
          <button ref={opener} type="button" className="customer-header-toggle customer-sidebar-toggle" aria-label="Open sidebar" aria-controls="customer-side-drawer" aria-expanded={sideOpen} onClick={() => setSideOpen(true)}>
            <Menu size={24} aria-hidden />
          </button>
          {/* A full navigation keeps zone stores and watchers from leaking between services. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/" aria-label="Peebee Provider home" className="min-w-0 flex shrink-0 items-start gap-1">
            <span className="peebee-header-brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/peebee-logo-dark.svg?v=logo-6" width={40} height={40} alt="" />
              <span className="peebee-header-brand-copy">
                <span className="peebee-header-brand-name">Peebee</span>
                <span className="peebee-header-brand-detail"><span>{context}</span></span>
              </span>
            </span>
          </a>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" aria-label="Switch service" aria-haspopup="dialog" onClick={() => setSwitching(true)} className="customer-header-toggle relative flex h-11 w-11 items-center justify-center rounded-full">
              <ArrowLeftRight size={22} aria-hidden />
            </button>
          </div>
        </div>
      </header>

      <div ref={shellRef} className="customer-content-shell" data-edge-top="false" data-edge-bottom="false">
        <div ref={pane} className="customer-content-pane customer-nav-content-clearance" onScroll={syncEdges}>
          <div className="customer-chrome-content">{children}</div>
        </div>
        <div className="customer-pane-edge customer-pane-edge--bottom" aria-hidden="true" />
      </div>

      <div aria-hidden className="customer-nav-scrim" />
      <nav ref={navRef} id="customer-primary-navigation" aria-label="Primary navigation" className="customer-nav fixed inset-x-0 bottom-3 z-40 px-3 pointer-events-none pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-[640px] flex-col items-center gap-2">
          <div className="customer-nav-shell pointer-events-auto flex w-full items-stretch">
            <div className="customer-nav-anchor">
              {subPage
                ? <button type="button" aria-label="Back" className="customer-nav-anchor-button" onClick={() => goBackOr(router, "/")}><ChevronLeft aria-hidden /></button>
                : <button type="button" aria-label="Home" aria-current={homeActive ? "page" : undefined} className="customer-nav-anchor-button" onClick={() => tab("services")}><Home aria-hidden /><span>Home</span></button>}
            </div>
            {ctaState ? <a href={ctaState.href} className="customer-nav-action customer-nav-swap" aria-label={`${ctaState.title}, ${ctaState.meta}`}>
                <span className="customer-nav-action-main">
                  <span className="customer-nav-action-label"><strong>{ctaState.title}</strong><span className="customer-nav-action-meta">{ctaState.meta}</span></span>
                </span>
                <span className="customer-nav-action-arrow" aria-hidden><ArrowRight /></span>
              </a>
              : <div key={navItems ? "studio" : "links"} className="customer-nav-menu-track customer-nav-swap" style={{ "--nav-count": Math.max(1, items.length) } as CSSProperties}>
                <ul className="customer-nav-items" aria-label="Main menu" ref={node => { node?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ inline: "center", block: "nearest" }); }}>
                  {items.map(item => {
                    const Icon = item.icon;
                    const content = <><Icon strokeWidth={item.active ? 2.4 : 1.8} aria-hidden /><span>{item.label}</span></>;
                    const className = `customer-nav-item ${item.active ? "is-active" : ""}`;
                    const inPlace = onTab && (item.href === "/" || item.href === "/?tab=account");
                    return <li key={item.href}>{inPlace
                      ? <button type="button" aria-current={item.active ? "page" : undefined} className={className} onClick={() => tab(item.href === "/" ? "services" : "account")}>{content}</button>
                      : <Link href={item.href} aria-current={item.active ? "page" : undefined} className={className}>{content}</Link>}</li>;
                  })}
                </ul>
              </div>}
          </div>
        </div>
      </nav>
    </div>
    {sideOpen && <button type="button" className="customer-side-dismiss" aria-label="Close sidebar" tabIndex={-1} onClick={closeSide} />}
    {switching && <SwitchSheet linked={linked} directory={directory} active={active} onClose={() => setSwitching(false)} onOpen={open} />}
  </div>;
}

function SwitchSheet({ linked, directory, active, onClose, onOpen }: { linked: ProviderType[]; directory: ProviderDirectory | null; active?: ShellActive; onClose: () => void; onOpen: (key: ProviderType) => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [onClose]);
  const rest = SERVICE_ORDER.filter(key => !linked.includes(key));
  return <div className="pv-sheet-layer" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="pv-sheet" role="dialog" aria-modal="true" aria-labelledby="pv-switch-title" tabIndex={-1} ref={panel}>
      <span className="pv-grabber" aria-hidden />
      <div className="pv-sheet-head"><h2 id="pv-switch-title">Switch workspace</h2><button type="button" className="pv-icon-button" aria-label="Close" onClick={onClose}><X size={18} aria-hidden /></button></div>
      {linked.length > 0 && <><p className="pv-label">Your workspaces</p>
        <div className="pv-card pv-rows">{linked.map(key => {
          const meta = SERVICE_META[key]; const Icon = meta.icon; const count = accountsFor(directory, key).length;
          return <button type="button" key={key} className="pv-row" aria-current={active === key ? "true" : undefined} onClick={() => onOpen(key)}>
            <span className="pv-well"><Icon size={20} aria-hidden /></span>
            <span className="pv-row-text"><strong>{meta.label}</strong><small>{count} linked {count === 1 ? "workspace" : "workspaces"}</small></span>
            <StatusDot tone={serviceTone(directory, key)} /><ChevronRight size={18} aria-hidden className="pv-chevron" />
          </button>;
        })}</div></>}
      <p className="pv-label">{linked.length ? "Jump to" : "Services"}</p>
      <div className="pv-pills">{rest.map(key => { const meta = SERVICE_META[key]; const Icon = meta.icon; return <button type="button" key={key} className="pv-pill" onClick={() => onOpen(key)}><Icon size={16} aria-hidden />{meta.label}</button>; })}</div>
      <div className="pv-sheet-links"><Link href="/verify">Verification</Link><Link href="/help">Help</Link></div>
    </div>
  </div>;
}

export function BackLink({ href = "/", children }: { href?: string; children: ReactNode }) {
  return <Link className="pv-back" href={href}><ChevronRight size={16} aria-hidden className="pv-flip" />{children}</Link>;
}
