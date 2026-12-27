"use client";

import { Switch } from "../../../../components/ui/Switch";
import { Select } from "../../../../components/ui/Select";

import type { AdminCarBooking, AdminCarCategory, AdminCarPartner, AdminCarVehicle, AdminMoveClaim, AdminMoveQueueItem, AdminRental, AdminSelfDriveRenterKyc } from "@peebee/shared";
import { useCallback, useEffect, useState } from "react";
import { SettingsPageShell } from "../../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../../lib/api";
import { VipOperations } from "./VipOperations";

type Tab = "categories" | "people" | "vehicles" | "rides" | "move-ops" | "rentals" | "renter-kyc" | "vip";
const TABS: [Tab, string][] = [
  ["categories", "Car types"],
  ["people", "Owners & drivers"],
  ["vehicles", "Vehicles"],
  ["rides", "Rides"],
  ["move-ops", "Move Ops"],
  ["vip", "VIP operations"],
  ["rentals", "Rentals"],
  ["renter-kyc", "Renter verification"],
];
const digits = (v: string) => v.replace(/[^\d]/g, "");
const ugx = (n: number | null) => (n == null ? "—" : `UGX ${n.toLocaleString("en-UG")}`);
const field = "w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold";
const smallBtn = "min-h-9 rounded-full px-3 text-xs font-bold";

export default function CarFleetPage() {
  const [tab, setTab] = useState<Tab>("categories");
  const [categories, setCategories] = useState<AdminCarCategory[]>([]);
  const [partners, setPartners] = useState<AdminCarPartner[]>([]);
  const [vehicles, setVehicles] = useState<AdminCarVehicle[]>([]);
  const [bookings, setBookings] = useState<AdminCarBooking[]>([]);
  const [moveQueue, setMoveQueue] = useState<AdminMoveQueueItem[]>([]);
  const [moveClaims, setMoveClaims] = useState<AdminMoveClaim[]>([]);
  const [moveActiveCustody, setMoveActiveCustody] = useState(0);
  const [payloadInputs, setPayloadInputs] = useState<Record<string, string>>({});
  const [rentals, setRentals] = useState<AdminRental[]>([]);
  const [renterKyc, setRenterKyc] = useState<AdminSelfDriveRenterKyc[]>([]);
  const [kycNotes, setKycNotes] = useState<Record<string, string>>({});
  const [rulings, setRulings] = useState<Record<string, string>>({});
  const [rulingNotes, setRulingNotes] = useState<Record<string, string>>({});
  const [insExpiry, setInsExpiry] = useState<Record<string, string>>({});
  const [insDocKey, setInsDocKey] = useState<Record<string, string>>({});
  const [insSeats, setInsSeats] = useState<Record<string, string>>({});
  const [rentalEnv, setRentalEnv] = useState<"live" | "sandbox" | "all">("live");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [c, p, v, b, kyc] = await Promise.all([api.adminCarCategories(), api.adminCarPartners(), api.adminCarVehicles(), api.adminCarBookings(), api.adminSelfDriveRenterKyc()]);
      setCategories(c.categories);
      setPartners(p.partners);
      setVehicles(v.vehicles);
      setBookings(b.bookings);
      setRenterKyc(kyc.applicants);
      api.adminCarRentals(rentalEnv).then((r) => setRentals(r.rentals)).catch(() => setRentals([]));
      api.adminMoveQueue().then((q) => { setMoveQueue(q.bookings); setMoveActiveCustody(q.activeCustodyCount); }).catch(() => setMoveQueue([]));
      api.adminMoveClaims().then((cl) => setMoveClaims(cl.claims)).catch(() => setMoveClaims([]));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [rentalEnv]);
  useEffect(() => void refresh(), [refresh]);

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <SettingsPageShell title="Car fleet" loading={loading}>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      <div className="filter-bar flex gap-2 overflow-x-auto pb-1">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`${smallBtn} shrink-0 ${tab === id ? "bg-gold text-ink-gold" : "bg-gold/15 text-ink"}`}
           data-active={tab === id}>
            {label}
          </button>
        ))}
      </div>

      {tab === "categories" && <Categories categories={categories} act={act} />}
      {tab === "vip" && <VipOperations />}

      {tab === "people" && (
        <ul className="space-y-2">
          {partners.length === 0 && <li className="text-sm text-ink-500">Nobody has applied yet.</li>}
          {partners.map((p) =>
            (["owner", "driver"] as const)
              .filter((r) => p[`${r}_status`] !== "none")
              .map((r) => {
                const status = p[`${r}_status`];
                return (
                  <li key={`${p.user_id}-${r}`} className="home-card space-y-2">
                    <p className="text-sm font-semibold text-ink">
                      {p.name} <span className="font-normal text-ink-500">· {r} · {status}</span>
                    </p>
                    <p className="text-xs text-ink-500">{p.phone}{r === "driver" && p.licence_expiry ? ` · licence to ${p.licence_expiry}` : ""}</p>
                    {r === "driver" && p.needs_vehicle === 1 && <p className="text-xs font-semibold text-ink">Needs a car — assign one under Vehicles, or an owner can take them on.</p>}
                    <div className="flex flex-wrap gap-3 text-xs">
                      {(["national_id", "licence"] as const).map((kind) => (
                        <span key={kind} className={p.documents?.[kind] ? "text-green" : "text-ink-500"}>
                          {kind === "national_id" ? "National ID" : "Licence"}: {p.documents?.[kind] ? <DocLink userId={p.user_id} kind={kind} /> : "not uploaded"}
                        </span>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      {status !== "approved" && (
                        <button type="button" className={`${smallBtn} bg-gold text-ink-gold`} onClick={() => act(() => api.adminDecideCarPartner(p.user_id, r, "approved"))}>Approve</button>
                      )}
                      {status === "pending" && (
                        <button type="button" className={`${smallBtn} bg-gold/15 text-ink`} onClick={() => act(() => api.adminDecideCarPartner(p.user_id, r, "rejected"))}>Reject</button>
                      )}
                      {status === "approved" && (
                        <button type="button" className={`${smallBtn} bg-gold/15 text-ink`} onClick={() => act(() => api.adminDecideCarPartner(p.user_id, r, "suspended"))}>Suspend</button>
                      )}
                    </div>
                  </li>
                );
              }),
          )}
        </ul>
      )}

      {tab === "vehicles" && (
        <ul className="space-y-2">
          {vehicles.length === 0 && <li className="text-sm text-ink-500">No vehicles have been put up for service yet.</li>}
          {vehicles.map((v) => {
            const drivers = partners.filter((p) => p.driver_status === "approved");
            return (
              <li key={v.id} className="home-card space-y-2">
                <p className="text-sm font-semibold text-ink">
                  {v.plate} <span className="font-normal text-ink-500">· {v.category_name} · {v.status}</span>
                </p>
                <p className="text-xs text-ink-500">{[v.make, v.model].filter(Boolean).join(" ")} · owner {v.owner_name}</p>
                {(v.seat_capacity || v.condition_grade || v.last_service_date) && <p className="text-xs text-ink-500">{v.service_class === "comfort" ? "Comfort" : "Convenient"}{v.condition_grade ? ` · ${v.condition_grade} condition` : ""}{v.seat_capacity ? ` · ${v.seat_capacity} seats` : ""}{v.last_service_date ? ` · last serviced ${v.last_service_date}` : ""}</p>}
                <p className={`text-xs font-medium ${v.insurance_verified_at ? "text-green" : "text-ink-500"}`}>
                  {v.insurance_verified_at
                    ? `Insurance verified (expires ${v.insurance_expiry?.slice(0, 10) ?? "—"})${v.insurance_doc_key ? ` · doc ${v.insurance_doc_key}` : ""}`
                    : v.insurance_expiry
                      ? `Insurance unverified (stated expiry ${v.insurance_expiry.slice(0, 10)})`
                      : "Insurance not yet verified"}
                </p>
                <div className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--border-faint)] p-2.5 sm:grid-cols-3">
                  <input
                    type="date"
                    aria-label="Insurance expiry"
                    value={insExpiry[v.id] ?? v.insurance_expiry?.slice(0, 10) ?? ""}
                    onChange={(e) => setInsExpiry((x) => ({ ...x, [v.id]: e.target.value }))}
                    className={field}
                  />
                  <input
                    aria-label="Insurance document key"
                    placeholder="Insurance doc ref / key"
                    value={insDocKey[v.id] ?? v.insurance_doc_key ?? ""}
                    onChange={(e) => setInsDocKey((x) => ({ ...x, [v.id]: e.target.value }))}
                    className={field}
                  />
                  <input
                    inputMode="numeric"
                    aria-label="Total seat capacity"
                    placeholder={`Total seats${v.seat_capacity ? ` (${v.seat_capacity})` : ""}`}
                    value={insSeats[v.id] ?? (v.seat_capacity != null ? String(v.seat_capacity) : "")}
                    onChange={(e) => setInsSeats((x) => ({ ...x, [v.id]: digits(e.target.value) }))}
                    className={field}
                  />
                  <div className="flex flex-wrap gap-2 sm:col-span-3">
                    <button
                      type="button"
                      disabled={!(insExpiry[v.id] ?? v.insurance_expiry) || !(insDocKey[v.id] ?? v.insurance_doc_key)}
                      className={`${smallBtn} bg-gold text-ink-gold disabled:opacity-50`}
                      onClick={() => act(() => api.adminVerifyCarVehicleInsurance(v.id, {
                        action: "verify",
                        insuranceExpiry: (insExpiry[v.id] ?? v.insurance_expiry ?? "").slice(0, 10),
                        insuranceDocKey: (insDocKey[v.id] ?? v.insurance_doc_key ?? "").trim(),
                        seatCapacity: insSeats[v.id] ? Number(insSeats[v.id]) : (v.seat_capacity ?? undefined),
                      }))}
                    >
                      Verify insurance
                    </button>
                    {v.insurance_verified_at && (
                      <button
                        type="button"
                        className={`${smallBtn} bg-gold/15 text-ink`}
                        onClick={() => act(() => api.adminVerifyCarVehicleInsurance(v.id, { action: "revoke", reason: "Revoked from Admin fleet review" }))}
                      >
                        Revoke verification
                      </button>
                    )}
                  </div>
                </div>
                {(v.photos?.length ?? 0) > 0 ? (
                  <div className="grid grid-cols-3 gap-2">
                    {v.photos!.map((photoId) => <VehiclePhoto key={photoId} vehicleId={v.id} photoId={photoId} />)}
                  </div>
                ) : (
                  <p className="text-xs text-ink-500">No photos yet.</p>
                )}
                <div className="flex flex-wrap gap-2">
                  {v.status !== "approved" && (
                    <button type="button" className={`${smallBtn} bg-gold text-ink-gold`} onClick={() => act(() => api.adminDecideCarVehicle(v.id, "approved"))}>Approve</button>
                  )}
                  {v.status === "pending" && (
                    <button type="button" className={`${smallBtn} bg-gold/15 text-ink`} onClick={() => act(() => api.adminDecideCarVehicle(v.id, "rejected"))}>Reject</button>
                  )}
                  {v.status === "approved" && (
                    <button type="button" className={`${smallBtn} bg-gold/15 text-ink`} onClick={() => act(() => api.adminDecideCarVehicle(v.id, "suspended"))}>Suspend</button>
                  )}
                </div>
                {v.status === "approved" && (
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-ink-500" htmlFor={`drv-${v.id}`}>Driver</label>
                    <Select
                      id={`drv-${v.id}`}
                      value={v.driver_id ?? ""}
                      onValueChange={(value) => act(() => api.adminAssignCarDriver(v.id, value || null))}
                      className={field}
                    >
                      <option value="">No driver</option>
                      {drivers.map((d) => (
                        <option key={d.user_id} value={d.user_id}>{d.name}</option>
                      ))}
                    </Select>
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        inputMode="numeric"
                        value={payloadInputs[v.id] ?? (v.verified_payload_kg != null ? String(v.verified_payload_kg) : "")}
                        onChange={(e) => setPayloadInputs((p) => ({ ...p, [v.id]: digits(e.target.value) }))}
                        placeholder="Verified payload (kg)"
                        aria-label={`Verified payload kg for ${v.plate}`}
                        className={field}
                      />
                      <button
                        type="button"
                        disabled={!payloadInputs[v.id]}
                        onClick={() => act(() => api.adminVerifyVehicleFreight(v.id, { verifiedPayloadKg: Number(payloadInputs[v.id]) }))}
                        className={`${smallBtn} shrink-0 bg-gold/20 text-ink disabled:opacity-50`}
                      >
                        Verify kg
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {tab === "rides" && (
        <ul className="space-y-2">
          {bookings.length === 0 && <li className="text-sm text-ink-500">No car rides yet.</li>}
          {bookings.map((b) => (
            <li key={b.id} className="home-card space-y-1">
              <p className="text-sm font-semibold text-ink">
                {b.category_name} <span className="font-normal text-ink-500">· {b.stage}</span>
              </p>
              <p className="text-xs text-ink-500">
                {b.customer_name} → {b.driver_name ?? "no driver yet"} · {ugx(b.final_total ?? b.estimated_total)}
              </p>
              {b.status === "completed" && (
                <p className="text-xs text-ink-500">
                  Owner {ugx(b.owner_amount)} · driver {ugx(b.driver_amount)} · Peebee {ugx(b.platform_amount)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {tab === "move-ops" && (
        <div className="space-y-4">
          <div className="home-card flex flex-wrap gap-4 text-sm">
            <span><strong>{moveQueue.length}</strong> Move bookings</span>
            <span><strong>{moveActiveCustody}</strong> active custody</span>
            <span><strong>{moveClaims.filter((c) => c.status !== "resolved" && c.status !== "rejected").length}</strong> open claims</span>
          </div>
          <h2 className="text-sm font-bold text-ink">Move freight queue</h2>
          <ul className="space-y-2">
            {moveQueue.length === 0 && <li className="text-sm text-ink-500">No Move freight bookings yet.</li>}
            {moveQueue.map((m) => (
              <li key={m.order_id} className="home-card space-y-1">
                <p className="text-sm font-semibold text-ink">
                  {m.category_name} · <span className="font-normal text-ink-500">{m.freight_stage.replace(/_/g, " ")}</span>
                  {m.custody_active === 1 && <span className="ml-2 rounded-full bg-gold/20 px-2 py-0.5 text-xs font-bold text-ink">In custody</span>}
                </p>
                <p className="text-xs text-ink-500">
                  {m.customer_name} → {m.driver_name ?? "unassigned"} · {m.declared_weight_kg ? `${m.declared_weight_kg} kg` : "—"} · {m.helpers_accepted} helpers · {ugx(m.total_agreed_fare)}
                </p>
                {m.restricted_review_required === 1 && m.restricted_review_status === "pending" && (
                  <div className="flex gap-2 pt-1">
                    <button type="button" className={`${smallBtn} bg-gold text-ink-gold`} onClick={() => act(() => api.adminReviewMoveRestricted(m.order_id, "approved", "Approved by operations"))}>Approve special cargo</button>
                    <button type="button" className={`${smallBtn} bg-gold/15 text-ink`} onClick={() => act(() => api.adminReviewMoveRestricted(m.order_id, "rejected", "Rejected by operations"))}>Reject</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <h2 className="text-sm font-bold text-ink">Move claims (Support → Finance dual control)</h2>
          <ul className="space-y-2">
            {moveClaims.length === 0 && <li className="text-sm text-ink-500">No Move claims.</li>}
            {moveClaims.map((cl) => (
              <li key={cl.id} className="home-card space-y-2">
                <p className="text-sm font-semibold text-ink">{cl.kind.replace(/_/g, " ")} · <span className="font-normal text-ink-500">{cl.status}</span></p>
                <p className="text-xs text-ink-500">Customer {cl.customer_name} · reported by {cl.reporter_name} · claimed {ugx(cl.claimed_amount)}</p>
                <p className="text-xs text-ink">{cl.description}</p>
                {cl.status === "open" && (
                  <div className="flex gap-2">
                    <button type="button" className={`${smallBtn} bg-gold text-ink-gold`} onClick={() => act(() => api.adminReviewMoveClaim(cl.id, { decision: "approve_for_finance", recommendedPayoutAmount: cl.claimed_amount, resolutionNote: "Verified by Support for Finance payout" }))}>Recommend for Finance</button>
                    <button type="button" className={`${smallBtn} bg-gold/15 text-ink`} onClick={() => act(() => api.adminReviewMoveClaim(cl.id, { decision: "reject", resolutionNote: "Claim rejected after review" }))}>Reject</button>
                  </div>
                )}
                {cl.status === "approved_for_finance" && (
                  <button type="button" className={`${smallBtn} bg-gold text-ink-gold`} onClick={() => act(() => api.adminFinanceApproveMoveClaim(cl.id, { payoutAmount: cl.approved_payout_amount ?? cl.claimed_amount, note: "Approved by Finance" }))}>
                    Finance approve payout ({ugx(cl.approved_payout_amount ?? cl.claimed_amount)})
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {tab === "rentals" && (
        <div className="space-y-3">
          <div className="flex gap-2">
            {(["live", "sandbox", "all"] as const).map((env) => (
              <button key={env} type="button" onClick={() => setRentalEnv(env)} className={`${smallBtn} ${rentalEnv === env ? "bg-gold text-ink-gold" : "bg-gold/15 text-ink"}`}>
                {env === "all" ? "All worlds" : env === "live" ? "Live" : "Sandbox"}
              </button>
            ))}
          </div>
          <ul className="space-y-2">
            {rentals.length === 0 && <li className="text-sm text-ink-500">No rentals in this view.</li>}
            {rentals.map((r) => (
              <li key={r.id} className="home-card space-y-2">
                <p className="text-sm font-semibold text-ink">
                  {r.plate} <span className="font-normal text-ink-500">· {r.status} · {r.environment ?? "live"}</span>
                </p>
                <p className="text-xs text-ink-500">Owner {r.owner_name} · renter {r.renter_name} · rent {ugx(r.rent_amount)} · deposit {ugx(r.deposit_amount)}</p>
                {r.incident_status && r.incident_status !== "none" && (
                  <p className="text-xs font-semibold text-red-700 dark:text-red-300">Incident: {r.incident_status.replaceAll("_", " ")}</p>
                )}
                {r.settlement_pending && (
                  <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-2.5">
                    <p className="text-xs font-semibold text-ink">Settlement pending. Reference: {r.id}{r.settlement_error ? ` · ${r.settlement_error}` : ""}</p>
                    <button type="button" onClick={() => act(() => api.adminRecoverRentalSettlement(r.id))} className={`${smallBtn} bg-gold text-ink-gold`}>
                      Recover missing legs
                    </button>
                  </div>
                )}
                {r.status === "disputed" && (
                  <div className="space-y-2 border-t border-[var(--border-faint)] pt-2">
                    <p className="text-xs text-ink">Owner claims {ugx(r.damage_claim)} for damage. How much of the deposit does the owner keep?</p>
                    {r.renter_dispute_note && <p className="text-xs text-ink-500">Renter response: {r.renter_dispute_note}</p>}
                    <input
                      inputMode="numeric"
                      value={rulings[r.id] ?? ""}
                      onChange={(e) => setRulings((x) => ({ ...x, [r.id]: digits(e.target.value) }))}
                      placeholder={`0 – ${r.damage_claim}`}
                      className={field}
                    />
                    <input
                      value={rulingNotes[r.id] ?? ""}
                      onChange={(e) => setRulingNotes((x) => ({ ...x, [r.id]: e.target.value }))}
                      placeholder="Finance rationale (optional)"
                      className={field}
                    />
                    <button
                      type="button"
                      disabled={(rulings[r.id] ?? "") === ""}
                      onClick={() => act(() => api.adminResolveRental(r.id, Number(rulings[r.id]), rulingNotes[r.id] || undefined))}
                      className={`${smallBtn} bg-gold text-ink-gold disabled:opacity-50`}
                    >
                      Settle
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {tab === "renter-kyc" && (
        <ul className="space-y-2">
          {renterKyc.length === 0 && <li className="text-sm text-ink-500">No renter identity submissions yet.</li>}
          {renterKyc.map((p) => (
            <li key={p.user_id} className="home-card space-y-2">
              <p className="text-sm font-semibold text-ink">{p.name} <span className="font-normal text-ink-500">· {p.phone ?? "no phone"} · {p.status}</span></p>
              <p className="text-xs text-ink-500">NIN {p.nin} · residence: {p.residenceMethod === "rent_and_landlord_letter" ? `rent receipt + landlord letter (${p.tenancyStart} to ${p.tenancyEnd})` : "bill in renter's name"}</p>
              <p className="text-xs text-ink-500">Current address: {p.residentialAddress}</p>
              <div className="flex flex-wrap gap-3 text-xs text-ink-500">
                <span>National ID: {p.hasNationalId ? <KycDocLink userId={p.user_id} kind="national_id" /> : "missing"}</span>
                {p.residenceMethod === "rent_and_landlord_letter" ? <><span>Rent receipt: {p.hasRentReceipt ? <KycDocLink userId={p.user_id} kind="rent_receipt" /> : "missing"}</span><span>Landlord letter: {p.hasLandlordLetter ? <KycDocLink userId={p.user_id} kind="landlord_letter" /> : "missing"}</span></> : <span>Residence bill: {p.hasResidenceBill ? <KycDocLink userId={p.user_id} kind="residence_bill" /> : "missing"}</span>}
              </div>
              {p.status === "pending" && <>
                <input value={kycNotes[p.user_id] ?? ""} onChange={(e) => setKycNotes((v) => ({ ...v, [p.user_id]: e.target.value }))} placeholder="If rejecting, explain what must be corrected" className={field} />
                <div className="flex gap-2"><button type="button" onClick={() => act(() => api.adminReviewSelfDriveRenter(p.user_id, "approved"))} className={`${smallBtn} bg-gold text-ink-gold`}>Approve</button><button type="button" disabled={!kycNotes[p.user_id]?.trim()} onClick={() => act(() => api.adminReviewSelfDriveRenter(p.user_id, "rejected", kycNotes[p.user_id]))} className={`${smallBtn} bg-gold/15 text-ink disabled:opacity-50`}>Reject</button></div>
              </>}
              {p.status === "rejected" && p.reviewNotes && <p className="text-xs text-ink-500">Previous review: {p.reviewNotes}</p>}
            </li>
          ))}
        </ul>
      )}
    </SettingsPageShell>
  );
}

function Categories({ categories, act }: { categories: AdminCarCategory[]; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const empty = { kind: "passenger" as "passenger" | "cargo", group: "standard" as "standard" | "luxury" | "ambulance", hourly: "", description: "", name: "", seats: "", cargoType: "", sizeLabel: "", rate: "", min: "", o: "", d: "", p: "", active: true };
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const set = (patch: Partial<typeof empty>) => setForm((f) => ({ ...f, ...patch }));

  function edit(c: AdminCarCategory) {
    setEditing(c.id);
    setForm({
      kind: c.kind,
      group: c.service_group ?? "standard",
      hourly: c.rate_per_hour ? String(c.rate_per_hour) : "",
      description: c.description ?? "",
      name: c.name,
      seats: c.seats != null ? String(c.seats) : "",
      cargoType: c.cargo_type ?? "",
      sizeLabel: c.size_label ?? "",
      rate: String(c.rate_per_km),
      min: String(c.minimum_fare),
      o: c.owner_share_percent != null ? String(c.owner_share_percent) : "",
      d: c.driver_share_percent != null ? String(c.driver_share_percent) : "",
      p: c.platform_share_percent != null ? String(c.platform_share_percent) : "",
      active: c.active === 1,
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const num = (v: string) => (v === "" ? null : Number(v));
    await act(() =>
      api.adminSaveCarCategory(
        {
          kind: form.kind,
          serviceGroup: form.kind === "passenger" ? form.group : "standard",
          ratePerHour: form.kind === "passenger" && form.group === "luxury" ? Number(form.hourly) || 0 : 0,
          description: form.description.trim() || null,
          name: form.name.trim(),
          seats: form.kind === "passenger" ? num(form.seats) : null,
          cargoType: form.kind === "cargo" ? form.cargoType.trim() || null : null,
          sizeLabel: form.sizeLabel.trim() || null,
          ratePerKm: Number(form.rate) || 0,
          minimumFare: Number(form.min) || 0,
          ownerSharePercent: num(form.o),
          driverSharePercent: num(form.d),
          platformSharePercent: num(form.p),
          active: form.active,
          sort: categories.length,
        },
        editing ?? undefined,
      ),
    );
    setForm(empty);
    setEditing(null);
  }

  return (
    <div className="space-y-4">
      <ul className="space-y-2">
        {categories.length === 0 && <li className="text-sm text-ink-500">No car types yet — add the first one below.</li>}
        {categories.map((c) => (
          <li key={c.id} className="home-card flex items-center gap-3">
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => edit(c)}>
              <span className="block text-sm font-semibold text-ink">
                {c.name} {c.service_group === "luxury" && <span className="font-normal text-ink-500">(luxury)</span>}{c.service_group === "ambulance" && <span className="font-normal text-ink-500">(ambulance)</span>} {c.active === 0 && <span className="font-normal text-ink-500">(hidden)</span>}
              </span>
              <span className="block text-xs text-ink-500">
                {c.kind === "passenger" ? `${c.seats ?? "?"} seats` : c.cargo_type ?? "cargo"} · UGX {c.rate_per_km.toLocaleString("en-UG")}/km · min UGX {c.minimum_fare.toLocaleString("en-UG")}
              </span>
            </button>
          </li>
        ))}
      </ul>

      <form onSubmit={save} className="home-card space-y-3">
        <p className="text-sm font-bold text-ink">{editing ? "Edit car type" : "Add a car type"}</p>
        <Select value={form.kind} onValueChange={(value) => set({ kind: value as "passenger" | "cargo" })} className={field} aria-label="Kind">
          <option value="passenger">Passenger car (by seats)</option>
          <option value="cargo">Cargo van / truck</option>
        </Select>
        {form.kind === "passenger" && (
          <Select value={form.group} onValueChange={(value) => set({ group: value as "standard" | "luxury" | "ambulance" })} className={field} aria-label="Service">
            <option value="standard">Ordinary taxi (Convenient / Comfort)</option>
            <option value="luxury">Luxury (weddings, parties, red carpet)</option>
            <option value="ambulance">Ambulance (emergency)</option>
          </Select>
        )}
        <input value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="Name, e.g. Sedan or 3-ton truck" className={field} required />
        {form.kind === "passenger" ? (
          <input inputMode="numeric" value={form.seats} onChange={(e) => set({ seats: digits(e.target.value) })} placeholder="Seats" className={field} />
        ) : (
          <input value={form.cargoType} onChange={(e) => set({ cargoType: e.target.value })} placeholder="Cargo type, e.g. Pickup, Van, Truck" className={field} />
        )}
        <input value={form.sizeLabel} onChange={(e) => set({ sizeLabel: e.target.value })} placeholder="Size note (optional)" className={field} />
        {form.kind === "passenger" && form.group !== "standard" && (
          <input value={form.description} onChange={(e) => set({ description: e.target.value.slice(0, 240) })} placeholder="Short description customers see" className={field} />
        )}
        {form.kind === "passenger" && form.group === "luxury" && (
          <input inputMode="numeric" value={form.hourly} onChange={(e) => set({ hourly: digits(e.target.value) })} placeholder="UGX per hour of hire (0 = not offered by the hour)" className={field} />
        )}
        {form.kind === "passenger" && form.group === "ambulance" && (
          <p className="text-xs text-ink-500">Ambulance transport requests are immediate, not advance bookings. Vehicle category and ordinary approval are not proof of clinical capability. Keep the live service inactive until qualified operators, current crew credentials, equipment and emergency procedures are independently verified.</p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <input inputMode="numeric" value={form.rate} onChange={(e) => set({ rate: digits(e.target.value) })} placeholder="UGX per km" className={field} />
          <input inputMode="numeric" value={form.min} onChange={(e) => set({ min: digits(e.target.value) })} placeholder="Minimum fare" className={field} />
        </div>
        <p className="text-xs font-semibold text-ink-500">Own profit share (leave all three empty to use the default)</p>
        <div className="grid grid-cols-3 gap-3">
          <input inputMode="numeric" value={form.o} onChange={(e) => set({ o: digits(e.target.value) })} placeholder="Owner %" className={field} />
          <input inputMode="numeric" value={form.d} onChange={(e) => set({ d: digits(e.target.value) })} placeholder="Driver %" className={field} />
          <input inputMode="numeric" value={form.p} onChange={(e) => set({ p: digits(e.target.value) })} placeholder="Peebee %" className={field} />
        </div>
        <label className="flex items-center gap-2 text-sm text-ink">
          <Switch checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
          Customers can book this type
        </label>
        <div className="flex gap-2">
          <button type="submit" className="min-h-11 flex-1 rounded-full bg-gold px-4 text-sm font-bold text-ink-gold">{editing ? "Save changes" : "Add car type"}</button>
          {editing && (
            <button type="button" onClick={() => { setEditing(null); setForm(empty); }} className="min-h-11 rounded-full bg-gold/15 px-4 text-sm font-bold text-ink">Cancel</button>
          )}
        </div>
      </form>
    </div>
  );
}

/** A vehicle photo (fetched with the sign-in header); tap to open it full size. */
function VehiclePhoto({ vehicleId, photoId }: { vehicleId: string; photoId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    api.carVehiclePhotoBlob(vehicleId, photoId).then((blob) => {
      if (cancelled) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [vehicleId, photoId]);
  if (!url) return <span className="block aspect-[4/3] w-full rounded-lg bg-[rgb(var(--surface-muted))]" aria-hidden />;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Vehicle" className="block aspect-[4/3] w-full rounded-lg object-cover" />
    </a>
  );
}

/** Opens a partner's identity document (fetched with the sign-in header) in a new tab. */
function DocLink({ userId, kind }: { userId: string; kind: "national_id" | "licence" }) {
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true);
    try {
      const blob = await api.carDocumentBlob(userId, kind);
      window.open(URL.createObjectURL(blob), "_blank", "noopener");
    } catch {
      /* the document may have been removed */
    } finally {
      setBusy(false);
    }
  }
  return <button type="button" onClick={open} disabled={busy} className="font-bold underline">{busy ? "Opening…" : "view"}</button>;
}

function KycDocLink({ userId, kind }: { userId: string; kind: "national_id" | "rent_receipt" | "landlord_letter" | "residence_bill" }) {
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true);
    try {
      const blob = await api.adminSelfDriveRenterDocument(userId, kind);
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch { /* the document may have been removed */ }
    finally { setBusy(false); }
  }
  return <button type="button" onClick={open} disabled={busy} className="font-bold underline">{busy ? "Opening…" : "view"}</button>;
}
