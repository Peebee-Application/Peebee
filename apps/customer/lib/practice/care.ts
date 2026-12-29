/**
 * Practice copy of the Peebee Care API (/v1/care/..., clearance requests and Purpose Accounts
 * used by Care). Practice renders the same Care screens as live; this in-memory simulation answers
 * their requests so nothing leaves the device and nothing touches storage.
 */
import { isoDate } from "../care-ui";
import type { CareAppointment, CareFamilyAccountLeeway, CareFamilyAccountWithdrawalRequest, ClearanceRequest } from "@peebee/shared";

const ME = "practice-me";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const bad = (error: string, message: string, status = 400) => json({ error, message }, status);
let seq = 1;
const nid = (p: string) => p + "-" + Date.now().toString(36) + "-" + seq++;
const ref = (p: string) => p + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const inDays = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return isoDate(d); };
const photo = (slug: string) => "/practice-people/" + slug + ".webp";

type Doc = { id: string; practitioner_id: string; full_name: string; slug: string; profession: string; specialty: string; facility_id: string; fee: number; km: number; languages: string[]; type: "hospital_doctor" | "visiting_doctor" | "independent"; quals: string; reg: string; body: string; bio: string };
const FACILITIES = [
  { id: "fac-kisubi", name: "Kisubi Hospital", facility_type: "hospital" as const, district: "Wakiso", area: "Kisubi", address: "Entebbe Rd, Kisubi", lat: 0.123, lng: 32.53 },
  { id: "fac-entebbe", name: "Entebbe Hospital", facility_type: "hospital" as const, district: "Wakiso", area: "Kitoro, Entebbe", address: "Kampala Rd, Entebbe", lat: 0.062, lng: 32.47 },
  { id: "fac-kitoro", name: "Kitoro Medical Centre", facility_type: "clinic" as const, district: "Wakiso", area: "Kitoro, Entebbe", address: "Kitoro Rd, Entebbe", lat: 0.058, lng: 32.468 },
  { id: "fac-lancet", name: "Lancet Labs", facility_type: "clinic" as const, district: "Wakiso", area: "Entebbe", address: "Church Rd, Entebbe", lat: 0.06, lng: 32.46 },
  { id: "fac-victoria", name: "Victoria Rooms", facility_type: "consulting_room" as const, district: "Wakiso", area: "Abaita Ababiri", address: "Entebbe Rd, Abaita", lat: 0.09, lng: 32.5 },
];
const DOCS: Doc[] = [
  { id: "aff-aisha", practitioner_id: "pr-aisha", full_name: "Dr. Aisha Namukasa", slug: "aisha-namukasa", profession: "doctor", specialty: "Paediatrics", facility_id: "fac-kisubi", fee: 60000, km: 1.2, languages: ["English", "Luganda"], type: "hospital_doctor", quals: "MBChB, MMed", reg: "UMDPC-24811", body: "UMDPC", bio: "Child health, vaccines and growth checks." },
  { id: "aff-moses", practitioner_id: "pr-moses", full_name: "Dr. Moses Okello", slug: "moses-okello", profession: "doctor", specialty: "General practice", facility_id: "fac-entebbe", fee: 40000, km: 2.4, languages: ["English", "Luganda", "Kiswahili"], type: "hospital_doctor", quals: "MBChB", reg: "UMDPC-19032", body: "UMDPC", bio: "Family doctor for everyday illness." },
  { id: "aff-prossy", practitioner_id: "pr-prossy", full_name: "Sr. Prossy Namutebi", slug: "prossy-namutebi", profession: "nurse", specialty: "Home visits", facility_id: "fac-entebbe", fee: 35000, km: 2.6, languages: ["English", "Luganda"], type: "visiting_doctor", quals: "Dip. Nursing", reg: "UNMC-55120", body: "UNMC", bio: "Wound care, vitals and after-birth checks at home." },
  { id: "aff-fred", practitioner_id: "pr-fred", full_name: "Dr. Fred Tumwine", slug: "fred-tumwine", profession: "doctor", specialty: "Internal medicine", facility_id: "fac-kitoro", fee: 50000, km: 3.1, languages: ["English", "Runyankole"], type: "visiting_doctor", quals: "MBChB, MMed", reg: "UMDPC-20417", body: "UMDPC", bio: "Blood pressure, sugar and long-term care." },
  { id: "aff-dorothy", practitioner_id: "pr-dorothy", full_name: "Dr. Dorothy Nankya", slug: "dorothy-nankya", profession: "doctor", specialty: "Obstetrics", facility_id: "fac-victoria", fee: 70000, km: 4.2, languages: ["English", "Luganda"], type: "independent", quals: "MBChB, MMed", reg: "UMDPC-17733", body: "UMDPC", bio: "Pregnancy care and antenatal visits." },
  { id: "aff-joan", practitioner_id: "pr-joan", full_name: "Sr. Joan Akello", slug: "joan-akello", profession: "midwife", specialty: "Antenatal", facility_id: "fac-kitoro", fee: 30000, km: 3.3, languages: ["English", "Luganda"], type: "hospital_doctor", quals: "Dip. Midwifery", reg: "UNMC-60318", body: "UNMC", bio: "Antenatal and after-birth care." },
  { id: "aff-ivan", practitioner_id: "pr-ivan", full_name: "Ivan Kigozi", slug: "ivan-kigozi", profession: "clinical_officer", specialty: "General", facility_id: "fac-entebbe", fee: 25000, km: 2.5, languages: ["English", "Luganda"], type: "hospital_doctor", quals: "Dip. Clinical Medicine", reg: "AHPC-33211", body: "AHPC", bio: "Walk-in care and minor procedures." },
];
const facility = (id: string) => FACILITIES.find((f) => f.id === id)!;
function listing(d: Doc) {
  const f = facility(d.facility_id);
  return { practitioner_id: d.practitioner_id, full_name: d.full_name, photo_url: photo(d.slug), registration_number: d.reg, licensing_body: d.body, qualifications: d.quals, specialties_json: JSON.stringify([d.specialty]), languages_json: JSON.stringify(d.languages), practitioner_type: d.type, profession: d.profession, bio: d.bio, affiliation_id: d.id, affiliation_type: "staff", consultation_fee_ugx: d.fee, is_facility_estimate: 0, accepted_payment_methods_json: JSON.stringify(["cash", "mobile_money"]), facility_id: f.id, facility_name: f.name, facility_type: f.facility_type, district: f.district, area: f.area, address: f.address, latitude: f.lat, longitude: f.lng, distance_km: d.km, accessibility_notes: "Ramp · lift" };
}

type State = ReturnType<typeof seed>;
function seed() {
  const dependants = [
    { id: "dep-joseph", full_name: "Joseph", relationship: "child", date_of_birth: inDays(-240), gender: "male", consent_confirmed: 1, created_at: ago(60 * 24 * 90) },
    { id: "dep-grace", full_name: "Grace", relationship: "parent", date_of_birth: "1962-04-02", gender: "female", consent_confirmed: 1, created_at: ago(60 * 24 * 60) },
  ];
  const appt = (id: string, d: Doc, date: string, start: string, status: string, dep: string | null, extra: Record<string, unknown> = {}) => ({ id, booking_ref: "CR-" + (4800 + seq++), patient_user_id: ME, patient_name: "Amina", dependant_id: dep, dependant_name: dep ? dependants.find((x) => x.id === dep)?.full_name ?? null : null, practitioner_id: d.practitioner_id, practitioner_name: d.full_name, facility_id: d.facility_id, facility_name: facility(d.facility_id).name, district: "Wakiso", area: facility(d.facility_id).area, affiliation_id: d.id, appointment_date: date, slot_start: start, slot_end: start.slice(0, 3) + "30", timezone: "Africa/Kampala", status, estimated_wait_minutes: 25, delay_minutes: 0, delay_reason: "", arrival_instructions: "OPD reception · ground floor", cancellation_reason: "", cancelled_by_role: null, fee_ugx: d.fee, is_walk_in: 0, priority_level: "routine", ticket_number: null, queue_status: null, created_at: ago(60 * 24 * 2), ...extra });
  const appointments = [
    appt("ap-1", DOCS[0], inDays(2), "10:30", "confirmed", "dep-joseph", { delay_minutes: 20, delay_reason: "Ward round" }),
    appt("ap-2", DOCS[1], inDays(6), "14:00", "requested", null),
    appt("ap-3", DOCS[3], inDays(-9), "09:00", "completed", "dep-grace"),
  ] as CareAppointment[];
  const waitlist = [{ id: "wl-1", practitioner_id: DOCS[3].practitioner_id, practitioner_name: DOCS[3].full_name, facility_id: DOCS[3].facility_id, facility_name: facility(DOCS[3].facility_id).name, preferred_date: inDays(1), status: "offered", offered_slot_start: "09:30", offered_slot_end: "10:00", expires_at: new Date(Date.now() + 14 * 60000).toISOString(), created_at: ago(300) }];
  const reminders = [
    { id: "rm-1", schedule_type: "unepi_immunization", title: "Joseph · 10 weeks: Polio 2, DPT 2, PCV 2, Rota 2", due_date: inDays(-40), preferred_language: "en", status: "completed" },
    { id: "rm-2", schedule_type: "unepi_immunization", title: "Joseph · 14 weeks: Polio 3, DPT 3, PCV 3, IPV", due_date: inDays(-12), preferred_language: "en", status: "completed" },
    { id: "rm-3", schedule_type: "unepi_immunization", title: "Joseph · 9 months: Measles-Rubella 1", due_date: inDays(8), preferred_language: "lg", status: "scheduled" },
    { id: "rm-4", schedule_type: "unepi_immunization", title: "Joseph · 18 months: Measles-Rubella 2", due_date: inDays(280), preferred_language: "lg", status: "scheduled" },
    { id: "rm-5", schedule_type: "routine_followup", title: "Grace · Blood pressure review", due_date: inDays(17), preferred_language: "en", status: "scheduled" },
  ];
  const services = [
    { id: "sv-fbc", facility_id: "fac-lancet", category: "laboratory", service_name: "Full blood count", price_ugx: 25000, is_estimate: 0, prep_instructions: "No fasting needed", turnaround_text: "4 hrs", availability_status: "available" },
    { id: "sv-mal", facility_id: "fac-kitoro", category: "laboratory", service_name: "Malaria test", price_ugx: 8000, is_estimate: 0, prep_instructions: "No fasting needed", turnaround_text: "30 min", availability_status: "available" },
    { id: "sv-hba1c", facility_id: "fac-entebbe", category: "laboratory", service_name: "HbA1c (sugar)", price_ugx: 45000, is_estimate: 1, prep_instructions: "No fasting needed", turnaround_text: "1 day", availability_status: "reagents_out" },
    { id: "sv-urine", facility_id: "fac-lancet", category: "laboratory", service_name: "Urine test", price_ugx: 15000, is_estimate: 0, prep_instructions: "Bring a morning sample", turnaround_text: "2 hrs", availability_status: "available" },
    { id: "sv-xray", facility_id: "fac-entebbe", category: "imaging", service_name: "Chest X-ray", price_ugx: 40000, is_estimate: 0, prep_instructions: "Remove metal items", turnaround_text: "1 hr", availability_status: "available" },
    { id: "sv-scan", facility_id: "fac-kisubi", category: "imaging", service_name: "Pregnancy scan", price_ugx: 60000, is_estimate: 0, prep_instructions: "Drink water before", turnaround_text: "30 min", availability_status: "available" },
    { id: "sv-dental", facility_id: "fac-victoria", category: "dental", service_name: "Dental check", price_ugx: 30000, is_estimate: 0, prep_instructions: "", turnaround_text: "Same day", availability_status: "available" },
    { id: "sv-eyes", facility_id: "fac-kitoro", category: "optical", service_name: "Eye test", price_ugx: 20000, is_estimate: 0, prep_instructions: "", turnaround_text: "Same day", availability_status: "equipment_maintenance" },
    { id: "sv-vax", facility_id: "fac-kisubi", category: "vaccination", service_name: "Measles-Rubella vaccine", price_ugx: 0, is_estimate: 0, prep_instructions: "Bring the child health card", turnaround_text: "Same day", availability_status: "available" },
  ].map((s) => ({ ...s, facility_name: facility(s.facility_id).name, facility_type: facility(s.facility_id).facility_type, district: "Wakiso", area: facility(s.facility_id).area }));
  const notifications = [
    { id: "nt-1", appointment_id: "ap-1", channel: "in_app", notification_type: "delay", title: "Running 20 min late", message: "Kisubi Hospital · Thu", discreet_ref: null, status: "sent", created_at: ago(60) },
    { id: "nt-2", appointment_id: "ap-1", channel: "in_app", notification_type: "confirmed", title: "Visit confirmed", message: "Dr. Aisha Namukasa · 10:30 am", discreet_ref: null, status: "sent", created_at: ago(60 * 26) },
    { id: "nt-3", appointment_id: null, channel: "in_app", notification_type: "waitlist_offer", title: "Slot open with Dr. Tumwine", message: "Claim in 14 min", discreet_ref: null, status: "sent", created_at: ago(2) },
  ];
  const members = (extra: Array<[string, string, "manager" | "contributor" | "beneficiary"]>, meRole: "manager" | "contributor" | "beneficiary") => [{ user_id: ME, name: "Amina", role: meRole, can_contribute: 1, can_spend: meRole === "beneficiary" ? 1 : 0, created_at: ago(60 * 24 * 40) }, ...extra.map(([user_id, name, role]) => ({ user_id, name, role, can_contribute: role === "beneficiary" ? 0 : 1, can_spend: role === "beneficiary" ? 1 : 0, created_at: ago(60 * 24 * 30) }))];
  const accounts = [
    { id: "fa-mum", sponsor_user_id: ME, beneficiary_label: "Mum's care", beneficiary_user_id: "pu-grace", balance_ugx: 240000, monthly_limit_ugx: 300000, withdrawal_mode: "approval_required", direct_withdraw_limit_ugx: null as number | null, my_role: "manager", currency: "UGX", status: "active",
      members: members([["pu-peter", "Peter Okello", "manager"], ["pu-sarah", "Sarah Nakato", "contributor"], ["pu-grace", "Grace Atim", "beneficiary"]], "manager"),
      active_leeways: [] as CareFamilyAccountLeeway[],
      withdrawal_requests: [
        { id: "wr-1", beneficiary_user_id: "pu-grace", beneficiary_name: "Grace Atim", requested_amount_ugx: 30000, approved_amount_ugx: null, reason: "Transport to Mulago", status: "pending", decided_by_user_id: null, decision_note: "", leeway_id: null, created_at: ago(50), decided_at: null },
        { id: "wr-2", beneficiary_user_id: "pu-grace", beneficiary_name: "Grace Atim", requested_amount_ugx: 15000, approved_amount_ugx: null, reason: "Glasses repair", status: "pending", decided_by_user_id: null, decision_note: "", leeway_id: null, created_at: ago(60 * 24), decided_at: null },
        { id: "wr-3", beneficiary_user_id: "pu-grace", beneficiary_name: "Grace Atim", requested_amount_ugx: 50000, approved_amount_ugx: 50000, reason: "Physio", status: "approved", decided_by_user_id: ME, decision_note: "", leeway_id: "lw-old", created_at: ago(60 * 24 * 11), decided_at: ago(60 * 24 * 11) },
      ] as CareFamilyAccountWithdrawalRequest[],
    },
    { id: "fa-joseph", sponsor_user_id: ME, beneficiary_label: "Joseph's care", beneficiary_user_id: null, balance_ugx: 90000, monthly_limit_ugx: 150000, withdrawal_mode: "medical_only", direct_withdraw_limit_ugx: null, my_role: "manager", currency: "UGX", status: "active",
      members: members([["pu-james", "James Mugisha", "manager"]], "manager"), active_leeways: [] as CareFamilyAccountLeeway[], withdrawal_requests: [] as CareFamilyAccountWithdrawalRequest[] },
    { id: "fa-mine", sponsor_user_id: "pu-dad", beneficiary_label: "My care", beneficiary_user_id: ME, balance_ugx: 160000, monthly_limit_ugx: 200000, withdrawal_mode: "free_withdraw", direct_withdraw_limit_ugx: 100000, my_role: "beneficiary", currency: "UGX", status: "active",
      members: members([["pu-dad", "Paul Oyoo", "manager"]], "beneficiary"), active_leeways: [] as CareFamilyAccountLeeway[], withdrawal_requests: [] as CareFamilyAccountWithdrawalRequest[] },
    { id: "fa-study", sponsor_user_id: "pu-peter", beneficiary_label: "Clinic fund", beneficiary_user_id: ME, balance_ugx: 120000, monthly_limit_ugx: 300000, withdrawal_mode: "approval_required", direct_withdraw_limit_ugx: null, my_role: "beneficiary", currency: "UGX", status: "active",
      members: members([["pu-peter", "Peter Okello", "manager"]], "beneficiary"),
      active_leeways: [{ id: "lw-1", beneficiary_user_id: ME, beneficiary_name: "Amina", granted_by_user_id: "pu-peter", max_amount_ugx: 50000, used_amount_ugx: 0, allow_wallet_transfer: 1, allow_momo_withdraw: 1, allow_purpose_account: 1, reason: "Physio", status: "active", expires_at: new Date(Date.now() + 3 * 86400000).toISOString(), created_at: ago(300) }] as CareFamilyAccountLeeway[],
      withdrawal_requests: [{ id: "wr-9", beneficiary_user_id: ME, beneficiary_name: "Amina", requested_amount_ugx: 30000, approved_amount_ugx: null, reason: "Transport to Mulago", status: "pending", decided_by_user_id: null, decision_note: "", leeway_id: null, created_at: ago(40), decided_at: null }] as CareFamilyAccountWithdrawalRequest[] },
  ];
  const led = (account_id: string, entry_type: string, amount_ugx: number, facility_name: string, minutes: number) => ({ id: nid("led"), wallet_id: account_id, account_id, entry_type, amount_ugx, facility_id: null, facility_name, receipt_ref: ref("CARE-PAY"), created_at: ago(minutes) });
  const ledger = [
    led("fa-mum", "topup", 100000, "Sarah Nakato", 60 * 24),
    led("fa-mum", "facility_settlement", 60000, "Kisubi Hospital", 60 * 24 * 7),
    led("fa-mum", "facility_settlement", 25000, "Lancet Labs", 60 * 24 * 7 + 30),
    led("fa-mum", "refund", 20000, "Withdrawal · MTN MoMo", 60 * 24 * 11),
    led("fa-joseph", "topup", 100000, "Amina", 60 * 24 * 5),
    led("fa-joseph", "facility_settlement", 10000, "Kisubi Hospital", 60 * 24 * 4),
    led("fa-mine", "refund", 40000, "Withdrawal · MTN MoMo", 60 * 24 * 7),
    led("fa-mine", "facility_settlement", 60000, "Kisubi Hospital", 60 * 24 * 7 + 60),
    led("fa-study", "topup", 120000, "Peter Okello", 60 * 24 * 3),
  ];
  const documents = [
    { id: "vd-1", document_type: "lab_result", title: "Full blood count", issuer_name: "Lancet Labs", mime_type: "application/pdf", issued_date: inDays(-7), created_at: ago(60 * 24 * 7) },
    { id: "vd-2", document_type: "lab_result", title: "Malaria test", issuer_name: "Kitoro Medical Centre", mime_type: "application/pdf", issued_date: inDays(-30), created_at: ago(60 * 24 * 30) },
    { id: "vd-3", document_type: "lab_result", title: "Urine test", issuer_name: "Lancet Labs", mime_type: "application/pdf", issued_date: inDays(-60), created_at: ago(60 * 24 * 60) },
    { id: "vd-4", document_type: "imaging", title: "Chest X-ray", issuer_name: "Entebbe Hospital", mime_type: "image/jpeg", issued_date: inDays(-90), created_at: ago(60 * 24 * 90) },
    { id: "vd-5", document_type: "vaccination_card", title: "Joseph · child health card", issuer_name: "Kisubi Hospital", mime_type: "image/jpeg", issued_date: inDays(-12), created_at: ago(60 * 24 * 12) },
    { id: "vd-6", document_type: "vaccination_card", title: "COVID-19 card", issuer_name: "Entebbe Hospital", mime_type: "image/jpeg", issued_date: inDays(-400), created_at: ago(60 * 24 * 400) },
    { id: "vd-7", document_type: "allergy_card", title: "Penicillin allergy", issuer_name: "Entebbe Hospital", mime_type: "application/pdf", issued_date: inDays(-500), created_at: ago(60 * 24 * 500) },
    { id: "vd-8", document_type: "discharge_summary", title: "Discharge · Kisubi", issuer_name: "Kisubi Hospital", mime_type: "application/pdf", issued_date: inDays(-200), created_at: ago(60 * 24 * 200) },
  ];
  const logs = [
    { id: "lg-1", actor_name: "Dr. Moses Okello", action: "opened Lab results", created_at: ago(30) },
    { id: "lg-2", actor_name: "You", action: "shared Lab results, Allergies", created_at: ago(55) },
    { id: "lg-3", actor_name: "Dr. Dorothy Nankya", action: "pass ended", created_at: ago(60 * 24 * 11) },
    { id: "lg-4", actor_name: "You", action: "added Full blood count", created_at: ago(60 * 24 * 7) },
    { id: "lg-5", actor_name: "Dr. Dorothy Nankya", action: "opened Scans", created_at: ago(60 * 24 * 11 + 30) },
  ];
  const prescriptions = [
    { id: "rx-1", rx_ref: "RX-7781", patient_user_id: ME, practitioner_id: "pr-fred", facility_id: "fac-kitoro", medications_json: JSON.stringify([{ name: "Amlodipine 5 mg", dose: "1 daily", days: 30, price_ugx: 36000, refills_total: 3, refills_left: 2, pharmacy: "Victoria Pharmacy · Entebbe", next: inDays(7) }]), instructions: "1 daily · 30 days", valid_until: inDays(90), status: "active", created_at: ago(60 * 24 * 23), dependant_id: "dep-grace" },
    { id: "rx-2", rx_ref: "RX-7790", patient_user_id: ME, practitioner_id: "pr-fred", facility_id: "fac-kitoro", medications_json: JSON.stringify([{ name: "Metformin 500 mg", dose: "2 daily", days: 30, price_ugx: 24000, refills_total: 6, refills_left: 4, pharmacy: "Lakeview Pharmacy", next: inDays(26) }]), instructions: "2 daily · 30 days", valid_until: inDays(150), status: "active", created_at: ago(60 * 24 * 40), dependant_id: "dep-grace" },
    { id: "rx-3", rx_ref: "RX-7802", patient_user_id: ME, practitioner_id: "pr-moses", facility_id: "fac-entebbe", medications_json: JSON.stringify([{ name: "Cetirizine 10 mg", dose: "1 daily", days: 14, price_ugx: 8000, refills_total: 2, refills_left: 1, pharmacy: "Victoria Pharmacy · Entebbe", next: inDays(4) }]), instructions: "1 daily · 14 days", valid_until: inDays(60), status: "active", created_at: ago(60 * 24 * 10), dependant_id: null },
  ];
  const clearance = [
    { id: "cl-1", requester_user_id: "pu-grace", requester_name: "Grace Atim", payer_user_id: ME, payer_name: "Amina", mode: "care_prescription", title: "Prescription", note: null, amount_ugx: 36000, currency: "UGX", list_id: null, order_id: null, entity_type: "care_prescription", entity_id: "rx-1", merchant_or_facility_name: "Victoria Pharmacy", delivery_address: null, items: [], is_medical_private: true, status: "pending", paid_source: null, receipt_ref: null, decline_reason: null, expires_at: new Date(Date.now() + 23 * 3600000).toISOString(), paid_at: null, created_at: ago(5) },
  ] as ClearanceRequest[];
  const purpose = [{ id: "pa-1", owner_user_id: ME, owner_name: "Amina", name: "Grace · Health & Care", purpose_note: null, restriction_mode: "category_locked", allowed_categories: ["health_care"], balance_ugx: 85000, monthly_limit_ugx: 200000, month_spent_ugx: 15000, month_remaining_ugx: 185000, status: "active", source_family_account_id: null, created_at: ago(60 * 24 * 20), members: [] }];
  return { dependants, appointments, waitlist, reminders, services, notifications, accounts, ledger, documents, logs, prescriptions, clearance, purpose, grants: [] as Array<Record<string, unknown>> };
}

function slotsFor(date: string, booked: string[]) {
  const out: Array<{ slot_start: string; slot_end: string; available: number }> = [];
  const hours = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
  for (const h of hours) for (const m of [0, 30]) {
    const s = String(h).padStart(2, "0") + ":" + (m ? "30" : "00");
    const e = m ? String(h + 1).padStart(2, "0") + ":00" : String(h).padStart(2, "0") + ":30";
    const day = Number(date.slice(8, 10));
    const busy = booked.includes(s) || (h * 2 + m / 30 + day) % 5 === 0;
    out.push({ slot_start: s, slot_end: e, available: busy ? 0 : 1 });
  }
  return out;
}

function shapeAccount(a: State["accounts"][number], ledger: State["ledger"]) {
  const month = new Date().toISOString().slice(0, 7);
  const spent = ledger.filter((l) => l.account_id === a.id && l.entry_type === "facility_settlement" && l.created_at.slice(0, 7) === month).reduce((s, l) => s + l.amount_ugx, 0) + (a.id === "fa-mum" ? 30000 : 0);
  return { ...a, spent_this_month_ugx: spent, remaining_monthly_ugx: Math.max(0, a.monthly_limit_ugx - spent), can_contribute: a.my_role !== "beneficiary", can_spend: true };
}

export function createCareSimulation() {
  let state: State | null = null;
  const s = () => (state ??= seed());
  return (url: URL, method: string, body: Record<string, unknown>): Response | null => {
    const path = url.pathname;
    const q = url.searchParams;
    const st = s();
    if (path === "/v1/wallet/purpose-accounts" && method === "GET") return json({ accounts: st.purpose, enabled: true, available: true, categories: ["health_care"] });
    if (path === "/v1/clearance-requests" && method === "GET") return json({ enabled: true, available: true, allowed_modes: ["care_prescription", "care_lab_test", "care_appointment"], limits: { expiry_hours: 24, max_amount_ugx: 2000000 }, incoming: st.clearance.filter((c) => c.payer_user_id === ME), outgoing: st.clearance.filter((c) => c.requester_user_id === ME) });
    if (path === "/v1/clearance-requests" && method === "POST") {
      const who = String(body.payer_identifier ?? "").trim();
      if (!who) return bad("payer_required", "Choose who should pay.");
      const row = { ...st.clearance[0], id: nid("cl"), requester_user_id: ME, requester_name: "Amina", payer_user_id: "pu-" + who.toLowerCase().replace(/\W+/g, ""), payer_name: who, mode: String(body.mode), title: String(body.title ?? "Care"), note: (body.note as string) || null, amount_ugx: Number(body.amount_ugx ?? 0), merchant_or_facility_name: (body.merchant_or_facility_name as string) ?? null, status: "pending", created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 24 * 3600000).toISOString() };
      st.clearance.push(row as ClearanceRequest);
      return json({ id: row.id, status: "pending", payer_user_id: row.payer_user_id, payer_name: who, mode: row.mode, amount_ugx: row.amount_ugx, expires_at: row.expires_at, items_count: 0 }, 201);
    }
    let m = path.match(/^\/v1\/clearance-requests\/([^/]+)\/(pay|decline|cancel)$/);
    if (m && method === "POST") {
      const row = st.clearance.find((c) => c.id === m![1]);
      if (!row) return bad("not_found", "This request is no longer available.", 404);
      row.status = m[2] === "pay" ? "paid" : m[2] === "decline" ? "declined" : "cancelled";
      if (m[2] === "pay") { row.paid_source = String(body.payment_source ?? "wallet"); row.receipt_ref = ref("CLR"); row.paid_at = new Date().toISOString(); }
      return json({ ok: true, id: row.id, status: row.status, receipt_ref: row.receipt_ref });
    }
    if (!path.startsWith("/v1/care/")) return null;
    const sub = path.slice("/v1/care".length);

    if (sub === "/directory/practitioners" && method === "GET") {
      let list = DOCS.slice();
      const term = (q.get("q") ?? "").toLowerCase();
      if (term) list = list.filter((d) => (d.full_name + " " + d.specialty + " " + facility(d.facility_id).name).toLowerCase().includes(term));
      const prof = q.get("profession");
      if (prof && prof !== "all") list = list.filter((d) => d.profession === prof);
      const radius = Number(q.get("radius_km") ?? 0);
      if (radius) list = list.filter((d) => d.km <= radius);
      const lang = q.get("language");
      if (lang) list = list.filter((d) => d.languages.some((l) => l.toLowerCase() === lang.toLowerCase()));
      const max = Number(q.get("max_fee_ugx") ?? 0);
      if (max) list = list.filter((d) => d.fee <= max);
      const ft = q.get("facility_type");
      if (ft) list = list.filter((d) => facility(d.facility_id).facility_type === ft);
      const district = (q.get("district") ?? "").toLowerCase();
      if (district) list = list.filter((d) => (facility(d.facility_id).district + " " + facility(d.facility_id).area + " entebbe").toLowerCase().includes(district));
      const sort = q.get("sort") ?? "nearest";
      list.sort((a, b) => sort === "fee_asc" ? a.fee - b.fee : sort === "fee_desc" ? b.fee - a.fee : sort === "name_asc" ? a.full_name.localeCompare(b.full_name) : sort === "newest" ? b.id.localeCompare(a.id) : a.km - b.km);
      return json({ practitioners: list.map(listing), located: true, sort, radius_km: radius || null });
    }
    if (sub === "/directory/facilities") return json({ facilities: FACILITIES.map((f) => ({ id: f.id, name: f.name, facility_type: f.facility_type, district: f.district, area: f.area, address: f.address, operating_hours_json: JSON.stringify({ text: f.facility_type === "hospital" ? "Every day · 24 hrs" : "Mon – Sat · 8 – 5" }), service_categories_json: "[]", accessibility_notes: "Ramp · wheelchair" })) });
    m = sub.match(/^\/directory\/practitioners\/([^/]+)\/slots$/);
    if (m) {
      const date = q.get("date") ?? isoDate(new Date());
      const booked = st.appointments.filter((a) => a.practitioner_id === m![1] && a.appointment_date === date && a.status !== "cancelled").map((a) => a.slot_start);
      return json({ date, timezone: "Africa/Kampala", slots: slotsFor(date, booked) });
    }
    if (sub === "/directory/services") {
      let list = st.services.slice();
      const cat = q.get("category");
      if (cat) list = list.filter((x) => x.category === cat);
      const term = (q.get("q") ?? "").toLowerCase();
      if (term) list = list.filter((x) => (x.service_name + " " + x.facility_name).toLowerCase().includes(term));
      return json({ services: list });
    }
    if (sub === "/dependants" && method === "GET") return json({ dependants: st.dependants });
    if (sub === "/dependants" && method === "POST") {
      const row = { id: nid("dep"), full_name: String(body.full_name ?? "").trim(), relationship: String(body.relationship ?? "child"), date_of_birth: (body.date_of_birth as string) ?? null, gender: (body.gender as string) ?? null, consent_confirmed: body.consent_confirmed ? 1 : 0, created_at: new Date().toISOString() };
      if (!row.full_name) return bad("name_required", "Add their name.");
      st.dependants.push(row);
      return json({ id: row.id, full_name: row.full_name }, 201);
    }
    if (sub === "/appointments" && method === "GET") return json({ appointments: st.appointments });
    if (sub === "/appointments" && method === "POST") {
      const d = DOCS.find((x) => x.practitioner_id === body.practitioner_id) ?? DOCS[0];
      const dep = (body.dependant_id as string) || null;
      const row = { ...st.appointments[0], id: nid("ap"), booking_ref: "CR-" + (4821 + seq++), dependant_id: dep, dependant_name: dep ? st.dependants.find((x) => x.id === dep)?.full_name ?? null : null, practitioner_id: d.practitioner_id, practitioner_name: d.full_name, facility_id: d.facility_id, facility_name: facility(d.facility_id).name, area: facility(d.facility_id).area, affiliation_id: d.id, appointment_date: String(body.appointment_date), slot_start: String(body.slot_start), slot_end: String(body.slot_end), status: "requested", delay_minutes: 0, delay_reason: "", fee_ugx: d.fee, ticket_number: null, queue_status: null, created_at: new Date().toISOString() };
      st.appointments.unshift(row as CareAppointment);
      st.notifications.unshift({ id: nid("nt"), appointment_id: row.id, channel: "in_app", notification_type: "requested", title: "Visit requested", message: row.booking_ref + " · " + d.full_name, discreet_ref: null, status: "sent", created_at: new Date().toISOString() });
      return json({ id: row.id, booking_ref: row.booking_ref, status: "requested" }, 201);
    }
    m = sub.match(/^\/appointments\/([^/]+)\/(reschedule|cancel|check-in)$/);
    if (m && method === "POST") {
      const a = st.appointments.find((x) => x.id === m![1]);
      if (!a) return bad("not_found", "This visit is no longer available.", 404);
      if (m[2] === "cancel") a.status = "cancelled";
      if (m[2] === "reschedule") { a.appointment_date = String(body.appointment_date); a.slot_start = String(body.slot_start); a.slot_end = String(body.slot_end); a.status = "rescheduled"; }
      if (m[2] === "check-in") { a.status = "checked_in"; a.ticket_number = "A-014"; a.queue_status = "waiting"; return json({ appointment_id: a.id, status: a.status, ticket_number: a.ticket_number }); }
      return json({ id: a.id, status: a.status });
    }
    if (sub === "/notifications") return json({ notifications: st.notifications });
    if (sub === "/incidents" && method === "POST") return json({ id: nid("inc"), status: "open" }, 201);
    if (sub === "/waitlist" && method === "GET") return json({ waitlist: st.waitlist });
    if (sub === "/waitlist" && method === "POST") {
      const d = DOCS.find((x) => x.practitioner_id === body.practitioner_id) ?? DOCS[0];
      const row = { id: nid("wl"), practitioner_id: d.practitioner_id, practitioner_name: d.full_name, facility_id: d.facility_id, facility_name: facility(d.facility_id).name, preferred_date: String(body.preferred_date), status: "waiting", offered_slot_start: null, offered_slot_end: null, expires_at: null, created_at: new Date().toISOString() };
      st.waitlist.push(row as never);
      return json({ id: row.id, status: "waiting" }, 201);
    }
    m = sub.match(/^\/waitlist\/([^/]+)\/claim$/);
    if (m && method === "POST") {
      const w = st.waitlist.find((x) => x.id === m![1]);
      if (!w || w.status !== "offered") return bad("not_offered", "This slot is no longer open.");
      w.status = "claimed";
      const d = DOCS.find((x) => x.practitioner_id === w.practitioner_id) ?? DOCS[0];
      const row = { ...st.appointments[0], id: nid("ap"), booking_ref: "CR-" + (4900 + seq++), practitioner_id: d.practitioner_id, practitioner_name: d.full_name, facility_id: d.facility_id, facility_name: facility(d.facility_id).name, affiliation_id: d.id, appointment_date: w.preferred_date, slot_start: w.offered_slot_start ?? "09:30", slot_end: w.offered_slot_end ?? "10:00", status: "confirmed", dependant_id: "dep-grace", dependant_name: "Grace", delay_minutes: 0, fee_ugx: d.fee };
      st.appointments.unshift(row as CareAppointment);
      return json({ appointment_id: row.id, booking_ref: row.booking_ref, status: "confirmed" });
    }
    if (sub === "/reminders" && method === "GET") return json({ reminders: st.reminders });
    if (sub === "/reminders" && method === "POST") {
      const type = String(body.schedule_type);
      const who = st.dependants.find((d) => d.id === body.dependant_id)?.full_name ?? "Me";
      const items = type === "unepi_immunization" ? ["6 weeks: Polio 1, DPT 1, PCV 1, Rota 1", "10 weeks: Polio 2, DPT 2", "14 weeks: Polio 3, DPT 3, IPV", "9 months: Measles-Rubella 1", "18 months: Measles-Rubella 2"] : type === "antenatal" ? ["Antenatal visit 1", "Antenatal visit 2", "Antenatal visit 3", "Antenatal visit 4"] : [String(body.title || "Follow-up")];
      const ids = items.map((t, i) => { const id = nid("rm"); st.reminders.push({ id, schedule_type: type, title: who + " · " + t, due_date: (body.due_date as string) || inDays(14 + i * 30), preferred_language: String(body.preferred_language ?? "en"), status: "scheduled" }); return id; });
      return json({ created_count: ids.length, ids }, 201);
    }
    m = sub.match(/^\/reminders\/([^/]+)\/status$/);
    if (m && method === "POST") { const r = st.reminders.find((x) => x.id === m![1]); if (r) r.status = String(body.status); return json({ id: m[1], status: String(body.status) }); }

    if (sub === "/family-accounts" && method === "GET") return json({ accounts: st.accounts.map((a) => shapeAccount(a, st.ledger)), wallets: [], ledger: st.ledger, approvers_control_destination: true, purpose_accounts_enabled: true, allowed_withdrawal_modes: ["medical_only", "approval_required", "free_withdraw", "purpose_account_only"] });
    if (sub === "/family-accounts" && method === "POST") {
      const label = String(body.beneficiary_label ?? "").trim();
      if (!label) return bad("label_required", "Choose who the Fund is for.");
      const row = { id: nid("fa"), sponsor_user_id: ME, beneficiary_label: label, beneficiary_user_id: null, balance_ugx: 0, monthly_limit_ugx: Number(body.monthly_limit_ugx ?? 300000), withdrawal_mode: String(body.withdrawal_mode ?? "approval_required"), direct_withdraw_limit_ugx: (body.direct_withdraw_limit_ugx as number) ?? null, my_role: "manager", currency: "UGX", status: "active", members: [{ user_id: ME, name: "Amina", role: "manager" as const, can_contribute: 1, can_spend: 0, created_at: new Date().toISOString() }], active_leeways: [] as CareFamilyAccountLeeway[], withdrawal_requests: [] as CareFamilyAccountWithdrawalRequest[] };
      st.accounts.unshift(row as never);
      return json({ id: row.id, balance_ugx: 0, monthly_limit_ugx: row.monthly_limit_ugx, withdrawal_mode: row.withdrawal_mode, status: "active" }, 201);
    }
    m = sub.match(/^\/family-accounts\/([^/]+)(\/.*)?$/);
    if (m) {
      const acc = st.accounts.find((a) => a.id === m![1]);
      if (!acc) return bad("not_found", "This Fund is no longer available.", 404);
      const rest = m[2] ?? "";
      const add = (entry_type: string, amount: number, label: string) => { const row = { id: nid("led"), wallet_id: acc.id, account_id: acc.id, entry_type, amount_ugx: amount, facility_id: null, facility_name: label, receipt_ref: ref("CARE-PAY"), created_at: new Date().toISOString() }; st.ledger.unshift(row); return row; };
      if (rest === "/policy" && method === "PATCH") {
        if (body.withdrawal_mode) acc.withdrawal_mode = String(body.withdrawal_mode);
        if (body.monthly_limit_ugx) acc.monthly_limit_ugx = Number(body.monthly_limit_ugx);
        if (body.direct_withdraw_limit_ugx !== undefined) acc.direct_withdraw_limit_ugx = body.direct_withdraw_limit_ugx as number | null;
        return json({ ok: true, id: acc.id, withdrawal_mode: acc.withdrawal_mode, monthly_limit_ugx: acc.monthly_limit_ugx, direct_withdraw_limit_ugx: acc.direct_withdraw_limit_ugx });
      }
      if (rest === "/members" && method === "POST") {
        const who = String(body.identifier ?? "").trim();
        if (!who) return bad("identifier_required", "Enter a phone, username or Peebee ID.");
        const name = /^\+?\d/.test(who) ? "Sarah Nakato" : who;
        const role = String(body.role ?? "contributor") as "manager" | "contributor" | "beneficiary";
        const user_id = nid("pu");
        acc.members.push({ user_id, name, role, can_contribute: role === "beneficiary" ? 0 : 1, can_spend: role === "beneficiary" ? 1 : 0, created_at: new Date().toISOString() });
        return json({ ok: true, user_id, role });
      }
      const mm = rest.match(/^\/members\/([^/]+)$/);
      if (mm && method === "DELETE") { acc.members = acc.members.filter((x) => x.user_id !== mm[1]); return json({ ok: true }); }
      if (rest === "/contribute" && method === "POST") {
        const amount = Number(body.amount_ugx ?? 0);
        if (!(amount > 0)) return bad("amount_required", "Choose an amount.");
        acc.balance_ugx += amount;
        const row = add("topup", amount, "Amina");
        return json({ id: row.id, receipt_ref: row.receipt_ref, balance_ugx: acc.balance_ugx, status: "completed" });
      }
      if (rest === "/withdrawal-requests" && method === "POST") {
        const amount = Number(body.requested_amount_ugx ?? 0);
        const row = { id: nid("wr"), beneficiary_user_id: ME, beneficiary_name: "Amina", requested_amount_ugx: amount, approved_amount_ugx: null, reason: String(body.reason ?? ""), status: "pending", decided_by_user_id: null, decision_note: "", leeway_id: null, created_at: new Date().toISOString(), decided_at: null };
        acc.withdrawal_requests.unshift(row as CareFamilyAccountWithdrawalRequest);
        return json({ id: row.id, status: "pending", requested_amount_ugx: amount }, 201);
      }
      const dm = rest.match(/^\/withdrawal-requests\/([^/]+)\/decide$/);
      if (dm && method === "POST") {
        const r = acc.withdrawal_requests.find((x) => x.id === dm[1]);
        if (!r) return bad("not_found", "This request is no longer available.", 404);
        r.decided_at = new Date().toISOString(); r.decided_by_user_id = ME;
        if (body.action === "decline") { r.status = "declined"; return json({ ok: true, id: r.id, status: "declined" }); }
        const amount = Number(body.approved_amount_ugx ?? r.requested_amount_ugx);
        const lw = { id: nid("lw"), beneficiary_user_id: r.beneficiary_user_id, beneficiary_name: r.beneficiary_name, granted_by_user_id: ME, max_amount_ugx: amount, used_amount_ugx: 0, allow_wallet_transfer: body.allow_wallet_transfer === false ? 0 : 1, allow_momo_withdraw: body.allow_momo_withdraw === false ? 0 : 1, allow_purpose_account: body.allow_purpose_account === false ? 0 : 1, reason: String(r.reason ?? ""), status: "active", expires_at: new Date(Date.now() + Number(body.expires_in_hours ?? 72) * 3600000).toISOString(), created_at: new Date().toISOString() };
        acc.active_leeways.push(lw);
        r.status = "approved"; r.approved_amount_ugx = amount; r.leeway_id = lw.id;
        return json({ ok: true, id: r.id, status: "approved", approved_amount_ugx: amount, leeway_id: lw.id });
      }
      const rv = rest.match(/^\/leeway\/([^/]+)\/revoke$/);
      if (rv && method === "POST") { acc.active_leeways = acc.active_leeways.filter((x) => x.id !== rv[1]); return json({ ok: true }); }
      if (rest === "/release" && method === "POST") {
        const amount = Number(body.amount_ugx ?? 0);
        const destination = String(body.destination ?? "wallet");
        if (amount > acc.balance_ugx) return bad("insufficient_balance", "The Fund does not have enough money.");
        let remainingLeeway: number | null = null;
        if (acc.withdrawal_mode === "medical_only") return bad("withdrawals_disabled", "This Fund pays clinics, labs and pharmacies only.", 403);
        if (acc.withdrawal_mode === "free_withdraw" || acc.withdrawal_mode === "purpose_account_only") {
          const cap = acc.direct_withdraw_limit_ugx ?? acc.monthly_limit_ugx;
          if (amount > cap) return bad("direct_limit_exceeded", "Direct withdrawal limit is UGX " + cap.toLocaleString() + " for this Fund.");
        } else {
          const lw = acc.active_leeways.find((x) => x.id === body.leeway_id) as { max_amount_ugx: number; used_amount_ugx: number } | undefined;
          if (!lw) return bad("leeway_required", "Manager approval is required for withdrawals on this Fund.", 403);
          if (amount > lw.max_amount_ugx - lw.used_amount_ugx) return bad("leeway_exceeded", "That is more than was approved.");
          lw.used_amount_ugx += amount; remainingLeeway = lw.max_amount_ugx - lw.used_amount_ugx;
        }
        acc.balance_ugx -= amount;
        const label = "Withdrawal · " + ({ wallet: "Peebee Wallet", mtn_momo: "MTN MoMo", airtel_money: "Airtel Money", purpose_account: "Purpose Account" } as Record<string, string>)[destination];
        const row = add("refund", amount, label);
        return json({ id: row.id, receipt_ref: row.receipt_ref, payout_ref: ref("PAYOUT"), destination, amount_ugx: amount, withdrawal_mode: acc.withdrawal_mode, purpose_account_id: body.purpose_account_id ?? null, purpose_account_name: body.purpose_account_id ? "Grace · Health & Care" : null, remaining_balance_ugx: acc.balance_ugx, remaining_leeway_ugx: remainingLeeway });
      }
      if (rest === "/settle" && method === "POST") {
        const amount = Number(body.amount_ugx ?? 0);
        acc.balance_ugx -= amount;
        const row = add("facility_settlement", amount, FACILITIES.find((f) => f.id === body.facility_id)?.name ?? "Clinic");
        return json({ id: row.id, receipt_ref: row.receipt_ref, facility_name: row.facility_name, remaining_balance_ugx: acc.balance_ugx, spent_this_month_ugx: 0, remaining_monthly_ugx: 0 });
      }
    }

    if (sub === "/vault/documents" && method === "GET") return json({ documents: st.documents });
    if (sub === "/vault/documents" && method === "POST") {
      const row = { id: nid("vd"), document_type: String(body.document_type ?? "other"), title: String(body.title ?? "File"), issuer_name: String(body.issuer_name ?? ""), mime_type: "application/pdf", issued_date: isoDate(new Date()), created_at: new Date().toISOString() };
      st.documents.unshift(row);
      st.logs.unshift({ id: nid("lg"), actor_name: "You", action: "added " + row.title, created_at: row.created_at });
      return json({ id: row.id, document_type: row.document_type, title: row.title }, 201);
    }
    if (sub === "/vault/share-grants" && method === "POST") {
      const minutes = Number(body.duration_minutes ?? 60);
      const grant = { id: nid("sg"), pass_code: "7K4-92Q", expires_at: new Date(Date.now() + minutes * 60000).toISOString(), status: "active" };
      st.grants.push(grant);
      st.logs.unshift({ id: nid("lg"), actor_name: "You", action: "shared " + (body.scopes as string[] ?? []).length + " kinds of files", created_at: new Date().toISOString() });
      return json(grant, 201);
    }
    m = sub.match(/^\/vault\/share-grants\/([^/]+)\/revoke$/);
    if (m && method === "POST") { st.logs.unshift({ id: nid("lg"), actor_name: "You", action: "stopped sharing", created_at: new Date().toISOString() }); return json({ id: m[1], status: "revoked" }); }
    if (sub === "/vault/access-logs") return json({ logs: st.logs });
    if (sub === "/clinical/prescriptions" && method === "GET") return json({ prescriptions: st.prescriptions });
    if (sub === "/home-visits" && method === "POST") return json({ id: nid("hv"), visit_ref: ref("HV"), status: "scheduled" }, 201);
    return null;
  };
}
