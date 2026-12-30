"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, BriefcaseBusiness, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Clock, FileText, LayoutGrid, LogOut, Plus, Settings, RefreshCw, ShieldCheck, X } from "lucide-react";
import { PROVIDER_TYPES, type ProviderDirectory, type ProviderType } from "@peebee/shared/provider-workspaces";
import { AccountLogin } from "@peebee/shared/account-login";
import { PasskeyLogin } from "./components/PasskeyLogin";
import { AccountGoogleButton } from "@peebee/shared/account-google";
import { endServerPractice, discardPracticeSession, isUserVerified, PRACTICE_MODE_STORAGE_KEY, type AuthUser } from "@peebee/shared";
import { prepareProviderIdentity } from "@peebee/shared/provider-path";
import { clearProviderSession } from "../lib/session";
import { chooseWorkspace, readWorkspaceChoice, writeWorkspaceChoice, type WorkspaceChoice } from "../lib/workspace-picker";
import { ApiError, api, TOKEN_KEY } from "../lib/api";
import { ProviderShell } from "./components/ProviderShell";
import { FilterSearchBar } from "./components/FilterSearchBar";
import { SERVICE_META, SERVICE_ORDER, accountsFor, definitionOf, initials, isProviderType, membershipLabel, serviceTone, statusChip, workspaceHref } from "./components/services";
import { SkeletonRows, SkeletonTiles, StatusChip, StatusDot } from "./components/ui";
import { businessSections } from "../lib/business-sections";
import { ProfileCard, BusinessSections, useProviderProfile } from "./components/ProviderProfile";

type Tab = "services" | "account";
type View = { service: ProviderType | null; tab: Tab; workspace?: WorkspaceChoice };

function readView(): View {
  const query = new URLSearchParams(window.location.search);
  const key = query.get("service");
  const service = isProviderType(key) ? key : null;
  return { service, tab: query.get("tab") === "account" ? "account" : "services", workspace: service ? readWorkspaceChoice(query) : undefined };
}
function viewUrl(view: View) {
  const query = new URLSearchParams(window.location.search);
  query.delete("service"); query.delete("tab");
  if (view.service) query.set("service", view.service);
  writeWorkspaceChoice(query, view.service ? view.workspace : undefined);
  if (view.tab === "account") query.set("tab", "account");
  const search = query.toString();
  return window.location.pathname + (search ? "?" + search : "");
}
function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

export default function ProviderHome() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [directory, setDirectory] = useState<ProviderDirectory | null>(null);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<View>({ service: null, tab: "services" });
  const [query, setQuery] = useState("");
  const [linkedOnly, setLinkedOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const epoch = useRef(0);
  const drawerOpener = useRef<HTMLElement | null>(null);

  // Keep the selected service, named workspace and tab in the URL for reload and history navigation.
  useEffect(() => {
    const sync = () => setView(readView());
    queueMicrotask(sync);
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const navigate = useCallback((next: View, replace = false) => {
    const url = viewUrl(next);
    if (replace) window.history.replaceState(null, "", url); else window.history.pushState(null, "", url);
    setView(next);
  }, []);
  const openService = useCallback((key: ProviderType) => {
    drawerOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    navigate({ service: key, tab: "services" });
  }, [navigate]);
  const openWorkspace = useCallback((key: ProviderType, { id, membership }: WorkspaceChoice, opener: HTMLElement) => {
    drawerOpener.current = opener;
    navigate({ service: key, tab: "services", workspace: { id, membership } });
  }, [navigate]);
  const closeService = useCallback(() => navigate({ service: null, tab: view.tab }), [navigate, view.tab]);
  useEffect(() => {
    if (view.service) return;
    if (drawerOpener.current?.isConnected) drawerOpener.current.focus();
    drawerOpener.current = null;
  }, [view.service]);

  const invalidateRequests = useCallback(() => { ++epoch.current; }, []);
  const clearSession = useCallback(() => {
    ++epoch.current;
    clearProviderSession();
    setToken(null); setUser(null); setDirectory(null);
    window.history.replaceState(null, "", window.location.pathname);
    setView({ service: null, tab: "services" });
    setBusy(false);
  }, []);

  const load = useCallback(async (session: string) => {
    const current = ++epoch.current;
    setBusy(true); setError("");
    try {
      const [me, data] = await Promise.all([api.me(), api.providerAccounts()]);
      if (current !== epoch.current) return;
      if (localStorage.getItem('peebee_provider_user_id') === me.user.id) endServerPractice();
      else discardPracticeSession();
      localStorage.removeItem(PRACTICE_MODE_STORAGE_KEY);
      prepareProviderIdentity(me.user.id);
      setUser(me.user); setDirectory(data); setToken(localStorage.getItem(TOKEN_KEY) ?? session);
    } catch (cause) {
      if (current !== epoch.current) return;
      if (cause instanceof ApiError && cause.status === 401) clearSession();
      setError(cause instanceof Error ? cause.message : "Could not load your accounts.");
    } finally {
      if (current === epoch.current) setBusy(false);
    }
  }, [clearSession]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const session = localStorage.getItem(TOKEN_KEY);
      if (session) { setToken(session); void load(session); }
      setReady(true);
    });
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    return () => { active = false; invalidateRequests(); };
  }, [load, invalidateRequests]);

  const acceptSession = useCallback(async (result: {token: string}) => {
    localStorage.setItem(TOKEN_KEY, result.token);
    setToken(result.token);
    const next = new URLSearchParams(window.location.search).get("next");
    const destination = next?.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? new URL(next, window.location.origin) : null;
    if (destination?.origin === window.location.origin && (destination.pathname === "/onboarding" || destination.pathname === "/identity" || destination.pathname === "/settings" || PROVIDER_TYPES.some(type => destination.pathname.split("/")[1] === type.key))) {
      window.location.assign(destination.href);
      return;
    }
    await load(result.token);
  }, [load]);
  const googleSignIn = useCallback(async (credential: string) => {
    const result = await api.googleAuth(credential, "customer");
    await acceptSession(result);
  }, [acceptSession]);

  const signOut = async () => {
    setBusy(true);
    try { await api.logout(); clearSession(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not sign out."); }
    finally { setBusy(false); }
  };

  if (ready && !token) return <div className="pv-auth">
    <aside className="pv-auth-art" aria-label="Peebee Provider">
      <div className="pv-auth-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/peebee-logo-dark.svg?v=logo-6" width={42} height={42} alt="" />
        <span>Peebee Provider</span>
      </div>
      <h2>Your work, <em>connected.</em></h2>
      <p>One account for every service you provide on Peebee.</p>
      <div className="pv-auth-cloud" aria-hidden="true">
        {SERVICE_ORDER.map(key => { const meta = SERVICE_META[key]; const Icon = meta.icon; return <span key={key}><Icon size={15} />{meta.label}</span>; })}
      </div>
    </aside>
    <div className="pv-auth-form">
      <AccountLogin title="Welcome back"
        description="Sign in with your Peebee account."
        login={async (identifier, password) => acceptSession(await api.providerLogin(identifier, password))}
        register={async input => acceptSession(await api.register({...input, role: "customer"}))}
        renderGoogle={onNotice => <><PasskeyLogin accept={acceptSession} /><AccountGoogleButton signIn={googleSignIn} variant="pill" onNotice={onNotice} /></>} />
    </div>
  </div>;

  const loaded = !!directory && !!user;
  const selected = loaded ? view.service : null;
  const context = selected ? SERVICE_META[selected].label : view.tab === "account" ? "Account" : "Your services";
  const linkedTypes = SERVICE_ORDER.filter(key => accountsFor(directory, key).length > 0);
  const allLinked = directory?.accounts ?? [];
  const approvedCount = allLinked.filter(account => statusChip(account.status).tone === "approved").length;
  const needle = query.trim().toLowerCase();
  const visible = SERVICE_ORDER.filter(key => {
    const meta = SERVICE_META[key];
    const definition = definitionOf(key);
    const matches = !needle || meta.label.toLowerCase().includes(needle) || definition.name.toLowerCase().includes(needle) || meta.blurb.toLowerCase().includes(needle)
      || accountsFor(directory, key).some(account => account.name.toLowerCase().includes(needle));
    return matches && (!linkedOnly || accountsFor(directory, key).length > 0);
  });

  return <ProviderShell context={context} active={selected ?? (view.tab === "account" ? "account" : "home")} directory={directory} user={user} onOpenService={openService}
    onTab={tab => navigate({ service: null, tab })} cta={!selected && view.tab === "services"}
    className={selected ? "pv-has-detail" : undefined}>
    <main id="main" className="pv-main">
      {error && <div role="alert" className="pv-alert"><span>{error}</span>{token && <button type="button" className="pv-text-button" disabled={busy} onClick={() => void load(token)}>Try again</button>}</div>}
      {!ready || (!loaded && busy) ? <div className="pv-stack"><div className="pv-greeting"><span className="pv-skel pv-skel--title" /><span className="pv-skel pv-skel--short" /></div><SkeletonRows rows={3} label="Loading your services" /><SkeletonTiles /></div>
      : !loaded ? <section className="pv-stack pv-empty">
          <h1 className="pv-title">Your provider accounts</h1>
          <p className="pv-muted">Your accounts could not be loaded. Please try again.</p>
          <div className="pv-actions">{token && <button type="button" className="pv-button pv-button--primary" onClick={() => void load(token)}>Try again</button>}<button type="button" className="pv-button" onClick={() => { clearSession(); }}>Sign out</button></div>
        </section>
      : view.tab === "account" && !selected ? <AccountView user={user!} directory={directory!} busy={busy} onRefresh={() => token && void load(token)} onUserUpdated={setUser} onSignOut={() => void signOut()} onOpen={openService} />
      : <>
        {/* Desktop: greeting + action row and KPI summary across the top, then Your workspaces beside All services. */}
        <div className={`pv-stack pv-row-then-cols${selected ? " pv-behind-detail" : ""}`}>
          <div className="pv-stack">
            <div className="pv-home-head">
              <section className="pv-greeting" aria-labelledby="pv-greeting-title">
                <p className="pv-date-eyebrow">{new Date().toLocaleDateString("en-UG", { weekday: "long", day: "numeric", month: "long" })}</p>
                <h1 id="pv-greeting-title" className="pv-title">{greeting()}, {user!.name.split(" ")[0]}</h1>
                <p className="pv-summary">{allLinked.length
                  ? <><StatusDot tone={approvedCount ? "approved" : "pending"} />{allLinked.length} linked {allLinked.length === 1 ? "workspace" : "workspaces"}<span aria-hidden> · </span>{approvedCount ? `${approvedCount} approved` : "Awaiting approval"}</>
                  : <>Choose a service below to get started.</>}</p>
              </section>
              <div className="pv-home-acts">
                <button type="button" className="pv-button" onClick={() => navigate({ service: null, tab: "account" })}>Account</button>
                <Link href="/onboarding" className="pv-button pv-button--primary"><Plus size={16} aria-hidden />Become a provider</Link>
              </div>
            </div>
            {allLinked.length > 0 && <div className="pv-kpis pv-kpis--4" aria-label="Workspace summary">
              <div className="pv-kpi pv-kpi--hero">
                <span className="pv-well"><BriefcaseBusiness size={20} aria-hidden /></span>
                <span className="pv-kpi-label">Linked workspaces</span>
                <strong className="pv-kpi-value">{allLinked.length}</strong>
                <span className="pv-kpi-sub">Across {linkedTypes.length} {linkedTypes.length === 1 ? "service" : "services"}</span>
              </div>
              <div className="pv-kpi">
                <span className="pv-well pv-well--green"><CheckCircle2 size={20} aria-hidden /></span>
                <span className="pv-kpi-label">Approved</span>
                <strong className="pv-kpi-value">{approvedCount}</strong>
                <span className="pv-kpi-sub pv-kpi-sub--up">Ready to work</span>
              </div>
              <div className="pv-kpi">
                <span className="pv-well pv-well--gold"><Clock size={20} aria-hidden /></span>
                <span className="pv-kpi-label">Pending review</span>
                <strong className="pv-kpi-value">{allLinked.filter(account => statusChip(account.status).tone === "pending").length}</strong>
                <span className="pv-kpi-sub pv-kpi-sub--gold">Awaiting approval</span>
              </div>
              <div className="pv-kpi">
                <span className="pv-well pv-well--blue"><LayoutGrid size={20} aria-hidden /></span>
                <span className="pv-kpi-label">Available services</span>
                <strong className="pv-kpi-value">{SERVICE_ORDER.filter(key => directory!.enabled[key]).length}</strong>
                <span className="pv-kpi-sub">Of {SERVICE_ORDER.length} Peebee services</span>
              </div>
            </div>}
          </div>
          {!directory!.providerEnabled && <p className="pv-alert pv-span-all">The Provider app is awaiting activation by Peebee Admin.</p>}
          {linkedTypes.length > 0 && <section aria-labelledby="pv-yours">
            <div className="pv-section-head"><h2 id="pv-yours" className="pv-label">Your workspaces</h2><span className="pv-count">{allLinked.length}</span></div>
            <div className="pv-card pv-rows">{allLinked.slice().sort((a, b) => SERVICE_ORDER.indexOf(a.type) - SERVICE_ORDER.indexOf(b.type)).map(account => {
              const meta = SERVICE_META[account.type]; const Icon = meta.icon; const chip = statusChip(account.status);
              return <button type="button" key={`${account.type}:${account.id}:${account.membership}`} className="pv-row" onClick={event => openWorkspace(account.type, account, event.currentTarget)}>
                <span className="pv-well"><Icon size={20} aria-hidden /></span>
                <span className="pv-row-text"><strong>{account.name}</strong><small>{meta.label} · {membershipLabel(account.membership)}</small></span>
                <StatusChip {...chip} /><ChevronRight size={18} aria-hidden className="pv-chevron" />
              </button>;
            })}</div>
          </section>}
          <section aria-labelledby="pv-all" className={linkedTypes.length ? undefined : "pv-span-all"}>
            <FilterSearchBar
              tabs={[{ id: "all", label: "All" }, { id: "linked", label: "Linked" }]}
              activeId={linkedOnly ? "linked" : "all"}
              onSelect={id => setLinkedOnly(id === "linked")}
              query={query}
              onQueryChange={setQuery}
              placeholder="Search services or accounts"
              searchAriaLabel="Search services or accounts"
              ariaLabel="Filter services"
            />
            <div className="pv-section-head"><h2 id="pv-all" className="pv-label">All services</h2><span className="pv-count">{visible.length} {visible.length === 1 ? "service" : "services"}</span></div>
            {visible.length === 0 ? <p className="pv-card pv-empty-card" role="status">{needle ? "No matching services or accounts." : "You have no linked accounts yet."}</p>
            : <div className="pv-tiles">{visible.map(key => {
              const meta = SERVICE_META[key]; const Icon = meta.icon; const tone = serviceTone(directory, key);
              const enabled = directory!.enabled[key];
              return <button type="button" key={key} className={`pv-tile${key === "studio" ? " pv-tile--wide" : ""}`} aria-pressed={selected === key} onClick={() => openService(key)}>
                <span className="pv-well"><Icon size={20} aria-hidden /></span>
                <span className="pv-tile-text"><strong>{meta.label}<StatusDot tone={enabled ? tone : "muted"} label={!enabled ? "Unavailable" : tone === "approved" ? "Approved" : tone === "pending" ? "Pending review" : undefined} /></strong><small>{enabled ? meta.blurb : "Currently unavailable"}</small></span>
                {key === "studio" && <span className="pv-tile-cta">Open<ChevronRight size={16} aria-hidden /></span>}
              </button>;
            })}</div>}
            <Link className="pv-become" href="/onboarding"><Plus size={18} aria-hidden /><span><strong>Become a provider</strong><small>Register for another service with this account</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></Link>
          </section>
        </div>
        {selected && <WorkspaceDetail key={selected} service={selected} directory={directory!} choice={view.workspace}
          onChoose={({ id, membership }) => navigate({ ...view, workspace: { id, membership } }, true)} onClose={closeService} />}
      </>}
    </main>
  </ProviderShell>;
}

function WorkspaceDetail({ service, directory, choice, onChoose, onClose }: { service: ProviderType; directory: ProviderDirectory; choice?: WorkspaceChoice; onChoose: (value: WorkspaceChoice) => void; onClose: () => void }) {
  const meta = SERVICE_META[service]; const Icon = meta.icon; const definition = definitionOf(service);
  const accounts = accountsFor(directory, service);
  const [showRequirements, setShowRequirements] = useState(false);
  const available = directory.providerEnabled && directory.enabled[service];
  const chosen = chooseWorkspace(accounts, service, choice);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const emptyCopy = directory.discovery[service] === "separate_login" ? "Fuel stations use a station code and PIN. Open the station workspace to connect your outlet."
    : directory.discovery[service] === "upgrade_pending" ? "Account lookup is being upgraded. You can check your account in its workspace."
    : service === "studio" ? "Open Creator Studio to set up your channel."
    : "Register your business or explore the service in practice mode.";

  return <div className="pv-detail-layer" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="pv-detail" role="dialog" aria-modal="false" aria-labelledby="pv-detail-title" tabIndex={-1} ref={panel}>
      <span className="pv-grabber" aria-hidden />
      <nav className="pv-crumbs" aria-label="Breadcrumb"><button type="button" onClick={onClose}>Services</button><ChevronRight size={14} aria-hidden /><span aria-current="page">{meta.label}</span></nav>
      <div className="pv-detail-head">
        <span className="pv-well pv-well--lg"><Icon size={24} aria-hidden /></span>
        <div><h2 id="pv-detail-title" className="pv-title pv-title--detail">{definition.name}</h2><p className="pv-muted">{accounts.length ? `${accounts.length} linked ${accounts.length === 1 ? "workspace" : "workspaces"}` : definition.description}</p></div>
        <button type="button" className="pv-icon-button pv-detail-close" aria-label="Close" onClick={onClose}><X size={18} aria-hidden /></button>
      </div>
      {!available ? <p className="pv-alert">This service is currently unavailable. Availability is managed by Peebee Admin.</p> : <>
        {accounts.length > 0 ? <>
          <p className="pv-label" id="pv-choose">Choose a workspace</p>
          <div className="pv-choices" role="radiogroup" aria-labelledby="pv-choose">{accounts.map((account, index) => {
            const chip = statusChip(account.status);
            return <button type="button" role="radio" aria-checked={chosen === account} tabIndex={chosen === account || (!chosen && index === 0) ? 0 : -1}
              key={`${account.id}:${account.membership}`} className="pv-choice" onClick={() => onChoose(account)}
              onKeyDown={event => {
                const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
                if (!step) return;
                const next = (index + step + accounts.length) % accounts.length;
                event.preventDefault();
                event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button[role="radio"]')[next]?.focus();
                onChoose(accounts[next]!);
              }}>
              <span className="pv-avatar pv-avatar--square" aria-hidden>{initials(account.name)}</span>
              <span className="pv-row-text"><strong>{account.name}</strong><small>{membershipLabel(account.membership)}</small></span>
              <StatusChip {...chip} />
            </button>;
          })}</div>
          {choice && !chosen && <p className="pv-alert" role="status">That workspace is no longer linked. Choose another workspace.</p>}
          {chosen && <a className="pv-button pv-button--ink pv-button--block" href={workspaceHref(service, chosen)}>Open workspace<ArrowRight size={18} aria-hidden /></a>}
          <a className="pv-button pv-button--quiet pv-button--block" href={`/onboarding?service=${service}`}><Plus size={17} aria-hidden />{meta.addLabel}</a>
        </> : <>
          <p className="pv-card pv-empty-card">{emptyCopy}</p>
          <a className="pv-button pv-button--ink pv-button--block" href={`/onboarding?service=${service}`}>Get started<ArrowRight size={18} aria-hidden /></a>
        </>}
        <div className="pv-disclosure">
          <button type="button" aria-expanded={showRequirements} aria-controls="pv-req" onClick={() => setShowRequirements(value => !value)}><FileText size={18} aria-hidden /><span>Registration requirements</span><ChevronDown size={18} aria-hidden className="pv-disclosure-icon" /></button>
          {showRequirements && <div id="pv-req" className="pv-disclosure-body"><p>{service === "studio" ? "Use your existing Peebee identity to open a channel. Withdrawals follow the creator verification and payout rules in Admin." : "Each service keeps its own application, documents and approval. Your status in another service does not approve this account."}</p><a href={`/onboarding?service=${service}`}>View registration steps</a></div>}
        </div>
      </>}
    </section>
  </div>;
}

function AccountView({ user, directory, busy, onRefresh, onUserUpdated, onSignOut }: { user: AuthUser; directory: ProviderDirectory; busy: boolean; onRefresh: () => void; onUserUpdated: (user: AuthUser) => void; onSignOut: () => void; onOpen: (key: ProviderType) => void }) {
  const verified = isUserVerified(user);
  const { profile, error: profileError, reload } = useProviderProfile();
  const count = profile ? businessSections(profile, directory).reduce((total, section) => total + section.accounts.length, 0) : directory.accounts.length;
  // The signed-in person's private account details sit above their businesses.
  // Desktop: the profile across the top, then the businesses (main) beside verification and settings (side).
  return <div className="pv-stack pv-account">
    <header className="pv-page-head"><div><p className="pv-kicker">Peebee Provider</p><h1 className="pv-title">Account</h1></div></header>
    <ProfileCard user={user} profile={profile} onChanged={reload} onUserUpdated={onUserUpdated} />
    {profileError && <p role="alert" className="pv-alert">{profileError}</p>}
    <div className="pv-cols-main-side">
      <section aria-labelledby="pv-businesses" className="pv-col">
        <div className="pv-section-head"><h2 id="pv-businesses" className="pv-section-title">Your businesses</h2><span className="pv-muted">{count} {count === 1 ? "business" : "businesses"}</span></div>
        <BusinessSections directory={directory} profile={profile} onChanged={reload} />
        <Link className="pv-card pv-row" href="/onboarding"><span className="pv-well"><Plus size={20} aria-hidden /></span><span className="pv-row-text"><strong>Add a business</strong><small>Register for another service with this account</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></Link>
      </section>
      <aside aria-label="Account settings" className="pv-col">
        <Link href="/verify" className={`pv-card pv-verify${verified ? " is-verified" : ""}`}>
          <span className="pv-well"><ShieldCheck size={22} aria-hidden /></span>
          <span className="pv-row-text"><strong>Verification</strong><small>{verified ? "Your email or phone is verified." : "Verify your email or phone to register for services."}</small></span>
          <StatusChip label={verified ? "Verified" : "Action needed"} tone={verified ? "approved" : "pending"} /><ChevronRight size={18} aria-hidden className="pv-chevron" />
        </Link>
        <div className="pv-card pv-rows">
          <a href="/identity" className="pv-row"><span className="pv-well"><ShieldCheck size={20} aria-hidden /></span><span className="pv-row-text"><strong>Provider identity</strong><small>ID, live selfie and passkeys</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></a>
          <Link href="/settings" className="pv-row"><span className="pv-well"><Settings size={20} aria-hidden /></span><span className="pv-row-text"><strong>Settings</strong><small>Appearance, language and notifications</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></Link>
          <Link href="/help" className="pv-row"><span className="pv-well"><CircleHelp size={20} aria-hidden /></span><span className="pv-row-text"><strong>Help &amp; support</strong></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></Link>
          <button type="button" className="pv-row" disabled={busy} onClick={onRefresh}><span className="pv-well"><RefreshCw size={20} aria-hidden /></span><span className="pv-row-text"><strong>Refresh businesses</strong></span></button>
          <button type="button" className="pv-row" disabled={busy} onClick={onSignOut}><span className="pv-well"><LogOut size={20} aria-hidden /></span><span className="pv-row-text"><strong>Sign out</strong></span></button>
        </div>
      </aside>
    </div>
  </div>;
}
