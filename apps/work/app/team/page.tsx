"use client";

import type { WorkStaffMember } from "@peebee/shared";
import { Trash2, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { providerHosted } from "@peebee/shared/provider-path";

export default function TeamPage() {
  const { provider, isOwner } = useAuth();
  const [staff, setStaff] = useState<WorkStaffMember[]>([]);
  const [identifier, setIdentifier] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => api.workStaff().then((r) => setStaff(r.staff)).catch((e) => setError(errorMessage(e))), []);
  useEffect(() => { if (isOwner) load(); }, [isOwner, load]);

  if (!provider || provider.kind !== "company" || !isOwner) return <p className="pv-card pv-empty-state m-4">Teams are for company accounts.</p>;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.workAddStaff(identifier.trim());
      setIdentifier("");
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(userId: string) {
    setError(null);
    try {
      await api.workRemoveStaff(userId);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const members = staff.filter((m) => m.status === "active");
  return (
    <div className={providerHosted ? "pz-page pz-split" : "space-y-4"}>
      {providerHosted
        ? <header className="pz-head"><div><p className="pz-kicker">{provider.companyName || provider.displayName}</p><h1 className="pz-title">Team</h1></div></header>
        : <h1 className="flex items-center gap-2 text-2xl font-black text-ink"><Users className="h-7 w-7 text-gold" aria-hidden /> Team</h1>}
      {error && <div className="pv-alert pz-full !m-0" role="alert">{error}</div>}
      <div className="pz-side pz-col">
        <form onSubmit={add} className="home-card space-y-3 p-5">
          <h2 className="text-lg font-bold">Add a team member</h2>
          <p className="text-sm text-ink-500">Staff see only the jobs you assign. Payouts go to you.</p>
          <label className="block space-y-1">
            <span className="text-sm font-semibold text-ink-500">Their Peebee sign-in (phone or email)</span>
            <input required value={identifier} onChange={(e) => setIdentifier(e.target.value)} className="min-h-14 w-full rounded-2xl px-4 text-lg" />
          </label>
          <button type="submit" disabled={busy} className="min-h-14 w-full rounded-full bg-gold text-lg font-bold text-ink-gold transition active:scale-[0.98] disabled:opacity-50">Add team member</button>
        </form>
      </div>
      <div className="pz-col">
        <p className="pv-label">{members.length} {members.length === 1 ? "person" : "people"}</p>
        <ul className="wk-team-list">
          {members.map((m) => (
            <li key={m.user_id} className="home-card flex items-center justify-between gap-3 !p-4">
              <span className="pv-avatar" aria-hidden>{m.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?"}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-lg font-bold text-ink">{m.name}</p>
                {/* Team members are shown by name and role only, never by phone number. */}
                <p className="text-sm font-medium text-ink-500">{m.role === "owner" ? "Owner" : "Staff"}</p>
              </div>
              {m.role !== "owner" && (
                <button type="button" aria-label={`Remove ${m.name}`} onClick={() => remove(m.user_id)} className="flex h-12 w-12 items-center justify-center rounded-full bg-[rgb(var(--surface-muted))] text-ink-500 transition active:scale-90">
                  <Trash2 className="h-5 w-5" aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
