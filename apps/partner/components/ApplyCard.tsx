"use client";

import { useState } from "react";
import { DatePicker } from "@peebee/shared/date-time-picker";
import { validOptionalLicenceDate } from "../lib/onboarding";
import { api, errorMessage } from "../lib/api";
import { useAuth, type PartnerMode } from "../lib/auth-context";

/** Shown while the person isn't yet an approved owner/driver. */
export function ApplyCard({ mode }: { mode: PartnerMode }) {
  const { me, meReady, refreshMe } = useAuth();
  const status = mode === "owner" ? me?.ownerStatus : me?.driverStatus;
  const [licence, setLicence] = useState("");
  const [hasCar, setHasCar] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const noun = mode === "owner" ? "a car owner" : "a driver";
  async function refreshStatus() {
    setBusy(true);
    setError("");
    try { await refreshMe(); }
    finally { setBusy(false); }
  }
  if (!meReady || !me || !status) return (
    <section className="home-card space-y-3" aria-live="polite">
      <p className="text-xl font-bold text-ink">{!meReady ? "Checking application status…" : "Application status unavailable"}</p>
      {meReady && <><p className="text-base text-ink-500">Refresh to check your existing role before sending another application.</p><button type="button" disabled={busy} onClick={refreshStatus} className="min-h-12 rounded-full bg-gold/15 px-4 text-base font-bold text-ink disabled:opacity-50">{busy ? "Checking…" : "Refresh status"}</button></>}
    </section>
  );
  if (status === "approved") return <section className="home-card"><p className="text-xl font-bold text-ink">Role approved</p><p className="text-base text-ink-500">Your {mode} role has been approved. Each vehicle and its assignment are handled separately.</p></section>;
  if (status === "pending") {
    return (
      <section className="home-card space-y-3" aria-live="polite">
        <p className="text-xl font-bold text-ink">Application received · pending</p>
        <p className="text-base text-ink-500">Your role is not yet approved. Complete any requested document uploads on your dashboard and wait for the independent review.</p>
        <button type="button" disabled={busy} onClick={refreshStatus} className="min-h-12 rounded-full bg-gold/15 px-4 text-base font-bold text-ink disabled:opacity-50">{busy ? "Checking…" : "Refresh status"}</button>
      </section>
    );
  }
  if (status === "suspended") {
    return (
      <section className="home-card">
        <p className="text-xl font-bold text-ink">Account paused</p>
        <p className="text-base text-ink-500">Contact Peebee support. Uploading files or adding a car does not restore role approval.</p>
        <button type="button" disabled={busy} onClick={refreshStatus} className="mt-3 min-h-12 rounded-full bg-gold/15 px-4 text-base font-bold text-ink disabled:opacity-50">{busy ? "Checking…" : "Refresh status"}</button>
      </section>
    );
  }

  async function apply(e: React.FormEvent) {
    e.preventDefault();
    if (busy || (status !== "none" && status !== "rejected")) return;
    if (mode === "driver" && (hasCar === null || !validOptionalLicenceDate(licence))) {
      setError(hasCar === null ? "Choose whether you have a car." : "Choose a valid licence expiry date.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.carApply(mode, mode === "driver" && licence ? licence : undefined, mode === "driver" ? hasCar === false : undefined);
      await refreshMe();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={apply} className="home-card space-y-3">
      <div>
        <p className="text-2xl font-black text-ink">Become {noun}</p>
        <p className="text-base text-ink-500">
          {mode === "owner"
            ? "Apply as an owner. Your role and each car are reviewed separately."
            : "Apply as a driver. Role approval and an approved assigned car are separate steps."}
        </p>
        {status === "rejected" && <p className="mt-1 text-base font-semibold text-red-600">Not approved last time. You can apply again.</p>}
      </div>
      {mode === "driver" && (
        <div role="radiogroup" aria-label="Do you have a car?" className="space-y-2">
          <p className="text-base font-semibold text-ink-500">Do you have a car to drive?</p>
          {[
            [true, "I have a car", "Add it, we check it."],
            [false, "I need a car", "Drive an owner's car."],
          ].map(([value, label, hint]) => (
            <button
              key={String(value)}
              type="button"
              role="radio"
              aria-checked={hasCar === value}
              disabled={busy}
              onClick={() => setHasCar(value as boolean)}
              className="select-card min-h-16 text-left disabled:opacity-50"
            >
              <span className="select-card__title text-lg text-ink">{label as string}</span>
              <span className="select-card__sub !text-base">{hint as string}</span>
            </button>
          ))}
        </div>
      )}
      {mode === "driver" && (
        <div className="space-y-1">
          <label htmlFor="driver-licence-expiry" className="block text-base font-semibold text-ink-500">Driving licence expiry (if available)</label>
          <DatePicker id="driver-licence-expiry" value={licence} onValueChange={setLicence} placeholder="Choose licence expiry" disabled={busy} className="min-h-14 w-full rounded-xl border border-[var(--border-faint)] px-3 text-lg" />
          <p className="text-sm text-ink-500">Use the date printed on your licence. The expiry date is not a document upload or an approval decision.</p>
        </div>
      )}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-lg text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      <button disabled={busy || (mode === "driver" && hasCar === null)} className="min-h-16 w-full rounded-full bg-gold text-xl font-extrabold text-ink-gold disabled:opacity-50">{busy ? "Please wait…" : "Apply"}</button>
    </form>
  );
}
