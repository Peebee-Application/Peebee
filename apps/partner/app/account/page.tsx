"use client";

import { providerHosted, providerPath } from "@peebee/shared/provider-path";
import { RedirectToHubAccount } from "@peebee/shared/provider-zone-shell";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { OwnerDeals, OwnerRentalVehicle } from "@peebee/shared";
import { Badge, Card, InfoBox, ListRow, ListRows, PageHeader, SectionTitle, Toggle } from "@peebee/shared/provider-ui";
import { CarFront, ChevronRight, KeyRound, LifeBuoy, Pencil, Users } from "lucide-react";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import StandaloneAccount from "./StandaloneAccount";

export default function AccountPage() {
  const pathname = usePathname();
  // Account lives only on the Provider hub; inside Provider this screen is the Car Business settings at /business.
  if (providerHosted) return pathname === "/business" ? <CarBusinessSettings /> : <RedirectToHubAccount />;
  return <StandaloneAccount />;
}

const ugx = (n: number) => "UGX " + Number(n).toLocaleString("en-UG");
const carName = (v: { make?: string | null; model?: string | null; plate: string }) => [v.make, v.model].filter(Boolean).join(" ") || v.plate;
const statusLabel = (s: string | undefined) => (!s || s === "none" ? "Not applied" : s[0].toUpperCase() + s.slice(1));

/** Car business settings inside Provider: approval status, the per-car switches that stay independent of Online / Offline
 *  (self-drive listing, offering a car to drivers), and help. Name, photo and email live on the Provider profile. */
function CarBusinessSettings() {
  const { me } = useAuth();
  const owner = me?.ownerStatus === "approved";
  const [rentals, setRentals] = useState<OwnerRentalVehicle[] | null>(null);
  const [deals, setDeals] = useState<OwnerDeals | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!owner) { setRentals([]); setDeals({ vehicles: [], requests: [] }); return; }
    api.ownerRentals().then((r) => setRentals(r.vehicles)).catch(() => setRentals([]));
    api.dealsOwner().then(setDeals).catch(() => setDeals({ vehicles: [], requests: [] }));
  }, [owner]);
  useEffect(() => { const t = window.setTimeout(load, 0); return () => window.clearTimeout(t); }, [load]);

  async function setListed(v: OwnerRentalVehicle, active: boolean) {
    if (v.daily_price == null) return;
    setBusy(v.id); setError(null);
    try {
      await api.saveRentalListing(v.id, {
        dailyPrice: v.daily_price, depositAmount: v.deposit_amount ?? 0, notes: v.notes ?? undefined, active,
        hourlyEnabled: v.hourly_enabled == null ? undefined : v.hourly_enabled === 1,
        halfDayEnabled: v.half_day_enabled == null ? undefined : v.half_day_enabled === 1,
        fullDayEnabled: v.full_day_enabled == null ? undefined : v.full_day_enabled === 1,
      });
      setRentals((list) => list?.map((x) => (x.id === v.id ? { ...x, active: active ? 1 : 0 } : x)) ?? list);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(null); }
  }

  async function setOpen(v: OwnerDeals["vehicles"][number], open: boolean) {
    if (!v.terms) return;
    setBusy(v.id); setError(null);
    try {
      await api.dealsSetTerms(v.id, {
        open, feeType: v.terms.feeType,
        ownerSharePercent: v.terms.ownerSharePercent ?? undefined,
        rentAmount: v.terms.rentAmount ?? undefined,
        rentPeriod: v.terms.rentPeriod ?? undefined,
        notes: v.terms.notes ?? undefined,
      });
      setDeals((d) => d ? { ...d, vehicles: d.vehicles.map((x) => (x.id === v.id && x.terms ? { ...x, terms: { ...x.terms, open } } : x)) } : d);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(null); }
  }

  return (
    <div className="pz-page">
      <PageHeader kicker="Car" title="Business settings" />
      <div className="pv-cols-main-side">
        <div className="pv-col">
          <SectionTitle title="Your Car roles" />
          <ListRows>
            <div className="pv-row">
              <span className="pv-well"><CarFront size={20} aria-hidden /></span>
              <span className="pv-row-text"><strong>Owner</strong><small>{me ? me.vehicles.length + (me.vehicles.length === 1 ? " car" : " cars") : ""}</small></span>
              <Badge tone={me?.ownerStatus === "approved" ? "green" : "neutral"}>{statusLabel(me?.ownerStatus)}</Badge>
            </div>
            <div className="pv-row">
              <span className="pv-well"><Users size={20} aria-hidden /></span>
              <span className="pv-row-text"><strong>Driver</strong><small>{me?.driverStatus === "approved" ? (me.online ? "Online for ride requests" : "Offline") : "Ride requests need driver approval"}</small></span>
              <Badge tone={me?.driverStatus === "approved" ? "green" : "neutral"}>{statusLabel(me?.driverStatus)}</Badge>
            </div>
          </ListRows>

          {owner && (
            <>
              <SectionTitle title="Self-drive listings" action={<Link href="/rentals" className="pv-link">Rentals</Link>} />
              {rentals === null ? <Card><p className="text-ink-500">Loading…</p></Card> : rentals.length === 0 ? (
                <Card><p className="text-ink-500">No approved cars yet.</p></Card>
              ) : (
                <ListRows>
                  {rentals.map((v) => {
                    const listed = v.daily_price != null && v.active === 1;
                    return (
                      <div key={v.id} className="pv-row">
                        <span className="pv-well"><KeyRound size={20} aria-hidden /></span>
                        <span className="pv-row-text"><strong>{carName(v)} · {v.plate}</strong><small>{v.daily_price == null ? "Not listed for hire yet. Set a daily price in Rentals." : listed ? "Listed at " + ugx(v.daily_price) + "/day" : "Listing paused"}</small></span>
                        <Toggle checked={listed} disabled={v.daily_price == null || busy === v.id} onChange={(next) => void setListed(v, next)} label={"Listed for self-drive hire: " + v.plate} />
                      </div>
                    );
                  })}
                </ListRows>
              )}
              <p className="text-ink-500" style={{ fontSize: 14 }}>Separate from Online / Offline. A paused listing takes no new self-drive bookings; current rentals carry on.</p>
            </>
          )}
          {error && <InfoBox tone="error">{error}</InfoBox>}
        </div>

        <div className="pv-col">
          {owner && (
            <>
              <SectionTitle title="Cars offered to drivers" action={<Link href="/vehicles" className="pv-link">Vehicles</Link>} />
              {deals === null ? <Card><p className="text-ink-500">Loading…</p></Card> : deals.vehicles.length === 0 ? (
                <Card><p className="text-ink-500">No cars yet.</p></Card>
              ) : (
                <ListRows>
                  {deals.vehicles.map((v) => {
                    const open = v.terms?.open === true;
                    return (
                      <div key={v.id} className="pv-row">
                        <span className="pv-well"><CarFront size={20} aria-hidden /></span>
                        <span className="pv-row-text"><strong>{v.name || v.plate}</strong><small>{v.driver ? "Driven by " + v.driver.name : !v.terms ? "Set terms in Vehicles to offer it" : open ? "Open to driver requests" : "Closed to drivers"}</small></span>
                        <Toggle checked={open} disabled={!v.terms || busy === v.id} onChange={(next) => void setOpen(v, next)} label={"Offered to drivers: " + v.plate} />
                      </div>
                    );
                  })}
                </ListRows>
              )}
              <p className="text-ink-500" style={{ fontSize: 14 }}>Separate from Online / Offline. Closing a car to drivers keeps its current driver.</p>
            </>
          )}
          <SectionTitle title="Profile" />
          <ListRows>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Provider root profile. */}
            <a href={providerPath("/?tab=account") + "#car"} className="pv-row">
              <span className="pv-well"><Pencil size={18} aria-hidden /></span>
              <span className="pv-row-text"><strong>Car details on your profile</strong><small>Roles, cars and availability</small></span>
              <ChevronRight size={18} aria-hidden />
            </a>
          </ListRows>
          <ListRows>
            <ListRow href="/help" icon={<LifeBuoy />} title="Help & support" chevron />
          </ListRows>
        </div>
      </div>
    </div>
  );
}
