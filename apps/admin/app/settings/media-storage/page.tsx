"use client";

import { useEffect, useState } from "react";
import { SettingsPageShell } from "../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../lib/api";

type Overview = Awaited<ReturnType<typeof api.adminCloudinaryMedia>>;
const field = "mt-1 w-full rounded-xl border border-ink/15 bg-[rgb(var(--surface-input))] px-3 py-2 text-sm text-ink";
const button = "min-h-10 rounded-full border border-ink/15 px-4 text-sm font-bold text-ink disabled:opacity-50";

export default function MediaStorageSettingsPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [label, setLabel] = useState("");
  const [cloudName, setCloudName] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [timezone, setTimezone] = useState("Africa/Kampala");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function load() {
    const result = await api.adminCloudinaryMedia();
    setData(result);
    setTimezone(result.rotationTimezone);
  }
  useEffect(() => { let stopped = false; api.adminCloudinaryMedia().then((result) => { if (!stopped) { setData(result); setTimezone(result.rotationTimezone); } }).catch((err) => { if (!stopped) setError(errorMessage(err)); }).finally(() => { if (!stopped) setLoading(false); }); return () => { stopped = true; }; }, []);

  async function run(action: () => Promise<Overview>, success: string) {
    setBusy(true); setError(null); setNote(null);
    try { setData(await action()); setNote(success); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  return <SettingsPageShell title="Media storage" loading={loading}>
    {error && <p role="alert" className="rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-sm text-ink">{error}</p>}
    {note && <p role="status" className="text-sm text-ink">{note}</p>}
    {data && <div className="space-y-5">
      {!data.tableReady && <section className="home-card space-y-2"><h2 className="font-bold text-ink">Setup pending</h2><p className="text-sm text-ink-500">Apply <code>0172_cloudinary_media.sql</code> to the live D1 database before linking accounts. The deploy does not apply migrations.</p></section>}
      {!data.encryptionConfigured && <section className="home-card"><p className="text-sm text-ink">Set the Worker secret <code>CREDENTIALS_ENCRYPTION_KEY</code> before storing Cloudinary credentials. Keys are encrypted at rest and never shown again.</p></section>}
      <section className="home-card space-y-3">
        <h2 className="font-bold text-ink">Daily account rotation</h2>
        <p className="text-sm text-ink-500">New uploads use one enabled Cloudinary account for the whole calendar day, then advance to the next enabled account. Each stored file remains linked to the account that owns it, so tomorrow&apos;s rotation does not break older files.</p>
        <label className="block text-xs font-bold text-ink">Timezone
          <input value={timezone} maxLength={100} onChange={(e) => setTimezone(e.target.value)} className={field} placeholder="Africa/Kampala" />
        </label>
        <p className="text-xs text-ink-500">Use an IANA timezone such as Africa/Kampala or UTC. All enabled accounts rotate in the order they were linked.</p>
        <button type="button" disabled={busy || !data.tableReady} onClick={() => void run(() => api.adminSetCloudinaryRotationTimezone(timezone.trim()), "Rotation timezone saved.")} className="min-h-10 w-full rounded-full bg-gold font-bold text-ink-gold disabled:opacity-50">Save timezone</button>
        <p className="text-sm text-ink">Today&apos;s upload account: <strong>{data.accounts.find((a) => a.id === data.activeAccountId)?.label ?? "No enabled account"}</strong></p>
      </section>
      <section className="home-card space-y-3">
        <h2 className="font-bold text-ink">Link a Cloudinary account</h2>
        <p className="text-sm text-ink-500">Enter the account&apos;s Cloud name, API key and API secret from Cloudinary Console → Settings → API Keys. Peebee verifies the credentials before saving them.</p>
        <label className="block text-xs font-bold text-ink">Account label<input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} className={field} placeholder="Media account 1" /></label>
        <label className="block text-xs font-bold text-ink">Cloud name<input value={cloudName} maxLength={100} onChange={(e) => setCloudName(e.target.value)} className={field} autoComplete="off" /></label>
        <label className="block text-xs font-bold text-ink">API key<input value={apiKey} maxLength={30} onChange={(e) => setApiKey(e.target.value)} className={field} autoComplete="off" inputMode="numeric" /></label>
        <label className="block text-xs font-bold text-ink">API secret<input type="password" value={apiSecret} maxLength={300} onChange={(e) => setApiSecret(e.target.value)} className={field} autoComplete="new-password" spellCheck={false} /></label>
        <button type="button" disabled={busy || !data.tableReady || !data.encryptionConfigured || !label.trim() || !cloudName.trim() || !apiKey.trim() || !apiSecret.trim()} onClick={() => void run(async () => { const result = await api.adminAddCloudinaryAccount({ label: label.trim(), cloudName: cloudName.trim(), apiKey: apiKey.trim(), apiSecret }); setApiKey(""); setApiSecret(""); setLabel(""); setCloudName(""); return result; }, "Cloudinary account verified and linked.")} className="min-h-10 w-full rounded-full bg-gold font-bold text-ink-gold disabled:opacity-50">{busy ? "Verifying…" : "Verify and link account"}</button>
      </section>
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3"><h2 className="font-bold text-ink">Linked accounts ({data.accounts.length})</h2><button type="button" disabled={busy} onClick={() => void run(async () => { await load(); return (await api.adminCloudinaryMedia()); }, "Account list refreshed.")} className={button}>Refresh</button></div>
        {data.accounts.length === 0 && <p className="text-sm text-ink-500">No Cloudinary accounts linked.</p>}
        {data.accounts.map((account) => <article key={account.id} className="home-card space-y-2">
          <p className="font-bold text-ink">{account.label}{account.id === data.activeAccountId ? " · Uploading today" : ""}</p>
          <p className="text-xs text-ink-500">Cloud name: {account.cloudName} · Credentials verified and stored encrypted</p>
          <p className="text-xs text-ink-500">{account.enabled ? "Enabled in daily rotation" : "Paused for new uploads"}</p>
          <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => void run(() => api.adminSetCloudinaryAccountEnabled(account.id, !account.enabled), account.enabled ? "Account paused." : "Account enabled in rotation.")} className={button}>{account.enabled ? "Pause" : "Enable"}</button><button type="button" disabled={busy} onClick={() => { if (window.confirm(`Remove ${account.label}?`)) void run(() => api.adminDeleteCloudinaryAccount(account.id), "Account removed."); }} className={button}>Remove</button></div>
        </article>)}
      </section>
    </div>}
  </SettingsPageShell>;
}
