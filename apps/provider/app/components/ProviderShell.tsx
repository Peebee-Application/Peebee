"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, ChevronRight, CircleHelp, Clapperboard, ShieldCheck, X } from "lucide-react";
import type { ProviderDirectory, ProviderType } from "@peebee/shared/provider-workspaces";
import { api, TOKEN_KEY } from "../../lib/api";
import { SERVICE_META, SERVICE_ORDER, accountsFor, initials, serviceTone } from "./services";
import { StatusDot } from "./ui";

export type ShellUser = { name: string };
export type ShellActive = ProviderType | "home" | "verify" | "help" | "onboarding" | "account";

type Props = {
  /** Short context shown in the header, such as the open workspace or page. */
  context: string;
  active?: ShellActive;
  /** Pass when the page already loaded them; otherwise the shell loads them once when signed in. */
  directory?: ProviderDirectory | null;
  user?: ShellUser | null;
  /** On Home, opening a service updates the URL in place. Elsewhere it navigates to /?service=… */
  onOpenService?: (key: ProviderType) => void;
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

export function ProviderShell({ context, active, directory: given, user: givenUser, onOpenService, children, className }: Props) {
  const { directory, user } = useShellData(given, givenUser);
  const [switching, setSwitching] = useState(false);
  const router = useRouter();
  const linked = SERVICE_ORDER.filter(key => accountsFor(directory, key).length > 0);
  const others = SERVICE_ORDER.filter(key => !linked.includes(key) && key !== "studio");

  function open(key: ProviderType) {
    setSwitching(false);
    if (onOpenService) onOpenService(key);
    else router.push(`/?service=${key}`);
  }

  const serviceLink = (key: ProviderType) => {
    const meta = SERVICE_META[key];
    const Icon = meta.icon;
    const count = accountsFor(directory, key).length;
    return <li key={key}><button type="button" className="pv-rail-item" aria-current={active === key ? "page" : undefined} onClick={() => open(key)}>
      <Icon size={18} aria-hidden /><span>{meta.label}</span>
      {count > 0 && <><small>{count}</small><StatusDot tone={serviceTone(directory, key)} /></>}
    </button></li>;
  };

  return <div className={`provider-host pv-shell${className ? " " + className : ""}`}>
    <a className="pv-skip" href="#main">Skip to content</a>
    <aside className="pv-rail" aria-label="Workspaces">
      {/* A full navigation keeps zone stores and watchers from leaking between services. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="pv-wordmark pv-wordmark--rail">Peebee <span>Provider</span></a>
      <nav className="pv-rail-scroll" aria-label="Services">
        {linked.length > 0 && <><p className="pv-label">Your workspaces</p><ul>{linked.map(serviceLink)}</ul></>}
        <p className="pv-label">{linked.length ? "Other services" : "Services"}</p>
        <ul>{others.map(serviceLink)}</ul>
      </nav>
      <div className="pv-rail-foot">
        <ul>
          <li><Link className="pv-rail-item" href="/studio" aria-current={active === "studio" ? "page" : undefined}><Clapperboard size={18} aria-hidden /><span>Studio</span></Link></li>
          <li><Link className="pv-rail-item" href="/verify" aria-current={active === "verify" ? "page" : undefined}><ShieldCheck size={18} aria-hidden /><span>Verification</span></Link></li>
          <li><Link className="pv-rail-item" href="/help" aria-current={active === "help" ? "page" : undefined}><CircleHelp size={18} aria-hidden /><span>Help</span></Link></li>
        </ul>
        {user && <Link href="/?tab=account" className="pv-mini-profile" aria-current={active === "account" ? "page" : undefined}>
          <span className="pv-avatar" aria-hidden>{initials(user.name)}</span>
          <span><strong>{user.name}</strong><small>Peebee account</small></span>
          <ChevronRight size={16} aria-hidden />
        </Link>}
      </div>
    </aside>
    <div className="pv-column">
      <header className="pv-header">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="pv-wordmark" aria-label="Peebee Provider home">Peebee <span>Provider</span></a>
        <span className="pv-context">{context}</span>
        <button type="button" className="pv-switch" aria-haspopup="dialog" onClick={() => setSwitching(true)}><ArrowLeftRight size={16} aria-hidden />Switch</button>
      </header>
      {children}
    </div>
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
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; previous?.focus(); };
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
