"use client";
import { ArrowLeftRight, LayoutGrid } from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { usePathname } from "next/navigation";
import { createApiClient, ApiError } from './api-client.js';
import { PROVIDER_TYPES, resolveProviderAccount, type ProviderAccount, type ProviderDirectory, type ProviderType } from './provider-workspaces.js';
import { providerHosted, PROVIDER_TOKEN_KEY, PROVIDER_WORKSPACE_KEY, prepareProviderIdentity, providerFuelStorage, PROVIDER_STUDIO_TOKEN_KEY, PROVIDER_STUDIO_USER_KEY } from './provider-path.js';
import { ProviderInstall } from './ProviderInstall.js';
import { endServerPractice, discardPracticeSession } from './practice-server.js';
import { PRACTICE_MODE_STORAGE_KEY } from './practice.js';
import { UiToolkitProvider } from './UiToolkitProvider.js';

const storageNames: Record<ProviderType, string> = {merchant:'merchant', food:'restaurant', rider:'rider', car:'partner', work:'work', learn:'learn', gas:'gas', pharmacy:'pharmacy', care:'partner', studio:'studio'};
const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:10000';
const identity = createApiClient({baseUrl, getToken: () => typeof window === 'undefined' ? null : localStorage.getItem(PROVIDER_TOKEN_KEY)});

export type ProviderZoneUser = { id: string; name: string; email?: string | null; emailVerifiedAt?: string | null; phoneVerifiedAt?: string | null; hasProfilePhoto?: boolean };
const WorkspaceAccount = createContext<{ account?: ProviderAccount; directory?: ProviderDirectory; user?: ProviderZoneUser } | null>(null);

/** The workspace, Provider directory and Provider identity a hosted zone opened with (null when not hosted). */
export function useProviderWorkspace() { return useContext(WorkspaceAccount); }

const WORKSPACE_ART: Partial<Record<ProviderType, string>> = {
  merchant: "buy", food: "eat", rider: "ride", car: "ride", work: "hive", learn: "learn",
};

function WorkspaceOverview({ service }: { service: ProviderType }) {
  const workspace = useContext(WorkspaceAccount);
  const pathname = usePathname();
  if (!workspace || (pathname !== "/" && pathname !== `/${service}`)) return null;
  const { account } = workspace;
  const definition = PROVIDER_TYPES.find(type => type.key === service);
  const art = WORKSPACE_ART[service];
  return <section className="provider-workspace-overview" aria-label="Workspace overview">
    <div className="provider-workspace-intro">
      <p className="provider-eyebrow">Peebee Provider</p>
      <h2>{definition?.name}</h2>
      <p>{definition?.description}</p>
      {art && <div className={`provider-workspace-art provider-workspace-art--${art}`} aria-hidden />}
    </div>
    <div className="provider-workspace-identity">
      {account ? <>
        <p className="provider-eyebrow">Active workspace</p>
        <h3>{account.name}</h3>
        <p>{account.membership} <span aria-hidden>·</span> <span className="provider-workspace-status">{account.status.replaceAll("_", " ")}</span></p>
      </> : <>
        <p className="provider-eyebrow">Service account</p>
        <h3>Provider setup</h3>
        <a href={`/onboarding?service=${service}`}>View registration steps</a>
      </>}
    </div>
  </section>;
}

/** One header implementation for every provider zone, while retaining service controls. */
export function ProviderHeader({service, legacy, force = false}: {service?: ProviderType; legacy?: ReactNode; force?: boolean}) {
  if (!providerHosted && !force) return <>{legacy}</>;
  const definition = PROVIDER_TYPES.find(type => type.key === service);
  return <><div className="provider-chrome">
    <aside className="provider-desktop-rail" aria-label="Workspace">
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="provider-rail-brand"><LayoutGrid size={23} aria-hidden /><span>Peebee <small>Provider</small></span></a>
      <span className="provider-rail-label">{definition?.name ?? "Provider directory"}</span>
    </aside>
    <header className="provider-header">
      {/* A full navigation between zones unloads their stores, subscriptions and location watchers. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="provider-wordmark" aria-label="Peebee Provider services">Peebee <small>Provider</small></a>
      <span className="provider-service-name">{definition?.name ?? 'Your services'}</span>
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="provider-switch"><ArrowLeftRight size={15} aria-hidden /> <span>Switch service</span></a>
    </header>
    {legacy && <details className="provider-tools"><summary>Service controls</summary><div>{legacy}</div></details>}
  </div>{service && <WorkspaceOverview service={service} />}</>;
}

/** Mount domain state only after the shared identity has been validated and scoped. */
export function ProviderZone({service, children, force = false}: {service: ProviderType; children: ReactNode; force?: boolean}) {
  const hosted = providerHosted || force;
  const [ready, setReady] = useState(!hosted);
  const [account, setAccount] = useState<ProviderAccount>();
  const [directoryState, setDirectoryState] = useState<ProviderDirectory>();
  const [identityUser, setIdentityUser] = useState<ProviderZoneUser>();
  const [error, setError] = useState('');
  const [needsProfile, setNeedsProfile] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!hosted) return;
    let active = true;
    const currentSession = localStorage.getItem(PROVIDER_TOKEN_KEY);
    const goToLogin = () => window.location.assign('/login?next=' + encodeURIComponent(window.location.pathname + window.location.search));
    const scope = async () => {
      // A zone switch starts in the person's real account, never another service's demo identity.
      let continuePractice = sessionStorage.getItem('peebee_provider_zone') === service
        && localStorage.getItem(PRACTICE_MODE_STORAGE_KEY) === '1'
        && !new URLSearchParams(window.location.search).has('providerAccount');
      if (!continuePractice) { endServerPractice(); localStorage.removeItem(PRACTICE_MODE_STORAGE_KEY); }
      // Activation links must remain usable on a new device, including while signed out.
      if (/\/(activate|verify\/confirmed)$/.test(window.location.pathname)) { if (active) setReady(true); return; }
      if (!currentSession) { goToLogin(); return; }
      try {
        const me = await identity.me();
        if (!active) return;
        if (localStorage.getItem('peebee_provider_user_id') !== me.user.id) {
          discardPracticeSession(); continuePractice = false;
        }
        prepareProviderIdentity(me.user.id);
        const directory = await identity.providerAccounts();
        if (!active) return;
        if (!directory.providerEnabled) throw new Error('The Provider app is currently unavailable. Peebee Admin controls its availability.');
        if (!directory.enabled[service]) throw new Error('This service is currently unavailable. Peebee Admin controls its availability.');
        const query = new URLSearchParams(window.location.search);
        let workspace: {type: ProviderType; id: string; membership: string} | null = null;
        const saved = sessionStorage.getItem(PROVIDER_WORKSPACE_KEY);
        if (saved) { try { workspace = JSON.parse(saved); } catch { /* reset below */ } }
        const requestedId = query.get('providerAccount');
        const requestedRole = query.get('providerMembership');
        const selected = resolveProviderAccount(directory.accounts,service,workspace,requestedId,requestedRole);
        const stale = (requestedId || workspace?.type === service) && !selected;
        const root = window.location.pathname.replace(/\/+$/, '') === '/' + service;
        const pending = !selected || /^(pending|draft|incomplete|submitted|in_review|awaiting|rejected|revoked|suspended|returned)/.test(selected.status);
        // Registration destinations may be the workspace root (Car and Studio).
        // Only the introduction is skippable. Pharmacy always requires a real approval.
        if (stale || (service === 'pharmacy' && selected?.status !== 'approved') ||
            (root && pending && !continuePractice && query.get('setup') !== '1')) {
          if (stale) sessionStorage.removeItem(PROVIDER_WORKSPACE_KEY);
          window.location.replace('/onboarding?service=' + service);
          return;
        }
        setAccount(selected);
        setDirectoryState(directory);
        setIdentityUser(me.user);
        workspace = selected ? {type: service, id: selected.id, membership: selected.membership} : null;
        if (workspace) sessionStorage.setItem(PROVIDER_WORKSPACE_KEY, JSON.stringify(workspace));
        else sessionStorage.removeItem(PROVIDER_WORKSPACE_KEY);
        sessionStorage.setItem('peebee_provider_zone', service);
        if (continuePractice) { if (active) setReady(true); return; }
        if (service === 'gas' && workspace && (workspace.membership === 'manager' || workspace.membership === 'attendant')) {
          const result = await identity.providerFuelSession(workspace.id,workspace.membership);
          if(!active)return;
          providerFuelStorage().setItem('peebee_gas_token',result.token);
          providerFuelStorage().setItem('peebee_gas_role',result.kind);
          providerFuelStorage().setItem('peebee_gas_mode',result.kind);
          providerFuelStorage().setItem('peebee_gas_outlet',result.outletId);
          providerFuelStorage().removeItem('peebee_gas_attendant');providerFuelStorage().removeItem('peebee_gas_manager');
        } else if (service !== 'gas') {
          const role = service === 'rider' ? 'rider' : 'customer';
          const result = await identity.providerSession(role);
          if (!active) return;
          const name = storageNames[service];
          if (service === 'studio') {
            sessionStorage.setItem(PROVIDER_STUDIO_TOKEN_KEY, result.token);
            sessionStorage.setItem(PROVIDER_STUDIO_USER_KEY, result.user.name);
          } else {
            localStorage.setItem(`peebee_${name}_token`, result.token);
            localStorage.setItem(`peebee_${name}_user`, JSON.stringify(result.user));
          }
          if (service === 'merchant') {
            if (workspace) { localStorage.setItem('peebee_merchant_selected', workspace.id); sessionStorage.setItem('peebee_merchant_selected', workspace.id); }
            else { localStorage.removeItem('peebee_merchant_selected'); sessionStorage.removeItem('peebee_merchant_selected'); }
          }
          if (service === 'car' && workspace && (requestedRole || !sessionStorage.getItem('peebee_partner_mode'))) sessionStorage.setItem('peebee_partner_mode', workspace.membership === 'owner' ? 'owner' : 'driver');
          if (service === 'pharmacy' && workspace) localStorage.setItem('peebee_pharmacy_store', workspace.id);
        }
        if (active) setReady(true);
      } catch (cause) {
        if (!active) return;
        if (cause instanceof ApiError && cause.status === 401) { localStorage.removeItem(PROVIDER_TOKEN_KEY); goToLogin(); return; }
        if (cause instanceof ApiError && cause.code === 'profile_required') setNeedsProfile(true);
        setError(cause instanceof Error ? cause.message : 'Could not open this provider workspace.');
      }
    };
    void scope();
    const sessionChanged = (event: StorageEvent) => {
      if (event.key === PROVIDER_TOKEN_KEY && event.newValue !== currentSession) window.location.assign('/');
    };
    window.addEventListener('storage', sessionChanged);
    return () => { active = false; window.removeEventListener('storage', sessionChanged); };
  }, [service, retry, hosted]);
  const uiScope = `provider:${service}` as const;
  if (!hosted) return <UiToolkitProvider apiBaseUrl={baseUrl} scope={uiScope}>{children}</UiToolkitProvider>;
  // While the zone checks the session and scopes the workspace, show nothing: navigation goes straight to the target page.
  // The full screen appears only when the person has to act (a profile to add, or an error to retry).
  if (!ready && !error && !needsProfile) return <UiToolkitProvider apiBaseUrl={baseUrl} scope={uiScope}><div className="provider-host" aria-busy="true" /></UiToolkitProvider>;
  if (!ready) return <UiToolkitProvider apiBaseUrl={baseUrl} scope={uiScope}><div className="provider-host"><ProviderHeader service={service}/><main className="provider-bridge">
    <h1>{needsProfile ? 'Add a provider profile' : error ? 'We couldn’t open this service' : 'Opening your workspace…'}</h1>
    {error && <p role="alert">{error}</p>}
    {needsProfile && <><p>This adds a {service === 'rider' ? 'rider' : 'business'} profile to your existing identity. You must complete this service’s own documents and approval before working.</p>
      <p><a href={`/verify?service=${service}`}>Verify your email or phone</a></p>
      <button onClick={async () => {
        try {
          const role = service === 'rider' ? 'rider' : 'customer';
          await identity.activateProfile(role);
          setNeedsProfile(false); setError(''); setRetry(value => value + 1);
        } catch(cause) { setError(cause instanceof Error ? cause.message : 'Could not add this profile.'); }
      }}>Add profile and continue</button></>}
    {error && !needsProfile && <button onClick={() => { setError(''); setRetry(value => value + 1); }}>Try again</button>}
    {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
    <p><a href="/">Choose another service</a></p>
  </main></div></UiToolkitProvider>;
  return <UiToolkitProvider apiBaseUrl={baseUrl} scope={uiScope}><WorkspaceAccount.Provider value={{ account, directory: directoryState, user: identityUser }}><div className="provider-host provider-workspace">{!force && <ProviderInstall />}{children}</div></WorkspaceAccount.Provider></UiToolkitProvider>;
}
