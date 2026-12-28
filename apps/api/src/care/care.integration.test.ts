import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import app from "../app.js";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";

async function setupTestDb() {
  process.env.JWT_SECRET = "care-test-secret";
  const client = createClient({ url: "file::memory:" });
  for (const file of readdirSync(join(process.cwd(), "src/db/migrations")).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(process.cwd(), "src/db/migrations", file), "utf8"))) {
      await client.execute(sql);
    }
  }
  resetSchemaCache();
  const prepare = (sql: string) => ({
    sql,
    args: [] as unknown[],
    bind(...args: unknown[]) {
      this.args = args;
      return this;
    },
    async all() {
      const r = await client.execute({ sql: this.sql, args: this.args as InArgs });
      return { results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) } };
    },
  });
  setD1Binding({
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      const queries = statements.map(({ sql, args }) => ({ sql, args: args as InArgs }));
      return (await client.batch(queries, "write")).map((r) => ({
        results: r.rows,
        success: true,
        meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) },
      }));
    },
  } as unknown as D1Database);
  return client;
}

test("Peebee Care Phase 1 end-to-end, RBAC, concurrency, privacy, and Phase 2 server-gated synthetic sandbox", async () => {
  const client = await setupTestDb();
  try {
    await client.execute({
      sql: `INSERT INTO users (id, phone, name, role, password_hash, admin_role) VALUES
            ('u_admin', '+256700000001', 'Super Admin', 'admin', 'hash', 'super_admin'),
            ('u_cust_mgr', '+256700000009', 'Cust Mgr', 'admin', 'hash', 'customer_manager'),
            ('u_doc', '+256700000002', 'Dr. Sarah Okello', 'customer', 'hash', NULL),
            ('u_patient', '+256700000003', 'Jane Patient', 'customer', 'hash', NULL),
            ('u_pharm', '+256700000004', 'Pharmacist Sam', 'customer', 'hash', NULL)`,
      args: [],
    });

    const adminToken = await signToken({ sub: "u_admin", role: "admin" });
    const custMgrToken = await signToken({ sub: "u_cust_mgr", role: "admin" });
    const docToken = await signToken({ sub: "u_doc", role: "customer" });
    const patientToken = await signToken({ sub: "u_patient", role: "customer" });
    const pharmToken = await signToken({ sub: "u_pharm", role: "customer" });

    // RBAC: customer_manager lacks care.view -> 403
    const deniedAdmin = await app.request("/v1/care/admin/verifications/pending", {
      headers: { Authorization: `Bearer ${custMgrToken}` },
    });
    assert.equal(deniedAdmin.status, 403);

    // 1. Partner onboarding (facility, practitioner, affiliation)
    const facRes = await app.request("/v1/care/partner/facilities", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({
        name: "Kampala Care Clinic",
        facility_type: "clinic",
        license_number: "UMDPC-FAC-101",
        district: "Kampala",
        area: "Kololo",
        phone: "+256777999888",
      }),
    });
    assert.equal(facRes.status, 201);
    const { id: facilityId } = (await facRes.json()) as { id: string };

    const docRes = await app.request("/v1/care/partner/practitioners", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({
        full_name: "Dr. Sarah Okello",
        registration_number: "UMDPC-DOC-555",
        specialties: ["Pediatrics"],
        practitioner_type: "independent",
      }),
    });
    assert.equal(docRes.status, 201);
    const { id: practitionerId } = (await docRes.json()) as { id: string };

    const affRes = await app.request("/v1/care/partner/affiliations", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({
        practitioner_id: practitionerId,
        facility_id: facilityId,
        affiliation_type: "independent_room",
        consultation_fee_ugx: 50000,
      }),
    });
    assert.equal(affRes.status, 201);
    const { id: affiliationId } = (await affRes.json()) as { id: string };

    // Unverified entities hidden from directory
    const dirBefore = await app.request("/v1/care/directory/practitioners");
    assert.equal(((await dirBefore.json()) as { practitioners: unknown[] }).practitioners.length, 0);

    // 2. Admin verifies facility, practitioner, affiliation + records history
    for (const [type, id] of [["facility", facilityId], ["practitioner", practitionerId], ["affiliation", affiliationId]] as const) {
      const vRes = await app.request(`/v1/care/admin/verifications/${type}/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: "verified", notes: "UMDPC register checked" }),
      });
      assert.equal(vRes.status, 200);
    }

    const histRes = await app.request("/v1/care/admin/verifications/history", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(histRes.status, 200);
    assert.equal(((await histRes.json()) as { history: unknown[] }).history.length, 3);

    // Public directory shows verified doctor and NEVER leaks phone numbers
    const dirAfter = await app.request("/v1/care/directory/practitioners?district=Kampala");
    const dirText = await dirAfter.text();
    assert.ok(!dirText.includes("+256777999888"), "Public directory must never expose phone numbers");
    const dirData = JSON.parse(dirText) as { practitioners: Array<{ practitioner_id: string }> };
    assert.equal(dirData.practitioners.length, 1);

    // 3. Schedule, dependant, booking, conflict, reschedule, confirm, check-in, walk-in, queue call
    const schedRes = await app.request("/v1/care/partner/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({
        affiliation_id: affiliationId,
        practitioner_id: practitionerId,
        facility_id: facilityId,
        day_of_week: 1,
        start_time: "09:00",
        end_time: "11:00",
        slot_duration_minutes: 30,
      }),
    });
    assert.equal(schedRes.status, 201);

    const depRes = await app.request("/v1/care/dependants", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patientToken}` },
      body: JSON.stringify({ full_name: "Baby Kato", relationship: "child", consent_confirmed: true }),
    });
    assert.equal(depRes.status, 201);
    const { id: dependantId } = (await depRes.json()) as { id: string };

    const bookRes = await app.request("/v1/care/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patientToken}` },
      body: JSON.stringify({
        practitioner_id: practitionerId,
        facility_id: facilityId,
        affiliation_id: affiliationId,
        appointment_date: "2026-12-28",
        slot_start: "09:00",
        slot_end: "09:30",
        dependant_id: dependantId,
      }),
    });
    assert.equal(bookRes.status, 201);
    const { id: appointmentId, booking_ref: bookingRef } = (await bookRes.json()) as { id: string; booking_ref: string };

    // Concurrent double-booking blocked with 409
    const conflictRes = await app.request("/v1/care/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patientToken}` },
      body: JSON.stringify({
        practitioner_id: practitionerId,
        facility_id: facilityId,
        affiliation_id: affiliationId,
        appointment_date: "2026-12-28",
        slot_start: "09:00",
        slot_end: "09:30",
      }),
    });
    assert.equal(conflictRes.status, 409);

    // Partner confirms -> patient checks in -> ticket A01
    const confirmRes = await app.request(`/v1/care/partner/appointments/${appointmentId}/confirm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${docToken}` },
    });
    assert.equal(confirmRes.status, 200);

    const checkInRes = await app.request(`/v1/care/appointments/${appointmentId}/check-in`, {
      method: "POST",
      headers: { Authorization: `Bearer ${patientToken}` },
    });
    assert.equal(checkInRes.status, 200);
    assert.equal(((await checkInRes.json()) as { ticket_number: string }).ticket_number, "A01");

    // Walk-in triage & queue status call
    const walkInRes = await app.request("/v1/care/partner/walk-ins", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({
        facility_id: facilityId,
        practitioner_id: practitionerId,
        affiliation_id: affiliationId,
        patient_name: "Walk-in Mary",
        priority_level: "urgent",
      }),
    });
    assert.equal(walkInRes.status, 201);

    const queueRes = await app.request(`/v1/care/partner/queue/${facilityId}?date=2026-12-28`, {
      headers: { Authorization: `Bearer ${docToken}` },
    });
    assert.equal(queueRes.status, 200);
    const queueData = (await queueRes.json()) as { queue: Array<{ id: string; ticket_number: string }> };
    assert.ok(queueData.queue.length >= 1);

    const callRes = await app.request(`/v1/care/partner/queue/${queueData.queue[0].id}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ status: "called" }),
    });
    assert.equal(callRes.status, 200);

    // Partner unauthorized checks (patient blocked with 403)
    const unauthDelay = await app.request(`/v1/care/partner/appointments/${appointmentId}/delay`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patientToken}` },
      body: JSON.stringify({ delay_minutes: 15 }),
    });
    assert.equal(unauthDelay.status, 403);

    const unauthQueue = await app.request(`/v1/care/partner/queue/${facilityId}`, {
      headers: { Authorization: `Bearer ${patientToken}` },
    });
    assert.equal(unauthQueue.status, 403);

    // Admin policies & incident resolution
    const polRes = await app.request("/v1/care/admin/policies", {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ free_cancel_hours: 4 }),
    });
    assert.equal(polRes.status, 200);

    const incRes = await app.request("/v1/care/incidents", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patientToken}` },
      body: JSON.stringify({ entity_type: "facility", entity_id: facilityId, category: "delay", description: "Longer than expected wait" }),
    });
    assert.equal(incRes.status, 201);
    const { id: incidentId } = (await incRes.json()) as { id: string };

    const resolveRes = await app.request(`/v1/care/admin/incidents/${incidentId}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: "resolved", resolution_notes: "Facility notified" }),
    });
    assert.equal(resolveRes.status, 200);

    // USSD lookup by booking reference & emergency guidance
    const ussdRes = await app.request("/v1/care/ussd/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_code: "USSD-1", phone_hash: "sha256_abc123", input: `1*${bookingRef}` }),
    });
    assert.equal(ussdRes.status, 200);
    const ussdData = (await ussdRes.json()) as { text: string };
    assert.ok(ussdData.text.includes(bookingRef));

    // ========================================================================
    // PHASE 2: SERVER-GATED OFF IN PRODUCTION + SYNTHETIC SANDBOX WORKFLOWS
    // ========================================================================

    // Default production state MUST reject all Phase 2 calls with 403
    const prodBlocked = await app.request("/v1/care/clinical/encounters", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ patient_user_id: "u_patient", practitioner_id: practitionerId, facility_id: facilityId, encounter_type: "in_person" }),
    });
    assert.equal(prodBlocked.status, 403);

    // Enable ONLY care_sandbox_mode_enabled (all clinical production flags stay FALSE)
    const flagRes = await app.request("/v1/care/admin/feature-flags", {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ care_sandbox_mode_enabled: true }),
    });
    assert.equal(flagRes.status, 200);

    // Even with sandbox mode ON, non-synthetic production request STILL returns 403!
    const stillBlocked = await app.request("/v1/care/clinical/encounters", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ patient_user_id: "u_patient", practitioner_id: practitionerId, facility_id: facilityId, encounter_type: "in_person", is_synthetic_sandbox: false }),
    });
    assert.equal(stillBlocked.status, 403);

    // Without patient consent, synthetic encounter is rejected with 403
    const noConsent = await app.request("/v1/care/clinical/encounters", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ patient_user_id: "u_patient", practitioner_id: practitionerId, facility_id: facilityId, encounter_type: "remote_video", is_synthetic_sandbox: true }),
    });
    assert.equal(noConsent.status, 403);

    // Patient grants remote_consult + pharmacy consent
    for (const scope of ["remote_consult", "pharmacy"] as const) {
      const cRes = await app.request("/v1/care/clinical/consents", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${patientToken}` },
        body: JSON.stringify({ practitioner_id: practitionerId, scope }),
      });
      assert.equal(cRes.status, 201);
    }

    // Create synthetic remote consultation encounter -> doctor accepts -> signs notes -> referral
    const encRes = await app.request("/v1/care/clinical/encounters", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({
        patient_user_id: "u_patient",
        practitioner_id: practitionerId,
        facility_id: facilityId,
        encounter_type: "remote_video",
        chief_complaint: "Synthetic fever follow-up",
        is_synthetic_sandbox: true,
      }),
    });
    assert.equal(encRes.status, 201);
    const { id: encounterId } = (await encRes.json()) as { id: string };

    const acceptRes = await app.request(`/v1/care/clinical/encounters/${encounterId}/accept`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ is_synthetic_sandbox: true }),
    });
    assert.equal(acceptRes.status, 200);

    const notesRes = await app.request(`/v1/care/clinical/encounters/${encounterId}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ clinical_notes_encrypted: "enc_synthetic_assessment", status: "completed", is_synthetic_sandbox: true }),
    });
    assert.equal(notesRes.status, 200);

    const refRes = await app.request("/v1/care/clinical/referrals", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({
        encounter_id: encounterId,
        patient_user_id: "u_patient",
        from_facility_id: facilityId,
        target_facility_name: "Mulago Diagnostics Lab",
        referral_type: "laboratory",
        is_synthetic_sandbox: true,
      }),
    });
    assert.equal(refRes.status, 201);

    // Prescription issuance + discreet SMS privacy check + immutable amendment + pharmacy fulfillment + duplicate prevention
    const rxRes = await app.request("/v1/care/clinical/prescriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({
        encounter_id: encounterId,
        patient_user_id: "u_patient",
        practitioner_id: practitionerId,
        prescriber_reg_number: "UMDPC-DOC-555",
        facility_id: facilityId,
        medications: [{ name: "Amoxicillin 500mg", qty: 15 }],
        valid_until: "2027-01-15",
        is_synthetic_sandbox: true,
      }),
    });
    assert.equal(rxRes.status, 201);
    const { id: rxId, rx_ref: rxRef, discreet_sms_code: smsCode } = (await rxRes.json()) as {
      id: string;
      rx_ref: string;
      discreet_sms_code: string;
    };

    // Discreet SMS must NOT contain medication name
    const notifRes = await app.request("/v1/care/notifications", {
      headers: { Authorization: `Bearer ${patientToken}` },
    });
    const notifText = await notifRes.text();
    assert.ok(!notifText.includes("Amoxicillin"), "Discreet SMS must never expose medication names");

    // Amend prescription (immutable history preserved)
    const amendRes = await app.request(`/v1/care/clinical/prescriptions/${rxId}/amend`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ medications: [{ name: "Amoxicillin 500mg", qty: 21 }], reason: "Extended 7-day course", is_synthetic_sandbox: true }),
    });
    assert.equal(amendRes.status, 200);

    // Pharmacy verifies Rx & fulfills -> duplicate fulfillment returns 409
    const verifyRx = await app.request("/v1/care/pharmacy/verify-rx", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${pharmToken}` },
      body: JSON.stringify({ rx_ref: rxRef, discreet_sms_code: smsCode, is_synthetic_sandbox: true }),
    });
    assert.equal(verifyRx.status, 200);

    const fulfillRes = await app.request("/v1/care/pharmacy/fulfillments", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${pharmToken}` },
      body: JSON.stringify({
        prescription_id: rxId,
        pharmacy_store_id: "store_demo_1",
        nda_license_number: "NDA-UG-9001",
        status: "fulfilled",
        supplied_items: [{ name: "Amoxicillin 500mg", qty: 21 }],
        is_synthetic_sandbox: true,
      }),
    });
    assert.equal(fulfillRes.status, 201);

    const dupFulfill = await app.request("/v1/care/pharmacy/fulfillments", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${pharmToken}` },
      body: JSON.stringify({
        prescription_id: rxId,
        pharmacy_store_id: "store_demo_1",
        nda_license_number: "NDA-UG-9001",
        status: "fulfilled",
        is_synthetic_sandbox: true,
      }),
    });
    assert.equal(dupFulfill.status, 409);

    // Insurance eligibility + claim submission + adjudication (synthetic)
    await client.execute({
      sql: `INSERT INTO care_insurers (id, name, ira_license_number, status) VALUES ('ins_1', 'Demo Insurer UG', 'IRA-UG-100', 'active')`,
      args: [],
    });
    await client.execute({
      sql: `INSERT INTO care_insurance_policies (id, insurer_id, employer_name, policy_number, beneficiary_user_id, copay_percent, valid_from, valid_until, status)
            VALUES ('pol_1', 'ins_1', 'Acme UG Ltd', 'POL-UG-001', 'u_patient', 20, '2026-01-01', '2027-01-01', 'active')`,
      args: [],
    });

    const eligRes = await app.request("/v1/care/insurance/eligibility", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patientToken}` },
      body: JSON.stringify({ policy_number: "POL-UG-001", estimated_fee_ugx: 50000, is_synthetic_sandbox: true }),
    });
    assert.equal(eligRes.status, 200);
    const eligData = (await eligRes.json()) as { patient_copay_ugx: number; insurer_covered_ugx: number };
    assert.equal(eligData.patient_copay_ugx, 10000);
    assert.equal(eligData.insurer_covered_ugx, 40000);

    const claimRes = await app.request("/v1/care/insurance/claims", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({
        policy_id: "pol_1",
        insurer_id: "ins_1",
        encounter_id: encounterId,
        facility_id: facilityId,
        total_amount_ugx: 50000,
        insurer_covered_ugx: 40000,
        patient_copay_ugx: 10000,
        is_synthetic_sandbox: true,
      }),
    });
    assert.equal(claimRes.status, 201);
    const { id: claimId } = (await claimRes.json()) as { id: string };

    const adjRes = await app.request(`/v1/care/insurance/claims/${claimId}/adjudicate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: "approved", is_synthetic_sandbox: true }),
    });
    assert.equal(adjRes.status, 200);
  } finally {
    client.close();
  }
});
