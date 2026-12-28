"use client";

import type { OwnerDeals } from "@peebee/shared";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../lib/api";
import { agreementStartedLabel, describeTerms } from "../lib/terms";

import { DealRentCalendar } from "./DealRentCalendar";

const ugx = (n: number) => `UGX ${Number(n).toLocaleString("en-UG")}`;

/** On the owner's home: drivers asking for a car, and the drivers currently using their cars. */
export function OwnerDealsPanel() {
  const [data, setData] = useState<OwnerDeals | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    api.dealsOwner().then(setData).catch(() => setData(null));
  }, []);
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 10000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function act(fn: () => Promise<unknown>) {
    setError("");
    try {
      await fn();
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (!data) return null;
  const withDriver = data.vehicles.filter((v) => v.driver);
  // Ended agreements stay visible even after the last active driver leaves.
  return (
    <>
      {error && <p className="rounded-xl bg-red-50 p-3 text-base text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {data.requests.length > 0 && (
        <section className="home-card space-y-3 border-l-4 border-l-gold">
          <h2 className="text-xl font-bold">Drivers asking</h2>
          {data.requests.map((r) => (
            <div key={r.id} className="space-y-2 border-t border-[var(--border-faint)] pt-3 first:border-t-0 first:pt-0">
              <p className="text-lg font-bold text-ink">{r.driverName} <span className="font-normal text-ink-500">· {r.plate}</span></p>
              <p className="text-base text-ink-500">{r.ridesDone} completed ride{r.ridesDone === 1 ? "" : "s"} on Peebee{r.licenceExpiry ? ` · licence to ${r.licenceExpiry}` : ""}</p>
              <p className="text-base text-ink">{describeTerms(r.terms)}</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => act(() => api.dealsDecide(r.id, true))} className="min-h-14 flex-1 rounded-full bg-gold px-3 text-lg font-bold text-ink-gold">Accept</button>
                <button type="button" onClick={() => act(() => api.dealsDecide(r.id, false))} className="min-h-14 rounded-full bg-gold/15 px-5 text-lg font-bold text-ink">Decline</button>
              </div>
            </div>
          ))}
        </section>
      )}
      {withDriver.length > 0 && (
        <section className="home-card space-y-3">
          <h2 className="text-xl font-bold">Drivers on your cars</h2>
          {withDriver.map((v) => (
            <div key={v.id} className="space-y-1 border-t border-[var(--border-faint)] pt-3 first:border-t-0 first:pt-0">
              <p className="text-lg font-bold text-ink">{v.driver!.name} <span className="font-normal text-ink-500">· {v.plate}</span></p>
              <p className="text-base text-ink-500">{describeTerms(v.driver!.deal)}</p>
              {agreementStartedLabel(v.driver!.since) && <p className="text-base text-ink-500">Agreement started: {agreementStartedLabel(v.driver!.since)}</p>}
              {v.driver!.deal?.feeType === "rent" && <p className="text-base text-ink">Outstanding rent: <strong>{ugx(v.driver!.rentOwed)}</strong><span className="block text-ink-500">Reported amount still owed, not the total rent collected.</span></p>}
              {v.driver!.deal?.feeType === "rent" && <DealRentCalendar calendar={v.driver!.rentCalendar} />}
              <button type="button" onClick={() => act(() => api.dealsEnd(v.id))} className="min-h-12 text-base font-bold text-red-600">End this agreement</button>
            </div>
          ))}
        </section>
      )}
      <section className="home-card space-y-3">
        <h2 className="text-xl font-bold">Recently ended agreements</h2>
        <p className="text-sm text-ink-500">Up to 30 recent owner-accepted agreements for your cars in this environment. Stored terms and end dates are not a payment receipt or evidence of financial reconciliation.</p>
        {data.endedAgreements == null ? <p className="text-sm text-ink-500">Recorded agreement history is unavailable.</p> : data.endedAgreements.length === 0 ? <p className="text-sm text-ink-500">No recent ended agreements returned.</p> : data.endedAgreements.map((entry) => (
          <article key={entry.assignmentId} className="space-y-1 border-t border-[var(--border-faint)] pt-3">
            <p className="text-lg font-semibold text-ink">{entry.driverName} · {entry.vehicleName} · {entry.plate}</p>
            <p className="text-sm font-semibold text-ink">Agreement ended</p>
            <p className="text-sm text-ink-500">Started: {agreementStartedLabel(entry.startedAt) ?? "Not recorded"} · Ended: {agreementStartedLabel(entry.endedAt) ?? "Not recorded"}</p>
            <p className="text-base text-ink-500">Stored assignment terms: {describeTerms(entry.terms)}</p>
          </article>
        ))}
      </section>
    </>
  );
}
