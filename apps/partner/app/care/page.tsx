"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  CareAppointment,
  CareFacilityType,
  CarePartnerAffiliation,
  CarePartnerFacility,
  CarePartnerPractitioner,
  CarePractitionerType,
  CareQueueEntry,
  CareQueueStatus,
  CareSubscriptionPlan,
} from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";
import { Wave1PartnerPanel } from "../../components/care/Wave1PartnerPanel";
import { PartnerInvoicesList, ScheduleAndLeavePanel } from "../../components/care/ScheduleAndLeavePanel";
import { ClinicalSandboxPanel } from "../../components/care/ClinicalSandboxPanel";

type PartnerTab = "desk" | "queue" | "schedules" | "display_services" | "onboarding" | "subscriptions" | "clinical_sandbox";

export default function PartnerCarePage() {
  const [tab, setTab] = useState<PartnerTab>("desk");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [facilities, setFacilities] = useState<CarePartnerFacility[]>([]);
  const [practitioner, setPractitioner] = useState<CarePartnerPractitioner | null>(null);
  const [affiliations, setAffiliations] = useState<CarePartnerAffiliation[]>([]);
  const [appointments, setAppointments] = useState<CareAppointment[]>([]);
  const [queue, setQueue] = useState<CareQueueEntry[]>([]);
  const [plans, setPlans] = useState<CareSubscriptionPlan[]>([]);
  const [selectedFacilityId, setSelectedFacilityId] = useState("");

  // Facility registration
  const [facilityName, setFacilityName] = useState("");
  const [facilityType, setFacilityType] = useState<CareFacilityType>("clinic");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [district, setDistrict] = useState("Kampala");
  const [area, setArea] = useState("");

  // Practitioner registration
  const [docName, setDocName] = useState("");
  const [docReg, setDocReg] = useState("");
  const [docSpecs, setDocSpecs] = useState("General Practice");
  const [docType, setDocType] = useState<CarePractitionerType>("independent");

  // Walk-in form
  const [walkInName, setWalkInName] = useState("");
  const [walkInPriority, setWalkInPriority] = useState<"routine" | "urgent" | "emergency_triage">("routine");

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ws, appts, planRes] = await Promise.all([
        api.carePartnerWorkspace(),
        api.carePartnerAppointments(),
        api.careSubscriptionPlans(),
      ]);
      setFacilities(ws.facilities ?? []);
      setPractitioner(ws.practitioner ?? null);
      setAffiliations(ws.affiliations ?? []);
      setAppointments(appts.appointments ?? []);
      setPlans(planRes.plans ?? []);
      if (!selectedFacilityId && ws.facilities?.length) {
        setSelectedFacilityId(ws.facilities[0].id);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [selectedFacilityId]);

  const loadQueue = useCallback(async (facilityId: string) => {
    if (!facilityId) return;
    setError(null);
    try {
      const res = await api.carePartnerQueue(facilityId);
      setQueue(res.queue ?? []);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (tab === "queue" && selectedFacilityId) {
      void loadQueue(selectedFacilityId);
    }
  }, [tab, selectedFacilityId, loadQueue]);

  const handleConfirm = async (id: string) => {
    setError(null);
    try {
      await api.carePartnerConfirmAppointment(id);
      setNotice("Appointment confirmed and patient notified.");
      await loadWorkspace();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const handleDecline = async (id: string) => {
    setError(null);
    try {
      await api.carePartnerDeclineAppointment(id, "Requested slot unavailable; please choose another time.");
      setNotice("Appointment declined and patient notified.");
      await loadWorkspace();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const handleDelay = async (id: string, minutes: number) => {
    setError(null);
    try {
      await api.carePartnerDelayAppointment(id, { delay_minutes: minutes, delay_reason: "Clinic running behind schedule" });
      setNotice(`Delay (+${minutes} min) posted to patient.`);
      await loadWorkspace();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const handleQueueStatus = async (entryId: string, status: CareQueueStatus) => {
    setError(null);
    try {
      await api.carePartnerUpdateQueueStatus(entryId, { status });
      setNotice(`Queue status updated to ${status}.`);
      if (selectedFacilityId) await loadQueue(selectedFacilityId);
      await loadWorkspace();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const handleWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const aff = affiliations.find((a) => a.facility_id === selectedFacilityId) ?? affiliations[0];
    if (!aff) {
      setError("Create and verify a practitioner-facility affiliation before registering walk-ins.");
      return;
    }
    setError(null);
    try {
      const res = await api.carePartnerCreateWalkIn({
        facility_id: aff.facility_id,
        practitioner_id: aff.practitioner_id,
        affiliation_id: aff.id,
        patient_name: walkInName.trim(),
        priority_level: walkInPriority,
      });
      setWalkInName("");
      setNotice(`Walk-in checked in with ticket ${res.ticket_number}.`);
      await loadQueue(aff.facility_id);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleRegisterFacility = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.carePartnerRegisterFacility({
        name: facilityName.trim(),
        facility_type: facilityType,
        license_number: licenseNumber.trim(),
        district: district.trim(),
        area: area.trim(),
      });
      setNotice(`Facility submitted for Admin verification (${res.id}).`);
      setFacilityName("");
      setLicenseNumber("");
      await loadWorkspace();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleRegisterPractitioner = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.carePartnerRegisterPractitioner({
        full_name: docName.trim(),
        registration_number: docReg.trim(),
        specialties: docSpecs.split(",").map((s) => s.trim()).filter(Boolean),
        practitioner_type: docType,
      });
      setNotice(`Practitioner profile submitted for Admin verification (${res.id}).`);
      setDocName("");
      setDocReg("");
      await loadWorkspace();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handleSubscribe = async (planCode: string) => {
    const targetId = selectedFacilityId || practitioner?.id;
    const targetType = selectedFacilityId ? "facility" : "practitioner";
    if (!targetId) {
      setError("Register a facility or practitioner profile first.");
      return;
    }
    setError(null);
    try {
      const res = await api.careSubscribe({
        subscriber_type: targetType,
        subscriber_id: targetId,
        plan_code: planCode,
      });
      setNotice(`Subscribed to ${res.plan_code}. Invoice ref: ${res.receipt_ref} (UGX ${res.amount_ugx.toLocaleString()}).`);
      await loadWorkspace();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Peebee Care — Partner Desk</h1>
        <button type="button" onClick={() => void loadWorkspace()} className="rounded-xl border px-3 py-1.5 text-xs font-medium">
          Refresh
        </button>
      </div>

      <div className="filter-bar" role="tablist" aria-label="Partner Care sections">
        {(
          [
            ["desk", "Appointments Desk"],
            ["queue", "Live Queue"],
            ["schedules", "Schedules & Leave"],
            ["display_services", "TV Display & Labs"],
            ["onboarding", "Onboarding & Licenses"],
            ["subscriptions", "Subscriptions"],
            ["clinical_sandbox", "Clinical Sandbox"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className="px-4 py-2 text-sm font-medium whitespace-nowrap"
          >
            {label}
          </button>
        ))}
      </div>

      {notice && <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</div>}

      {tab === "clinical_sandbox" && <ClinicalSandboxPanel practitioner={practitioner} facilities={facilities} />}

      {tab === "schedules" && (
        <ScheduleAndLeavePanel
          facilities={facilities}
          practitioner={practitioner}
          affiliations={affiliations}
          onChanged={loadWorkspace}
        />
      )}
      {tab === "display_services" && <Wave1PartnerPanel facilityId={selectedFacilityId} />}

      {tab === "desk" && (
        <section className="space-y-3">
          {loading ? (
            <p className="rounded-2xl bg-white p-6 text-sm">Loading appointments…</p>
          ) : appointments.length === 0 ? (
            <p className="rounded-2xl bg-white p-6 text-sm text-neutral-600">No appointments yet for your facilities.</p>
          ) : (
            appointments.map((a) => (
              <article key={a.id} className="rounded-2xl bg-white p-4 shadow-sm space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase text-neutral-500">
                    {a.booking_ref} · {a.facility_name}
                  </span>
                  <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-semibold uppercase">{a.status}</span>
                </div>
                <p className="font-semibold">
                  {a.patient_name ?? "Patient"}
                  {a.dependant_name ? ` (Dependant: ${a.dependant_name})` : ""} → {a.practitioner_name}
                </p>
                <p className="text-sm text-neutral-600">
                  {a.appointment_date} · {a.slot_start}–{a.slot_end}
                  {a.delay_minutes > 0 ? ` · Delay +${a.delay_minutes}m` : ""}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {a.status === "requested" && (
                    <>
                      <button type="button" onClick={() => void handleConfirm(a.id)} className="rounded-xl bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white">
                        Confirm
                      </button>
                      <button type="button" onClick={() => void handleDecline(a.id)} className="rounded-xl border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700">
                        Decline
                      </button>
                    </>
                  )}
                  {(a.status === "confirmed" || a.status === "rescheduled") && (
                    <button type="button" onClick={() => void handleDelay(a.id, 20)} className="rounded-xl border px-3 py-1.5 text-xs font-medium">
                      Notify +20m Delay
                    </button>
                  )}
                </div>
              </article>
            ))
          )}
        </section>
      )}

      {tab === "queue" && (
        <section className="space-y-4">
          {facilities.length > 0 && (
            <select
              aria-label="Select facility queue"
              value={selectedFacilityId}
              onChange={(e) => setSelectedFacilityId(e.target.value)}
              className="rounded-xl border px-3 py-2 text-sm"
            >
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({f.verification_status})
                </option>
              ))}
            </select>
          )}

          <form onSubmit={handleWalkIn} className="rounded-2xl bg-white p-4 shadow-sm flex flex-wrap items-center gap-2">
            <input
              type="text"
              required
              placeholder="Walk-in patient name"
              value={walkInName}
              onChange={(e) => setWalkInName(e.target.value)}
              className="flex-1 rounded-xl border px-3 py-2 text-sm"
            />
            <select
              value={walkInPriority}
              onChange={(e) => setWalkInPriority(e.target.value as "routine" | "urgent" | "emergency_triage")}
              className="rounded-xl border px-3 py-2 text-sm"
            >
              <option value="routine">Routine</option>
              <option value="urgent">Urgent (Clinician Triage)</option>
              <option value="emergency_triage">Emergency Triage</option>
            </select>
            <button type="submit" className="rounded-xl bg-neutral-900 px-4 py-2 text-sm font-medium text-white">
              Add Walk-In
            </button>
          </form>

          {queue.length === 0 ? (
            <p className="rounded-2xl bg-white p-6 text-sm text-neutral-600">No patients checked into the queue today.</p>
          ) : (
            <div className="space-y-2">
              {queue.map((q) => (
                <div key={q.id} className="rounded-2xl bg-white p-4 shadow-sm flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      Ticket {q.ticket_number} · {q.status.toUpperCase()}
                      {q.priority_level !== "routine" ? ` · ${q.priority_level.toUpperCase()}` : ""}
                    </p>
                    <p className="text-xs text-neutral-500">
                      Slot: {q.slot_start} · {q.is_walk_in ? "Walk-in" : "Scheduled"}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => void handleQueueStatus(q.id, "called")} className="rounded-xl bg-neutral-900 px-3 py-1.5 text-xs text-white">
                      Call
                    </button>
                    <button type="button" onClick={() => void handleQueueStatus(q.id, "attending")} className="rounded-xl border px-3 py-1.5 text-xs">
                      Attending
                    </button>
                    <button type="button" onClick={() => void handleQueueStatus(q.id, "completed")} className="rounded-xl border border-emerald-400 px-3 py-1.5 text-xs text-emerald-800">
                      Complete
                    </button>
                    <button type="button" onClick={() => void handleQueueStatus(q.id, "no_show")} className="rounded-xl border border-red-300 px-3 py-1.5 text-xs text-red-700">
                      No-Show
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === "onboarding" && (
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <form onSubmit={handleRegisterFacility} className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
            <h2 className="text-base font-semibold">Register Facility / Consulting Room</h2>
            <input type="text" required placeholder="Facility name" value={facilityName} onChange={(e) => setFacilityName(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <select value={facilityType} onChange={(e) => setFacilityType(e.target.value as CareFacilityType)} className="w-full rounded-xl border px-3 py-2 text-sm">
              <option value="clinic">Clinic</option>
              <option value="hospital">Hospital</option>
              <option value="consulting_room">Independent Consulting Room</option>
            </select>
            <input type="text" required placeholder="UMDPC / MoH License Number" value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <input type="text" placeholder="District" value={district} onChange={(e) => setDistrict(e.target.value)} className="rounded-xl border px-3 py-2 text-sm" />
              <input type="text" placeholder="Area / Suburb" value={area} onChange={(e) => setArea(e.target.value)} className="rounded-xl border px-3 py-2 text-sm" />
            </div>
            <button type="submit" className="rounded-xl bg-neutral-900 px-4 py-2 text-sm font-medium text-white">
              Submit Facility
            </button>
          </form>

          <form onSubmit={handleRegisterPractitioner} className="rounded-2xl bg-white p-5 shadow-sm space-y-3">
            <h2 className="text-base font-semibold">Register Practitioner Profile</h2>
            <input type="text" required placeholder="Doctor full name" value={docName} onChange={(e) => setDocName(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <input type="text" required placeholder="UMDPC Registration Number" value={docReg} onChange={(e) => setDocReg(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <input type="text" placeholder="Specialties (comma-separated)" value={docSpecs} onChange={(e) => setDocSpecs(e.target.value)} className="w-full rounded-xl border px-3 py-2 text-sm" />
            <select value={docType} onChange={(e) => setDocType(e.target.value as CarePractitionerType)} className="w-full rounded-xl border px-3 py-2 text-sm">
              <option value="independent">Independent Practitioner</option>
              <option value="hospital_doctor">Hospital Doctor</option>
              <option value="visiting_doctor">Visiting Specialist</option>
            </select>
            <button type="submit" className="rounded-xl bg-neutral-900 px-4 py-2 text-sm font-medium text-white">
              Submit Practitioner
            </button>
          </form>
        </section>
      )}

      {tab === "subscriptions" && (
        <section className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {plans.map((p) => (
              <div key={p.code} className="rounded-2xl bg-white p-5 shadow-sm space-y-2">
                <h2 className="font-semibold">{p.name}</h2>
                <p className="text-lg font-bold">UGX {Number(p.monthly_fee_ugx).toLocaleString()} / month</p>
                <p className="text-xs text-neutral-600">
                  {p.sms_allowance} SMS included · Up to {p.max_doctors} doctor(s) · {p.max_staff_seats} staff seat(s)
                </p>
                <button
                  type="button"
                  onClick={() => void handleSubscribe(p.code)}
                  className="rounded-xl bg-neutral-900 px-4 py-2 text-xs font-medium text-white"
                >
                  Select Plan
                </button>
              </div>
            ))}
          </div>
          <PartnerInvoicesList facilityId={selectedFacilityId} />
        </section>
      )}
    </main>
  );
}
