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

test("Peebee Care end-to-end Phase 1 booking, queue, subscriptions, and Phase 2 server gating", async () => {
  const client = await setupTestDb();
  try {
    // Seed users
    await client.execute({
      sql: `INSERT INTO users (id, phone, name, role, password_hash, admin_role) VALUES
            ('u_admin', '+256700000001', 'Admin User', 'admin', 'hash', 'super_admin'),
            ('u_doc', '+256700000002', 'Dr. Okello', 'customer', 'hash', NULL),
            ('u_patient', '+256700000003', 'Jane Patient', 'customer', 'hash', NULL)`,
      args: [],
    });

    const adminToken = await signToken({ sub: "u_admin", role: "admin" });
    const docToken = await signToken({ sub: "u_doc", role: "customer" });
    const patientToken = await signToken({ sub: "u_patient", role: "customer" });

    // 1. Partner registers facility & practitioner (both start pending)
    const facRes = await app.request("/v1/care/partner/facilities", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ name: "Kampala Care Clinic", facility_type: "clinic", license_number: "UMDPC-FAC-101", district: "Kampala", area: "Kololo" }),
    });
    assert.equal(facRes.status, 201);
    const { id: facilityId } = (await facRes.json()) as { id: string };

    const docRes = await app.request("/v1/care/partner/practitioners", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ full_name: "Dr. Sarah Okello", registration_number: "UMDPC-DOC-555", specialties: ["Pediatrics"], practitioner_type: "independent" }),
    });
    assert.equal(docRes.status, 201);
    const { id: practitionerId } = (await docRes.json()) as { id: string };

    const affRes = await app.request("/v1/care/partner/affiliations", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ practitioner_id: practitionerId, facility_id: facilityId, affiliation_type: "independent_room", consultation_fee_ugx: 50000 }),
    });
    assert.equal(affRes.status, 201);
    const { id: affiliationId } = (await affRes.json()) as { id: string };

    // Before admin verification, directory must be empty
    const dirBefore = await app.request("/v1/care/directory/practitioners");
    assert.equal(((await dirBefore.json()) as { practitioners: unknown[] }).practitioners.length, 0);

    // 2. Admin verifies facility, practitioner, affiliation
    for (const [type, id] of [["facility", facilityId], ["practitioner", practitionerId], ["affiliation", affiliationId]] as const) {
      const vRes = await app.request(`/v1/care/admin/verifications/${type}/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: "verified", notes: "UMDPC register checked" }),
      });
      assert.equal(vRes.status, 200, await vRes.clone().text());
    }

    // Directory now shows Dr. Sarah Okello
    const dirAfter = await app.request("/v1/care/directory/practitioners?district=Kampala");
    const dirData = (await dirAfter.json()) as { practitioners: Array<{ practitioner_id: string }> };
    assert.equal(dirData.practitioners.length, 1);
    assert.equal(dirData.practitioners[0]?.practitioner_id, practitionerId);

    // 3. Add schedule & book appointment
    const schedRes = await app.request("/v1/care/partner/schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ affiliation_id: affiliationId, practitioner_id: practitionerId, facility_id: facilityId, day_of_week: 1, start_time: "09:00", end_time: "11:00", slot_duration_minutes: 30 }),
    });
    assert.equal(schedRes.status, 201);

    const bookRes = await app.request("/v1/care/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patientToken}` },
      body: JSON.stringify({ practitioner_id: practitionerId, facility_id: facilityId, affiliation_id: affiliationId, appointment_date: "2026-12-28", slot_start: "09:00", slot_end: "09:30" }),
    });
    assert.equal(bookRes.status, 201);
    const { id: appointmentId, status: initialStatus } = (await bookRes.json()) as { id: string; status: string };
    assert.equal(initialStatus, "requested");

    // Double booking same slot must fail with 409
    const conflictRes = await app.request("/v1/care/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patientToken}` },
      body: JSON.stringify({ practitioner_id: practitionerId, facility_id: facilityId, affiliation_id: affiliationId, appointment_date: "2026-12-28", slot_start: "09:00", slot_end: "09:30" }),
    });
    assert.equal(conflictRes.status, 409);

    // 4. Facility confirms -> Patient checks in -> Queue ticket A01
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
    const { ticket_number } = (await checkInRes.json()) as { ticket_number: string };
    assert.equal(ticket_number, "A01");

    // 5. Phase 2 clinical endpoints MUST be blocked (403) by default in production
    const clinicalBlocked = await app.request("/v1/care/clinical/encounters", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ patient_user_id: "u_patient", practitioner_id: practitionerId, facility_id: facilityId, encounter_type: "in_person" }),
    });
    assert.equal(clinicalBlocked.status, 403);

    const rxBlocked = await app.request("/v1/care/clinical/prescriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ encounter_id: "enc_1", patient_user_id: "u_patient", practitioner_id: practitionerId, prescriber_reg_number: "UMDPC-DOC-555", facility_id: facilityId, medications: [{ name: "Paracetamol" }], valid_until: "2027-01-10" }),
    });
    assert.equal(rxBlocked.status, 403);

    // 6. Authorization: patient cannot call partner delay or facility queue endpoints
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
  } finally {
    client.close();
  }
});
