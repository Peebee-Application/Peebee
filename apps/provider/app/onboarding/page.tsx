"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronRight } from "lucide-react";
import { isUserVerified } from "@peebee/shared";
import { PROVIDER_TYPES, type ProviderDirectory, type ProviderType } from "@peebee/shared/provider-workspaces";
import { ApiError, api, TOKEN_KEY } from "../../lib/api";
import { ProviderShell } from "../components/ProviderShell";
import { SERVICE_META, SERVICE_ORDER, accountsFor, membershipLabel, statusChip, workspaceHref } from "../components/services";
import { SkeletonRows, StatusChip } from "../components/ui";
import { CareApplication } from "./CareApplication";
import { PharmacyApplication } from "./PharmacyApplication";
import { PracticeWorkspace } from "./PracticeWorkspace";
import { SETUP } from "./services";

const STEPS = ["Choose", "Prepare", "Verify", "Continue"];

export default function OnboardingPage() {
  const [refreshed, setRefreshed] = useState("");
  const [practice, setPractice] = useState(false);
  const [verified, setVerified] = useState(false);
  const [directory, setDirectory] = useState<ProviderDirectory | null>(null);
  const [user, setUser] = useState<{ name: string } | null>(null);
  const [service, setService] = useState<ProviderType>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const setupTitle = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    const login = () => window.location.replace("/login?next=" + encodeURIComponent(window.location.pathname + window.location.search));
    if (!localStorage.getItem(TOKEN_KEY)) { login(); return; }
    void Promise.all([api.me(), api.providerAccounts()]).then(([identity, data]) => {
      if (!active) return;
      setVerified(isUserVerified(identity.user));
      setUser(identity.user);
      setDirectory(data);
      if (attempt) setRefreshed(new Date().toLocaleTimeString());
    }).catch(cause => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 401) { localStorage.removeItem(TOKEN_KEY); login(); return; }
      setError("We couldn’t load provider registration. Please try again.");
    });
    return () => { active = false; };
  }, [attempt]);

  // Read the URL on initial load and history navigation, independently of data refreshes.
  useEffect(() => {
    const sync = () => {
      setPractice(false);
      const requested = new URLSearchParams(window.location.search).get("service");
      setService(PROVIDER_TYPES.find(type => type.key === requested)?.key);
    };
    let active = true;
    queueMicrotask(() => { if (active) sync(); });
    window.addEventListener("popstate", sync);
    return () => { active = false; window.removeEventListener("popstate", sync); };
  }, []);

  const definition = PROVIDER_TYPES.find(type => type.key === service);
  const setup = service ? SETUP[service] : null;
  const accounts = service ? accountsFor(directory, service) : [];
  const available = directory?.providerEnabled && service && directory.enabled[service];
  const canPractice = available && service && directory?.practiceServices?.[service];
  const step = !service ? 0 : !verified ? 2 : 3;

  function select(key: ProviderType) {
    setService(key);
    window.history.pushState(null, "", "/onboarding?service=" + key);
    requestAnimationFrame(() => setupTitle.current?.focus());
  }
  function back() {
    setService(undefined);
    window.history.pushState(null, "", "/onboarding");
  }

  return <ProviderShell context="Become a provider" active="onboarding" directory={directory} user={user} className="provider-onboarding">
    <main id="main" className="pv-main pv-narrow">
      <h1 className="pv-title">{practice ? "Practice workspace" : definition ? definition.name + " setup" : "Become a provider"}</h1>
      {!practice && <ol className="pv-steps" aria-label="Registration progress">{STEPS.map((label, index) => <li key={label} data-state={index < step ? "done" : index === step ? "current" : "next"} aria-current={index === step ? "step" : undefined}><span className="pv-step-bar" aria-hidden /><span>{label}</span></li>)}</ol>}
      {error ? <div role="alert" className="pv-alert"><span>{error}</span><button type="button" className="pv-text-button" onClick={() => { setError(""); setAttempt(value => value + 1); }}>Try again</button></div> :
        !directory ? <SkeletonRows rows={4} label="Loading registration options" /> :
        !directory.providerEnabled ? <p role="status" className="pv-card pv-empty-card">Provider registration is currently unavailable.</p> :
        !definition || !setup ? <section aria-labelledby="service-options" className="pv-stack">
          <div><h2 id="service-options" className="pv-h2">Choose your service</h2><p className="pv-muted">Each service has its own registration. You can come back to add another with this same Peebee account.</p></div>
          <div className="pv-card pv-rows">{SERVICE_ORDER.map(key => {
            const meta = SERVICE_META[key]; const Icon = meta.icon; const type = PROVIDER_TYPES.find(item => item.key === key)!;
            return <button key={key} type="button" className="pv-row" aria-pressed={service === key} disabled={!directory.enabled[key]} onClick={() => select(key)}>
              <span className="pv-well"><Icon size={20} aria-hidden /></span>
              <span className="pv-row-text"><strong>{type.name}</strong><small>{directory.enabled[key] ? type.description : "Currently unavailable"}</small></span>
              <ChevronRight size={18} aria-hidden className="pv-chevron" />
            </button>;
          })}</div>
        </section> :
        practice && canPractice ? <PracticeWorkspace key={definition.key} service={definition.key} exit={()=>setPractice(false)}/> :
        <section className="pv-card pv-form-card" aria-labelledby="setup-title">
          <div className="pv-detail-head">
            {(() => { const Icon = SERVICE_META[definition.key].icon; return <span className="pv-well pv-well--lg"><Icon size={24} aria-hidden /></span>; })()}
            <div><p className="pv-label">Service registration</p><h2 id="setup-title" ref={setupTitle} tabIndex={-1} className="pv-h2">{definition.name}</h2></div>
          </div>
          {available ? <>
            {canPractice && <button type="button" className="pv-button pv-button--ink pv-button--block" onClick={()=>setPractice(true)}>Try practice workspace<ArrowRight size={17} aria-hidden /></button>}
            <ol className="pv-checklist">
              <li><strong>Prepare your details</strong><p>{setup.prepare}</p></li>
              <li><strong>Complete service setup</strong><p>{setup.review}</p></li>
            </ol>
            {!verified && <p className="pv-note">Verify your email or phone to continue with this registration.</p>}
            {verified && service === "pharmacy" && <PharmacyApplication directory={directory} refresh={()=>setAttempt(n=>n+1)}/>}
            {verified && service === "care" && <CareApplication refresh={()=>setAttempt(n=>n+1)}/>}
            {service !== "pharmacy" && service !== "care" && <button type="button" className="pv-text-button" onClick={()=>setAttempt(n=>n+1)}>Refresh approval status</button>}
            {verified && setup.secondary && <a className="pv-link" href={setup.secondary.href}>{setup.secondary.label}</a>}
            {refreshed && <small role="status" className="pv-muted">Status checked at {refreshed}</small>}
            {!accounts.length && service !== "pharmacy" && service !== "care" && <p className="pv-note">{directory.discovery[definition.key]==="upgrade_pending" ? "Status lookup is being upgraded. Check again later." : "No linked account yet. Your status will appear here after registration."}</p>}
            {accounts.length > 0 && <div className="pv-existing">
              <h3 className="pv-label">Application status</h3>
              <div className="pv-rows">{accounts.map(account => <a key={account.id + ":" + account.membership} className="pv-row" href={service==="pharmacy" && account.status!=="approved" ? "#pharmacy-store" : workspaceHref(definition.key, account)+"&setup=1"}>
                <span className="pv-row-text"><strong>{account.name}</strong><small>{membershipLabel(account.membership)}</small></span>
                <StatusChip {...statusChip(account.status)} /><ChevronRight size={18} aria-hidden className="pv-chevron" />
              </a>)}</div>
            </div>}
          </> : <p className="pv-alert">This service is currently unavailable.</p>}
          <div className="pv-footer-actions">
            <button type="button" className="pv-button" onClick={back}><ArrowLeft size={17} aria-hidden />Back</button>
            {available && (!verified || service !== "pharmacy") && (verified ? <a className="pv-button pv-button--primary" href={setup.href}>{setup.action}<ArrowRight size={17} aria-hidden /></a>
              : <a className="pv-button pv-button--primary" href={`/verify?service=${service}`}>Verify your account<ArrowRight size={17} aria-hidden /></a>)}
          </div>
        </section>}
    </main>
  </ProviderShell>;
}
