"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PROVIDER_TYPES, type ProviderDirectory, type ProviderType } from "@peebee/shared/provider-workspaces";
import { ApiError, request, TOKEN_KEY } from "../lib/api";

type User = { id: string; name: string; role: string };
type Tab = "services" | "workspace" | "account";

export default function ProviderHome() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [directory, setDirectory] = useState<ProviderDirectory | null>(null);
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<ProviderType | null>(null);
  const [tab, setTab] = useState<Tab>("services");
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const epoch = useRef(0);

  const invalidateRequests = useCallback(() => { ++epoch.current; }, []);
  const clearSession = useCallback(() => {
    ++epoch.current;
    localStorage.removeItem(TOKEN_KEY);
    setToken(null); setUser(null); setDirectory(null); setSelected(null); setTab("services");
    setBusy(false);
  }, []);

  const load = useCallback(async (session: string) => {
    const current = ++epoch.current;
    setBusy(true); setError("");
    try {
      const [me, data] = await Promise.all([
        request<{ user: User }>("/auth/me", session),
        request<ProviderDirectory>("/providers/accounts", session),
      ]);
      if (current !== epoch.current) return;
      setUser(me.user); setDirectory(data); setToken(session);
      localStorage.setItem(TOKEN_KEY, session);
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

  async function authenticate(form: FormData) {
    setBusy(true); setError("");
    try {
      const identifier = String(form.get("identifier") ?? "").trim();
      const password = String(form.get("password") ?? "");
      const result = await request<{ token: string }>(register ? "/auth/register" : "/auth/login", null,
        register ? { name: String(form.get("name") ?? "").trim(), email: identifier, password, role: "customer" }
          : { identifier, password, role: "customer" });
      setToken(result.token);
      localStorage.setItem(TOKEN_KEY, result.token);
      await load(result.token);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not sign in."); }
    finally { setBusy(false); }
  }

  const provider = PROVIDER_TYPES.find(type => type.key === selected);
  const accounts = directory?.accounts.filter(account => account.type === selected) ?? [];

  return <div className="app">
    <header><Link className="brand" href="/">peebee <span>provider</span></Link>
      {user && <button className="switch" onClick={() => setTab("services")}>{provider?.name ?? "Choose service"} <span aria-hidden="true">⌄</span></button>}
    </header>
    <main id="main">
      {error && <div role="alert" className="notice">{error} {token && <button disabled={busy} onClick={() => void load(token)}>Try again</button>}</div>}
      {!ready ? <p role="status">Loading…</p> : !token ? <section className="auth">
        <p className="eyebrow">ONE PEEBEE. ALL YOUR SERVICES.</p>
        <h1>Your work,<br />in one place.</h1>
        <p className="muted">Sell, deliver, teach or offer a service. Start with your Peebee account.</p>
        <form action={authenticate}>
          {register && <label>Your name<input name="name" autoComplete="name" required /></label>}
          <label>{register ? "Email" : "Email or phone"}<input name="identifier" type={register ? "email" : "text"} autoComplete="username" required /></label>
          <label>Password<input name="password" type="password" autoComplete={register ? "new-password" : "current-password"} required /></label>
          <button className="primary" disabled={busy}>{busy ? "Please wait…" : register ? "Create account" : "Sign in"}</button>
        </form>
        <button className="text-button" disabled={busy} onClick={() => { setRegister(!register); setError(""); }}>{register ? "Already have an account? Sign in" : "New to Peebee? Create an account"}</button>
      </section> : !directory || !user ? <section><h1>Your provider accounts</h1><p role="status">{busy ? "Loading your services…" : "Your accounts could not be loaded. Please try again."}</p><button onClick={() => { clearSession(); setBusy(false); }}>Sign out</button></section>
        : tab === "services" ? <section>
          <p className="eyebrow">YOUR PROVIDER SPACE</p><h1>What would you<br />like to provide?</h1>
          <p className="muted">Choose a service to continue. You can use more than one with the same Peebee identity.</p>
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
          </article>)}</div>
          {!accounts.length && <p>{directory.discovery[provider.key] === "separate_login" ? "Fuel stations use a station code and PIN. Continue to station sign-in to access your outlet." : directory.discovery[provider.key] === "upgrade_pending" ? "Account lookup needs a database update. You can still check your account in the existing service app." : "No linked account was found for this service. Continue to its app to complete your provider setup."}</p>}
          <div className="notice"><h2>Your service requirements</h2><p>Each service keeps its own application, documents and approval. Your status in another service does not approve this account.</p></div>
          {directory.enabled[provider.key] ? <a className="primary" href={provider.origin} rel="noreferrer">Continue to {provider.name.toLowerCase()} app ↗</a> : <p className="notice">This service is currently unavailable. Availability is managed by Peebee Admin.</p>}
          <p className="muted small">During the transition, service tools open in their existing app and may ask you to sign in again.</p>
        </section> : <section><p className="eyebrow">PEEBEE ACCOUNT</p><h1>{user.name}</h1>
          <p className="muted">Your provider accounts share your Peebee identity. Each business or service keeps its own membership and approval.</p>
          <button disabled={busy} onClick={() => void load(token)}>Refresh linked accounts</button>
          <button className="text-button" disabled={busy} onClick={async () => { setBusy(true); try { await request("/auth/logout", token, {}); clearSession(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not sign out."); } finally { setBusy(false); } }}>Sign out</button>
        </section>}
    </main>
    {token && user && <nav aria-label="Provider navigation">
      <button aria-current={tab === "services" ? "page" : undefined} onClick={() => setTab("services")}>Services</button>
      {provider && <button aria-current={tab === "workspace" ? "page" : undefined} onClick={() => setTab("workspace")}>{provider.name}</button>}
      <button aria-current={tab === "account" ? "page" : undefined} onClick={() => setTab("account")}>Account</button>
    </nav>}
  </div>;
}
