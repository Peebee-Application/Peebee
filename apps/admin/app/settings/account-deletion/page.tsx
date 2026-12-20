"use client";

import { useEffect, useState } from "react";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../lib/api";

export default function AccountDeletionSettingsPage() {
  const [enabled, setEnabled] = useState(true);
  const [maxBalance, setMaxBalance] = useState("0");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let active = true;
    api.getSettings().then(({ settings }) => {
      if (!active) return;
      setEnabled(settings.accountDeletionEnabled ?? true);
      setMaxBalance(String(settings.accountDeletionMaxWalletBalance ?? 0));
    }).catch(err => { if (active) setError(errorMessage(err)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(null); setSaved(false);
    try {
      const { settings } = await api.adminUpdateSettings({ accountDeletionEnabled: enabled, accountDeletionMaxWalletBalance: Number(maxBalance) });
      setEnabled(settings.accountDeletionEnabled ?? true);
      setMaxBalance(String(settings.accountDeletionMaxWalletBalance ?? 0));
      setSaved(true);
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }
  return <SettingsPageShell title="Account deletion" loading={loading}>
    <form onSubmit={save} className="space-y-5">
      <section className="home-card space-y-3">
        <label className="flex items-center gap-3 text-sm" htmlFor="deletionEnabled">
          <input id="deletionEnabled" type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />
          <span>Customers can delete their own account in the app</span>
        </label>
        <p className="text-xs text-ink-500">Google Play requires this. Turning it off hides the option and refuses requests; customers then have to contact support. Deleting wipes the name, phone, email, photo, saved places and devices, and ends every sign-in. Orders and payment records are kept without personal details.</p>
      </section>
      <section className="home-card space-y-3">
        <label className="block space-y-2 text-sm" htmlFor="deletionMaxBalance">
          <span>Refuse deletion while the wallet holds more than (UGX)</span>
          <input id="deletionMaxBalance" type="number" min={0} max={100000000} step={1} required value={maxBalance} onChange={event => setMaxBalance(event.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 outline-none focus:border-gold" />
        </label>
        <p className="text-xs text-ink-500">0 means the wallet must be empty. Customers with an order in progress are always refused until it finishes.</p>
      </section>
      <SettingsSaveBar busy={busy} error={error} saved={saved} />
    </form>
  </SettingsPageShell>;
}
