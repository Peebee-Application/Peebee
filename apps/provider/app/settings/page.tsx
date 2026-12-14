"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellOff, BellRing, LogOut, Monitor, Moon, Sun } from "lucide-react";
import { api, ApiError, TOKEN_KEY } from "../../lib/api";
import { applyThemePref, readThemePref, saveThemePref, THEME_EVENT, type ThemePref } from "../../lib/theme";
import { useLanguage, type Language } from "../../lib/language";
import { pushSupported, subscribeToPush } from "../../lib/push";
import { clearProviderSession, signOutProvider } from "../../lib/session";
import { ProviderShell } from "../components/ProviderShell";

// Styled after the customer app's Settings screen (apps/customer/app/settings/page.tsx and its
// Appearance / Notification / Language settings): page-title heading, grouped home-card sections and
// select-card choices that show selection with a gold ring, never a checkmark.

const APPEARANCE: { pref: ThemePref; label: string; hint: string; icon: typeof Sun }[] = [
  { pref: "system", label: "System", hint: "Follows your device's light or dark setting", icon: Monitor },
  { pref: "light", label: "Light", hint: "Always light", icon: Sun },
  { pref: "dark", label: "Dark", hint: "Always dark", icon: Moon },
];

const LANGUAGES: { code: Language; label: string }[] = [
  { code: "en", label: "English" },
  { code: "lg", label: "Luganda" },
];

function AppearanceSettings() {
  const [pref, setPref] = useState<ThemePref>("system");
  useEffect(() => {
    const sync = () => setPref(readThemePref());
    queueMicrotask(sync);
    window.addEventListener(THEME_EVENT, sync);
    return () => window.removeEventListener(THEME_EVENT, sync);
  }, []);
  const choose = (next: ThemePref) => { setPref(next); saveThemePref(next); applyThemePref(next); };
  return <section className="pv-set-card" aria-labelledby="pv-set-appearance">
    <h2 id="pv-set-appearance" className="pv-set-heading">Appearance</h2>
    <div className="pv-set-grid pv-set-grid--3" role="group" aria-labelledby="pv-set-appearance">
      {APPEARANCE.map(option => {
        const Icon = option.icon;
        return <button key={option.pref} type="button" aria-pressed={pref === option.pref} onClick={() => choose(option.pref)} className="pv-select-card">
          <Icon className="pv-select-card__icon" size={20} strokeWidth={1.75} aria-hidden />
          <span className="pv-select-card__title">{option.label}</span>
        </button>;
      })}
    </div>
    <p className="pv-set-hint">{APPEARANCE.find(option => option.pref === pref)?.hint}</p>
  </section>;
}

function LanguageSettings() {
  const { language, setLanguage } = useLanguage();
  return <section className="pv-set-card" aria-labelledby="pv-set-language">
    <h2 id="pv-set-language" className="pv-set-heading">Language</h2>
    <div className="pv-set-grid pv-set-grid--2" role="group" aria-labelledby="pv-set-language">
      {LANGUAGES.map(option => <button key={option.code} type="button" aria-pressed={language === option.code} onClick={() => setLanguage(option.code)} className="pv-select-card pv-select-card--center">
        <span className="pv-select-card__title">{option.label}</span>
      </button>)}
    </div>
  </section>;
}

type PushState = "unsupported" | "default" | "granted" | "denied";

function readPushState(): PushState {
  if (typeof window === "undefined" || !pushSupported()) return "unsupported";
  return Notification.permission as PushState;
}

function NotificationSettings() {
  const [state, setState] = useState<PushState>("unsupported");
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const next = readPushState();
    setState(next);
    if (next !== "granted") { setSubscribed(false); return; }
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      setSubscribed(!!(await registration?.pushManager.getSubscription()));
    } catch { setSubscribed(false); }
  }, []);
  useEffect(() => { queueMicrotask(() => void refresh()); }, [refresh]);

  async function enable() {
    setBusy(true); setError("");
    try {
      const permission = state === "granted" ? "granted" : await Notification.requestPermission();
      if (permission === "granted" && !(await subscribeToPush())) setError("Notifications are allowed, but this device could not be registered. Please try again.");
      await refresh();
    } finally { setBusy(false); }
  }

  const on = state === "granted" && subscribed;
  const copy: Record<PushState, { title: string; hint: string; Icon: typeof Bell }> = {
    granted: on
      ? { title: "Push notifications are on", hint: "You'll hear about new messages and updates from your workspaces on this device.", Icon: BellRing }
      : { title: "Push notifications are off", hint: "Turn them on to hear about new messages and updates from your workspaces.", Icon: Bell },
    default: { title: "Push notifications are off", hint: "Turn them on to hear about new messages and updates from your workspaces.", Icon: Bell },
    denied: { title: "Notifications are blocked", hint: "Allow notifications for Peebee in your browser or phone settings, then come back.", Icon: BellOff },
    unsupported: { title: "Not available on this device", hint: "Install Peebee Provider to your home screen to get push notifications.", Icon: BellOff },
  };
  const { title, hint, Icon } = copy[state];
  const canEnable = state === "default" || (state === "granted" && !subscribed);

  return <section className="pv-set-card" aria-labelledby="pv-set-notifications">
    <h2 id="pv-set-notifications" className="pv-set-heading">Notifications</h2>
    <div className="pv-set-notify">
      <span className="pv-set-notify-icon"><Icon size={20} strokeWidth={1.9} aria-hidden /></span>
      <span className="pv-set-notify-text">
        <span className="pv-set-notify-title">{title}</span>
        <span className="pv-set-hint">{hint}</span>
      </span>
    </div>
    {error && <p role="alert" className="pv-set-error">{error}</p>}
    {canEnable && <button type="button" onClick={() => void enable()} disabled={busy} className="pv-set-enable">{busy ? "Turning on…" : "Turn on notifications"}</button>}
  </section>;
}

export default function SettingsPage() {
  const router = useRouter();
  const [signedIn, setSignedIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      if (!localStorage.getItem(TOKEN_KEY)) { router.replace("/?next=/settings"); return; }
      setSignedIn(true);
    });
    return () => { active = false; };
  }, [router]);

  const signOut = async () => {
    setBusy(true); setError("");
    try { await signOutProvider(); router.replace("/"); }
    catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) { clearProviderSession(); router.replace("/"); return; }
      setError(cause instanceof Error ? cause.message : "Could not sign out.");
      setBusy(false);
    }
  };

  return <ProviderShell context="Settings" active="settings">
    {/* Desktop: two equal columns (look and language | notifications and sign out). */}
    <main id="main" className="pv-main pv-settings">
      <h1 className="pv-title page-title">Settings</h1>
      <div className="pv-cols-2">
        <div className="pv-col"><AppearanceSettings /><LanguageSettings /></div>
        <div className="pv-col">
          <NotificationSettings />
          {error && <p role="alert" className="pv-alert">{error}</p>}
          <button type="button" className="pv-set-signout" disabled={busy || !signedIn} onClick={() => void signOut()}>
            <LogOut size={20} strokeWidth={1.75} aria-hidden />
            <span>{busy ? "Signing out…" : "Sign out"}</span>
          </button>
        </div>
      </div>
    </main>
  </ProviderShell>;
}
