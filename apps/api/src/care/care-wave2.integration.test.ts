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
  process.env.JWT_SECRET = "care-wave2-test-secret";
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

test("Peebee Care Wave 2 & 3: Server-gated OFF in prod, Health Vault Share Grants + Access Logs, Home Nursing, Chronic Refill Exhaustion, and Partner Analytics", async () => {
  const client = await setupTestDb();
  try {
    await client.execute({
      sql: `INSERT INTO users (id, phone, name, role, password_hash, admin_role) VALUES
            ('u_admin', '+256700200001', 'Super Admin', 'admin', 'hash', 'super_admin'),
            ('u_doc', '+256700200002', 'Dr. David Mukasa', 'customer', 'hash', NULL),
            ('u_nurse', '+256700200003', 'Nurse Grace UNMC', 'customer', 'hash', NULL),
            ('u_pat', '+256700200004', 'Patient Kato', 'customer', 'hash', NULL)`,
      args: [],
    });

    const adminToken = await signToken({ sub: "u_admin", role: "admin" });
    const docToken = await signToken({ sub: "u_doc", role: "customer" });
    const nurseToken = await signToken({ sub: "u_nurse", role: "customer" });
    const patToken = await signToken({ sub: "u_pat", role: "customer" });

    // Setup verified facility & doctor
    const facRes = await app.request("/v1/care/partner/facilities", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ name: "Nakasero Hospital", facility_type: "hospital", license_number: "UMDPC-HOSP-200", district: "Kampala" }),
    });
    const { id: facilityId } = (await facRes.json()) as { id: string };

    const docRes = await app.request("/v1/care/partner/practitioners", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ full_name: "Dr. David Mukasa", registration_number: "UMDPC-DOC-888", specialties: ["Internal Medicine"] }),
    });
    const { id: practitionerId } = (await docRes.json()) as { id: string };

    for (const [type, id] of [["facility", facilityId], ["practitioner", practitionerId]] as const) {
      await app.request(`/v1/care/admin/verifications/${type}/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: "verified" }),
      });
    }

    // 1. Production Default OFF: Vault & Home Nursing MUST return 403
    const vaultBlocked = await app.request("/v1/care/vault/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patToken}` },
      body: JSON.stringify({ document_type: "lab_result", title: "CBC Lab", storage_key: "private/cbc.pdf" }),
    });
    assert.equal(vaultBlocked.status, 403);

    const homeBlocked = await app.request("/v1/care/home-visits", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patToken}` },
      body: JSON.stringify({
        clinician_user_id: "u_nurse",
        clinician_license_number: "UNMC-4421",
        supervising_facility_id: facilityId,
        service_scope: "wound_care",
        scheduled_date: "2026-12-30",
        scheduled_time: "10:00",
        address_text: "Ntinda Plot 12",
      }),
    });
    assert.equal(homeBlocked.status, 403);

    // Enable ONLY care_sandbox_mode_enabled (production clinical flags remain OFF)
    await app.request("/v1/care/admin/feature-flags", {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ care_sandbox_mode_enabled: true }),
    });

    // 2. Patient Health Vault -> 2h Share Grant -> Verified Doctor views -> Immutable Access Log -> Revoke -> 403
    const uploadDoc = await app.request("/v1/care/vault/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patToken}` },
      body: JSON.stringify({ document_type: "lab_result", title: "Synthetic CBC Panel", storage_key: "sandbox/cbc.pdf", is_synthetic_sandbox: true }),
    });
    assert.equal(uploadDoc.status, 201);

    const grantRes = await app.request("/v1/care/vault/share-grants", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patToken}` },
      body: JSON.stringify({ practitioner_id: practitionerId, scopes: ["lab_result"], duration_minutes: 120, is_synthetic_sandbox: true }),
    });
    assert.equal(grantRes.status, 201);
    const { id: grantId, pass_code: passCode } = (await grantRes.json()) as { id: string; pass_code: string };

    const viewShared = await app.request(`/v1/care/vault/shared/${encodeURIComponent(passCode)}?sandbox=1`, {
      headers: { Authorization: `Bearer ${docToken}` },
    });
    assert.equal(viewShared.status, 200);
    const sharedData = (await viewShared.json()) as { documents: Array<{ title: string }> };
    assert.equal(sharedData.documents.length, 1);

    // Patient sees immutable access log showing Dr. David Mukasa viewed the document
    const logsRes = await app.request("/v1/care/vault/access-logs", {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    const logsText = await logsRes.text();
    assert.ok(logsText.includes("Dr. David Mukasa"));
    assert.ok(logsText.includes("view_shared"));

    // Revoke share grant -> Doctor immediately blocked with 403
    const revokeRes = await app.request(`/v1/care/vault/share-grants/${grantId}/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${patToken}` },
    });
    assert.equal(revokeRes.status, 200);

    const afterRevoke = await app.request(`/v1/care/vault/shared/${encodeURIComponent(passCode)}?sandbox=1`, {
      headers: { Authorization: `Bearer ${docToken}` },
    });
    assert.equal(afterRevoke.status, 403);

    // 3. Home-Based Care & Licensed Nursing Visit (GPS check-in & complete)
    const homeCreate = await app.request("/v1/care/home-visits", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patToken}` },
      body: JSON.stringify({
        clinician_user_id: "u_nurse",
        clinician_council: "UNMC",
        clinician_license_number: "UNMC-4421",
        supervising_facility_id: facilityId,
        service_scope: "wound_care",
        scheduled_date: "2026-12-30",
        scheduled_time: "10:00",
        address_text: "Ntinda Plot 12",
        is_synthetic_sandbox: true,
      }),
    });
    assert.equal(homeCreate.status, 201);
    const { id: visitId } = (await homeCreate.json()) as { id: string };

    const gpsIn = await app.request(`/v1/care/home-visits/${visitId}/check-in`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${nurseToken}` },
      body: JSON.stringify({ lat: 0.3476, lng: 32.6152, is_synthetic_sandbox: true }),
    });
    assert.equal(gpsIn.status, 200);

    const visitDone = await app.request(`/v1/care/home-visits/${visitId}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${nurseToken}` },
      body: JSON.stringify({ is_synthetic_sandbox: true }),
    });
    assert.equal(visitDone.status, 200);

    // 4. Chronic-Care Refill Plan (Exhaustion blocks autonomous renewal with 409)
    await client.execute({
      sql: `INSERT INTO care_clinical_encounters (id, patient_user_id, practitioner_id, facility_id, is_synthetic_sandbox)
            VALUES ('enc_rfl_1', 'u_pat', ?, ?, 1)`,
      args: [practitionerId, facilityId],
    });
    await client.execute({
      sql: `INSERT INTO care_prescriptions (id, rx_ref, encounter_id, patient_user_id, practitioner_id, prescriber_reg_number, facility_id, medications_json, valid_until, discreet_sms_code, is_synthetic_sandbox)
            VALUES ('rx_rfl_1', 'RX-RFL1', 'enc_rfl_1', 'u_pat', ?, 'UMDPC-DOC-888', ?, '[{"name":"Amlodipine 5mg"}]', '2027-06-01', 'CODE99', 1)`,
      args: [practitionerId, facilityId],
    });

    const planRes = await app.request("/v1/care/refill-plans", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({
        prescription_id: "rx_rfl_1",
        pharmacy_store_id: "store_nda_1",
        nda_license_number: "NDA-UG-777",
        interval_days: 30,
        total_authorized_refills: 1,
        is_synthetic_sandbox: true,
      }),
    });
    assert.equal(planRes.status, 201);
    const { id: planId } = (await planRes.json()) as { id: string };

    const dispense1 = await app.request(`/v1/care/refill-plans/${planId}/dispense-cycle`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ is_synthetic_sandbox: true }),
    });
    assert.equal(dispense1.status, 200);

    // Attempting a 2nd dispense without clinician re-authorization MUST fail with 409
    const dispense2 = await app.request(`/v1/care/refill-plans/${planId}/dispense-cycle`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ is_synthetic_sandbox: true }),
    });
    assert.equal(dispense2.status, 409);

    // 5. Anonymized Facility Operational Analytics (Authorized vs Unauthorized)
    const analyticsOk = await app.request(`/v1/care/partner/analytics/${facilityId}`, {
      headers: { Authorization: `Bearer ${docToken}` },
    });
    assert.equal(analyticsOk.status, 200);

    const analyticsDenied = await app.request(`/v1/care/partner/analytics/${facilityId}`, {
      headers: { Authorization: `Bearer ${patToken}` },
    });
    assert.equal(analyticsDenied.status, 403);
  } finally {
    client.close();
  }
});
