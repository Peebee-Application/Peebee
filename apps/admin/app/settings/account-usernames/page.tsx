"use client";

import { useEffect, useState, type FormEvent } from "react";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../lib/api";

export default function AccountUsernamesPage() {
  const [enabled, setEnabled] = useState(false);
  const [minLength, setMinLength] = useState("");
  const [maxLength, setMaxLength] = useState("");
  const [reserved, setReserved] = useState("");
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.adminAccountUsernamePolicy().then(({ settings }) => {
      if (!active) return;
      setEnabled(settings.enabled);
      setMinLength(String(settings.minLength));
      setMaxLength(String(settings.maxLength));
      setReserved(settings.reserved.join("\n"));
      setLoaded(true);
    }).catch(cause => { if (active) setError(errorMessage(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setSaved(false);
    setError(null);
    try {
      const { settings } = await api.adminSetAccountUsernamePolicy({
        enabled, minLength: Number(minLength), maxLength: Number(maxLength),
        reserved: reserved.split(/[\n,]+/).map(value => value.trim()).filter(Boolean),
      });
      setReserved(settings.reserved.join("\n"));
      setSaved(true);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const field = "w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 outline-none focus:border-gold";
  return <SettingsPageShell title="Account usernames" loading={loading}>
    {loaded ? <form className="space-y-5" onSubmit={save}>
      <fieldset disabled={busy} className="home-card space-y-4">
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />
          Allow users to claim and change usernames
        </label>
        <p className="text-sm text-ink-500">Apply the username migration before enabling claims. Existing usernames stay visible if editing is disabled.</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1 text-sm">Minimum length
            <input className={field} type="number" min={1} max={64} required value={minLength} onChange={event => setMinLength(event.target.value)} />
          </label>
          <label className="space-y-1 text-sm">Maximum length
            <input className={field} type="number" min={1} max={64} required value={maxLength} onChange={event => setMaxLength(event.target.value)} />
          </label>
        </div>
        <label className="block space-y-1 text-sm">Reserved usernames, one per line
          <textarea className={field} rows={6} value={reserved} onChange={event => setReserved(event.target.value)} />
        </label>
        <p className="text-sm text-ink-500">Length and reserved-name rules apply to future claims and changes.</p>
      </fieldset>
      <SettingsSaveBar busy={busy} error={error} saved={saved} />
    </form> : error && <p role="alert">{error}</p>}
  </SettingsPageShell>;
}
