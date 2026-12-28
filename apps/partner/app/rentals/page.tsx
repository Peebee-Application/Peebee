"use client";

import type { OwnerRentalVehicle, Rental, RentalExtension, RentalInspection } from "@peebee/shared";
import { CarFront, KeyRound } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { TabBar } from "../../components/TabBar";
import { providerHosted } from "@peebee/shared/provider-path";
import { PageHeader } from "@peebee/shared/provider-ui";
import { reviewedReturnInput } from "../../lib/selfdrive-return-review";
import { InspectionWalkaroundModal } from "../../components/InspectionWalkaroundModal";

const ugx = (n: number | null) => `UGX ${Number(n ?? 0).toLocaleString("en-UG")}`;
const field = "min-h-14 w-full rounded-xl border border-[var(--border-faint)] px-3 text-lg";
const when = (iso: string) => new Date(iso).toLocaleString("en-UG", { dateStyle: "medium", timeStyle: "short" });
const suggestedDayRate = (make: string | null, model: string | null) => {
  const name = `${make ?? ""} ${model ?? ""}`.toLowerCase();
  return name.includes("hiace") ? 200_000 : name.includes("noah") ? 150_000 : name.includes("corolla") || name.includes("saloon") || name.includes("sedan") ? 100_000 : 180_000;
};

export default function RentalsPage() {
  const { me, mode } = useAuth();
  const [vehicles, setVehicles] = useState<OwnerRentalVehicle[]>([]);
  const [rentals, setRentals] = useState<Rental[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [draft, setDraft] = useState<Record<string, { price: string; deposit: string; hourly: boolean; halfDay: boolean; fullDay: boolean; insuranceExpiresOn: string; roadworthyExpiresOn: string }>>({});
  const [physicalReturn, setPhysicalReturn] = useState<Record<string, boolean>>({});
  const [disputeReasons, setDisputeReasons] = useState<Record<string, string>>({});
  const [returnBusy, setReturnBusy] = useState<string | null>(null);
  const returnPending = useRef(false);
  const [claims, setClaims] = useState<Record<string, string>>({});
  const [pins, setPins] = useState<Record<string, string>>({});
  const [extensions, setExtensions] = useState<Record<string, RentalExtension[]>>({});
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"rentals" | "cars">("rentals");
  const [now, setNow] = useState(Date.now());
  const [inspectionModal, setInspectionModal] = useState<{
    rentalId: string;
    plate?: string | null;
    renterName?: string | null;
    phase: "pickup" | "return";
    readOnly?: boolean;
    existing?: RentalInspection | null;
    comparison?: RentalInspection | null;
  } | null>(null);

  const openInspection = async (r: Rental, phase: "pickup" | "return", evidence: "own" | "renter" = "own") => {
    try {
      const res = await api.getRentalInspections(r.id);
      const all = res.allInspections ?? [res.pickup, res.return].filter((i): i is RentalInspection => Boolean(i));
      const role = evidence === "own" ? "owner" : "renter";
      const existing = [...all].reverse().find((i) => i.phase === phase && i.inspector_role === role) ?? null;
      if (evidence === "renter" && !existing) throw new Error("The renter has not uploaded separate inspection evidence yet.");
      const comparison = phase === "return" ? [...all].reverse().find((i) => i.phase === "pickup" && i.inspector_role === role) ?? null : null;
      setInspectionModal({
        rentalId: r.id,
        plate: r.plate,
        renterName: r.renter_name,
        phase,
        existing,
        comparison,
        readOnly: r.status === "completed" || evidence === "renter",
      });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const load = useCallback(() => {
    api.ownerRentals().then((r) => {
      setVehicles(r.vehicles);
      setRentals(r.rentals);
      setUnavailable(false);
      for (const rental of r.rentals.filter((x) => x.status === "active")) {
        api.getRentalExtensions(rental.id)
          .then((res) => setExtensions((prev) => ({ ...prev, [rental.id]: res.extensions })))
          .catch(() => undefined);
      }
    }).catch(() => setUnavailable(true));
  }, []);
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 10000);
    const clock = window.setInterval(() => setNow(Date.now()), 30000);
    return () => { window.clearInterval(timer); window.clearInterval(clock); };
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

  async function submitReturn(r: Rental, disputed: boolean) {
    if (returnPending.current || r.status !== "active") return;
    const review = reviewedReturnInput({ disputed, reason: disputeReasons[r.id] ?? "", claim: claims[r.id] ?? "", deposit: r.deposit_amount, pin: pins[`r_${r.id}`] ?? "", physicalReturn: physicalReturn[r.id] === true });
    if (!review) return;
    returnPending.current = true;
    setReturnBusy(r.id);
    setError("");
    try {
      await api.returnRental(r.id, review.claim, review.options);
      setPhysicalReturn((p) => ({ ...p, [r.id]: false }));
      setPins((p) => ({ ...p, [`r_${r.id}`]: "" }));
      load();
    } catch (err) { setError(errorMessage(err)); }
    finally { returnPending.current = false; setReturnBusy(null); }
  }

  async function confirmDisputedCustody(r: Rental) {
    if (returnPending.current || r.status !== "disputed" || !physicalReturn[r.id]) return;
    returnPending.current = true; setReturnBusy(r.id); setError("");
    try {
      await api.confirmRentalPhysicalReturn(r.id);
      setPhysicalReturn((p) => ({ ...p, [r.id]: false }));
      load();
    } catch (err) { setError(errorMessage(err)); }
    finally { returnPending.current = false; setReturnBusy(null); }
  }

  if (mode !== "owner") return <p className="px-4 py-5 text-lg text-ink-500">Switch to Owner (top right) to manage rentals.</p>;
  if (me?.ownerStatus !== "approved") return <p className="px-4 py-5 text-lg text-ink-500">Become an approved owner first (Home).</p>;
  if (unavailable) return <p className="px-4 py-5 text-lg text-ink-500">Self-drive hire isn&apos;t available right now.</p>;

  return (
    <div className={providerHosted ? "pz-page pc-rentals" : "space-y-5 px-4 py-5"}>
      {providerHosted && <PageHeader kicker="Car · Owner" title="Rentals" />}
      <TabBar label="Rentals" active={tab} onChange={setTab} tabs={[{ id: "rentals", label: "Rentals", icon: KeyRound, count: rentals.filter((r) => r.status === "requested").length }, { id: "cars", label: "My cars", icon: CarFront }]} />
      {error && <p className="rounded-xl bg-red-50 p-3 text-lg text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}

      {tab === "cars" && vehicles.length === 0 && <p className="text-lg text-ink-500">Once a car is approved you can offer it for hire here.</p>}
      {tab === "cars" && vehicles.map((v) => {
        const d = draft[v.id] ?? { price: String(v.daily_price ?? v.standard_daily_price ?? suggestedDayRate(v.make, v.model)), deposit: v.deposit_amount != null ? String(v.deposit_amount) : "", hourly: v.hourly_enabled !== 0, halfDay: v.half_day_enabled !== 0, fullDay: v.full_day_enabled !== 0, insuranceExpiresOn: v.insurance_expires_on ?? "", roadworthyExpiresOn: v.roadworthy_expires_on ?? "" };
        const set = (patch: Partial<typeof d>) => setDraft((x) => ({ ...x, [v.id]: { ...d, ...patch } }));
        return (
          <section key={v.id} className="home-card space-y-3">
            <p className="font-bold text-ink">{v.plate} <span className="font-normal text-ink-500">· {[v.make, v.model].filter(Boolean).join(" ")}</span></p>
            <p className="text-base text-ink-500">{v.service_class === "comfort" ? "Comfort" : "Convenient"}{v.condition_grade ? ` · ${v.condition_grade} condition` : ""}{v.seat_capacity ? ` · ${v.seat_capacity} seats` : ""}{v.standard_daily_price ? ` · reference ${ugx(v.standard_daily_price)}/day` : ""}</p>
            <p className="text-base text-ink-500">{v.daily_price ? (v.active ? `Listed at ${ugx(v.daily_price)}/day` : "Listing paused") : "Not listed for hire"}</p>
            <div className="grid grid-cols-2 gap-3">
              <input inputMode="numeric" value={d.price} onChange={(e) => set({ price: e.target.value.replace(/\D/g, "") })} placeholder="Price per day (UGX)" className={field} />
              <input inputMode="numeric" value={d.deposit} onChange={(e) => set({ deposit: e.target.value.replace(/\D/g, "") })} placeholder="Deposit (UGX)" className={field} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-xs font-semibold text-ink-500">Insurance expiry<input type="date" value={d.insuranceExpiresOn} onChange={(e) => set({ insuranceExpiresOn: e.target.value })} className={field} /></label>
              <label className="space-y-1 text-xs font-semibold text-ink-500">Roadworthy expiry<input type="date" value={d.roadworthyExpiresOn} onChange={(e) => set({ roadworthyExpiresOn: e.target.value })} className={field} /></label>
            </div>
            <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
              <p className="text-base font-semibold text-ink-500">Options</p>
              <label className="flex items-center gap-2 text-lg text-ink"><input type="checkbox" checked={d.hourly} onChange={(e) => set({ hourly: e.target.checked })} />Hourly · {ugx(Math.round((Number(d.price) || 0) * 1.2 / 24))}/hour</label>
              <label className="flex items-center gap-2 text-lg text-ink"><input type="checkbox" checked={d.halfDay} onChange={(e) => set({ halfDay: e.target.checked })} />Half-day · 6 hours · {ugx(Math.round((Number(d.price) || 0) * 0.6))}</label>
              <label className="flex items-center gap-2 text-lg text-ink"><input type="checkbox" checked={d.fullDay} onChange={(e) => set({ fullDay: e.target.checked })} />Full day · 24 hours · {ugx(Number(d.price) || 0)}</label>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!d.price || (!d.hourly && !d.halfDay && !d.fullDay)}
                onClick={() => act(() => api.saveRentalListing(v.id, { dailyPrice: Number(d.price), depositAmount: Number(d.deposit) || 0, active: true, hourlyEnabled: d.hourly, halfDayEnabled: d.halfDay, fullDayEnabled: d.fullDay, ...(d.insuranceExpiresOn ? { insuranceExpiresOn: d.insuranceExpiresOn } : {}), ...(d.roadworthyExpiresOn ? { roadworthyExpiresOn: d.roadworthyExpiresOn } : {}) }))}
                className="min-h-14 flex-1 rounded-full bg-gold px-3 text-lg font-extrabold text-ink-gold disabled:opacity-50"
              >
                {v.daily_price ? "Update" : "List for hire"}
              </button>
              {v.daily_price != null && v.active === 1 && (
                <button type="button" onClick={() => act(() => api.saveRentalListing(v.id, { dailyPrice: v.daily_price!, depositAmount: v.deposit_amount ?? 0, active: false, hourlyEnabled: d.hourly, halfDayEnabled: d.halfDay, fullDayEnabled: d.fullDay }))} className="min-h-14 rounded-full bg-gold/15 px-4 text-lg font-bold text-ink">Pause</button>
              )}
            </div>
          </section>
        );
      })}

      {tab === "rentals" && rentals.length === 0 && <p className="text-lg text-ink-500">None yet</p>}
      {tab === "rentals" && rentals.map((r) => (
        <section key={r.id} className="home-card space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1 basis-full">
              <p className="text-2xl font-black text-ink">{r.plate}</p>
              <p className="text-lg text-ink">{r.renter_name} · <span className="capitalize text-ink-500">{r.status}</span></p>
              <p className="text-base text-ink-500">{when(r.starts_at)} → {when(r.ends_at)}</p>
            </div>
            {r.deposit_status && !r.settlement_pending && (
              <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm font-bold ${
                r.deposit_status === "held"
                  ? "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                  : r.deposit_status === "released"
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : "bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300"
              }`}>
                Deposit {r.deposit_status === "held" ? "in escrow" : r.deposit_status.replace("_", " ")}
              </span>
            )}
          </div>
          {r.status === "active" && r.handed_over_at && <p className="text-base font-semibold text-ink">Timer: {Math.max(0, Math.floor((now - new Date(r.handed_over_at).getTime()) / 3_600_000))} hours elapsed since handover {when(r.handed_over_at)}. Due {when(r.ends_at)}; configured grace, then {ugx(r.hourly_price ?? 0)} per started extra hour.</p>}
          <p className="text-base text-ink-500">Rent {ugx(r.rent_amount)} · deposit {ugx(r.deposit_amount)}{r.licence_number ? ` · Licence ending ${r.licence_number.slice(-2)} (to ${r.licence_expiry})` : ""}</p>
          {r.settlement_pending && <p className="text-base font-semibold text-ink">Settlement pending. Contact Peebee with rental reference {r.id} if it doesn’t update.</p>}
          {r.status === "requested" && (
            <div className="flex gap-2">
              <button type="button" onClick={() => act(() => api.decideRental(r.id, true))} className="min-h-14 flex-1 rounded-full bg-gold px-3 text-lg font-bold text-ink-gold">Approve</button>
              <button type="button" onClick={() => act(() => api.decideRental(r.id, false))} className="min-h-14 rounded-full bg-gold/15 px-4 text-lg font-bold text-ink">Decline</button>
            </div>
          )}
          {r.status === "approved" && (
            <div className="space-y-2">
              <button type="button" onClick={() => openInspection(r, "pickup")} className="min-h-14 w-full rounded-full bg-gold/15 px-3 text-lg font-bold text-ink hover:bg-gold/25">
                📸 Pickup photos
              </button>
              <input inputMode="numeric" maxLength={6} value={pins[`h_${r.id}`] ?? ""} onChange={(e) => setPins((x) => ({ ...x, [`h_${r.id}`]: e.target.value.replace(/\D/g, "").slice(0, 6) }))} placeholder="Renter handover PIN (6 digits)" className={field} />
              <button type="button" onClick={() => act(() => api.handoverRental(r.id, pins[`h_${r.id}`] || undefined))} className="min-h-14 w-full rounded-full bg-gold px-3 text-lg font-bold text-ink-gold">
                Hand over
              </button>
              <button type="button" onClick={() => act(() => api.markRentalNoShow(r.id))} className="min-h-12 w-full rounded-full bg-gold/15 px-3 text-base font-bold text-ink">
                Report pickup no-show
              </button>
            </div>
          )}
          {r.status === "active" && (
            <div className="space-y-2">
              {r.is_overdue && <p className="text-base font-bold text-red-700 dark:text-red-300">Overdue return — vehicle remains in renter custody.</p>}
              {r.incident_status && r.incident_status !== "none" && <p className="text-base font-bold text-red-700 dark:text-red-300">Incident: {r.incident_status.replaceAll("_", " ")}{r.incident_notes ? ` · ${r.incident_notes}` : ""}</p>}
              {(extensions[r.id] ?? []).map((ext) => (
                <div key={ext.id} className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
                  <p className="text-base font-bold text-ink">Extension request to {when(ext.requested_ends_at)} (+{ugx(ext.additional_rent)})</p>
                  <p className="text-sm text-ink-500">{ext.status === "requested" ? ext.expires_at && Date.parse(ext.expires_at) <= now ? "Expired · ask renter to review again" : "Awaiting your decision · existing return time still applies" : ext.status}</p>
                  {ext.status === "requested" && (!ext.expires_at || Date.parse(ext.expires_at) > now) && <div className="flex gap-2">
                    <button type="button" onClick={() => act(() => api.decideRentalExtension(r.id, ext.id, true))} className="min-h-12 flex-1 rounded-full bg-gold px-3 text-base font-bold text-ink-gold">Approve</button>
                    <button type="button" onClick={() => act(() => api.decideRentalExtension(r.id, ext.id, false))} className="min-h-12 flex-1 rounded-full bg-gold/15 px-3 text-base font-bold text-ink">Decline</button>
                  </div>}
                </div>
              ))}
              <button type="button" onClick={() => openInspection(r, "return")} className="min-h-14 w-full rounded-full bg-gold/15 px-3 text-lg font-bold text-ink hover:bg-gold/25">
                📸 Return photos
              </button>
              <input inputMode="numeric" maxLength={6} value={pins[`r_${r.id}`] ?? ""} onChange={(e) => setPins((x) => ({ ...x, [`r_${r.id}`]: e.target.value.replace(/\D/g, "").slice(0, 6) }))} placeholder="Renter return PIN (6 digits)" className={field} />
              <input inputMode="numeric" value={claims[r.id] ?? ""} onChange={(e) => setClaims((x) => ({ ...x, [r.id]: e.target.value.replace(/\D/g, "") }))} placeholder="Damage claim (UGX), if any" className={field} />
              <label className="flex gap-2 text-sm text-ink"><input type="checkbox" checked={Boolean(physicalReturn[r.id])} onChange={(e) => setPhysicalReturn((p) => ({ ...p, [r.id]: e.target.checked }))} /> I have physically received the car and keys.</label>
              <button type="button" disabled={returnBusy !== null || !physicalReturn[r.id] || !/^\d{6}$/.test(pins[`r_${r.id}`] ?? "") || Number(claims[r.id] || 0) > 0} onClick={() => submitReturn(r, false)} className="min-h-14 w-full rounded-full bg-gold px-3 text-lg font-bold text-ink-gold disabled:opacity-50">Confirm undisputed return</button>
              <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
                <p className="text-sm text-ink-500">If the return or condition is disputed, describe the disagreement. Peebee reviews settlement separately from physical custody.</p>
                <textarea aria-label="Return dispute reason" rows={3} maxLength={500} value={disputeReasons[r.id] ?? ""} onChange={(e) => setDisputeReasons((p) => ({ ...p, [r.id]: e.target.value }))} placeholder="Describe the disagreement and relevant evidence" className={field} />
                <p className="text-xs text-ink-500">Damage claim must not exceed the held deposit of {ugx(r.deposit_amount)}.</p>
                <button type="button" disabled={returnBusy !== null || (disputeReasons[r.id] ?? "").trim().length < 5 || !Number.isSafeInteger(Number(claims[r.id] || 0)) || Number(claims[r.id] || 0) > r.deposit_amount} onClick={() => submitReturn(r, true)} className="min-h-12 w-full rounded-full bg-gold/15 px-3 text-base font-bold text-ink disabled:opacity-50">Escalate return dispute for review</button>
              </div>
            </div>
          )}
          {r.status === "disputed" && !r.keys_returned_confirmed && (
            <div className="space-y-2">
              <label className="flex gap-2 text-sm text-ink"><input type="checkbox" checked={Boolean(physicalReturn[r.id])} onChange={(e) => setPhysicalReturn((p) => ({ ...p, [r.id]: e.target.checked }))} /> I have now physically received the car and keys.</label>
              <button type="button" disabled={!physicalReturn[r.id] || returnBusy !== null} onClick={() => confirmDisputedCustody(r)} className="min-h-12 w-full rounded-full bg-gold px-3 text-base font-bold text-ink-gold disabled:opacity-50">Record physical return only</button>
            </div>
          )}
          {(r.status === "completed" || r.status === "disputed") && (
            <div className="pt-1">
              <button type="button" onClick={() => openInspection(r, "return")} className="min-h-14 rounded-full bg-gold/15 px-3 text-base font-bold text-ink hover:bg-gold/25">
                🔍 Photos
              </button>
            </div>
          )}
          {(r.status === "disputed" || r.status === "completed") && <button type="button" onClick={() => openInspection(r, "return", "renter")} className="min-h-12 rounded-full bg-gold/15 px-3 text-base font-bold text-ink">View renter return evidence</button>}
          {r.status === "disputed" && <div className="space-y-1 text-base text-ink-500"><p>Physical return: {r.keys_returned_confirmed ? "recorded" : "not yet confirmed"}. Peebee is reviewing the dispute{r.damage_claim > 0 ? ` and claimed ${ugx(r.damage_claim)}` : ""}.</p>{r.renter_dispute_note && <p>Renter response: {r.renter_dispute_note}</p>}</div>}
          {!r.settlement_pending && r.status === "completed" && <p className="text-base font-semibold text-ink">You received {ugx(r.owner_amount)}{Number(r.overtime_amount ?? 0) > 0 ? `, including ${ugx(Number(r.overtime_amount))} overtime` : ""}</p>}
        </section>
      ))}

      {inspectionModal && (
        <InspectionWalkaroundModal
          rentalId={inspectionModal.rentalId}
          plate={inspectionModal.plate}
          renterName={inspectionModal.renterName}
          phase={inspectionModal.phase}
          readOnly={inspectionModal.readOnly}
          existingInspection={inspectionModal.existing}
          comparisonInspection={inspectionModal.comparison}
          onClose={() => setInspectionModal(null)}
          onSuccess={() => {
            load();
          }}
        />
      )}
    </div>
  );
}
