"use client";

import type { DriverCar, DriverDeals } from "@peebee/shared";
import { CarFront, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AuthImage } from "../../components/AuthImage";
import { DealRentCalendar } from "../../components/DealRentCalendar";
import { DealApplicationHistory } from "../../components/DealApplicationHistory";
import { splitDealRequests } from "../../lib/deal-history";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { describeTerms } from "../../lib/terms";
import { providerHosted } from "@peebee/shared/provider-path";
import { Badge, Button, Card, EmptyState, InfoBox, ListRows, PageHeader, SectionTitle, SkeletonCards } from "@peebee/shared/provider-ui";

export default function FindCarPage() {
  const { me } = useAuth();
  const [cars, setCars] = useState<DriverCar[] | null>(null);
  const [mine, setMine] = useState<DriverDeals | null>(null);
  const [carsUnavailable, setCarsUnavailable] = useState(false);
  const [requestsUnavailable, setRequestsUnavailable] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const loadVersion = useRef(0);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    await Promise.all([
      api.dealsCars().then((c) => { if (version === loadVersion.current) { setCars(c.cars); setCarsUnavailable(false); } }).catch(() => { if (version === loadVersion.current) { setCars(null); setCarsUnavailable(true); } }),
      api.dealsMy().then((m) => { if (version === loadVersion.current) { setMine(m); setRequestsUnavailable(false); } }).catch(() => { if (version === loadVersion.current) { setMine(null); setRequestsUnavailable(true); } }),
    ]);
  }, []);
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 10000);
    return () => { window.clearInterval(timer); loadVersion.current += 1; };
  }, [load]);

  async function act(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    setError("");
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (providerHosted) {
    if (me?.driverStatus !== "approved") return <div className="pz-page"><PageHeader kicker="Car · Driver" title="Find a car" /><EmptyState icon={<CarFront />} title="Become an approved driver first">Once Peebee approves you as a driver, you can ask owners to drive their cars.</EmptyState></div>;
    const { waiting: pending, history } = splitDealRequests(mine?.requests ?? []);
    const connections = mine?.connections ?? [];
    return (
      <div className="pz-page pc-find">
        <PageHeader kicker="Car · Driver" title="Find a car" />
        <p className="pc-landing-lead">Owners set the fee. Apply, and drive once they accept.</p>
        {error && <InfoBox tone="error">{error}</InfoBox>}
        <div className="pv-cols-main-side">
          <div className="pv-col">
            <SectionTitle title="Cars open to drivers" action={cars ? <Badge tone="neutral">{cars.length}</Badge> : undefined} />
            {carsUnavailable ? <InfoBox tone="neutral">Current offers unavailable. <button type="button" onClick={() => void load()} className="font-semibold underline">Refresh</button></InfoBox> : !cars ? <SkeletonCards count={2} label="Loading cars…" /> : cars.length === 0 ? (
              <EmptyState icon={<Search />} title="No cars open right now">Check back later. New cars owners offer to drivers show up here.</EmptyState>
            ) : (
              <div className="pc-cards pc-find-cards">
                {cars.map((car) => (
                  <Card key={car.id} className="pv-card--stack pc-find-card">
                    {car.photos.length > 0 && (
                      <div className="pc-find-photos">
                        {car.photos.slice(0, 3).map((photoId) => <AuthImage key={photoId} vehicleId={car.id} photoId={photoId} className="block aspect-[4/3] w-full rounded-xl object-cover" />)}
                      </div>
                    )}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xl font-bold text-ink">{car.name}</p>
                        <p className="text-ink-500">{car.category}{car.seats ? " · " + car.seats + " seats" : ""} · owner {car.ownerName}</p>
                      </div>
                      {car.applied && <Badge tone="gold">Applied · waiting</Badge>}
                    </div>
                    <p className="text-ink">{describeTerms(car.terms)}</p>
                    {car.notes && <p className="text-ink-500">{car.notes}</p>}
                    {!car.applied && <Button variant="primary" block disabled={busy === car.id} onClick={() => act(car.id, () => api.dealsApply(car.id))}>{busy === car.id ? "Please wait…" : "Apply to drive"}</Button>}
                  </Card>
                ))}
              </div>
            )}
          </div>
          <div className="pv-col">
            <SectionTitle title="Waiting" action={pending.length ? <Badge tone="gold">{pending.length}</Badge> : undefined} />
            {requestsUnavailable ? <InfoBox tone="neutral">Application and connection status unavailable. <button type="button" onClick={() => void load()} className="font-semibold underline">Refresh</button></InfoBox> : mine === null ? <SkeletonCards count={1} label="Loading applications…" /> : pending.length === 0 ? <Card><p className="text-ink-500">No applications waiting for an owner.</p></Card> : (
              <ListRows>
                {pending.map((r) => (
                  <div key={r.id} className="pv-row">
                    <span className="pv-row-text"><strong>{r.car}</strong><small>{r.ownerName}</small><span className="text-sm text-ink-500 whitespace-normal break-words">Submitted terms: {describeTerms(r.terms)}</span></span>
                    <Button variant="ghost" size="sm" disabled={busy === r.id} onClick={() => act(r.id, () => api.dealsWithdraw(r.id))}>Withdraw</Button>
                  </div>
                ))}
              </ListRows>
            )}
            {mine !== null && <DealApplicationHistory records={history} />}
            {connections.length > 0 && (
              <>
                <SectionTitle title="Cars you drive" />
                <ListRows>
                  {connections.map((c) => (
                    <div key={c.assignmentId} className="pv-row"><div className="pv-row-text"><strong>{c.car} · {c.plate}</strong><small>{c.ownCar ? "Your own car" : "Owner " + c.ownerName}</small>{!c.ownCar && c.terms && <span className="text-sm text-ink-500 whitespace-normal break-words">{describeTerms(c.terms)}</span>}{!c.ownCar && c.terms?.feeType === "rent" && <><small>Outstanding rent: UGX {c.rentOwed.toLocaleString("en-UG")}</small><DealRentCalendar calendar={c.rentCalendar} /></>}</div></div>
                  ))}
                </ListRows>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (me?.driverStatus !== "approved") return <p className="px-4 py-5 text-lg text-ink-500">Become an approved driver first.</p>;
  const { waiting: pending, history } = splitDealRequests(mine?.requests ?? []);
  return (
    <div className="space-y-5 px-4 py-5">
      <h1 className="flex items-center gap-2 text-2xl font-black text-ink"><Search className="h-7 w-7 text-gold" aria-hidden /> Find a car</h1>
      <p className="text-lg text-ink-500">Owners set the fee. Apply, and drive once they accept.</p>
      {error && <p className="rounded-xl bg-red-50 p-3 text-lg text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}

      {requestsUnavailable && <p role="status" className="text-base text-ink-500">Application and connection status unavailable. <button type="button" className="underline font-semibold" onClick={() => void load()}>Refresh</button></p>}
      {pending.length > 0 && (
        <section className="home-card space-y-3">
          <h2 className="font-bold">Waiting</h2>
          {pending.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 border-t border-[var(--border-faint)] pt-3 first:border-t-0 first:pt-0">
              <span className="min-w-0 text-lg"><span className="block truncate font-semibold">{r.car}</span><span className="text-base text-ink-500">{r.ownerName}</span><span className="block text-base text-ink-500">Submitted terms: {describeTerms(r.terms)}</span></span>
              <button type="button" disabled={busy === r.id} onClick={() => act(r.id, () => api.dealsWithdraw(r.id))} className="text-base font-bold text-red-600">Withdraw</button>
            </div>
          ))}
        </section>
      )}

      {mine !== null && <DealApplicationHistory records={history} />}
      {mine !== null && mine.connections.length > 0 && (
        <section className="home-card space-y-3">
          <h2 className="text-xl font-bold text-ink">Current connections</h2>
          {mine.connections.map((c) => <div key={c.assignmentId} className="space-y-1 border-t border-[var(--border-faint)] pt-3">
            <p className="text-lg font-semibold text-ink">{c.car} · {c.plate}</p>
            <p className="text-sm text-ink-500">{c.ownCar ? "Your own car" : "Owner " + c.ownerName}</p>
            {!c.ownCar && c.terms && <p className="text-sm text-ink-500">{describeTerms(c.terms)}</p>}
            {!c.ownCar && c.terms?.feeType === "rent" && <><p className="text-sm font-semibold text-ink">Outstanding rent: UGX {c.rentOwed.toLocaleString("en-UG")}</p><DealRentCalendar calendar={c.rentCalendar} /></>}
          </div>)}
        </section>
      )}
      {carsUnavailable && <p role="status" className="text-base text-ink-500">Current offers unavailable. <button type="button" className="underline font-semibold" onClick={() => void load()}>Refresh</button></p>}
      {cars && cars.length === 0 && <p className="text-lg text-ink-500">No cars open right now.</p>}
      {cars?.map((car) => (
        <section key={car.id} className="home-card space-y-2">
          {car.photos.length > 0 && (
            <div className="grid grid-cols-3 gap-2">
              {car.photos.slice(0, 3).map((photoId) => <AuthImage key={photoId} vehicleId={car.id} photoId={photoId} className="block aspect-[4/3] w-full rounded-lg object-cover" />)}
            </div>
          )}
          <p className="text-2xl font-black text-ink">{car.name}</p>
          <p className="text-base text-ink-500">{car.category}{car.seats ? " · " + car.seats + " seats" : ""} · owner {car.ownerName}</p>
          <p className="text-lg text-ink">{describeTerms(car.terms)}</p>
          {car.notes && <p className="text-base text-ink-500">{car.notes}</p>}
          <button
            type="button"
            disabled={busy === car.id || car.applied}
            onClick={() => act(car.id, () => api.dealsApply(car.id))}
            className="min-h-16 w-full rounded-full bg-gold text-xl font-extrabold text-ink-gold disabled:opacity-50"
          >
            {car.applied ? "Applied · waiting" : busy === car.id ? "Please wait…" : "Apply"}
          </button>
        </section>
      ))}
    </div>
  );
}
