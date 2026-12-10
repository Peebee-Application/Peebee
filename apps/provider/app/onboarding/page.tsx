"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { isUserVerified } from "@peebee/shared";
import { ProviderHeader } from "@peebee/shared/provider-host";
import { PROVIDER_TYPES, type ProviderDirectory, type ProviderType } from "@peebee/shared/provider-workspaces";
import { ApiError, api, TOKEN_KEY } from "../../lib/api";
import { SETUP } from "./services";

export default function OnboardingPage() {
  const [verified, setVerified] = useState(false);
  const [directory, setDirectory] = useState<ProviderDirectory | null>(null);
  const [service, setService] = useState<ProviderType>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const setupTitle = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let active = true;
    const next = window.location.pathname + window.location.search;
    const login = () => window.location.replace("/login?next=" + encodeURIComponent(next));
    if (!localStorage.getItem(TOKEN_KEY)) { login(); return; }
    const requested = new URLSearchParams(window.location.search).get("service");
    void Promise.all([api.me(), api.providerAccounts()]).then(([identity, data]) => {
      if (!active) return;
      setVerified(isUserVerified(identity.user));
      setDirectory(data);
      setService(PROVIDER_TYPES.find(type => type.key === requested)?.key);
    }).catch(cause => {
      if (!active) return;
      if (cause instanceof ApiError && cause.status === 401) { localStorage.removeItem(TOKEN_KEY); login(); return; }
      setError("We couldn’t load provider registration. Please try again.");
    });
    return () => { active = false; };
  }, [attempt]);

  const definition = PROVIDER_TYPES.find(type => type.key === service);
  const setup = service ? SETUP[service] : null;
  const accounts = directory?.accounts.filter(account => account.type === service) ?? [];
  const available = directory?.providerEnabled && service && directory.enabled[service];

  function select(key: ProviderType) {
    setService(key);
    window.history.replaceState(null, "", "/onboarding?service=" + key);
    requestAnimationFrame(() => setupTitle.current?.focus());
  }

  return <div className="provider-host provider-onboarding">
    <ProviderHeader force />
    <main className="provider-onboarding-main">
      <div className="provider-onboarding-intro">
        <Link href="/">Your services</Link>
        <h1>Become a Peebee provider</h1>
        <p>Choose a service and complete its own registration. You can come back to add another service with this same Peebee account.</p>
      </div>
      {error ? <p role="alert">{error} <button onClick={() => { setError(""); setAttempt(value => value + 1); }}>Try again</button></p> :
        !directory ? <p role="status">Loading registration options…</p> :
        !directory.providerEnabled ? <p role="status">Provider registration is currently unavailable.</p> :
        <div className="provider-onboarding-grid">
          <section aria-labelledby="service-options">
            <h2 id="service-options">Choose your service</h2>
            <div className="provider-onboarding-options">
              {PROVIDER_TYPES.map(type => <button key={type.key} type="button" aria-pressed={service === type.key} disabled={!directory.enabled[type.key]} onClick={() => select(type.key)}>
                <strong>{type.name}</strong>
                <span>{directory.enabled[type.key] ? type.description : "Currently unavailable"}</span>
                <ArrowRight size={18} aria-hidden />
              </button>)}
            </div>
          </section>
          {definition && setup && <section className="provider-onboarding-panel" aria-labelledby="setup-title">
            <p className="provider-eyebrow">Service registration</p>
            <h2 id="setup-title" ref={setupTitle} tabIndex={-1}>{definition.name}</h2>
            {available ? <>
              <ol>
                <li><strong>Prepare your details</strong><p>{setup.prepare}</p></li>
                <li><strong>Complete service setup</strong><p>{setup.review}</p></li>
              </ol>
              {verified ? <>
                <a className="provider-action" href={setup.href}>{setup.action}<ArrowRight size={17} aria-hidden /></a>
                {service === "pharmacy" && directory.enabled.merchant && !directory.accounts.some(account => account.type === "merchant") && <a className="provider-secondary" href="/merchant/apply">Register your merchant business</a>}
                {setup.secondary && <a className="provider-secondary" href={setup.secondary.href}>{setup.secondary.label}</a>}
              </> : <>
                <p>Verify your email or phone to continue with this registration.</p>
                <Link className="provider-action" href={`/verify?service=${service}`}>Verify your account<ArrowRight size={17} aria-hidden /></Link>
              </>}
              {accounts.length > 0 && <div className="provider-onboarding-accounts">
                <h3>Existing accounts</h3>
                {accounts.map(account => <a key={account.id + ":" + account.membership} href={`/${service}?providerAccount=${encodeURIComponent(account.id)}&providerMembership=${encodeURIComponent(account.membership)}`}>
                  {account.name} <small>{account.membership} · {account.status.replaceAll("_", " ")}</small>
                </a>)}
              </div>}
            </> : <p>This service is currently unavailable.</p>}
          </section>}
        </div>}
    </main>
  </div>;
}
