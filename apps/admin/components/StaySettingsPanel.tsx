"use client";

import { DEFAULT_STAY_SETTINGS, type HostStayListing } from "@peebee/shared";
import { useEffect, useState, type FormEvent } from "react";
import { api, errorMessage } from "../lib/api";
import { Fold } from "./Fold";
import { Switch } from "./ui/Switch";

export function StaySettingsPanel() {
  const [enabled, setEnabled] = useState(DEFAULT_STAY_SETTINGS.catalogueEnabled);
  const [fee, setFee] = useState(String(DEFAULT_STAY_SETTINGS.hostFeeBps / 100));
  const [listings, setListings] = useState<HostStayListing[]>([]);
  const [sandboxCheckoutEnabled, setSandboxCheckoutEnabled] = useState(DEFAULT_STAY_SETTINGS.sandboxCheckoutEnabled);
  const [checkoutHoldMinutes, setCheckoutHoldMinutes] = useState(String(DEFAULT_STAY_SETTINGS.checkoutHoldMinutes));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function loadListings() { setListings((await api.adminStayListings()).listings); }

  useEffect(() => {
    let active = true;
    api.getSettings().then(async ({ settings }) => {
      if (!active) return;
      const stay = settings.stay ?? DEFAULT_STAY_SETTINGS;
      setEnabled(stay.catalogueEnabled);
      setFee(String(stay.hostFeeBps / 100));
      setSandboxCheckoutEnabled(stay.sandboxCheckoutEnabled);
      setCheckoutHoldMinutes(String(stay.checkoutHoldMinutes));
      if (stay.catalogueEnabled) {
        const { listings: data } = await api.adminStayListings();
        if (active) setListings(data);
      }
    }).catch(e => { if (active) setError(errorMessage(e)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      await api.adminUpdateSettings({ stay: { catalogueEnabled: enabled, hostFeeBps: Math.round(Number(fee) * 100), sandboxCheckoutEnabled, checkoutHoldMinutes: Number(checkoutHoldMinutes) } });
      setMessage("Stay settings saved.");
      if (enabled) await loadListings(); else setListings([]);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }

  async function setStatus(listing: HostStayListing) {
    setBusy(true); setError(""); setMessage("");
    try {
      await api.adminSetStayListingStatus(listing.id, listing.status === "draft" ? "published" : "draft");
      await loadListings();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  }

  return <Fold head={<div><h2 className="font-bold">Spaces → Stay</h2><p className="text-xs text-ink-500">Lodging catalogue and host fee defaults. This does not turn on checkout.</p></div>}>
    <form className="space-y-3" onSubmit={save}>
      <label className="flex items-center gap-3 text-sm"><Switch checked={enabled} disabled={busy || loading} onChange={e => setEnabled(e.target.checked)} />Enable Stay catalogue and host drafts</label>
      <label className="block space-y-1 text-sm"><span>Default host fee (%)</span>
        <input type="number" required min={0} max={100} step="0.01" value={fee} disabled={busy || loading} onChange={e => setFee(e.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5" />
      </label>
      <label className="flex items-center gap-3 text-sm"><Switch checked={sandboxCheckoutEnabled} disabled={busy || loading} onChange={e => setSandboxCheckoutEnabled(e.target.checked)} />Enable Stay checkout review in Sandbox only</label>
      <label className="block space-y-1 text-sm"><span>Checkout hold (minutes)</span>
        <input type="number" required min={1} max={60} step={1} value={checkoutHoldMinutes} disabled={busy || loading} onChange={e => setCheckoutHoldMinutes(e.target.value)} className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5" />
      </label>
      <button type="submit" disabled={busy || loading} className="min-h-11 rounded-full bg-gold px-4 text-sm font-bold text-ink-gold disabled:opacity-50">Save Stay settings</button>
    </form>
    {message && <p role="status" className="text-sm">{message}</p>}
    {error && <p role="alert" className="text-sm">{error}</p>}
    {listings.length > 0 && <div className="space-y-2">
      <h3 className="font-bold">Review listings</h3>
      <p className="text-sm text-ink-500">Review the public title and area. When Spaces verification is enabled, complete the property review under Verification and booking before publishing.</p>
      {listings.map(listing => <div key={listing.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-faint)] p-3">
        <span className="text-sm"><strong>{listing.title}</strong> · {listing.area} · {listing.status}</span>
        <button type="button" disabled={busy} onClick={() => void setStatus(listing)} className="min-h-11 rounded-full border border-[var(--border-faint)] px-4 text-sm font-semibold">{listing.status === "draft" ? "Publish" : "Unpublish"}</button>
      </div>)}
    </div>}
  </Fold>;
}
