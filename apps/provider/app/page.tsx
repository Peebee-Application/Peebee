"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PROVIDER_TYPES, type ProviderDirectory, type ProviderType } from "@peebee/shared/provider-workspaces";
import { ApiError, api, TOKEN_KEY } from "../lib/api";
import { AccountLogin } from "@peebee/shared/account-login";
import { AccountGoogleButton } from "@peebee/shared/account-google";
import { ProviderHeader } from "@peebee/shared/provider-host";
import Link from "next/link";
import { endServerPractice, discardPracticeSession, PRACTICE_MODE_STORAGE_KEY } from "@peebee/shared";
import { prepareProviderIdentity, clearProviderStudioSession } from "@peebee/shared/provider-path";

type User = { id: string; name: string; role: string };
type Tab = "services" | "workspace" | "account";

export default function ProviderHome() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [directory, setDirectory] = useState<ProviderDirectory | null>(null);
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<ProviderType | null>(null);
  const [tab, setTab] = useState<Tab>("services");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const epoch = useRef(0);

  const invalidateRequests = useCallback(() => { ++epoch.current; }, []);
  const clearSession = useCallback(() => {
    ++epoch.current;
    discardPracticeSession();
    localStorage.removeItem(TOKEN_KEY);
    for (const name of ['merchant','restaurant','rider','partner','work','learn','pharmacy','gas']) {
      for (const key of Object.keys(localStorage)) if (key.startsWith(`peebee_${name}_`)) localStorage.removeItem(key);
    }
    clearProviderStudioSession();
    sessionStorage.removeItem('peebee_provider_workspace');
    sessionStorage.removeItem('peebee_partner_mode');
    sessionStorage.removeItem('peebee_merchant_selected');
    sessionStorage.removeItem('peebee_provider_zone');
    for (const key of Object.keys(sessionStorage)) if (key.startsWith('peebee_gas_')) sessionStorage.removeItem(key);
    setToken(null); setUser(null); setDirectory(null); setSelected(null); setTab("services");
    setBusy(false);
  }, []);

  const load = useCallback(async (session: string) => {
    const current = ++epoch.current;
    setBusy(true); setError("");
    try {
      const [me, data] = await Promise.all([
        api.me(),
        api.providerAccounts(),
      ]);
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
    if (destination?.origin === window.location.origin && PROVIDER_TYPES.some(type => destination.pathname.split("/")[1] === type.key)) {
      window.location.assign(destination.href);
      return;
    }
    await load(result.token);
  }, [load]);
  const googleSignIn = useCallback(async (credential: string) => {
    const result = await api.googleAuth(credential, "customer");
    await acceptSession(result);
  }, [acceptSession]);

  const provider = PROVIDER_TYPES.find(type => type.key === selected);
  const accounts = directory?.accounts.filter(account => account.type === selected) ?? [];

  if (ready && !token) return <AccountLogin title="Your work, connected."
    description="One account for every service you provide on Peebee."
    login={async (identifier, password) => acceptSession(await api.providerLogin(identifier, password))}
    register={async input => acceptSession(await api.register({...input, role: "customer"}))}
    renderGoogle={onNotice => <AccountGoogleButton signIn={googleSignIn} variant="pill" onNotice={onNotice} />} />;

  return <div className="app provider-host">
    <ProviderHeader force service={selected ?? undefined} />
    <main id="main">
      {error && <div role="alert" className="notice">{error} {token && <button disabled={busy} onClick={() => void load(token)}>Try again</button>}</div>}
      {!ready ? <p role="status">Loading…</p> : !directory || !user ? <section><h1>Your provider accounts</h1><p role="status">{busy ? "Loading your services…" : "Your accounts could not be loaded. Please try again."}</p><button onClick={() => { clearSession(); setBusy(false); }}>Sign out</button></section>
        : tab === "services" ? <section>
          <p className="eyebrow">YOUR PROVIDER SPACE</p><h1>What would you<br />like to provide?</h1>
          <p className="muted">Choose a service to continue. You can use more than one with the same Peebee identity.</p>
          {!directory.providerEnabled && <p className="notice">The Provider app is awaiting activation by Peebee Admin.</p>}
          <div className="service-grid">{PROVIDER_TYPES.map(type => {
            const mine = directory.accounts.filter(account => account.type === type.key);
            return <button className="service" key={type.key} aria-pressed={selected === type.key} onClick={() => { setSelected(type.key); setTab("workspace"); }}>
              <span className="service-name">{type.name}<span aria-hidden="true">↗</span></span>
              <span className="muted">{type.description}</span>
              <span className="service-status">{!directory.enabled[type.key] ? "Currently unavailable" : mine.length ? `${mine.length} linked ${mine.length === 1 ? "account" : "accounts"}` : directory.discovery[type.key] === "separate_login" ? "Station sign-in" : directory.discovery[type.key] === "upgrade_pending" ? "Account lookup unavailable" : "Get started"}</span>
            </button>;
          })}</div>
        </section> : tab === "workspace" && provider ? <section>
          <p className="eyebrow">YOUR WORKSPACE</p><h1>{provider.name}</h1><p className="muted">{provider.description}</p>
          <div className="account-list">{accounts.map(account => <article key={`${account.id}:${account.membership}`} className="account-card">
            <h2>{account.name}</h2><p>{account.membership} · {account.status.replaceAll("_", " ")}</p>
            {directory.providerEnabled && directory.enabled[provider.key] && <a className="primary" href={`/${provider.key}?providerAccount=${encodeURIComponent(account.id)}&providerMembership=${encodeURIComponent(account.membership)}`}>Open workspace</a>}
          </article>)}</div>
          {!accounts.length && <p>{directory.discovery[provider.key] === "separate_login" ? "Fuel stations use a station code and PIN. Open the station workspace to connect your outlet." : directory.discovery[provider.key] === "upgrade_pending" ? "Account lookup is being upgraded. You can check your account in its workspace." : provider.key === "studio" ? "Open Creator Studio to set up your channel." : "No linked account was found for this service. Open its workspace to complete your provider setup."}</p>}
          <div className="notice"><h2>Your service requirements</h2><p>{provider.key === "studio" ? "Use your existing Peebee identity to open a channel. Withdrawals follow the creator verification and payout rules in Admin." : "Each service keeps its own application, documents and approval. Your status in another service does not approve this account."}</p></div>
          {directory.providerEnabled && directory.enabled[provider.key] ? <a className="primary" href={`/${provider.key}`}>{accounts.length ? "Open service home" : "Set up this service"}</a> : <p className="notice">This service is currently unavailable. Availability is managed by Peebee Admin.</p>}
        </section> : <section><p className="eyebrow">PEEBEE ACCOUNT</p><h1>{user.name}</h1>
          <p className="muted">Your provider accounts share your Peebee identity. Each business or service keeps its own membership and approval.</p>
          <p><Link href="/verify">Verify email or phone</Link></p>
          <button disabled={busy || !token} onClick={() => { if (token) void load(token); }}>Refresh linked accounts</button>
          <button className="text-button" disabled={busy} onClick={async () => { setBusy(true); try { await api.logout(); clearSession(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not sign out."); } finally { setBusy(false); } }}>Sign out</button>
        </section>}
    </main>
    {token && user && <nav aria-label="Provider navigation" className="customer-nav"><div className="customer-nav-capsule">
      <button aria-current={tab === "services" ? "page" : undefined} onClick={() => setTab("services")}>Services</button>
      {provider && <button aria-current={tab === "workspace" ? "page" : undefined} onClick={() => setTab("workspace")}>{provider.name}</button>}
      <button aria-current={tab === "account" ? "page" : undefined} onClick={() => setTab("account")}>Account</button>
    </div></nav>}
  </div>;
}
