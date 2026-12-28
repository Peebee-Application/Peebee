"use client";

import { observeNotificationSnapshot } from "@peebee/shared";

import { VIP_EXTRA_LABELS, ambulanceRequestedScope, type CarDriverJob } from "@peebee/shared";
import { MapPin, Power, Route } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { providerHosted } from "@peebee/shared/provider-path";
import { PageHeader } from "@peebee/shared/provider-ui";
import { useAuth } from "../../lib/auth-context";

const ugx = (n: number) => `UGX ${Number(n).toLocaleString("en-UG")}`;

export default function JobsPage() {
  const { me, mode } = useAuth();
  const [jobs, setJobs] = useState<CarDriverJob[]>([]);
  const [filter, setFilter] = useState<"all" | "cargo" | "rides">("all");
  const [bids, setBids] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api.carDriverJobs().then((r) => {
      observeNotificationSnapshot("car-jobs", r.jobs.map((job) => job.id));
      setJobs(r.jobs);
    }).catch((err) => setError(errorMessage(err)));
  }, []);
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 6000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function apply(job: CarDriverJob) {
    const raw = bids[job.id];
    setBusyId(job.id);
    setError("");
    try {
      await api.carDriverApply(job.id, raw ? Number(raw) : undefined);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function claim(job: CarDriverJob) {
    setBusyId(job.id);
    setError("");
    try {
      await api.carDriverClaim(job.id);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  if (mode !== "driver") {
    return <p className="px-4 py-5 text-lg text-ink-500">Switch to Driver to see ride requests.</p>;
  }
  return (
    <div className={providerHosted ? "pz-page pc-jobs" : "space-y-4 px-4 py-5"}>
      {providerHosted ? <PageHeader kicker="Car · Driver" title="Requests" /> : <h1 className="flex items-center gap-2 text-2xl font-black text-ink"><Route className="h-7 w-7 text-gold" aria-hidden /> Requests</h1>}
      {!me?.online && (
        <Link href={providerHosted ? "/dashboard" : "/"} className="home-card flex min-h-16 items-center gap-3 text-xl font-bold text-gold">
          <Power className="h-6 w-6" aria-hidden /> You&apos;re offline. Go online
        </Link>
      )}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-base text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      <div className="flex gap-2" role="tablist" aria-label="Filter requests">
        {([["all", "All"], ["cargo", "Move / Cargo"], ["rides", "Rides"]] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            onClick={() => setFilter(id)}
            className={`min-h-10 rounded-full px-4 text-sm font-bold ${filter === id ? "bg-gold text-ink-gold" : "bg-gold/15 text-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {me?.online && jobs.filter((j) => filter === "all" || (filter === "cargo" ? j.categoryKind === "cargo" : j.categoryKind !== "cargo")).length === 0 && (
        <div className="home-card space-y-2 py-10 text-center">
          <Route className="mx-auto h-10 w-10 text-ink-500/40" aria-hidden />
          <p className="text-lg text-ink-500">Nothing nearby yet</p>
        </div>
      )}
      {jobs.filter((j) => filter === "all" || (filter === "cargo" ? j.categoryKind === "cargo" : j.categoryKind !== "cargo")).map((job) => (
        <section key={job.id} className="home-card space-y-3">
          <div className="flex items-start justify-between gap-3">
            <p className="min-w-0 break-words text-xl font-bold text-ink">{job.destinationAddress ?? "Destination"}</p>
            <strong className="shrink-0 text-2xl font-black tabular-nums text-ink">{ugx(job.fare)}</strong>
          </div>
          <p className="text-lg text-ink-500">
            <MapPin className="mr-1 inline h-5 w-5 text-gold" aria-hidden />
            {job.pickupAddress ?? "Pickup"}
          </p>
          <p className="text-lg text-ink-500">
            {job.distanceKm != null ? `${job.distanceKm.toFixed(1)} km` : ""}
            {job.pickupDistanceKm != null ? ` · ${job.pickupDistanceKm} km away` : ""}
            {job.scheduledFor ? ` · ${new Date(job.scheduledFor).toLocaleString("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" })} EAT` : ""}
          </p>
          {job.scheduledFor && job.categoryKind === "passenger" && <p className="text-sm text-ink-500">Requested pickup time. Review your availability before applying; matching is not confirmed arrival.</p>}
          {job.categoryKind === "ambulance" && <section aria-label="Ambulance transport request" className="space-y-1 rounded-xl bg-red-50 p-3 text-red-700 dark:bg-red-950/40 dark:text-red-300">
            <p className="text-base font-bold">Ambulance transport request</p>
            <p className="text-sm font-semibold">{ambulanceRequestedScope(job.requestedCategoryName)}</p>
            <p className="text-sm">This is a requested category, not verified clinical capability. Accept only through your approved operating procedure after confirming the operator, crew and equipment are appropriate for the requested service.</p>
          </section>}
          {job.categoryKind === "luxury" && <p className="text-base font-bold text-gold">Luxury{job.hireHours ? ` · hired ${job.hireHours} h` : ""}</p>}
          {job.categoryKind === "cargo" && (
            <div className="rounded-xl bg-gold/10 p-3 text-sm space-y-1">
              <p className="font-bold text-ink">
                Move / Freight{job.moveSummary ? ` · ${job.moveSummary.declaredWeightKg} kg` : ""}{job.moveSummary?.packageCount ? ` · ${job.moveSummary.packageCount} pcs` : ""}{job.moveSummary?.fragile ? " · Fragile" : ""}
              </p>
              {job.moveSummary && (
                <p className="text-ink-500">
                  {job.moveSummary.helpersAccepted > 0 ? `${job.moveSummary.helpersAccepted} helper${job.moveSummary.helpersAccepted === 1 ? "" : "s"} (${ugx(job.moveSummary.helperFare)})` : "No helpers contracted"}
                  {job.moveSummary.accessFare > 0 ? ` · Access ${ugx(job.moveSummary.accessFare)}` : ""}
                  {` · Est. ${job.moveSummary.estimatedDurationMinutes} min`}
                </p>
              )}
            </div>
          )}
          {job.vipScope && <div className="space-y-1 text-sm text-ink">
            <p>{job.vipScope.passengers} passengers · {job.vipScope.luggage} luggage pieces{job.vipScope.wheelchairAccessible ? " · wheelchair-accessible vehicle required" : ""}</p>
            {job.vipScope.estimatedEndAt && <p>Estimated service end {new Date(job.vipScope.estimatedEndAt).toLocaleString("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" })} EAT</p>}
            {job.vipScope.extras.map((extra) => <p key={extra.kind}>{VIP_EXTRA_LABELS[extra.kind]} × {extra.quantity}</p>)}
          </div>}
          {job.serviceTier && <p className="text-base font-bold text-gold">{job.serviceTier === "xl" ? "XL" : job.serviceTier === "comfort" ? "Comfort" : "Convenient"}</p>}
          {job.tripNote && <p className="text-lg text-ink">{job.tripNote}</p>}
          {job.matchingMode === "customer_selects" ? (
            <>
              {job.bidding && !job.applied && (
                <input
                  inputMode="numeric"
                  value={bids[job.id] ?? ""}
                  onChange={(e) => setBids((b) => ({ ...b, [job.id]: e.target.value.replace(/\D/g, "") }))}
                  placeholder={`Your price (${Math.round((job.bidding.min ?? 0) / 1000)}k–${Math.round((job.bidding.max ?? 0) / 1000)}k)`}
                  aria-label="Your price"
                  className="min-h-14 w-full rounded-xl border border-[var(--border-faint)] px-3 text-lg"
                />
              )}
              <button
                disabled={busyId === job.id || job.applied}
                onClick={() => apply(job)}
                className="min-h-16 w-full rounded-full bg-gold text-xl font-extrabold text-ink-gold disabled:opacity-50"
              >
                {job.applied ? "Applied · waiting" : busyId === job.id ? "Please wait…" : bids[job.id] ? "Apply with my price" : job.categoryKind === "cargo" ? "Apply for Move job" : "Apply"}
              </button>
            </>
          ) : (
            <>
            <button
              disabled={busyId === job.id}
              onClick={() => claim(job)}
              className="min-h-16 w-full rounded-full bg-gold text-xl font-extrabold text-ink-gold disabled:opacity-50"
            >
              {busyId === job.id ? "Accepting…" : job.categoryKind === "ambulance" ? "Accept transport request" : job.categoryKind === "cargo" ? "Accept Move job" : job.vipScope ? "Accept scope and reserve vehicle" : "Accept ride"}
            </button>
            {job.vipScope && <button type="button" className="min-h-12 w-full rounded-full bg-gold/15 font-bold text-ink" disabled={busyId === job.id} onClick={async () => {
              setBusyId(job.id);
              try { await api.declineVipRequest(job.id); setJobs((jobs) => jobs.filter((item) => item.id !== job.id)); }
              catch (err) { setError(errorMessage(err)); }
              finally { setBusyId(null); }
            }}>Decline request</button>}
            </>
          )}
        </section>
      ))}
    </div>
  );
}
