"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type {
  CareAppointment,
  CareDependant,
  CareLocale,
  CareNotification,
  CarePractitionerListing,
  CareSlotOption,
} from "@peebee/shared";
import { api, errorMessage } from "../../lib/api";
import {
  CARE_LOCALE_COPY,
  CareServicesDirectoryPanel,
  CareWaitlistRemindersWalletPanel,
  EmergencyGuidanceBanner,
} from "../../components/care/Wave1Panels";
import { HealthVaultPanel } from "../../components/care/HealthVaultPanel";

type CareTab = "directory" | "services" | "appointments" | "reminders" | "vault" | "dependants" | "updates";

function parseJsonList(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export default function CustomerCarePage() {
  const [locale, setLocale] = useState<CareLocale>("en");
  const [tab, setTab] = useState<CareTab>("directory");
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Directory filters & data
  const [query, setQuery] = useState("");
  const [profession, setProfession] = useState<"all" | "doctor" | "nurse" | "midwife" | "clinical_officer">("all");
  const [specialty, setSpecialty] = useState("");
  const [district, setDistrict] = useState("");
  const [language, setLanguage] = useState("");
  const [facilityType, setFacilityType] = useState("");
  const [maxFee, setMaxFee] = useState("");
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [radiusKm, setRadiusKm] = useState("");
  const [sortBy, setSortBy] = useState<"nearest" | "fee_asc" | "fee_desc" | "name_asc" | "newest">("name_asc");
  const [practitioners, setPractitioners] = useState<CarePractitionerListing[]>([]);

  // Slot & booking modal state
  const [selected, setSelected] = useState<CarePractitionerListing | null>(null);
  const [date, setDate] = useState(() => new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10));
  const [slots, setSlots] = useState<CareSlotOption[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsReason, setSlotsReason] = useState<string | null>(null);
  const [bookingDependantId, setBookingDependantId] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Appointments, dependants, notifications
  const [appointments, setAppointments] = useState<CareAppointment[]>([]);
  const [dependants, setDependants] = useState<CareDependant[]>([]);
  const [notifications, setNotifications] = useState<CareNotification[]>([]);

  // Dependant form
  const [depName, setDepName] = useState("");
  const [depRel, setDepRel] = useState("child");
  const [depDob, setDepDob] = useState("");

  // Reschedule state
  const [reschedulingId, setReschedulingId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(() => new Date(Date.now() + 27 * 3600 * 1000).toISOString().slice(0, 10));
  const [rescheduleStart, setRescheduleStart] = useState("10:00");
  const [rescheduleEnd, setRescheduleEnd] = useState("10:30");

  useEffect(() => {
    const sync = () => setOffline(typeof navigator !== "undefined" && !navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const useMyLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("Location is not available on this device. Filter by city or town instead.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setSortBy("nearest");
        if (!radiusKm) setRadiusKm("10");
        setLocating(false);
      },
      () => {
        setError("Could not read your location. You can still search by city or town.");
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 },
    );
  };

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.careDirectoryPractitioners({
        q: query.trim() || undefined,
        profession: profession !== "all" ? profession : undefined,
        specialty: specialty.trim() || undefined,
        district: district.trim() || undefined,
        language: language.trim() || undefined,
        facility_type: facilityType || undefined,
        max_fee_ugx: maxFee ? Number(maxFee) : undefined,
        lat: userCoords?.lat,
        lng: userCoords?.lng,
        radius_km: userCoords && radiusKm ? Number(radiusKm) : undefined,
        sort: sortBy,
      });
      setPractitioners(res.practitioners ?? []);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [query, profession, specialty, district, language, facilityType, maxFee, userCoords, radiusKm, sortBy]);

  const loadAppointments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [apptRes, depRes] = await Promise.all([
        api.careMyAppointments(),
        api.careDependants().catch(() => ({ dependants: [] })),
      ]);
      setAppointments(apptRes.appointments ?? []);
      setDependants(depRes.dependants ?? []);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDependants = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.careDependants();
      setDependants(res.dependants ?? []);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.careNotifications();
      setNotifications(res.notifications ?? []);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "directory") void loadDirectory();
    if (tab === "appointments") void loadAppointments();
    if (tab === "dependants") void loadDependants();
    if (tab === "updates") void loadNotifications();
  }, [tab, loadDirectory, loadAppointments, loadDependants, loadNotifications]);

  const openSlots = async (p: CarePractitionerListing, targetDate: string) => {
    setSelected(p);
    setSlotsLoading(true);
    setSlotsReason(null);
    setError(null);
    try {
      const [slotRes, depRes] = await Promise.all([
        api.carePractitionerSlots(p.practitioner_id, { facility_id: p.facility_id, date: targetDate }),
        api.careDependants().catch(() => ({ dependants: [] })),
      ]);
      setSlots(slotRes.slots ?? []);
      setSlotsReason(slotRes.unavailable_reason ?? null);
      setDependants(depRes.dependants ?? []);
    } catch (e) {
      setError(errorMessage(e));
      setSlots([]);
    } finally {
      setSlotsLoading(false);
    }
  };

  const handleBook = async (slot: CareSlotOption) => {
    if (!selected || submitting) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.careBookAppointment({
        practitioner_id: selected.practitioner_id,
        facility_id: selected.facility_id,
        affiliation_id: selected.affiliation_id,
        appointment_date: date,
        slot_start: slot.slot_start,
        slot_end: slot.slot_end,
        dependant_id: bookingDependantId || undefined,
      });
      setNotice(`Request ${res.booking_ref} submitted. Status: ${res.status}. Awaiting facility confirmation.`);
      setSelected(null);
      setTab("appointments");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckIn = async (id: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await api.careCheckInAppointment(id);
      setNotice(`Checked in. Private queue ticket: ${res.ticket_number}.`);
      await loadAppointments();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const handleCancel = async (id: string) => {
    setError(null);
    setNotice(null);
    try {
      await api.careCancelAppointment(id, "Cancelled by patient");
      setNotice("Appointment cancelled.");
      await loadAppointments();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const handleReschedule = async (id: string) => {
    setError(null);
    setNotice(null);
    try {
      await api.careRescheduleAppointment(id, {
        appointment_date: rescheduleDate,
        slot_start: rescheduleStart,
        slot_end: rescheduleEnd,
      });
      setReschedulingId(null);
      setNotice("Appointment rescheduled.");
      await loadAppointments();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const handleAddDependant = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.careAddDependant({
        full_name: depName.trim(),
        relationship: depRel,
        date_of_birth: depDob || undefined,
        consent_confirmed: true,
      });
      setDepName("");
      setDepDob("");
      setNotice("Dependant added.");
      await loadDependants();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-6">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 className="page-title">Peebee Care</h1>
        <select
          aria-label="Language"
          value={locale}
          onChange={(e) => setLocale(e.target.value as CareLocale)}
          className="rounded-xl px-2.5 py-1.5 text-xs font-medium"
        >
          {(Object.entries(CARE_LOCALE_COPY) as Array<[CareLocale, { label: string }]>).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </select>
      </div>

      <EmergencyGuidanceBanner locale={locale} />

      {offline && (
        <div role="status" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          You appear to be offline. Reconnect to view live doctor availability and manage appointments.
        </div>
      )}

      <div className="filter-bar mb-4" role="tablist" aria-label="Peebee Care sections">
        {(
          [
            ["directory", "Doctors & Nurses"],
            ["services", "Labs & Services"],
            ["appointments", "Appointments"],
            ["reminders", "Waitlist & Accounts"],
            ["vault", "Health Vault"],
            ["dependants", "Dependants"],
            ["updates", "Updates"],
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

      {notice && (
        <div role="status" className="mb-4 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              if (tab === "directory") void loadDirectory();
              if (tab === "appointments") void loadAppointments();
              if (tab === "dependants") void loadDependants();
              if (tab === "updates") void loadNotifications();
            }}
            className="rounded-lg bg-red-900 px-3 py-1 text-xs font-medium text-white"
          >
            Retry
          </button>
        </div>
      )}

      {tab === "directory" && (
        <section className="space-y-4">
          <div className="filter-bar" role="tablist" aria-label="Practitioner role">
            {(
              [
                ["all", "All"],
                ["doctor", "Doctors"],
                ["nurse", "Nurses"],
                ["midwife", "Midwives"],
                ["clinical_officer", "Clinical Officers"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                role="tab"
                aria-selected={profession === val}
                onClick={() => setProfession(val)}
                className="px-3.5 py-1.5 text-xs font-medium whitespace-nowrap"
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="field-box rounded-xl px-3 py-2 sm:col-span-2">
              <input
                type="search"
                aria-label="Search doctors, nurses, specialties, or clinics"
                placeholder="Search doctor, nurse, specialty, or clinic…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full text-sm outline-none"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={userCoords ? () => { setUserCoords(null); setRadiusKm(""); if (sortBy === "nearest") setSortBy("name_asc"); } : useMyLocation}
                disabled={locating}
                className="flex-1 rounded-xl bg-[var(--ink,#18181b)] px-3 py-2 text-xs font-medium text-white whitespace-nowrap disabled:opacity-50"
              >
                {locating ? "Locating…" : userCoords ? "Near me · On" : "Use my location"}
              </button>
              {userCoords && (
                <select
                  aria-label="Distance radius"
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(e.target.value)}
                  className="rounded-xl px-2.5 py-2 text-xs"
                >
                  <option value="">Any distance</option>
                  <option value="2">Within 2 km</option>
                  <option value="5">Within 5 km</option>
                  <option value="10">Within 10 km</option>
                  <option value="25">Within 25 km</option>
                  <option value="50">Within 50 km</option>
                </select>
              )}
            </div>

            <select
              aria-label="Sort practitioners"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="rounded-xl px-3 py-2 text-sm"
            >
              {userCoords && <option value="nearest">Nearest first</option>}
              <option value="name_asc">Name (A–Z)</option>
              <option value="fee_asc">Lowest fee first</option>
              <option value="fee_desc">Highest fee first</option>
              <option value="newest">Recently verified</option>
            </select>

            <div className="field-box rounded-xl px-3 py-2">
              <input
                type="text"
                aria-label="City, town, or district"
                placeholder="City / town (e.g. Kampala, Entebbe)"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="w-full text-sm outline-none"
              />
            </div>
            <div className="field-box rounded-xl px-3 py-2">
              <input
                type="text"
                aria-label="Specialty"
                placeholder="Specialty (e.g. Pediatrics)"
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                className="w-full text-sm outline-none"
              />
            </div>
            <div className="field-box rounded-xl px-3 py-2">
              <input
                type="text"
                aria-label="Language"
                placeholder="Language (e.g. Luganda)"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full text-sm outline-none"
              />
            </div>
            <div className="flex gap-2">
              <select
                aria-label="Facility type"
                value={facilityType}
                onChange={(e) => setFacilityType(e.target.value)}
                className="flex-1 rounded-xl px-2.5 py-2 text-xs"
              >
                <option value="">All facilities</option>
                <option value="hospital">Hospital</option>
                <option value="clinic">Clinic</option>
                <option value="consulting_room">Consulting Room</option>
              </select>
              <div className="field-box w-28 rounded-xl px-2.5 py-2">
                <input
                  type="number"
                  aria-label="Max fee UGX"
                  placeholder="Max UGX"
                  value={maxFee}
                  onChange={(e) => setMaxFee(e.target.value)}
                  className="w-full text-xs outline-none"
                />
              </div>
            </div>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-[var(--surface-1,#fff)] p-6 text-sm text-[var(--ink-muted,#666)]">
              Loading verified doctors and nurses…
            </div>
          ) : practitioners.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface-1,#fff)] p-6 text-sm text-[var(--ink-muted,#666)]">
              No verified doctors or nurses match your current filters. Try widening your distance radius or clearing a filter.
            </div>
          ) : (
            <div className="space-y-3">
              {practitioners.map((p) => {
                const specs = parseJsonList(p.specialties_json);
                const langs = parseJsonList(p.languages_json);
                const profLabel = (p.profession ?? "doctor").replace("_", " ");
                return (
                  <article key={p.affiliation_id} className="rounded-2xl bg-[var(--surface-1,#fff)] p-4 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-semibold">{p.full_name}</h2>
                          <span className="rounded-full bg-[var(--surface-muted,#f4f4f5)] px-2.5 py-0.5 text-xs font-medium capitalize">
                            {profLabel}
                          </span>
                          {typeof p.distance_km === "number" && (
                            <span className="rounded-full bg-[var(--surface-muted,#f4f4f5)] px-2.5 py-0.5 text-xs font-semibold">
                              {p.distance_km} km away
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--ink-muted,#555)]">
                          {p.qualifications ? `${p.qualifications} · ` : ""}
                          Reg: {p.registration_number} ({p.licensing_body})
                        </p>
                        <p className="text-sm">
                          {p.facility_name} ({p.facility_type.replace("_", " ")}) · {p.district}
                          {p.area ? `, ${p.area}` : ""}
                        </p>
                        {specs.length > 0 && (
                          <p className="text-xs text-[var(--ink-muted,#555)]">
                            Specialties: {specs.join(", ")} · Languages: {langs.join(", ")}
                          </p>
                        )}
                        <p className="text-xs font-medium">
                          {p.is_facility_estimate ? "Facility estimate: " : "Consultation fee: "}
                          UGX {Number(p.consultation_fee_ugx ?? 0).toLocaleString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void openSlots(p, date)}
                        className="rounded-xl bg-[var(--ink,#18181b)] px-4 py-2 text-sm font-medium text-white"
                      >
                        Check Times
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {selected && (
            <div className="rounded-2xl border border-neutral-200 bg-[var(--surface-1,#fff)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold">
                    {selected.full_name} at {selected.facility_name}
                  </h3>
                  <p className="text-xs text-[var(--ink-muted,#666)]">
                    All times are in Uganda time (Africa/Kampala). Requests require facility confirmation.
                  </p>
                </div>
                <button type="button" onClick={() => setSelected(null)} className="text-xs underline">
                  Close
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="date"
                  aria-label="Appointment date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    void openSlots(selected, e.target.value);
                  }}
                  className="rounded-xl px-3 py-2 text-sm"
                />
                <select
                  aria-label="Booking for"
                  value={bookingDependantId}
                  onChange={(e) => setBookingDependantId(e.target.value)}
                  className="rounded-xl px-3 py-2 text-sm"
                >
                  <option value="">Booking for myself</option>
                  {dependants.map((d) => (
                    <option key={d.id} value={d.id}>
                      Dependant: {d.full_name} ({d.relationship})
                    </option>
                  ))}
                </select>
              </div>

              {slotsLoading ? (
                <p className="text-sm text-[var(--ink-muted,#666)]">Checking live availability…</p>
              ) : slotsReason ? (
                <p className="text-sm text-amber-800">{slotsReason}</p>
              ) : slots.length === 0 ? (
                <div className="space-y-2">
                  <p className="text-sm text-[var(--ink-muted,#666)]">No open slots on this date.</p>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await api.careJoinWaitlist({
                          practitioner_id: selected.practitioner_id,
                          facility_id: selected.facility_id,
                          affiliation_id: selected.affiliation_id,
                          preferred_date: date,
                          dependant_id: bookingDependantId || undefined,
                          preferred_language: locale,
                        });
                        setNotice("Joined waitlist. You will be alerted automatically if an earlier slot opens.");
                        setSelected(null);
                        setTab("reminders");
                      } catch (e) {
                        setError(errorMessage(e));
                      }
                    }}
                    className="rounded-xl bg-[var(--ink,#18181b)] px-4 py-2 text-xs font-medium text-white"
                  >
                    {CARE_LOCALE_COPY[locale].joinWaitlist}
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {slots.map((s) => (
                    <button
                      key={s.slot_start}
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleBook(s)}
                      className="rounded-xl border border-neutral-300 px-3 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-50"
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

      {tab === "services" && <CareServicesDirectoryPanel />}
      {tab === "reminders" && <CareWaitlistRemindersWalletPanel locale={locale} />}
      {tab === "vault" && <HealthVaultPanel />}

      {tab === "appointments" && (
        <section className="space-y-3">
          {loading ? (
            <p className="rounded-2xl bg-[var(--surface-1,#fff)] p-6 text-sm">Loading appointments…</p>
          ) : appointments.length === 0 ? (
            <p className="rounded-2xl bg-[var(--surface-1,#fff)] p-6 text-sm text-[var(--ink-muted,#666)]">
              You have no appointments yet. Find a verified doctor to request a visit.
            </p>
          ) : (
            appointments.map((a) => (
              <article key={a.id} className="rounded-2xl bg-[var(--surface-1,#fff)] p-4 shadow-sm space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted,#666)]">
                    Ref: {a.booking_ref}
                  </span>
                  <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-semibold uppercase">
                    {a.status.replace("_", " ")}
                  </span>
                </div>
                <p className="font-semibold">{a.practitioner_name}</p>
                <p className="text-sm text-[var(--ink-muted,#555)]">
                  {a.facility_name} · {a.appointment_date} · {a.slot_start}–{a.slot_end} ({a.timezone})
                </p>
                <div className="flex flex-wrap gap-3 text-xs text-[var(--ink-muted,#555)]">
                  <span>Est. wait: {a.estimated_wait_minutes} min</span>
                  {a.delay_minutes > 0 && (
                    <span className="font-semibold text-amber-800">
                      Delay: +{a.delay_minutes} min{a.delay_reason ? ` (${a.delay_reason})` : ""}
                    </span>
                  )}
                  <span>Fee: UGX {Number(a.fee_ugx ?? 0).toLocaleString()}</span>
                </div>
                {a.arrival_instructions && <p className="text-xs text-[var(--ink-muted,#555)]">{a.arrival_instructions}</p>}
                {a.ticket_number && (
                  <p className="text-sm font-semibold text-emerald-700">
                    Private Queue Ticket: {a.ticket_number} ({a.queue_status ?? "waiting"})
                  </p>
                )}

                <div className="flex flex-wrap gap-2 pt-2">
                  {(a.status === "confirmed" || a.status === "rescheduled") && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleCheckIn(a.id)}
                        className="rounded-xl bg-[var(--ink,#18181b)] px-3 py-1.5 text-xs font-medium text-white"
                      >
                        Check In at Facility
                      </button>
                      <Link
                        href={`/ride/car?dest=${encodeURIComponent(a.facility_name ?? "Clinic")}`}
                        className="rounded-xl border border-neutral-300 px-3 py-1.5 text-xs font-medium"
                      >
                        {CARE_LOCALE_COPY[locale].goToClinic}
                      </Link>
                    </>
                  )}
                  {(a.status === "requested" || a.status === "confirmed" || a.status === "rescheduled") && (
                    <>
                      <button
                        type="button"
                        onClick={() => setReschedulingId(reschedulingId === a.id ? null : a.id)}
                        className="rounded-xl border border-neutral-300 px-3 py-1.5 text-xs font-medium"
                      >
                        Reschedule
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCancel(a.id)}
                        className="rounded-xl border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700"
                      >
                        Cancel
                      </button>
                    </>
                  )}
                </div>

                {reschedulingId === a.id && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-neutral-200 p-3">
                    <input type="date" value={rescheduleDate} onChange={(e) => setRescheduleDate(e.target.value)} className="rounded-lg px-2 py-1 text-xs" />
                    <input type="time" value={rescheduleStart} onChange={(e) => setRescheduleStart(e.target.value)} className="rounded-lg px-2 py-1 text-xs" />
                    <input type="time" value={rescheduleEnd} onChange={(e) => setRescheduleEnd(e.target.value)} className="rounded-lg px-2 py-1 text-xs" />
                    <button
                      type="button"
                      onClick={() => void handleReschedule(a.id)}
                      className="rounded-lg bg-[var(--ink,#18181b)] px-3 py-1 text-xs font-medium text-white"
                    >
                      Save New Time
                    </button>
                  </div>
                )}
              </article>
            ))
          )}
        </section>
      )}

      {tab === "dependants" && (
        <section className="space-y-4">
          <form onSubmit={handleAddDependant} className="rounded-2xl bg-[var(--surface-1,#fff)] p-4 shadow-sm space-y-3">
            <h2 className="text-base font-semibold">Add Authorised Dependant</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="field-box rounded-xl px-3 py-2">
                <input
                  type="text"
                  required
                  placeholder="Full name"
                  value={depName}
                  onChange={(e) => setDepName(e.target.value)}
                  className="w-full text-sm outline-none"
                />
              </div>
              <select value={depRel} onChange={(e) => setDepRel(e.target.value)} className="rounded-xl px-3 py-2 text-sm">
                <option value="child">Child</option>
                <option value="parent">Parent</option>
                <option value="spouse">Spouse</option>
                <option value="ward">Ward</option>
              </select>
              <input type="date" value={depDob} onChange={(e) => setDepDob(e.target.value)} className="rounded-xl px-3 py-2 text-sm" />
            </div>
            <button type="submit" className="rounded-xl bg-[var(--ink,#18181b)] px-4 py-2 text-sm font-medium text-white">
              Save Dependant
            </button>
          </form>

          {dependants.length === 0 ? (
            <p className="rounded-2xl bg-[var(--surface-1,#fff)] p-6 text-sm text-[var(--ink-muted,#666)]">
              No dependants registered yet.
            </p>
          ) : (
            <div className="space-y-2">
              {dependants.map((d) => (
                <div key={d.id} className="rounded-xl bg-[var(--surface-1,#fff)] p-3 shadow-sm flex items-center justify-between">
                  <div>
                    <p className="font-medium text-sm">{d.full_name}</p>
                    <p className="text-xs text-[var(--ink-muted,#666)]">
                      {d.relationship}
                      {d.date_of_birth ? ` · DOB: ${d.date_of_birth}` : ""}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === "updates" && (
        <section className="space-y-2">
          {loading ? (
            <p className="rounded-2xl bg-[var(--surface-1,#fff)] p-6 text-sm">Loading updates…</p>
          ) : notifications.length === 0 ? (
            <p className="rounded-2xl bg-[var(--surface-1,#fff)] p-6 text-sm text-[var(--ink-muted,#666)]">
              No notifications yet.
            </p>
          ) : (
            notifications.map((n) => (
              <article key={n.id} className="rounded-2xl bg-[var(--surface-1,#fff)] p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">{n.title}</h2>
                  <span className="text-xs text-[var(--ink-muted,#666)]">{n.created_at}</span>
                </div>
                <p className="mt-1 text-sm text-[var(--ink-muted,#555)]">{n.message}</p>
              </article>
            ))
          )}
        </section>
      )}
    </main>
  );
}
