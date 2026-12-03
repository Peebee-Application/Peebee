"use client";

import { DEFAULT_CLIENT_READ_TIMEOUT_SECONDS } from "@peebee/shared";
import { useEffect, useState } from "react";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../lib/api";

export default function LoadingSettingsPage() {
  const [seconds, setSeconds] = useState(String(DEFAULT_CLIENT_READ_TIMEOUT_SECONDS));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let active = true;
    api.getSettings().then(({ settings }) => { if (active) setSeconds(String(settings.clientReadTimeoutSeconds ?? DEFAULT_CLIENT_READ_TIMEOUT_SECONDS)); })
      .catch(err => { if (active) setError(errorMessage(err)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(null); setSaved(false);
    try {
      const { settings } = await api.adminUpdateSettings({ clientReadTimeoutSeconds: Number(seconds) });
      setSeconds(String(settings.clientReadTimeoutSeconds ?? DEFAULT_CLIENT_READ_TIMEOUT_SECONDS));
      setSaved(true);
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }
  return <SettingsPageShell title="App loading" loading={loading}>
    <form onSubmit={save} className="space-y-5">
      <section className="home-card space-y-3">
        <label className="block space-y-2 text-sm" htmlFor="readTimeout">
          <span>Customer read timeout (seconds)</span>
          <input id="readTimeout" type="number" min={2} max={120} step={1} required value={seconds} onChange={event => setSeconds(event.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 outline-none focus:border-gold" />
        </label>
        <p className="text-xs text-ink-500">How long the customer app waits for data before showing a saved copy or a retry message. Choose 2–120 seconds. Payments, bookings, and other changes still wait for server confirmation.</p>
      </section>
      <SettingsSaveBar busy={busy} error={error} saved={saved} />
    </form>
  </SettingsPageShell>;
}
