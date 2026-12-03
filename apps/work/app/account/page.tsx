"use client";

import Link from "next/link";

import { LogOut, LifeBuoy, ChevronRight, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

export default function AccountPage() {
  const { user, provider, logout, refreshProvider, isOwner } = useAuth();
  const [catalogue, setCatalogue] = useState<{ id: string; name: string; type: string }[]>([]);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const chosen = draft ?? provider?.services.map((s) => s.id) ?? [];

  useEffect(() => {
    if (!isOwner) return;
    api.workProviderServices().then((r) => setCatalogue(r.services)).catch((err) => setError(errorMessage(err)));
  }, [isOwner]);

  async function saveServices() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await api.workProviderUpdate({ serviceIds: chosen });
      await refreshProvider();
      setDraft(null);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!user) return null;
  return (
    <div className="space-y-4">
      <h1 className="flex items-center gap-2 text-2xl font-black text-ink"><UserRound className="h-7 w-7 text-gold" aria-hidden /> Account</h1>
      <section className="home-card space-y-1 p-4">
        <p className="text-lg font-black text-ink">{provider?.companyName || provider?.displayName || user.name}</p>
        <p className="text-base font-medium text-ink-500">{user.phone || user.email}</p>
        {provider && (
          <p className="pt-1 text-base font-medium text-ink-500">
            {provider.kind === "company" ? "Company" : "Individual"} · {provider.status}
            {provider.rating != null ? ` · ★ ${provider.rating.toFixed(1)} (${provider.ratingCount})` : ""} · {provider.jobsCompleted} jobs
          </p>
        )}
      </section>
      {provider && (
        <section className="home-card space-y-3 p-4">
          <p className="text-base font-black uppercase tracking-wider text-ink-500">Services you offer</p>
          {isOwner ? (
            <>
              <p className="text-sm text-ink-500">Add or remove trades, including Mechanic. At least one stays on.</p>
              <div className="space-y-1">
                {(catalogue.length ? catalogue : provider.services).map((s) => {
                  const on = chosen.includes(s.id);
                  return (
                    <label key={s.id} className="flex min-h-12 items-center gap-3 text-lg font-bold text-ink">
                      <input type="checkbox" checked={on} onChange={() => { setSaved(false); setDraft(on ? chosen.filter((id) => id !== s.id) : [...chosen, s.id]); }} />
                      {s.name}
                    </label>
                  );
                })}
              </div>
              {error && <p className="text-base font-bold text-red-600" role="alert">{error}</p>}
              {saved && <p className="text-base font-bold text-green" role="status">Services saved.</p>}
              <button type="button" disabled={busy || chosen.length === 0} onClick={() => void saveServices()} className="min-h-14 w-full rounded-2xl bg-gold text-lg font-black text-ink-gold disabled:opacity-50">{busy ? "Saving…" : "Save services"}</button>
            </>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {provider.services.map((s) => <span key={s.id} className="rounded-full bg-gold/15 px-2.5 py-1 text-sm font-bold text-gold">{s.name}</span>)}
            </div>
          )}
        </section>
      )}
      <Link href="/help" className="home-card flex min-h-16 items-center gap-3 !rounded-2xl text-xl font-bold text-ink">
        <LifeBuoy className="h-7 w-7 text-gold" strokeWidth={1.75} aria-hidden />
        <span className="flex-1">Help &amp; support</span>
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-500/60" strokeWidth={1.75} aria-hidden />
      </Link>
      <button type="button" onClick={logout} className="flex w-full items-center justify-center gap-2 min-h-14 rounded-2xl border border-[var(--border-faint)] text-lg font-black text-ink transition active:scale-[0.98]">
        <LogOut className="h-4 w-4" aria-hidden />Sign out
      </button>
    </div>
  );
}
