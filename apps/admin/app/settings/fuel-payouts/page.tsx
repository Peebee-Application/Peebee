"use client";

import { hasPermission } from "@peebee/shared";
import { useEffect, useState, type FormEvent } from "react";
import { SettingsPageShell } from "../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

type Withdrawal = Awaited<ReturnType<typeof api.adminFuelWithdrawals>>["withdrawals"][number];
type Outcome = "complete" | "fail";

function destination(row: Withdrawal) {
  try {
    const details = typeof row.destination_details === "string"
      ? JSON.parse(row.destination_details) as Exclude<Withdrawal["destination_details"], string>
      : row.destination_details;
    return [details.accountName, details.network ?? details.bankName, details.phone ?? details.accountNumber]
      .filter(Boolean).join(" · ");
  } catch {
    return "";
  }
}

async function readQueue() {
  const { settings } = await api.getSettings();
  if (settings.platformEnvironment !== "live") return { live: false, rows: [] };
  const [pending, processing] = await Promise.all([
    api.adminFuelWithdrawals("pending"),
    api.adminFuelWithdrawals("processing"),
  ]);
  const rows = new Map([...pending.withdrawals, ...processing.withdrawals].map((row) => [row.id, row]));
  return { live: true, rows: [...rows.values()].sort((a, b) => a.created_at.localeCompare(b.created_at)) };
}

export default function FuelPayoutsPage() {
  const { user } = useAuth();
  const canManage = hasPermission(user?.adminRole ?? null, "merchant_finance.manage");
  const [queue, setQueue] = useState<Awaited<ReturnType<typeof readQueue>> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ id: string; outcome: Outcome } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!canManage) return;
    let current = true;
    readQueue()
      .then((next) => { if (current) setQueue(next); })
      .catch((err) => { if (current) setError(errorMessage(err)); });
    return () => { current = false; };
  }, [attempt, canManage]);

  function reload() {
    setQueue(null);
    setError(null);
    setSelected(null);
    setAttempt((n) => n + 1);
  }

  async function recordOutcome(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || !queue?.live || !selected || saving) return;
    const evidence = String(new FormData(event.currentTarget).get("evidence") ?? "").trim();
    if (!evidence) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await api.adminRecordFuelWithdrawal(selected.id, selected.outcome, evidence);
      setNotice("Payout outcome recorded.");
      reload();
    } catch (err) {
      setQueue(null);
      setSelected(null);
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return <SettingsPageShell title="Fuel station payouts" loading={canManage && !queue && !error}
    description="Record the outcome of station payouts using the provider reference or failure reason.">
    {!canManage && <p>You need merchant finance access to review fuel payouts.</p>}
    {canManage && notice && <p role="status">{notice}</p>}
    {canManage && error && <div className="home-card space-y-3 p-4">
      <p role="alert">{error}</p>
      <button type="button" onClick={reload} className="admin-btn-gold px-4 py-2">Reload queue</button>
    </div>}
    {canManage && queue && !queue.live && <p>The live payout queue is available when the platform environment is Live.</p>}
    {canManage && queue?.live && (
      <div className="space-y-4">
        <button type="button" disabled={saving} onClick={reload} className="text-sm font-semibold underline">Refresh queue</button>
        {queue.rows.length === 0 && <p>No fuel station payouts are waiting.</p>}
        {queue.rows.map((row) => {
          const payTo = destination(row);
          return <article key={row.id} className="home-card space-y-3 p-4">
            <h2 className="text-base font-bold">{row.outlet_name} · UGX {row.amount_ugx.toLocaleString("en-UG")}</h2>
            <p className="text-sm text-ink-500">{row.reference} · {row.status} · {row.created_at} UTC</p>
            <p className="text-sm">{payTo || "Payout destination details are unavailable."}</p>
            <div className="flex flex-wrap gap-3">
              <button type="button" disabled={saving || !payTo} className="admin-btn-gold px-4 py-2"
                onClick={() => setSelected({ id: row.id, outcome: "complete" })}>Record paid</button>
              <button type="button" disabled={saving} className="px-4 py-2 underline"
                onClick={() => setSelected({ id: row.id, outcome: "fail" })}>Record failure</button>
            </div>
            {selected?.id === row.id && <form key={selected.outcome} onSubmit={recordOutcome} className="space-y-3">
              <label className="grid gap-2">
                {selected.outcome === "complete" ? "Confirmed provider reference" : "Reason for releasing the station balance"}
                <input name="evidence" maxLength={120} required disabled={saving} className="rounded-xl border border-[var(--border-faint)] px-3 py-2" />
              </label>
              <button type="submit" className="admin-btn-gold px-4 py-2" disabled={saving}>
                {saving ? "Saving…" : selected.outcome === "complete" ? "Confirm paid" : "Confirm failure"}
              </button>
            </form>}
          </article>;
        })}
      </div>
    )}
  </SettingsPageShell>;
}
