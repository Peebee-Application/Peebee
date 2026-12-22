"use client";

import { useEffect, useState, type FormEvent } from "react";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../lib/api";

export default function AccountUsernamesPage() {
  const [enabled, setEnabled] = useState(false);
  const [minLength, setMinLength] = useState("");
  const [maxLength, setMaxLength] = useState("");
  const [reserved, setReserved] = useState("");
  const [discoveryEnabled, setDiscoveryEnabled] = useState(false);
  const [minPrefixLength, setMinPrefixLength] = useState("");
  const [resultLimit, setResultLimit] = useState("");
  const [requestsPerMinute, setRequestsPerMinute] = useState("");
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
      setDiscoveryEnabled(settings.discovery.enabled);
      setMinPrefixLength(String(settings.discovery.minPrefixLength));
      setResultLimit(String(settings.discovery.resultLimit));
      setRequestsPerMinute(String(settings.discovery.requestsPerMinute));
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
        discovery: {
          enabled: discoveryEnabled,
          minPrefixLength: Number(minPrefixLength),
          resultLimit: Number(resultLimit),
          requestsPerMinute: Number(requestsPerMinute),
        },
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
      <fieldset disabled={busy} className="home-card space-y-4">
        <h2 className="font-semibold">People search</h2>
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" checked={discoveryEnabled} onChange={event => setDiscoveryEnabled(event.target.checked)} />
          Allow signed-in users to search by username and open profiles
        </label>
        <p className="text-sm text-ink-500">Search and profile pages show usernames and display names. Email addresses and phone numbers stay private.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-sm">Minimum characters for partial matches
            <input className={field} type="number" min={1} max={64} required value={minPrefixLength} onChange={event => setMinPrefixLength(event.target.value)} />
          </label>
          <label className="space-y-1 text-sm">Maximum results
            <input className={field} type="number" min={1} max={50} required value={resultLimit} onChange={event => setResultLimit(event.target.value)} />
          </label>
          <label className="space-y-1 text-sm">Requests per member per minute
            <input className={field} type="number" min={1} max={300} required value={requestsPerMinute} onChange={event => setRequestsPerMinute(event.target.value)} />
          </label>
        </div>
      </fieldset>
      <SettingsSaveBar busy={busy} error={error} saved={saved} />
    </form> : error && <p role="alert">{error}</p>}
  </SettingsPageShell>;
}
