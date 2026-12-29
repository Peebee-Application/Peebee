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
  process.env.JWT_SECRET = "care-wave1-test-secret";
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

test("Peebee Care Wave 1: Zero-PII Queue Display, Smart Waitlist Recovery, Diagnostics Directory, UNEPI Reminders, and Family Care Wallets", async () => {
  const client = await setupTestDb();
  try {
    await client.execute({
      sql: `INSERT INTO users (id, phone, name, role, password_hash, admin_role) VALUES
            ('u_admin', '+256700100001', 'Super Admin', 'admin', 'hash', 'super_admin'),
            ('u_doc', '+256700100002', 'Dr. Sarah Okello', 'customer', 'hash', NULL),
            ('u_pat_a', '+256700100003', 'Patient Alice SecretName', 'customer', 'hash', NULL),
            ('u_pat_b', '+256700100004', 'Patient Bob Waitlist', 'customer', 'hash', NULL),
            ('u_sponsor', '+256700100005', 'Diaspora Sponsor', 'customer', 'hash', NULL)`,
      args: [],
    });

    const adminToken = await signToken({ sub: "u_admin", role: "admin" });
    const docToken = await signToken({ sub: "u_doc", role: "customer" });
    const patAToken = await signToken({ sub: "u_pat_a", role: "customer" });
    const patBToken = await signToken({ sub: "u_pat_b", role: "customer" });
    const sponsorToken = await signToken({ sub: "u_sponsor", role: "customer" });

    // Setup verified facility, practitioner, affiliation
    const facRes = await app.request("/v1/care/partner/facilities", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ name: "Kololo Diagnostics & Clinic", facility_type: "clinic", license_number: "UMDPC-W1-100", district: "Kampala", area: "Kololo", phone: "+256788000111" }),
    });
    const { id: facilityId } = (await facRes.json()) as { id: string };

    const docRes = await app.request("/v1/care/partner/practitioners", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ full_name: "Dr. Sarah Okello", registration_number: "UMDPC-W1-DOC", specialties: ["Pediatrics"] }),
    });
    const { id: practitionerId } = (await docRes.json()) as { id: string };

    const affRes = await app.request("/v1/care/partner/affiliations", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ practitioner_id: practitionerId, facility_id: facilityId, consultation_fee_ugx: 50000 }),
    });
    const { id: affiliationId } = (await affRes.json()) as { id: string };

    for (const [type, id] of [["facility", facilityId], ["practitioner", practitionerId], ["affiliation", affiliationId]] as const) {
      await app.request(`/v1/care/admin/verifications/${type}/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ status: "verified" }),
      });
    }

    // 1. Waiting-Room Queue Display (Zero-PII + Revocation)
    const tokRes = await app.request("/v1/care/partner/display-tokens", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ facility_id: facilityId, room_label: "Main Waiting Room" }),
    });
    assert.equal(tokRes.status, 201);
    const { id: tokenId, token: displayToken } = (await tokRes.json()) as { id: string; token: string };

    await app.request("/v1/care/partner/walk-ins", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ facility_id: facilityId, practitioner_id: practitionerId, affiliation_id: affiliationId, patient_name: "SecretName Walkin", priority_level: "urgent" }),
    });

    const dispRes = await app.request(`/v1/care/display/${facilityId}?token=${encodeURIComponent(displayToken)}`);
    assert.equal(dispRes.status, 200);
    const dispText = await dispRes.text();
    assert.ok(!dispText.includes("SecretName"), "Queue display must NEVER leak patient names");
    assert.ok(!dispText.includes("+256788000111"), "Queue display must NEVER leak phone numbers");
    const dispJson = JSON.parse(dispText) as { waiting: Array<{ ticket_number: string }> };
    assert.equal(dispJson.waiting.length, 1);

    await app.request(`/v1/care/partner/display-tokens/${tokenId}/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${docToken}` },
    });
    const revokedDisp = await app.request(`/v1/care/display/${facilityId}?token=${encodeURIComponent(displayToken)}`);
    assert.equal(revokedDisp.status, 403);

    // 2. Smart Waitlist & Automatic Slot Recovery on Cancel
    const bookA = await app.request("/v1/care/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patAToken}` },
      body: JSON.stringify({ practitioner_id: practitionerId, facility_id: facilityId, affiliation_id: affiliationId, appointment_date: "2026-12-30", slot_start: "09:00", slot_end: "09:30" }),
    });
    assert.equal(bookA.status, 201);
    const { id: apptAId } = (await bookA.json()) as { id: string };

    const joinWait = await app.request("/v1/care/waitlist", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patBToken}` },
      body: JSON.stringify({ practitioner_id: practitionerId, facility_id: facilityId, affiliation_id: affiliationId, preferred_date: "2026-12-30", preferred_language: "lg" }),
    });
    assert.equal(joinWait.status, 201);
    const { id: waitlistId } = (await joinWait.json()) as { id: string };

    // Patient A cancels -> Patient B automatically offered slot -> Patient B claims it
    const cancelA = await app.request(`/v1/care/appointments/${apptAId}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patAToken}` },
      body: JSON.stringify({ reason: "Travel delayed" }),
    });
    assert.equal(cancelA.status, 200);

    const claimB = await app.request(`/v1/care/waitlist/${waitlistId}/claim`, {
      method: "POST",
      headers: { Authorization: `Bearer ${patBToken}` },
    });
    assert.equal(claimB.status, 201);

    // 3. Diagnostics & Lab Service Directory + Live Availability Toggle
    const addSvc = await app.request(`/v1/care/partner/facilities/${facilityId}/services`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ category: "laboratory", service_name: "Complete Blood Count (CBC)", price_ugx: 25000, prep_instructions: "No fasting needed", turnaround_text: "2 hours" }),
    });
    assert.equal(addSvc.status, 201);
    const { id: svcId } = (await addSvc.json()) as { id: string };

    const dirSvc = await app.request("/v1/care/directory/services?category=laboratory&district=Kampala");
    const dirSvcText = await dirSvc.text();
    assert.ok(dirSvcText.includes("Complete Blood Count"));
    assert.ok(!dirSvcText.includes("+256788000111"), "Services directory must never leak phone numbers");

    const toggleSvc = await app.request(`/v1/care/partner/services/${svcId}/availability`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${docToken}` },
      body: JSON.stringify({ availability_status: "reagents_out" }),
    });
    assert.equal(toggleSvc.status, 200);

    // 4. Uganda UNEPI Immunization Reminders
    const unepiRes = await app.request("/v1/care/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patAToken}` },
      body: JSON.stringify({ schedule_type: "unepi_immunization", birth_date: "2026-12-01", preferred_language: "lg" }),
    });
    assert.equal(unepiRes.status, 201);
    assert.equal(((await unepiRes.json()) as { created_count: number }).created_count, 6);

    // 5. Family & Diaspora Care Wallets (Financial-Only Receipts)
    const wCreate = await app.request("/v1/care/family-wallets", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${sponsorToken}` },
      body: JSON.stringify({ beneficiary_label: "Mum — Kampala", monthly_limit_ugx: 400000 }),
    });
    assert.equal(wCreate.status, 201);
    const { id: walletId } = (await wCreate.json()) as { id: string };

    // Activate and fund sponsor Peebee wallet so real-money Care Account contribution succeeds
    await client.execute({ sql: "INSERT OR IGNORE INTO personal_wallets (user_id, activated_by) VALUES ('u_sponsor', 'u_sponsor')", args: [] });
    await client.execute({ sql: "UPDATE users SET wallet_balance = 200000 WHERE id = 'u_sponsor'", args: [] });

    const wTopup = await app.request(`/v1/care/family-wallets/${walletId}/topup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${sponsorToken}` },
      body: JSON.stringify({ amount_ugx: 100000 }),
    });
    assert.equal(wTopup.status, 200);

    const wSettle = await app.request(`/v1/care/family-wallets/${walletId}/settle`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${sponsorToken}` },
      body: JSON.stringify({ facility_id: facilityId, amount_ugx: 50000 }),
    });
    assert.equal(wSettle.status, 200);
    assert.equal(((await wSettle.json()) as { remaining_balance_ugx: number }).remaining_balance_ugx, 50000);
  } finally {
    client.close();
  }
});
