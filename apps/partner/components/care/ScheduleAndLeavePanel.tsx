"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  CarePartnerAffiliation,
  CarePartnerFacility,
  CarePartnerPractitioner,
  CareSubscriptionInvoice,
} from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export function ScheduleAndLeavePanel({
  facilities,
  practitioner,
  affiliations,
  onChanged,
}: {
  facilities: CarePartnerFacility[];
  practitioner: CarePartnerPractitioner | null;
  affiliations: CarePartnerAffiliation[];
  onChanged: () => Promise<void>;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Affiliation form
  const [affFacilityId, setAffFacilityId] = useState(facilities[0]?.id ?? "");
  const [affPractitionerId, setAffPractitionerId] = useState(practitioner?.id ?? "");
  const [affType, setAffType] = useState<"staff" | "visiting" | "independent_room">("staff");
  const [affFee, setAffFee] = useState("50000");
  const [affEstimate, setAffEstimate] = useState(false);

  // Schedule form
  const [schedAffId, setSchedAffId] = useState(affiliations[0]?.id ?? "");
  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [startTime, setStartTime] = useState("08:30");
  const [endTime, setEndTime] = useState("17:00");
  const [slotMins, setSlotMins] = useState(30);
  const [breakStart, setBreakStart] = useState("13:00");
  const [breakEnd, setBreakEnd] = useState("14:00");
  const [maxPerSlot, setMaxPerSlot] = useState(1);

  // Leave / Absence exception form
  const [excPractitionerId, setExcPractitionerId] = useState(practitioner?.id ?? affiliations[0]?.practitioner_id ?? "");
  const [excFacilityId, setExcFacilityId] = useState(facilities[0]?.id ?? "");
  const [excDate, setExcDate] = useState(() => new Date(Date.now() + 27 * 3600 * 1000).toISOString().slice(0, 10));
  const [excType, setExcType] = useState<"leave" | "holiday" | "override">("leave");
  const [excReason, setExcReason] = useState("");

  useEffect(() => {
    if (!affFacilityId && facilities[0]?.id) setAffFacilityId(facilities[0].id);
    if (!excFacilityId && facilities[0]?.id) setExcFacilityId(facilities[0].id);
  }, [facilities, affFacilityId, excFacilityId]);

  useEffect(() => {
    if (!affPractitionerId && practitioner?.id) setAffPractitionerId(practitioner.id);
    if (!excPractitionerId && (practitioner?.id || affiliations[0]?.practitioner_id)) {
      setExcPractitionerId(practitioner?.id ?? affiliations[0]?.practitioner_id ?? "");
    }
  }, [practitioner, affiliations, affPractitionerId, excPractitionerId]);

  useEffect(() => {
    if (!schedAffId && affiliations[0]?.id) setSchedAffId(affiliations[0].id);
  }, [affiliations, schedAffId]);

  const handleLinkAffiliation = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await api.carePartnerCreateAffiliation({
        facility_id: affFacilityId,
        practitioner_id: affPractitionerId.trim(),
        affiliation_type: affType,
        consultation_fee_ugx: Number(affFee) || 0,
        is_facility_estimate: affEstimate,
      });
      setNotice(`Affiliation submitted for Admin approval (${res.id}).`);
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleAddSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const aff = affiliations.find((a) => a.id === schedAffId);
    if (!aff) {
      setError("Select an affiliation first.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await api.carePartnerAddSchedule({
        affiliation_id: aff.id,
        practitioner_id: aff.practitioner_id,
        facility_id: aff.facility_id,
        day_of_week: dayOfWeek,
        start_time: startTime,
        end_time: endTime,
        slot_duration_minutes: slotMins,
        break_start: breakStart || undefined,
        break_end: breakEnd || undefined,
        max_patients_per_slot: maxPerSlot,
      });
      setNotice(`Saved ${DAYS[dayOfWeek]} schedule (${startTime}–${endTime} EAT) for ${aff.practitioner_name ?? aff.practitioner_id}.`);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handlePostLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await api.carePartnerAddException({
        practitioner_id: excPractitionerId.trim(),
        facility_id: excFacilityId || undefined,
        exception_date: excDate,
        exception_type: excType,
        reason: excReason.trim(),
      });
      setExcReason("");
      setNotice(`Saved ${excType} on ${excDate}. ${res.affected_appointments} affected patient(s) notified automatically.`);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <section className="space-y-5">
      {notice && <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</div>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form onSubmit={handleAddSchedule} className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
          <h2 className="text-base font-semibold">Weekly Clinic Hours (Africa/Kampala)</h2>
          <select value={schedAffId} onChange={(e) => setSchedAffId(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm">
            <option value="">Select practitioner affiliation…</option>
            {affiliations.map((a) => (
              <option key={a.id} value={a.id}>
                {a.practitioner_name ?? a.practitioner_id} @ {a.facility_name ?? a.facility_id} ({a.status})
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <select value={dayOfWeek} onChange={(e) => setDayOfWeek(Number(e.target.value))} className="rounded-xl border px-3 py-2 text-sm">
              {DAYS.map((d, i) => (
                <option key={d} value={i}>{d}</option>
              ))}
            </select>
            <select value={slotMins} onChange={(e) => setSlotMins(Number(e.target.value))} className="rounded-xl border px-3 py-2 text-sm">
              {[15, 20, 30, 45, 60].map((m) => (
                <option key={m} value={m}>{m} min slots</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <label className="space-y-1">
              <span>Start Time</span>
              <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            </label>
            <label className="space-y-1">
              <span>End Time</span>
              <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <label className="space-y-1">
              <span>Break Start</span>
              <input type="time" value={breakStart} onChange={(e) => setBreakStart(e.target.value)} className="w-full rounded-xl border px-2 py-1.5 text-sm" />
            </label>
            <label className="space-y-1">
              <span>Break End</span>
              <input type="time" value={breakEnd} onChange={(e) => setBreakEnd(e.target.value)} className="w-full rounded-xl border px-2 py-1.5 text-sm" />
            </label>
            <label className="space-y-1">
              <span>Max / Slot</span>
              <input type="number" min={1} max={10} value={maxPerSlot} onChange={(e) => setMaxPerSlot(Number(e.target.value))} className="w-full rounded-xl border px-2 py-1.5 text-sm" />
            </label>
          </div>
          <button type="submit" className="rounded-xl bg-neutral-900 px-4 py-2 text-xs font-medium text-white">
            Save Weekly Schedule
          </button>
        </form>

        <form onSubmit={handlePostLeave} className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
          <h2 className="text-base font-semibold">Doctor Leave & Absence Alerts</h2>
          <p className="text-xs text-neutral-600">Blocks new bookings on this date and automatically notifies affected patients before they travel.</p>
          <input
            type="text"
            required
            placeholder="Practitioner ID"
            value={excPractitionerId}
            onChange={(e) => setExcPractitionerId(e.target.value)}
            className="w-full rounded-xl border px-3 py-2 text-sm"
          />
          <div className="grid grid-cols-2 gap-2">
            <input type="date" required value={excDate} onChange={(e) => setExcDate(e.target.value)} className="rounded-xl border px-3 py-2 text-sm" />
            <select value={excType} onChange={(e) => setExcType(e.target.value as "leave" | "holiday" | "override")} className="rounded-xl border px-3 py-2 text-sm">
              <option value="leave">Doctor Leave / Absent</option>
              <option value="holiday">Public Holiday</option>
              <option value="override">Schedule Override</option>
            </select>
          </div>
          <input
            type="text"
            placeholder="Reason shown in patient notice (optional)"
            value={excReason}
            onChange={(e) => setExcReason(e.target.value)}
            className="w-full rounded-xl border px-3 py-2 text-sm"
          />
          <button type="submit" className="rounded-xl bg-neutral-900 px-4 py-2 text-xs font-medium text-white">
            Post Leave & Notify Patients
          </button>
        </form>
      </div>

      <form onSubmit={handleLinkAffiliation} className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
        <h2 className="text-base font-semibold">Link Practitioner to Facility (Affiliation)</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <select value={affFacilityId} onChange={(e) => setAffFacilityId(e.target.value)} className="rounded-xl border px-3 py-2 text-sm">
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
          </select>
          <input type="text" required placeholder="Practitioner ID" value={affPractitionerId} onChange={(e) => setAffPractitionerId(e.target.value)} className="rounded-xl border px-3 py-2 text-sm" />
          <select value={affType} onChange={(e) => setAffType(e.target.value as "staff" | "visiting" | "independent_room")} className="rounded-xl border px-3 py-2 text-sm">
            <option value="staff">Hospital / Clinic Staff</option>
            <option value="visiting">Visiting Specialist</option>
            <option value="independent_room">Independent Consulting Room</option>
          </select>
          <input type="number" required placeholder="Consultation fee (UGX)" value={affFee} onChange={(e) => setAffFee(e.target.value)} className="rounded-xl border px-3 py-2 text-sm" />
        </div>
        <label className="inline-flex items-center gap-2 text-xs">
          <input type="checkbox" checked={affEstimate} onChange={(e) => setAffEstimate(e.target.checked)} />
          <span>Mark fee as facility-provided estimate</span>
        </label>
        <div>
          <button type="submit" className="rounded-xl bg-neutral-900 px-4 py-2 text-xs font-medium text-white">
            Submit Affiliation
          </button>
        </div>
      </form>
    </section>
  );
}

export function PartnerInvoicesList({ facilityId }: { facilityId: string }) {
  const [invoices, setInvoices] = useState<CareSubscriptionInvoice[]>([]);

  const load = useCallback(async () => {
    if (!facilityId) return;
    try {
      const res = await api.careSubscriptionInvoices("facility", facilityId);
      setInvoices(res.invoices ?? []);
    } catch {
      setInvoices([]);
    }
  }, [facilityId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!facilityId) return null;
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm space-y-2">
      <h2 className="text-base font-semibold">Software Subscription Invoices & Receipts ({invoices.length})</h2>
      {invoices.length === 0 ? (
        <p className="text-xs text-neutral-500">No subscription invoices yet for this facility.</p>
      ) : (
        invoices.map((inv) => (
          <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs">
            <div>
              <p className="font-semibold">{inv.receipt_ref ?? inv.id} · {inv.plan_code}</p>
              <p className="text-neutral-500">{inv.period_start} → {inv.period_end}</p>
            </div>
            <div className="text-right">
              <p className="font-semibold">UGX {Number(inv.amount_ugx).toLocaleString()}</p>
              <p className="uppercase text-neutral-500">{inv.status}</p>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
