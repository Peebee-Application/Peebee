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
import { seedCare } from "./seed-care.js";

async function setupTestDb() {
  process.env.JWT_SECRET = "care-practice-seed-secret";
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

test("seedCare lays down an idempotent Uganda Practice Mode world for Customer, Partner, and Waiting-Room Display", async () => {
  const client = await setupTestDb();
  try {
    // Seed the base practice customer & partner accounts
    await client.execute({
      sql: `INSERT INTO users (id, phone, name, role, password_hash) VALUES
            ('prac_cust_amina', '0790000101', 'Amina Nakato', 'customer', 'hash'),
            ('prac_partner_1', '0790000201', 'Practice Partner', 'customer', 'hash')`,
      args: [],
    });

    // Idempotent: running twice succeeds cleanly
    await seedCare();
    await seedCare();

    const custToken = await signToken({ sub: "prac_cust_amina", role: "customer" });
    const partnerToken = await signToken({ sub: "prac_partner_1", role: "customer" });

    // 1. Directory shows 6 verified doctor-facility affiliations & 6 diagnostic services
    const dirRes = await app.request("/v1/care/directory/practitioners");
    assert.equal(dirRes.status, 200);
    const dirData = (await dirRes.json()) as { practitioners: unknown[] };
    assert.equal(dirData.practitioners.length, 6);

    const svcRes = await app.request("/v1/care/directory/services");
    assert.equal(svcRes.status, 200);
    const svcData = (await svcRes.json()) as { services: unknown[] };
    assert.equal(svcData.services.length, 6);

    // 2. Customer Amina sees appointments, queue ticket A01, UNEPI reminders, and Family Care Wallet
    const apptRes = await app.request("/v1/care/appointments", {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(apptRes.status, 200);
    const apptData = (await apptRes.json()) as { appointments: Array<{ booking_ref: string; ticket_number?: string }> };
    assert.equal(apptData.appointments.length, 2);
    assert.ok(apptData.appointments.some((a) => a.booking_ref === "PB-CARE-DEMO1" && a.ticket_number === "A01"));

    const fwRes = await app.request("/v1/care/family-wallets", {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(fwRes.status, 200);
    const fwData = (await fwRes.json()) as { wallets: Array<{ balance_ugx: number }> };
    assert.equal(fwData.wallets[0]?.balance_ugx, 150000);

    // 3. Partner sees 4 facilities (3 verified + 1 pending) and can confirm pending appointment PB-CARE-DEMO2
    const wsRes = await app.request("/v1/care/partner/workspace", {
      headers: { Authorization: `Bearer ${partnerToken}` },
    });
    assert.equal(wsRes.status, 200);
    const wsData = (await wsRes.json()) as { facilities: unknown[] };
    assert.equal(wsData.facilities.length, 4);

    const confirmRes = await app.request("/v1/care/partner/appointments/prac_care_appt_2/confirm", {
      method: "POST",
      headers: { Authorization: `Bearer ${partnerToken}` },
    });
    assert.equal(confirmRes.status, 200);

    // 4. Waiting-Room TV Display works immediately with DISP-PRAC-KOLOLO and leaks zero PII
    const dispRes = await app.request("/v1/care/display/prac_care_fac_kololo?token=DISP-PRAC-KOLOLO");
    assert.equal(dispRes.status, 200);
    const dispText = await dispRes.text();
    assert.ok(dispText.includes("A01"));
    assert.ok(!dispText.includes("Amina"), "Display must never expose patient name");
  } finally {
    client.close();
  }
});
