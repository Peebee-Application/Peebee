"use client";

import { useEffect, useState } from "react";

interface PractitionerListing {
  practitioner_id: string;
  full_name: string;
  qualifications: string;
  specialties_json: string;
  languages_json: string;
  practitioner_type: string;
  affiliation_id: string;
  consultation_fee_ugx: number;
  is_facility_estimate: number;
  facility_id: string;
  facility_name: string;
  facility_type: string;
  district: string;
  area: string;
}

interface SlotOption {
  slot_start: string;
  slot_end: string;
  available: number;
}

interface Appointment {
  id: string;
  booking_ref: string;
  practitioner_name: string;
  facility_name: string;
  appointment_date: string;
  slot_start: string;
  slot_end: string;
  status: string;
  estimated_wait_minutes: number;
  delay_minutes: number;
  ticket_number?: string | null;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";

const PRACTICE_DOCTORS: PractitionerListing[] = [
  {
    practitioner_id: "prac_demo_1",
    full_name: "Dr. Sarah Okello",
    qualifications: "MBChB, MMed (Pediatrics)",
    specialties_json: '["Pediatrics","General Practice"]',
    languages_json: '["English","Luganda"]',
    practitioner_type: "independent",
    affiliation_id: "aff_demo_1",
    consultation_fee_ugx: 50000,
    is_facility_estimate: 0,
    facility_id: "fac_demo_1",
    facility_name: "Kololo Care Clinic",
    facility_type: "clinic",
    district: "Kampala",
    area: "Kololo",
  },
  {
    practitioner_id: "prac_demo_2",
    full_name: "Dr. David Mukasa",
    qualifications: "MBChB, MMed (Internal Medicine)",
    specialties_json: '["Internal Medicine","Cardiology"]',
    languages_json: '["English","Luganda","Runyankole"]',
    practitioner_type: "hospital_doctor",
    affiliation_id: "aff_demo_2",
    consultation_fee_ugx: 80000,
    is_facility_estimate: 1,
    facility_id: "fac_demo_2",
    facility_name: "Nakasero Specialist Hospital",
    facility_type: "hospital",
    district: "Kampala",
    area: "Nakasero",
  },
];

export default function CustomerCarePage() {
  const [practiceMode, setPracticeMode] = useState(true);
  const [tab, setTab] = useState<"directory" | "appointments">("directory");
  const [practitioners, setPractitioners] = useState<PractitionerListing[]>(PRACTICE_DOCTORS);
  const [appointments, setAppointments] = useState<Appointment[]>([
    {
      id: "appt_demo_1",
      booking_ref: "PB-CARE-DEMO1",
      practitioner_name: "Dr. Sarah Okello",
      facility_name: "Kololo Care Clinic",
      appointment_date: new Date().toISOString().slice(0, 10),
      slot_start: "10:00",
      slot_end: "10:30",
      status: "confirmed",
      estimated_wait_minutes: 10,
      delay_minutes: 0,
      ticket_number: "A03",
    },
  ]);
  const [specialty, setSpecialty] = useState("");
  const [district, setDistrict] = useState("");
  const [selected, setSelected] = useState<PractitionerListing | null>(null);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (practiceMode) {
      setPractitioners(
        PRACTICE_DOCTORS.filter((p) => {
          if (specialty && !p.specialties_json.toLowerCase().includes(specialty.toLowerCase())) return false;
          if (district && !`${p.district} ${p.area}`.toLowerCase().includes(district.toLowerCase())) return false;
          return true;
        })
      );
      return;
    }
    const params = new URLSearchParams();
    if (specialty) params.set("specialty", specialty);
    if (district) params.set("district", district);
    fetch(`${API_BASE}/v1/care/directory/practitioners?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => setPractitioners(d.practitioners ?? []))
      .catch(() => setPractitioners([]));
  }, [specialty, district, practiceMode]);

  const loadAppointments = () => {
    const token = typeof window !== "undefined" ? localStorage.getItem("peebee_token") : null;
    if (!token) return;
    fetch(`${API_BASE}/v1/care/appointments`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((d) => setAppointments(d.appointments ?? []))
      .catch(() => setAppointments([]));
  };

  useEffect(() => {
    if (tab === "appointments") loadAppointments();
  }, [tab]);

  const loadSlots = (p: PractitionerListing, targetDate: string) => {
    setSelected(p);
    fetch(`${API_BASE}/v1/care/directory/practitioners/${p.practitioner_id}/slots?facility_id=${p.facility_id}&date=${targetDate}`)
      .then((r) => r.json())
      .then((d) => setSlots(d.slots ?? []))
      .catch(() => setSlots([]));
  };

  const bookSlot = async (slot: SlotOption) => {
    if (!selected) return;
    const token = localStorage.getItem("peebee_token");
    if (!token) {
      setMessage("Please sign in to request an appointment.");
      return;
    }
    const res = await fetch(`${API_BASE}/v1/care/appointments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        practitioner_id: selected.practitioner_id,
        facility_id: selected.facility_id,
        affiliation_id: selected.affiliation_id,
        appointment_date: date,
        slot_start: slot.slot_start,
        slot_end: slot.slot_end,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error ?? "Could not submit request.");
      return;
    }
    setMessage(`Request ${data.booking_ref} submitted. Awaiting facility confirmation.`);
    setSelected(null);
    setTab("appointments");
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-6">
      <h1 className="page-title mb-4">Peebee Care</h1>

      <div className="filter-bar mb-4" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "directory"}
          onClick={() => setTab("directory")}
          className="px-4 py-2 text-sm font-medium"
        >
          Find a Doctor
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "appointments"}
          onClick={() => setTab("appointments")}
          className="px-4 py-2 text-sm font-medium"
        >
          My Appointments
        </button>
      </div>

      {message && (
        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {message}
        </div>
      )}

      {tab === "directory" && (
        <section className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="field-box flex items-center rounded-xl px-3 py-2">
              <input
                type="text"
                placeholder="Specialty (e.g. Pediatrics, General)"
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                className="w-full text-sm outline-none"
              />
            </div>
            <div className="field-box flex items-center rounded-xl px-3 py-2">
              <input
                type="text"
                placeholder="District or area (e.g. Kampala, Kololo)"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="w-full text-sm outline-none"
              />
            </div>
          </div>

          {practitioners.length === 0 ? (
            <p className="rounded-xl bg-white p-6 text-sm text-neutral-600">
              No verified practitioners match your filter yet.
            </p>
          ) : (
            <div className="space-y-3">
              {practitioners.map((p) => (
                <div key={p.affiliation_id} className="rounded-2xl bg-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold">{p.full_name}</h2>
                      <p className="text-sm text-neutral-600">
                        {p.facility_name} ({p.facility_type}) · {p.district} {p.area}
                      </p>
                      <p className="mt-1 text-xs text-neutral-500">
                        {p.is_facility_estimate ? "Estimated fee: " : "Consultation fee: "}
                        UGX {Number(p.consultation_fee_ugx ?? 0).toLocaleString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => loadSlots(p, date)}
                      className="rounded-xl bg-neutral-900 px-4 py-2 text-sm font-medium text-white"
                    >
                      View Slots
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {selected && (
            <div className="rounded-2xl border border-neutral-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-semibold">
                  Available times for {selected.full_name} at {selected.facility_name}
                </h3>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    loadSlots(selected, e.target.value);
                  }}
                  className="rounded-lg px-2 py-1 text-sm"
                />
              </div>
              {slots.length === 0 ? (
                <p className="text-sm text-neutral-600">No open slots on this date.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {slots.map((s) => (
                    <button
                      key={s.slot_start}
                      type="button"
                      onClick={() => bookSlot(s)}
                      className="rounded-xl border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100"
                    >
                      {s.slot_start} – {s.slot_end}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {tab === "appointments" && (
        <section className="space-y-3">
          {appointments.length === 0 ? (
            <p className="rounded-xl bg-white p-6 text-sm text-neutral-600">
              No appointments found.
            </p>
          ) : (
            appointments.map((a) => (
              <div key={a.id} className="rounded-2xl bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    {a.booking_ref}
                  </span>
                  <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-medium">
                    {a.status}
                  </span>
                </div>
                <p className="mt-1 font-semibold">{a.practitioner_name}</p>
                <p className="text-sm text-neutral-600">
                  {a.facility_name} · {a.appointment_date} at {a.slot_start}
                </p>
                {a.ticket_number && (
                  <p className="mt-2 text-sm font-medium text-emerald-700">
                    Queue Ticket: {a.ticket_number}
                  </p>
                )}
              </div>
            ))
          )}
        </section>
      )}
    </main>
  );
}
