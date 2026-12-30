"use client";

import { Select } from "@peebee/shared/select";
import type { CarePartnerAffiliation, CarePartnerFacility, CarePartnerPractitioner } from "@peebee/shared";
import { Building2, CheckCircle2, HeartHandshake, Hospital, Link2, ShieldCheck, Stethoscope } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { StatusChip } from "../components/ui";
import { statusChip } from "../components/services";

type CareRole = "doctor" | "nurse" | "clinic" | "hospital";

const ROLE_OPTIONS: {
  id: CareRole;
  title: string;
  subtitle: string;
  council: string;
  icon: typeof Stethoscope;
}[] = [
  {
    id: "doctor",
    title: "Doctor / Specialist",
    subtitle: "Hospital doctor, visiting specialist or independent consulting room",
    council: "UMDPC registration required",
    icon: Stethoscope,
  },
  {
    id: "nurse",
    title: "Nurse / Midwife / Allied",
    subtitle: "Home nursing visits, postnatal care, wound care & chronic monitoring",
    council: "UNMC or AHPC registration required",
    icon: HeartHandshake,
  },
  {
    id: "clinic",
    title: "Clinic / Medical Centre",
    subtitle: "Outpatient clinic, dental, optical or diagnostic centre with reception desk",
    council: "UMDPC / MoH facility licence required",
    icon: Building2,
  },
  {
    id: "hospital",
    title: "Hospital",
    subtitle: "Multi-department hospital with visiting specialists & waiting-room queues",
    council: "MoH / UMDPC hospital licence required",
    icon: Hospital,
  },
];

const UGANDA_DISTRICTS = [
  "Kampala",
  "Wakiso",
  "Mukono",
  "Entebbe",
  "Jinja",
  "Mbarara",
  "Gulu",
  "Mbale",
  "Lira",
  "Fort Portal",
  "Masaka",
  "Hoima",
  "Soroti",
  "Arua",
  "Kabale",
];

const DOCTOR_SPECIALTIES = [
  "General Practice",
  "Paediatrics",
  "Obstetrics & Gynaecology",
  "Internal Medicine",
  "General Surgery",
  "Dentistry",
  "Ophthalmology",
  "Dermatology",
  "Orthopaedics",
  "ENT",
  "Cardiology",
  "Psychiatry",
];

const NURSE_SCOPES = [
  "Home Nursing Visits",
  "Wound Care & Dressing",
  "Postnatal & Maternal Care",
  "Immunisation & Child Health",
  "Vitals & Chronic Monitoring",
  "Palliative Care",
  "Physiotherapy",
];

const LANGUAGES = ["English", "Luganda", "Runyankole", "Lusoga", "Luo", "Swahili", "Ateso", "Lugbara"];

const CLINIC_SERVICES = [
  "Outpatient Consultation",
  "Maternal & Antenatal",
  "Paediatrics",
  "Lab & Diagnostics",
  "Ultrasound & Imaging",
  "Dental",
  "Optical",
  "Immunisation",
  "Minor Procedures",
];

const HOSPITAL_UNITS = [
  "24/7 Emergency & Triage",
  "Outpatient Department",
  "Inpatient Wards",
  "Maternity & NICU",
  "Surgery & Theatre",
  "Radiology & Lab",
  "Paediatrics",
  "Specialist Clinics",
];

function toggleItem(list: string[], item: string): string[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export function CareApplication({ refresh }: { refresh: () => void }) {
  const [role, setRole] = useState<CareRole>("doctor");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [facilities, setFacilities] = useState<CarePartnerFacility[]>([]);
  const [practitioner, setPractitioner] = useState<CarePartnerPractitioner | null>(null);
  const [affiliations, setAffiliations] = useState<CarePartnerAffiliation[]>([]);

  // Doctor / Nurse form state
  const [fullName, setFullName] = useState("");
  const [regNumber, setRegNumber] = useState("");
  const [council, setCouncil] = useState("UMDPC");
  const [licenseExpiry, setLicenseExpiry] = useState("");
  const [qualifications, setQualifications] = useState("");
  const [practiceMode, setPracticeMode] = useState<"independent" | "hospital_doctor" | "visiting_doctor">("independent");
  const [nurseProfession, setNurseProfession] = useState<"nurse" | "midwife" | "clinical_officer">("nurse");
  const [selectedSpecialties, setSelectedSpecialties] = useState<string[]>(["General Practice"]);
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>(["English", "Luganda"]);

  // Optional independent consulting room bundled with doctor registration
  const [includeConsultingRoom, setIncludeConsultingRoom] = useState(false);
  const [roomName, setRoomName] = useState("");
  const [roomLicense, setRoomLicense] = useState("");
  const [roomDistrict, setRoomDistrict] = useState("Kampala");
  const [roomArea, setRoomArea] = useState("");
  const [roomAddress, setRoomAddress] = useState("");
  const [consultFeeUgx, setConsultFeeUgx] = useState("50000");

  // Clinic / Hospital form state
  const [facilityName, setFacilityName] = useState("");
  const [facilityLicense, setFacilityLicense] = useState("");
  const [facilityCouncil, setFacilityCouncil] = useState("UMDPC");
  const [facilityExpiry, setFacilityExpiry] = useState("");
  const [district, setDistrict] = useState("Kampala");
  const [area, setArea] = useState("");
  const [address, setAddress] = useState("");
  const [facilityPhone, setFacilityPhone] = useState("");
  const [selectedServices, setSelectedServices] = useState<string[]>(["Outpatient Consultation"]);

  // Affiliation linker state (when user has both practitioner & facility)
  const [linkFacilityId, setLinkFacilityId] = useState("");
  const [linkType, setLinkType] = useState<"staff" | "visiting" | "independent_room">("staff");
  const [linkFeeUgx, setLinkFeeUgx] = useState("50000");

  async function loadWorkspace() {
    setError("");
    try {
      const ws = await api.carePartnerWorkspace();
      setFacilities(ws.facilities ?? []);
      setPractitioner(ws.practitioner ?? null);
      setAffiliations(ws.affiliations ?? []);
      if (ws.facilities?.length && !linkFacilityId) {
        setLinkFacilityId(ws.facilities[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your Care registration status.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    api
      .carePartnerWorkspace()
      .then((ws) => {
        if (!active) return;
        setFacilities(ws.facilities ?? []);
        setPractitioner(ws.practitioner ?? null);
        setAffiliations(ws.affiliations ?? []);
        if (ws.facilities?.length) {
          setLinkFacilityId((prev) => prev || ws.facilities[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not load your Care registration status.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function selectRole(next: CareRole) {
    setRole(next);
    setError("");
    setNotice("");
    if (next === "doctor") {
      setCouncil("UMDPC");
      setSelectedSpecialties(["General Practice"]);
    } else if (next === "nurse") {
      setCouncil("UNMC");
      setSelectedSpecialties(["Home Nursing Visits"]);
    } else if (next === "clinic") {
      setFacilityCouncil("UMDPC");
      setSelectedServices(["Outpatient Consultation", "Lab & Diagnostics"]);
    } else {
      setFacilityCouncil("MoH / UMDPC");
      setSelectedServices(["24/7 Emergency & Triage", "Outpatient Department"]);
    }
  }

  async function submitClinician(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const isNurse = role === "nurse";
      const created = await api.carePartnerRegisterPractitioner({
        full_name: fullName.trim(),
        registration_number: regNumber.trim(),
        licensing_body: council,
        license_expires_at: licenseExpiry || undefined,
        qualifications: qualifications.trim(),
        specialties: selectedSpecialties.length ? selectedSpecialties : [isNurse ? "Home Nursing Visits" : "General Practice"],
        languages: selectedLanguages.length ? selectedLanguages : ["English"],
        practitioner_type: isNurse ? "visiting_doctor" : practiceMode,
        profession: isNurse ? nurseProfession : "doctor",
      });

      let extraNote = "";
      if (!isNurse && practiceMode === "independent" && includeConsultingRoom && roomName.trim() && roomLicense.trim()) {
        const room = await api.carePartnerRegisterFacility({
          name: roomName.trim(),
          facility_type: "consulting_room",
          license_number: roomLicense.trim(),
          licensing_body: "UMDPC",
          license_expires_at: licenseExpiry || undefined,
          district: roomDistrict,
          area: roomArea.trim(),
          address: roomAddress.trim(),
        });
        await api.carePartnerCreateAffiliation({
          practitioner_id: created.id,
          facility_id: room.id,
          affiliation_type: "independent_room",
          consultation_fee_ugx: Number(consultFeeUgx) || 50000,
          is_facility_estimate: false,
        });
        extraNote = " Your independent consulting room and affiliation were also submitted for separate verification.";
      }

      setNotice(
        `${isNurse ? "Nursing/Allied" : "Practitioner"} registration submitted for ${council} verification.${extraNote}`,
      );
      setFullName("");
      setRegNumber("");
      setQualifications("");
      setRoomName("");
      setRoomLicense("");
      await loadWorkspace();
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit practitioner registration.");
    } finally {
      setBusy(false);
    }
  }

  async function submitFacility(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const fType = role === "hospital" ? "hospital" : "clinic";
      const areaWithServices = [
        area.trim(),
        selectedServices.length ? `Services: ${selectedServices.slice(0, 4).join(", ")}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      await api.carePartnerRegisterFacility({
        name: facilityName.trim(),
        facility_type: fType,
        license_number: facilityLicense.trim(),
        licensing_body: facilityCouncil,
        license_expires_at: facilityExpiry || undefined,
        district,
        area: areaWithServices || area.trim(),
        address: address.trim(),
        phone: facilityPhone.trim(),
      });
      setNotice(
        `${role === "hospital" ? "Hospital" : "Clinic"} registration submitted for ${facilityCouncil} verification. Reception & queue tools unlock automatically once verified.`,
      );
      setFacilityName("");
      setFacilityLicense("");
      setArea("");
      setAddress("");
      setFacilityPhone("");
      await loadWorkspace();
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit facility registration.");
    } finally {
      setBusy(false);
    }
  }

  async function submitAffiliation(e: React.FormEvent) {
    e.preventDefault();
    if (!practitioner || !linkFacilityId || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.carePartnerCreateAffiliation({
        practitioner_id: practitioner.id,
        facility_id: linkFacilityId,
        affiliation_type: linkType,
        consultation_fee_ugx: Number(linkFeeUgx) || 50000,
        is_facility_estimate: linkType !== "independent_room",
      });
      setNotice("Practice affiliation submitted for verification.");
      await loadWorkspace();
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create affiliation.");
    } finally {
      setBusy(false);
    }
  }

  const isClinicianRole = role === "doctor" || role === "nurse";
  const specialtyPool = role === "nurse" ? NURSE_SCOPES : DOCTOR_SPECIALTIES;
  const servicePool = role === "hospital" ? HOSPITAL_UNITS : CLINIC_SERVICES;

  return (
    <div className="pv-stack" style={{ gap: "1rem" }}>
      <div
        className="pv-info"
        style={{ display: "flex", alignItems: "flex-start", gap: "0.65rem", padding: "0.85rem 1rem" }}
      >
        <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden />
        <div style={{ fontSize: "0.84rem", lineHeight: 1.45 }}>
          <strong>Uganda Healthcare Verification Standard</strong>
          <p className="pv-muted" style={{ margin: "0.2rem 0 0" }}>
            Personal licences (UMDPC, UNMC, AHPC) and physical practice sites (hospitals, clinics, consulting rooms)
            are verified separately. Personal phone numbers are never exposed on public patient profiles.
          </p>
        </div>
      </div>

      {/* Role Selector */}
      <div>
        <h3 className="pv-label" style={{ marginBottom: "0.5rem" }}>
          1. Choose your healthcare onboarding track
        </h3>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
            gap: "0.6rem",
          }}
        >
          {ROLE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = role === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectRole(opt.id)}
                className="pv-card"
                style={{
                  textAlign: "left",
                  padding: "0.85rem",
                  cursor: "pointer",
                  border: active ? "2px solid var(--pv-ink, #1a1814)" : "1px solid var(--pv-border, rgba(0,0,0,0.1))",
                  background: active ? "var(--pv-gold-soft, rgba(212,175,55,0.14))" : undefined,
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.35rem",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <Icon size={18} aria-hidden />
                  <strong style={{ fontSize: "0.92rem" }}>{opt.title}</strong>
                </div>
                <span className="pv-muted" style={{ fontSize: "0.78rem", lineHeight: 1.35 }}>
                  {opt.subtitle}
                </span>
                <small style={{ fontSize: "0.72rem", fontWeight: 700, opacity: 0.85 }}>{opt.council}</small>
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <p role="status" className="pv-info pv-info--success" style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <CheckCircle2 size={16} aria-hidden />
          <span>{notice}</span>
        </p>
      )}
      {error && (
        <p role="alert" className="pv-alert">
          {error}
        </p>
      )}

      {/* Customized Form */}
      {isClinicianRole ? (
        <form className="pv-stack" onSubmit={submitClinician}>
          <h3 className="pv-label">
            2. {role === "nurse" ? "Nurse / Midwife / Allied Health credentials" : "Doctor & Medical Council credentials"}
          </h3>

          <label className="pv-field">
            <span>Full professional name (with title)</span>
            <input
              required
              minLength={3}
              placeholder={role === "nurse" ? "e.g. Sr. Grace Namakula, RN" : "e.g. Dr. Sarah Namono"}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "0.75rem" }}>
            <label className="pv-field">
              <span>Regulatory council</span>
              <Select
                sizing="stretch"
                value={council}
                onValueChange={setCouncil}
              >
                {role === "nurse" ? (
                  <>
                    <option value="UNMC">UNMC (Nurses &amp; Midwives)</option>
                    <option value="AHPC">AHPC (Allied Health)</option>
                  </>
                ) : (
                  <>
                    <option value="UMDPC">UMDPC (Medical &amp; Dental)</option>
                    <option value="AHPC">AHPC (Allied Health)</option>
                  </>
                )}
              </Select>
            </label>

            <label className="pv-field">
              <span>Registration / Licence number</span>
              <input
                required
                minLength={3}
                placeholder={role === "nurse" ? "e.g. UNMC-RN-44821" : "e.g. UMDPC-UG-10492"}
                value={regNumber}
                onChange={(e) => setRegNumber(e.target.value)}
              />
            </label>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "0.75rem" }}>
            <label className="pv-field">
              <span>Annual practising licence expiry</span>
              <input
                type="date"
                value={licenseExpiry}
                onChange={(e) => setLicenseExpiry(e.target.value)}
              />
            </label>

            {role === "nurse" ? (
              <label className="pv-field">
                <span>Cadre / Profession</span>
                <Select
                  sizing="stretch"
                  value={nurseProfession}
                  onValueChange={(v) => setNurseProfession(v as "nurse" | "midwife" | "clinical_officer")}
                >
                  <option value="nurse">Registered Nurse</option>
                  <option value="midwife">Registered Midwife</option>
                  <option value="clinical_officer">Clinical Officer / Allied</option>
                </Select>
              </label>
            ) : (
              <label className="pv-field">
                <span>Practice arrangement</span>
                <Select
                  sizing="stretch"
                  value={practiceMode}
                  onValueChange={(v) => setPracticeMode(v as "independent" | "hospital_doctor" | "visiting_doctor")}
                >
                  <option value="independent">Independent practitioner (consulting room)</option>
                  <option value="hospital_doctor">Hospital / Clinic staff doctor</option>
                  <option value="visiting_doctor">Visiting specialist (multiple facilities)</option>
                </Select>
              </label>
            )}
          </div>

          <label className="pv-field">
            <span>Qualifications</span>
            <input
              placeholder={
                role === "nurse"
                  ? "e.g. BSc Nursing (Makerere), Registered Midwife"
                  : "e.g. MBChB (Makerere), MMed Paediatrics"
              }
              value={qualifications}
              onChange={(e) => setQualifications(e.target.value)}
            />
          </label>

          <div className="pv-field">
            <span>{role === "nurse" ? "Care scope & home-visit services" : "Verified specialties"}</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", marginTop: "0.25rem" }}>
              {specialtyPool.map((item) => {
                const on = selectedSpecialties.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSelectedSpecialties((prev) => toggleItem(prev, item))}
                    className={"pv-button" + (on ? " pv-button--primary" : "")}
                    style={{ padding: "0.35rem 0.7rem", fontSize: "0.8rem" }}
                  >
                    {item}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pv-field">
            <span>Languages spoken with patients</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", marginTop: "0.25rem" }}>
              {LANGUAGES.map((lang) => {
                const on = selectedLanguages.includes(lang);
                return (
                  <button
                    key={lang}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSelectedLanguages((prev) => toggleItem(prev, lang))}
                    className={"pv-button" + (on ? " pv-button--primary" : "")}
                    style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem" }}
                  >
                    {lang}
                  </button>
                );
              })}
            </div>
          </div>

          {role === "doctor" && practiceMode === "independent" && (
            <div className="pv-card" style={{ padding: "0.9rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <label style={{ display: "flex", alignItems: "flex-start", gap: "0.55rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={includeConsultingRoom}
                  onChange={(e) => setIncludeConsultingRoom(e.target.checked)}
                  style={{ marginTop: "3px" }}
                />
                <span style={{ fontSize: "0.85rem", lineHeight: 1.4 }}>
                  <strong>Also register my licensed consulting room now</strong>
                  <br />
                  <span className="pv-muted">
                    A doctor&apos;s personal UMDPC licence does not approve an ordinary office. Register your licensed
                    consulting room here so Peebee Admin can verify both together.
                  </span>
                </span>
              </label>

              {includeConsultingRoom && (
                <div className="pv-stack" style={{ gap: "0.65rem" }}>
                  <label className="pv-field">
                    <span>Consulting room name</span>
                    <input
                      required
                      placeholder="e.g. Dr. Namono Specialist Suites"
                      value={roomName}
                      onChange={(e) => setRoomName(e.target.value)}
                    />
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.65rem" }}>
                    <label className="pv-field">
                      <span>Consulting room licence #</span>
                      <input
                        required
                        placeholder="e.g. UMDPC-CR-2201"
                        value={roomLicense}
                        onChange={(e) => setRoomLicense(e.target.value)}
                      />
                    </label>
                    <label className="pv-field">
                      <span>Consultation fee (UGX)</span>
                      <input
                        type="number"
                        min={0}
                        step={5000}
                        value={consultFeeUgx}
                        onChange={(e) => setConsultFeeUgx(e.target.value)}
                      />
                    </label>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.65rem" }}>
                    <label className="pv-field">
                      <span>District</span>
                      <Select sizing="stretch" value={roomDistrict} onValueChange={setRoomDistrict}>
                        {UGANDA_DISTRICTS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </Select>
                    </label>
                    <label className="pv-field">
                      <span>Area / Suburb</span>
                      <input
                        placeholder="e.g. Kololo / Bugolobi"
                        value={roomArea}
                        onChange={(e) => setRoomArea(e.target.value)}
                      />
                    </label>
                  </div>
                  <label className="pv-field">
                    <span>Physical address &amp; arrival notes</span>
                    <input
                      placeholder="Plot, building, floor, wheelchair access"
                      value={roomAddress}
                      onChange={(e) => setRoomAddress(e.target.value)}
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          <button type="submit" className="pv-button pv-button--primary pv-button--block" disabled={busy}>
            {busy
              ? "Submitting for verification…"
              : role === "nurse"
                ? "Submit Nurse / Midwife Registration"
                : includeConsultingRoom
                  ? "Submit Doctor & Consulting Room Registration"
                  : "Submit Doctor Registration"}
          </button>
        </form>
      ) : (
        <form className="pv-stack" onSubmit={submitFacility}>
          <h3 className="pv-label">
            2. {role === "hospital" ? "Hospital licensing & departments" : "Clinic licensing & outpatient setup"}
          </h3>

          <label className="pv-field">
            <span>{role === "hospital" ? "Hospital name" : "Clinic / Medical centre name"}</span>
            <input
              required
              minLength={2}
              placeholder={role === "hospital" ? "e.g. Victoria Regional Hospital" : "e.g. Ntinda Family Clinic"}
              value={facilityName}
              onChange={(e) => setFacilityName(e.target.value)}
            />
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "0.75rem" }}>
            <label className="pv-field">
              <span>Licensing authority</span>
              <Select sizing="stretch" value={facilityCouncil} onValueChange={setFacilityCouncil}>
                <option value="UMDPC">UMDPC</option>
                <option value="MoH / UMDPC">Ministry of Health &amp; UMDPC</option>
                <option value="MoH">Ministry of Health (MoH)</option>
                <option value="AHPC">AHPC (Diagnostic / Allied)</option>
              </Select>
            </label>

            <label className="pv-field">
              <span>Facility operating licence #</span>
              <input
                required
                minLength={3}
                placeholder={role === "hospital" ? "e.g. MOH-HOSP-0081" : "e.g. UMDPC-CL-3044"}
                value={facilityLicense}
                onChange={(e) => setFacilityLicense(e.target.value)}
              />
            </label>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "0.75rem" }}>
            <label className="pv-field">
              <span>Licence expiry date</span>
              <input type="date" value={facilityExpiry} onChange={(e) => setFacilityExpiry(e.target.value)} />
            </label>

            <label className="pv-field">
              <span>District</span>
              <Select sizing="stretch" value={district} onValueChange={setDistrict}>
                {UGANDA_DISTRICTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </label>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "0.75rem" }}>
            <label className="pv-field">
              <span>Area / Suburb</span>
              <input
                required
                placeholder="e.g. Mengo / Nakasero / Entebbe Rd"
                value={area}
                onChange={(e) => setArea(e.target.value)}
              />
            </label>
            <label className="pv-field">
              <span>Reception / Admin contact (internal only)</span>
              <input
                placeholder="Used by Peebee verification team only"
                value={facilityPhone}
                onChange={(e) => setFacilityPhone(e.target.value)}
              />
              <small>Never shown on public patient profiles.</small>
            </label>
          </div>

          <label className="pv-field">
            <span>Street address &amp; patient arrival instructions</span>
            <input
              required
              placeholder="Plot number, landmark, parking & accessibility info"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </label>

          <div className="pv-field">
            <span>{role === "hospital" ? "Departments & units" : "Service categories"}</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", marginTop: "0.25rem" }}>
              {servicePool.map((svc) => {
                const on = selectedServices.includes(svc);
                return (
                  <button
                    key={svc}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSelectedServices((prev) => toggleItem(prev, svc))}
                    className={"pv-button" + (on ? " pv-button--primary" : "")}
                    style={{ padding: "0.35rem 0.7rem", fontSize: "0.8rem" }}
                  >
                    {svc}
                  </button>
                );
              })}
            </div>
          </div>

          <button type="submit" className="pv-button pv-button--primary pv-button--block" disabled={busy}>
            {busy
              ? "Submitting for verification…"
              : role === "hospital"
                ? "Submit Hospital Registration"
                : "Submit Clinic Registration"}
          </button>
        </form>
      )}

      {/* Existing Care Registrations & Affiliation Linker */}
      {!loading && (practitioner || facilities.length > 0) && (
        <div className="pv-stack" style={{ borderTop: "1px solid var(--pv-border, rgba(0,0,0,0.08))", paddingTop: "1rem" }}>
          <h3 className="pv-label">Your Care registrations</h3>
          <div className="pv-rows">
            {practitioner && (
              <div className="pv-row">
                <span className="pv-row-text">
                  <strong>{practitioner.full_name}</strong>
                  <small>
                    {practitioner.licensing_body} · {practitioner.registration_number} ·{" "}
                    {practitioner.practitioner_type.replaceAll("_", " ")}
                  </small>
                </span>
                <StatusChip {...statusChip(practitioner.verification_status)} />
              </div>
            )}
            {facilities.map((fac) => (
              <div key={fac.id} className="pv-row">
                <span className="pv-row-text">
                  <strong>{fac.name}</strong>
                  <small>
                    {fac.facility_type.replaceAll("_", " ")} · {fac.licensing_body} {fac.license_number} · {fac.district}
                  </small>
                </span>
                <StatusChip {...statusChip(fac.verification_status)} />
              </div>
            ))}
          </div>

          {practitioner && facilities.length > 0 && (
            <form className="pv-card pv-stack" style={{ padding: "0.85rem", gap: "0.65rem" }} onSubmit={submitAffiliation}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                <Link2 size={16} aria-hidden />
                <strong style={{ fontSize: "0.88rem" }}>Link practitioner to facility</strong>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "0.6rem" }}>
                <label className="pv-field">
                  <span>Facility</span>
                  <Select sizing="stretch" value={linkFacilityId} onValueChange={setLinkFacilityId}>
                    {facilities.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="pv-field">
                  <span>Affiliation</span>
                  <Select
                    sizing="stretch"
                    value={linkType}
                    onValueChange={(v) => setLinkType(v as "staff" | "visiting" | "independent_room")}
                  >
                    <option value="staff">Staff clinician</option>
                    <option value="visiting">Visiting specialist</option>
                    <option value="independent_room">Independent consulting room</option>
                  </Select>
                </label>
                <label className="pv-field">
                  <span>Fee (UGX)</span>
                  <input
                    type="number"
                    min={0}
                    step={5000}
                    value={linkFeeUgx}
                    onChange={(e) => setLinkFeeUgx(e.target.value)}
                  />
                </label>
              </div>
              <button type="submit" className="pv-button pv-button--block" disabled={busy}>
                Link affiliation
              </button>
            </form>
          )}

          {affiliations.length > 0 && (
            <div className="pv-rows">
              {affiliations.map((aff) => (
                <div key={aff.id} className="pv-row">
                  <span className="pv-row-text">
                    <strong>
                      {aff.practitioner_name ?? "Practitioner"} @ {aff.facility_name ?? "Facility"}
                    </strong>
                    <small>
                      {aff.affiliation_type.replaceAll("_", " ")} · UGX {Number(aff.consultation_fee_ugx ?? 0).toLocaleString()}
                    </small>
                  </span>
                  <StatusChip {...statusChip(aff.status)} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
