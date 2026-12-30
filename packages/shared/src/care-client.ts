/**
 * Typed client methods for Peebee Care (`/v1/care`).
 * Wired into `createApiClient` in `packages/shared/src/api-client.ts` so
 * Customer, Partner, and Admin apps all share Peebee's auth, timeout, and
 * unauthorized-session handling.
 */

export type CareFacilityType = "hospital" | "clinic" | "consulting_room";
export type CarePractitionerType = "hospital_doctor" | "visiting_doctor" | "independent";
export type CareVerificationStatus = "pending" | "verified" | "suspended" | "expired" | "rejected";
export type CareAffiliationStatus = "pending" | "active" | "suspended" | "ended";
export type CareAppointmentStatus =
  | "requested"
  | "confirmed"
  | "rescheduled"
  | "checked_in"
  | "called"
  | "in_consultation"
  | "completed"
  | "cancelled"
  | "no_show";
export type CareQueueStatus = "waiting" | "called" | "attending" | "completed" | "skipped" | "no_show";

export interface CareFeatureFlags {
  care_appointments_enabled: boolean;
  care_clinical_intake_enabled: boolean;
  care_remote_consultations_enabled: boolean;
  care_prescriptions_enabled: boolean;
  care_pharmacy_fulfillment_enabled: boolean;
  care_insurance_enabled: boolean;
  care_clinical_payments_enabled: boolean;
  care_health_vault_enabled: boolean;
  care_home_nursing_enabled: boolean;
  care_sandbox_mode_enabled: boolean;
}

export interface CareBookingPolicies {
  min_notice_minutes: number;
  max_advance_days: number;
  free_cancel_hours: number;
  default_slot_minutes: number;
  grace_period_days: number;
  allow_walk_ins: boolean;
}

export interface CarePractitionerListing {
  practitioner_id: string;
  full_name: string;
  photo_url: string;
  registration_number: string;
  licensing_body: string;
  qualifications: string;
  specialties_json: string;
  languages_json: string;
  practitioner_type: CarePractitionerType;
  profession?: string;
  bio: string;
  affiliation_id: string;
  affiliation_type: string;
  consultation_fee_ugx: number;
  is_facility_estimate: number;
  accepted_payment_methods_json: string;
  facility_id: string;
  facility_name: string;
  facility_type: CareFacilityType;
  district: string;
  area: string;
  address: string;
  latitude?: number | null;
  longitude?: number | null;
  distance_km?: number | null;
  accessibility_notes: string;
}

export interface CareFacilityListing {
  id: string;
  name: string;
  facility_type: CareFacilityType;
  district: string;
  area: string;
  address: string;
  operating_hours_json: string;
  service_categories_json: string;
  accessibility_notes: string;
}

export interface CareSlotOption {
  slot_start: string;
  slot_end: string;
  available: number;
}

export interface CareDependant {
  id: string;
  full_name: string;
  relationship: string;
  date_of_birth: string | null;
  gender: string | null;
  consent_confirmed: number;
  created_at: string;
}

export interface CareAppointment {
  id: string;
  booking_ref: string;
  patient_user_id: string;
  patient_name?: string;
  dependant_id: string | null;
  dependant_name?: string | null;
  practitioner_id: string;
  practitioner_name?: string;
  facility_id: string;
  facility_name?: string;
  district?: string;
  area?: string;
  affiliation_id: string;
  appointment_date: string;
  slot_start: string;
  slot_end: string;
  timezone: string;
  status: CareAppointmentStatus;
  estimated_wait_minutes: number;
  delay_minutes: number;
  delay_reason: string;
  arrival_instructions: string;
  cancellation_reason: string;
  cancelled_by_role: string | null;
  fee_ugx: number;
  is_walk_in: number;
  priority_level: "routine" | "urgent" | "emergency_triage";
  ticket_number?: string | null;
  queue_status?: CareQueueStatus | null;
  created_at: string;
}

export interface CareNotification {
  id: string;
  appointment_id: string | null;
  channel: "in_app" | "sms" | "ussd";
  notification_type: string;
  title: string;
  message: string;
  discreet_ref: string | null;
  status: string;
  created_at: string;
}

export interface CareQueueEntry {
  id: string;
  appointment_id: string;
  ticket_number: string;
  status: CareQueueStatus;
  priority_rank: number;
  checked_in_at: string;
  called_at: string | null;
  slot_start: string;
  priority_level: string;
  is_walk_in: number;
  booking_ref?: string;
}

export interface CareSubscriptionPlan {
  id: string;
  code: string;
  name: string;
  target_type: "practitioner" | "facility" | "both";
  monthly_fee_ugx: number;
  sms_allowance: number;
  additional_sms_fee_ugx: number;
  max_staff_seats: number;
  max_doctors: number;
  features_json: string;
  is_active: number;
}

export interface CareSubscriptionInvoice {
  id: string;
  subscriber_type: "practitioner" | "facility";
  subscriber_id: string;
  plan_code: string;
  amount_ugx: number;
  period_start: string;
  period_end: string;
  status: "pending" | "paid" | "overdue" | "cancelled";
  receipt_ref: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface CarePartnerFacility {
  id: string;
  name: string;
  facility_type: CareFacilityType;
  license_number: string;
  licensing_body: string;
  license_expires_at: string | null;
  verification_status: CareVerificationStatus;
  district: string;
  area: string;
  address: string;
  subscription_plan_code: string;
  subscription_status: string;
  subscription_expires_at: string | null;
}

export interface CarePartnerPractitioner {
  id: string;
  full_name: string;
  registration_number: string;
  licensing_body: string;
  license_expires_at: string | null;
  qualifications: string;
  specialties_json: string;
  practitioner_type: CarePractitionerType;
  verification_status: CareVerificationStatus;
  subscription_plan_code: string;
  subscription_status: string;
}

export interface CarePartnerAffiliation {
  id: string;
  practitioner_id: string;
  practitioner_name?: string;
  facility_id: string;
  facility_name?: string;
  affiliation_type: string;
  consultation_fee_ugx: number;
  is_facility_estimate: number;
  status: CareAffiliationStatus;
}

export interface CareAdminIncident {
  id: string;
  reporter_user_id: string;
  entity_type: string;
  entity_id: string;
  category: string;
  description: string;
  status: "open" | "investigating" | "resolved" | "closed";
  resolution_notes: string;
  created_at: string;
}

export type CareLocale = "en" | "lg" | "nyn" | "xog" | "sw";
export type CareServiceCategory = "laboratory" | "imaging" | "dental" | "optical" | "vaccination" | "consultation";
export type CareServiceAvailability = "available" | "reagents_out" | "equipment_maintenance" | "unavailable";

export interface CareDisplaySnapshot {
  facility_id: string;
  facility_name: string;
  room_label: string;
  date: string;
  timezone: string;
  max_delay_minutes: number;
  now_serving: Array<{ ticket_number: string; status: string }>;
  waiting: Array<{ ticket_number: string; is_priority: boolean }>;
}

export interface CareDisplayToken {
  id: string;
  facility_id: string;
  token: string;
  room_label: string;
  is_active: number;
  created_at: string;
}

export interface CareWaitlistEntry {
  id: string;
  practitioner_id: string;
  practitioner_name?: string;
  facility_id: string;
  facility_name?: string;
  preferred_date: string;
  status: "waiting" | "offered" | "claimed" | "expired" | "cancelled";
  offered_slot_start: string | null;
  offered_slot_end: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface CareFacilityService {
  id: string;
  facility_id: string;
  facility_name?: string;
  facility_type?: string;
  district?: string;
  area?: string;
  category: CareServiceCategory;
  service_name: string;
  price_ugx: number;
  is_estimate: number;
  prep_instructions: string;
  turnaround_text: string;
  availability_status: CareServiceAvailability;
}

export interface CareReminderSchedule {
  id: string;
  schedule_type: "unepi_immunization" | "antenatal" | "routine_followup";
  title: string;
  due_date: string;
  preferred_language: CareLocale;
  status: "scheduled" | "sent" | "completed" | "dismissed";
}

export type CareHomeVisitScope = "wound_care" | "vitals_monitoring" | "postnatal_check" | "physiotherapy" | "medication_adherence";

/** A row of care_prescriptions as the patient sees it. medications_json holds the medicine lines. */
export interface CarePrescription {
  id: string;
  rx_ref: string;
  medications_json: string;
  instructions?: string | null;
  valid_until: string;
  status: string;
  created_at: string;
  facility_id?: string | null;
  dependant_id?: string | null;
}

export interface CareFamilyAccountMember {
  user_id: string;
  name: string | null;
  role: "manager" | "contributor" | "beneficiary";
  can_contribute: number;
  can_spend: number;
  created_at: string;
}

export interface CareFamilyAccountLeeway {
  id: string;
  beneficiary_user_id: string;
  beneficiary_name?: string | null;
  granted_by_user_id: string;
  max_amount_ugx: number;
  used_amount_ugx: number;
  allow_wallet_transfer: number;
  allow_momo_withdraw: number;
  allow_purpose_account?: number;
  reason: string;
  status: string;
  expires_at: string;
  created_at: string;
}

export interface CareFamilyAccountWithdrawalRequest {
  id: string;
  beneficiary_user_id: string;
  beneficiary_name?: string | null;
  requested_amount_ugx: number;
  approved_amount_ugx: number | null;
  reason: string;
  status: "pending" | "approved" | "declined" | "cancelled";
  decided_by_user_id: string | null;
  decision_note: string;
  leeway_id: string | null;
  created_at: string;
  decided_at: string | null;
}

export type CareFamilyWithdrawalMode =
  | "medical_only"
  | "approval_required"
  | "free_withdraw"
  | "purpose_account_only";

export const CARE_FAMILY_WITHDRAWAL_MODE_LABELS: Record<CareFamilyWithdrawalMode, string> = {
  medical_only: "Medical facilities only (no withdrawals)",
  approval_required: "Manager approval required",
  free_withdraw: "Direct withdraw — no approval needed",
  purpose_account_only: "Purpose Account only — no approval needed",
};

export interface CareFamilyAccount {
  id: string;
  sponsor_user_id: string;
  beneficiary_label: string;
  beneficiary_user_id?: string | null;
  balance_ugx: number;
  monthly_limit_ugx: number;
  withdrawal_mode?: CareFamilyWithdrawalMode;
  direct_withdraw_limit_ugx?: number | null;
  spent_this_month_ugx?: number;
  remaining_monthly_ugx?: number;
  my_role?: "manager" | "contributor" | "beneficiary";
  can_contribute?: boolean;
  can_spend?: boolean;
  members?: CareFamilyAccountMember[];
  active_leeways?: CareFamilyAccountLeeway[];
  withdrawal_requests?: CareFamilyAccountWithdrawalRequest[];
  currency: string;
  status: string;
}

/** @deprecated Prefer CareFamilyAccount */
export type CareFamilyWallet = CareFamilyAccount;

export interface CareFamilyWalletLedgerEntry {
  id: string;
  wallet_id: string;
  account_id?: string;
  entry_type: "topup" | "facility_settlement" | "refund";
  amount_ugx: number;
  facility_id: string | null;
  facility_name: string;
  receipt_ref: string;
  created_at: string;
}

type RequestFn = <T>(path: string, init?: RequestInit) => Promise<T>;

const enc = encodeURIComponent;

function qs(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      sp.set(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export function careMethods(request: RequestFn) {
  const post = <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body !== undefined ? JSON.stringify(body) : undefined });
  const put = <T>(path: string, body: unknown) =>
    request<T>(path, { method: "PUT", body: JSON.stringify(body) });

  return {
    // ---- Directory ----
    careDirectoryPractitioners(
      params: {
        q?: string;
        profession?: string;
        specialty?: string;
        district?: string;
        language?: string;
        facility_type?: string;
        max_fee_ugx?: number;
        lat?: number;
        lng?: number;
        radius_km?: number;
        sort?: "nearest" | "fee_asc" | "fee_desc" | "name_asc" | "newest";
      } = {},
    ) {
      return request<{ practitioners: CarePractitionerListing[]; located?: boolean; sort?: string; radius_km?: number | null }>(
        `/v1/care/directory/practitioners${qs(params)}`,
      );
    },
    careDirectoryFacilities() {
      return request<{ facilities: CareFacilityListing[] }>("/v1/care/directory/facilities");
    },
    carePractitionerSlots(practitionerId: string, params: { facility_id?: string; date: string }) {
      return request<{ date: string; timezone: string; slots: CareSlotOption[]; unavailable_reason?: string }>(
        `/v1/care/directory/practitioners/${enc(practitionerId)}/slots${qs(params)}`,
      );
    },

    // ---- Customer ----
    careDependants() {
      return request<{ dependants: CareDependant[] }>("/v1/care/dependants");
    },
    careAddDependant(input: { full_name: string; relationship: string; date_of_birth?: string; gender?: string; consent_confirmed?: boolean }) {
      return post<{ id: string; full_name: string }>("/v1/care/dependants", input);
    },
    careMyAppointments() {
      return request<{ appointments: CareAppointment[] }>("/v1/care/appointments");
    },
    careBookAppointment(input: {
      practitioner_id: string;
      facility_id: string;
      affiliation_id: string;
      appointment_date: string;
      slot_start: string;
      slot_end: string;
      dependant_id?: string;
    }) {
      return post<{ id: string; booking_ref: string; status: CareAppointmentStatus }>("/v1/care/appointments", input);
    },
    careRescheduleAppointment(id: string, input: { appointment_date: string; slot_start: string; slot_end: string }) {
      return post<{ id: string; status: CareAppointmentStatus }>(`/v1/care/appointments/${enc(id)}/reschedule`, input);
    },
    careCancelAppointment(id: string, reason = "") {
      return post<{ id: string; status: CareAppointmentStatus }>(`/v1/care/appointments/${enc(id)}/cancel`, { reason });
    },
    careCheckInAppointment(id: string) {
      return post<{ appointment_id: string; status: CareAppointmentStatus; ticket_number: string }>(`/v1/care/appointments/${enc(id)}/check-in`);
    },
    careNotifications() {
      return request<{ notifications: CareNotification[] }>("/v1/care/notifications");
    },
    careReportIncident(input: { entity_type: string; entity_id: string; category: string; description: string }) {
      return post<{ id: string; status: string }>("/v1/care/incidents", input);
    },

    // ---- Partner ----
    carePartnerWorkspace() {
      return request<{
        facilities: CarePartnerFacility[];
        practitioner: CarePartnerPractitioner | null;
        affiliations: CarePartnerAffiliation[];
      }>("/v1/care/partner/workspace");
    },
    carePartnerRegisterFacility(input: {
      name: string;
      facility_type: CareFacilityType;
      license_number: string;
      licensing_body?: string;
      license_expires_at?: string;
      district?: string;
      area?: string;
      address?: string;
      phone?: string;
    }) {
      return post<{ id: string; verification_status: CareVerificationStatus }>("/v1/care/partner/facilities", input);
    },
    carePartnerRegisterPractitioner(input: {
      full_name: string;
      registration_number: string;
      licensing_body?: string;
      license_expires_at?: string;
      qualifications?: string;
      specialties?: string[];
      languages?: string[];
      practitioner_type?: CarePractitionerType;
      profession?: "doctor" | "nurse" | "midwife" | "clinical_officer" | "specialist";
    }) {
      return post<{ id: string; verification_status: CareVerificationStatus }>("/v1/care/partner/practitioners", input);
    },
    carePartnerCreateAffiliation(input: {
      practitioner_id: string;
      facility_id: string;
      affiliation_type?: "staff" | "visiting" | "independent_room";
      consultation_fee_ugx?: number;
      is_facility_estimate?: boolean;
    }) {
      return post<{ id: string; status: CareAffiliationStatus }>("/v1/care/partner/affiliations", input);
    },
    carePartnerAddSchedule(input: {
      affiliation_id: string;
      practitioner_id: string;
      facility_id: string;
      day_of_week: number;
      start_time: string;
      end_time: string;
      slot_duration_minutes?: number;
      break_start?: string;
      break_end?: string;
      max_patients_per_slot?: number;
    }) {
      return post<{ id: string }>("/v1/care/partner/schedules", input);
    },
    carePartnerAddException(input: {
      practitioner_id: string;
      facility_id?: string;
      exception_date: string;
      exception_type: "leave" | "holiday" | "override";
      reason?: string;
    }) {
      return post<{ id: string; affected_appointments: number }>("/v1/care/partner/exceptions", input);
    },
    carePartnerAppointments(params: { facility_id?: string; date?: string; status?: string } = {}) {
      return request<{ appointments: CareAppointment[] }>(`/v1/care/partner/appointments${qs(params)}`);
    },
    carePartnerConfirmAppointment(id: string) {
      return post<{ id: string; status: CareAppointmentStatus }>(`/v1/care/partner/appointments/${enc(id)}/confirm`);
    },
    carePartnerDeclineAppointment(id: string, reason: string) {
      return post<{ id: string; status: CareAppointmentStatus }>(`/v1/care/partner/appointments/${enc(id)}/decline`, { reason });
    },
    carePartnerDelayAppointment(id: string, input: { delay_minutes: number; delay_reason?: string }) {
      return post<{ id: string; delay_minutes: number }>(`/v1/care/partner/appointments/${enc(id)}/delay`, input);
    },
    carePartnerCreateWalkIn(input: {
      facility_id: string;
      practitioner_id: string;
      affiliation_id: string;
      patient_name: string;
      priority_level?: "routine" | "urgent" | "emergency_triage";
    }) {
      return post<{ appointment_id: string; booking_ref: string; ticket_number: string }>("/v1/care/partner/walk-ins", input);
    },
    carePartnerQueue(facilityId: string, date?: string) {
      return request<{ facility_id: string; date: string; queue: CareQueueEntry[] }>(
        `/v1/care/partner/queue/${enc(facilityId)}${qs({ date })}`,
      );
    },
    carePartnerUpdateQueueStatus(entryId: string, input: { status: CareQueueStatus; priority_rank?: number }) {
      return post<{ id: string; status: CareQueueStatus }>(`/v1/care/partner/queue/${enc(entryId)}/status`, input);
    },
    careSubscriptionPlans() {
      return request<{ plans: CareSubscriptionPlan[] }>("/v1/care/partner/subscriptions/plans");
    },
    careSubscriptionInvoices(subscriberType: "practitioner" | "facility", subscriberId: string) {
      return request<{ invoices: CareSubscriptionInvoice[] }>(
        `/v1/care/partner/subscriptions/invoices${qs({ subscriber_type: subscriberType, subscriber_id: subscriberId })}`,
      );
    },
    careSubscribe(input: { subscriber_type: "practitioner" | "facility"; subscriber_id: string; plan_code: string }) {
      return post<{ invoice_id: string; receipt_ref: string; plan_code: string; amount_ugx: number }>(
        "/v1/care/partner/subscriptions/subscribe",
        input,
      );
    },

    // ---- Admin ----
    careAdminPendingVerifications() {
      return request<{
        facilities: Array<{ id: string; name: string; facility_type: string; license_number: string; licensing_body: string; license_expires_at: string | null; district: string; area: string; verification_status: string; created_at: string }>;
        practitioners: Array<{ id: string; full_name: string; registration_number: string; licensing_body: string; license_expires_at: string | null; qualifications: string; specialties_json: string; practitioner_type: string; verification_status: string; created_at: string }>;
        affiliations: Array<{ id: string; practitioner_id: string; practitioner_name: string; facility_id: string; facility_name: string; affiliation_type: string; consultation_fee_ugx: number; status: string; created_at: string }>;
      }>("/v1/care/admin/verifications/pending");
    },
    careAdminVerify(entityType: "facility" | "practitioner" | "affiliation", id: string, input: { status: "verified" | "active" | "suspended" | "rejected" | "expired"; notes?: string }) {
      return post<{ entityType: string; id: string; status: string }>(`/v1/care/admin/verifications/${enc(entityType)}/${enc(id)}`, input);
    },
    careAdminVerificationHistory() {
      return request<{ history: Array<{ id: string; entity_type: string; entity_id: string; previous_status: string | null; new_status: string; actor_user_id: string; notes: string; created_at: string }> }>(
        "/v1/care/admin/verifications/history",
      );
    },
    careAdminFeatureFlags() {
      return request<{ flags: CareFeatureFlags }>("/v1/care/admin/feature-flags");
    },
    careAdminUpdateFeatureFlags(patch: Partial<CareFeatureFlags>) {
      return put<{ flags: CareFeatureFlags }>("/v1/care/admin/feature-flags", patch);
    },
    careAdminPolicies() {
      return request<{ policies: CareBookingPolicies }>("/v1/care/admin/policies");
    },
    careAdminUpdatePolicies(patch: Partial<CareBookingPolicies>) {
      return put<{ policies: CareBookingPolicies }>("/v1/care/admin/policies", patch);
    },
    careAdminUpdatePlan(code: string, patch: { monthly_fee_ugx?: number; sms_allowance?: number; additional_sms_fee_ugx?: number; max_staff_seats?: number; max_doctors?: number; is_active?: boolean }) {
      return put<{ plan: CareSubscriptionPlan }>(`/v1/care/admin/plans/${enc(code)}`, patch);
    },
    careAdminDashboard() {
      return request<{
        appointments_by_status: Array<{ status: string; cnt: number }>;
        facility_subscriptions: Array<{ subscription_plan_code: string; cnt: number }>;
        open_incidents: number;
      }>("/v1/care/admin/dashboard");
    },
    careAdminIncidents() {
      return request<{ incidents: CareAdminIncident[] }>("/v1/care/admin/incidents");
    },
    careAdminResolveIncident(id: string, input: { status: "investigating" | "resolved" | "closed"; resolution_notes: string }) {
      return post<{ id: string; status: string }>(`/v1/care/admin/incidents/${enc(id)}/status`, input);
    },

    // ---- Wave 1 Expansions ----
    careDisplayQueue(facilityId: string, token: string, date?: string) {
      return request<CareDisplaySnapshot>(`/v1/care/display/${enc(facilityId)}${qs({ token, date })}`);
    },
    carePartnerCreateDisplayToken(input: { facility_id: string; room_label?: string }) {
      return post<{ id: string; facility_id: string; room_label: string; token: string }>("/v1/care/partner/display-tokens", input);
    },
    carePartnerDisplayTokens(facilityId: string) {
      return request<{ tokens: CareDisplayToken[] }>(`/v1/care/partner/display-tokens/${enc(facilityId)}`);
    },
    carePartnerRevokeDisplayToken(id: string) {
      return post<{ id: string; revoked: boolean }>(`/v1/care/partner/display-tokens/${enc(id)}/revoke`);
    },
    careWaitlist() {
      return request<{ waitlist: CareWaitlistEntry[] }>("/v1/care/waitlist");
    },
    careJoinWaitlist(input: {
      practitioner_id: string;
      facility_id: string;
      affiliation_id: string;
      preferred_date: string;
      dependant_id?: string;
      preferred_language?: CareLocale;
    }) {
      return post<{ id: string; status: string }>("/v1/care/waitlist", input);
    },
    careClaimWaitlist(id: string) {
      return post<{ appointment_id: string; booking_ref: string; status: CareAppointmentStatus }>(`/v1/care/waitlist/${enc(id)}/claim`);
    },
    careDirectoryServices(params: { category?: string; district?: string; q?: string; max_price_ugx?: number } = {}) {
      return request<{ services: CareFacilityService[] }>(`/v1/care/directory/services${qs(params)}`);
    },
    carePartnerFacilityServices(facilityId: string) {
      return request<{ services: CareFacilityService[] }>(`/v1/care/partner/facilities/${enc(facilityId)}/services`);
    },
    carePartnerAddService(facilityId: string, input: {
      category: CareServiceCategory;
      service_name: string;
      price_ugx: number;
      is_estimate?: boolean;
      prep_instructions?: string;
      turnaround_text?: string;
    }) {
      return post<{ id: string; availability_status: CareServiceAvailability }>(
        `/v1/care/partner/facilities/${enc(facilityId)}/services`,
        input,
      );
    },
    carePartnerUpdateServiceAvailability(id: string, availability_status: CareServiceAvailability) {
      return request<{ id: string; availability_status: CareServiceAvailability }>(
        `/v1/care/partner/services/${enc(id)}/availability`,
        { method: "PATCH", body: JSON.stringify({ availability_status }) },
      );
    },
    careReminders() {
      return request<{ reminders: CareReminderSchedule[] }>("/v1/care/reminders");
    },
    careCreateReminder(input: {
      schedule_type: "unepi_immunization" | "antenatal" | "routine_followup";
      dependant_id?: string;
      birth_date?: string;
      title?: string;
      due_date?: string;
      preferred_language?: CareLocale;
    }) {
      return post<{ created_count: number; ids: string[] }>("/v1/care/reminders", input);
    },
    careUpdateReminderStatus(id: string, status: "completed" | "dismissed") {
      return post<{ id: string; status: string }>(`/v1/care/reminders/${enc(id)}/status`, { status });
    },
    careFamilyAccounts() {
      return request<{
        accounts: CareFamilyAccount[];
        wallets: CareFamilyAccount[];
        ledger: CareFamilyWalletLedgerEntry[];
        approvers_control_destination?: boolean;
        purpose_accounts_enabled?: boolean;
        allowed_withdrawal_modes?: CareFamilyWithdrawalMode[];
      }>("/v1/care/family-accounts");
    },
    careCreateFamilyAccount(input: {
      beneficiary_label: string;
      beneficiary_identifier?: string;
      monthly_limit_ugx?: number;
      dependant_id?: string;
      withdrawal_mode?: CareFamilyWithdrawalMode;
      direct_withdraw_limit_ugx?: number | null;
    }) {
      return post<{
        id: string;
        balance_ugx: number;
        monthly_limit_ugx: number;
        withdrawal_mode?: CareFamilyWithdrawalMode;
        status: string;
      }>("/v1/care/family-accounts", input);
    },
    careUpdateFamilyAccountPolicy(
      accountId: string,
      input: {
        withdrawal_mode?: CareFamilyWithdrawalMode;
        monthly_limit_ugx?: number;
        direct_withdraw_limit_ugx?: number | null;
      },
    ) {
      return request<{
        ok: boolean;
        id: string;
        withdrawal_mode: CareFamilyWithdrawalMode;
        monthly_limit_ugx: number;
        direct_withdraw_limit_ugx: number | null;
      }>(`/v1/care/family-accounts/${enc(accountId)}/policy`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    careAddFamilyAccountMember(
      accountId: string,
      input: { identifier: string; role: "manager" | "contributor" | "beneficiary"; can_contribute?: boolean; can_spend?: boolean },
    ) {
      return post<{ ok: boolean; user_id: string; role: string }>(
        `/v1/care/family-accounts/${enc(accountId)}/members`,
        input,
      );
    },
    careRemoveFamilyAccountMember(accountId: string, userId: string) {
      return request<{ ok: boolean }>(`/v1/care/family-accounts/${enc(accountId)}/members/${enc(userId)}`, {
        method: "DELETE",
      });
    },
    careContributeFamilyAccount(
      accountId: string,
      input: { amount_ugx: number; funding_source: "wallet" | "mobile_money" | "card" | "sandbox_simulated"; msisdn?: string },
    ) {
      return post<{ id: string; receipt_ref: string; balance_ugx?: number; status?: string; redirect_url?: string }>(
        `/v1/care/family-accounts/${enc(accountId)}/contribute`,
        input,
      );
    },
    careSettleFamilyAccount(accountId: string, input: { facility_id: string; amount_ugx: number }) {
      return post<{
        id: string;
        receipt_ref: string;
        facility_name: string;
        remaining_balance_ugx: number;
        spent_this_month_ugx: number;
        remaining_monthly_ugx: number;
      }>(`/v1/care/family-accounts/${enc(accountId)}/settle`, input);
    },
    careGrantFamilyAccountLeeway(
      accountId: string,
      input: {
        beneficiary_user_id: string;
        max_amount_ugx: number;
        allow_wallet_transfer?: boolean;
        allow_momo_withdraw?: boolean;
        allow_purpose_account?: boolean;
        expires_in_hours?: number;
        reason?: string;
      },
    ) {
      return post<{ id: string; status: string; expires_at: string }>(
        `/v1/care/family-accounts/${enc(accountId)}/leeway`,
        input,
      );
    },
    careRequestFamilyAccountWithdrawal(accountId: string, input: { requested_amount_ugx: number; reason?: string }) {
      return post<{ id: string; status: string; requested_amount_ugx: number }>(
        `/v1/care/family-accounts/${enc(accountId)}/withdrawal-requests`,
        input,
      );
    },
    careDecideFamilyAccountWithdrawalRequest(
      accountId: string,
      requestId: string,
      input: {
        action: "approve" | "decline";
        approved_amount_ugx?: number;
        allow_wallet_transfer?: boolean;
        allow_momo_withdraw?: boolean;
        allow_purpose_account?: boolean;
        expires_in_hours?: number;
        note?: string;
      },
    ) {
      return post<{ ok: boolean; id: string; status: string; approved_amount_ugx?: number; leeway_id?: string }>(
        `/v1/care/family-accounts/${enc(accountId)}/withdrawal-requests/${enc(requestId)}/decide`,
        input,
      );
    },
    careRevokeFamilyAccountLeeway(accountId: string, leewayId: string) {
      return post<{ ok: boolean }>(`/v1/care/family-accounts/${enc(accountId)}/leeway/${enc(leewayId)}/revoke`, {});
    },
    careReleaseFamilyAccountFunds(
      accountId: string,
      input: {
        leeway_id?: string;
        destination: "wallet" | "mtn_momo" | "airtel_money" | "purpose_account";
        amount_ugx: number;
        msisdn?: string;
        purpose_account_id?: string;
      },
    ) {
      return post<{
        id: string;
        receipt_ref: string;
        payout_ref: string | null;
        destination: string;
        amount_ugx: number;
        withdrawal_mode?: CareFamilyWithdrawalMode;
        purpose_account_id?: string | null;
        purpose_account_name?: string | null;
        remaining_balance_ugx: number;
        remaining_leeway_ugx: number | null;
      }>(`/v1/care/family-accounts/${enc(accountId)}/release`, input);
    },
    careFamilyWallets() {
      return request<{
        accounts: CareFamilyAccount[];
        wallets: CareFamilyAccount[];
        ledger: CareFamilyWalletLedgerEntry[];
        approvers_control_destination?: boolean;
        purpose_accounts_enabled?: boolean;
        allowed_withdrawal_modes?: CareFamilyWithdrawalMode[];
      }>("/v1/care/family-accounts");
    },
    careCreateFamilyWallet(input: { beneficiary_label: string; monthly_limit_ugx?: number; dependant_id?: string }) {
      return post<{ id: string; balance_ugx: number; status: string }>("/v1/care/family-accounts", input);
    },
    careTopUpFamilyWallet(id: string, amount_ugx: number) {
      return post<{ id: string; receipt_ref: string; balance_ugx: number }>(`/v1/care/family-accounts/${enc(id)}/contribute`, { amount_ugx });
    },
    careSettleFamilyWallet(id: string, input: { facility_id: string; amount_ugx: number }) {
      return post<{ id: string; receipt_ref: string; facility_name: string; remaining_balance_ugx: number }>(
        `/v1/care/family-accounts/${enc(id)}/settle`,
        input,
      );
    },

    // ---- Wave 2 & 3 ----
    carePartnerAnalytics(facilityId: string) {
      return request<{
        facility_id: string;
        total_appointments: number;
        confirmation_rate_percent: number;
        no_show_rate_percent: number;
        cancelled_count: number;
        walk_in_count: number;
        avg_delay_minutes: number;
      }>(`/v1/care/partner/analytics/${enc(facilityId)}`);
    },
    /** The signed-in patient's own prescriptions (newest first, max 50). */
    careMyPrescriptions(sandbox = false) {
      return request<{ prescriptions: CarePrescription[] }>(`/v1/care/clinical/prescriptions${qs({ sandbox: sandbox ? 1 : undefined })}`);
    },
    /** Book a verified home nurse. Clinician details come from the nurse's verified profile. */
    careRequestHomeVisit(input: {
      clinician_user_id: string;
      clinician_council?: "UNMC" | "AHPC" | "UMDPC";
      clinician_license_number: string;
      supervising_facility_id: string;
      service_scope: CareHomeVisitScope;
      scheduled_date: string;
      scheduled_time: string;
      address_text: string;
      dependant_id?: string;
      is_synthetic_sandbox?: boolean;
    }) {
      return post<{ id: string; visit_ref: string; status: string }>("/v1/care/home-visits", input);
    },
    careVaultDocuments(sandbox = false) {
      return request<{
        documents: Array<{
          id: string;
          document_type: string;
          title: string;
          issuer_name: string;
          mime_type: string;
          issued_date: string | null;
          created_at: string;
        }>;
      }>(`/v1/care/vault/documents${qs({ sandbox: sandbox ? 1 : undefined })}`);
    },
    careUploadVaultDocument(input: {
      document_type: "lab_result" | "imaging" | "vaccination_card" | "allergy_card" | "discharge_summary" | "other";
      title: string;
      issuer_name?: string;
      storage_key: string;
      issued_date?: string;
      is_synthetic_sandbox?: boolean;
    }) {
      return post<{ id: string; document_type: string; title: string }>("/v1/care/vault/documents", input);
    },
    careCreateShareGrant(input: {
      practitioner_id: string;
      scopes: Array<"lab_result" | "imaging" | "vaccination_card" | "allergy_card" | "discharge_summary" | "other">;
      duration_minutes?: number;
      is_synthetic_sandbox?: boolean;
    }) {
      return post<{ id: string; pass_code: string; expires_at: string; status: string }>("/v1/care/vault/share-grants", input);
    },
    careRevokeShareGrant(id: string) {
      return post<{ id: string; status: string }>(`/v1/care/vault/share-grants/${enc(id)}/revoke`);
    },
    careVaultAccessLogs() {
      return request<{ logs: Array<{ id: string; actor_name: string; action: string; created_at: string }> }>("/v1/care/vault/access-logs");
    },
    careVaultOpenSharedPass(passCode: string, sandbox = true) {
      return request<{
        grant_id: string;
        expires_at: string;
        documents: Array<{ id: string; document_type: string; title: string; issuer_name: string; created_at: string }>;
      }>(`/v1/care/vault/shared/${enc(passCode)}${qs({ sandbox: sandbox ? 1 : undefined })}`);
    },
    careClinicalCreateEncounter(input: {
      patient_user_id: string;
      practitioner_id: string;
      facility_id: string;
      encounter_type?: "in_person" | "remote_video" | "remote_audio" | "remote_chat";
      chief_complaint?: string;
      is_synthetic_sandbox?: boolean;
    }) {
      return post<{ id: string; status: string }>("/v1/care/clinical/encounters", input);
    },
    careClinicalSignNotes(encounterId: string, input: { clinical_notes_encrypted: string; status?: "in_progress" | "completed" | "referred"; is_synthetic_sandbox?: boolean }) {
      return post<{ id: string; status: string; signed: boolean }>(`/v1/care/clinical/encounters/${enc(encounterId)}/notes`, input);
    },
    careClinicalCreatePrescription(input: {
      encounter_id: string;
      patient_user_id: string;
      practitioner_id: string;
      prescriber_reg_number: string;
      facility_id: string;
      medications: Array<Record<string, unknown>>;
      instructions?: string;
      valid_until: string;
      is_synthetic_sandbox?: boolean;
    }) {
      return post<{ id: string; rx_ref: string; discreet_sms_code: string }>("/v1/care/clinical/prescriptions", input);
    },
  };
}
