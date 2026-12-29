import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { sweepCareRemindersAndWaitlist } from "./reminders-cron.js";

test("sweepCareRemindersAndWaitlist sends idempotent 24h & 2h discreet reminders and expires stale waitlist offers", async () => {
  const client = createClient({ url: "file::memory:" });
  try {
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

    // Seed minimal facility, practitioner, affiliation, 2 confirmed appointments (in 1h and in 18h), and 1 expired waitlist offer
    await client.execute({ sql: `INSERT INTO care_facilities (id, owner_user_id, name, facility_type, license_number, verification_status) VALUES ('f1', 'u1', 'Clinic A', 'clinic', 'LIC1', 'verified')`, args: [] });
    await client.execute({ sql: `INSERT INTO care_practitioners (id, user_id, full_name, registration_number, verification_status) VALUES ('p1', 'u1', 'Dr. A', 'REG1', 'verified')`, args: [] });
    await client.execute({ sql: `INSERT INTO care_affiliations (id, practitioner_id, facility_id, status) VALUES ('aff1', 'p1', 'f1', 'active')`, args: [] });

    // Fixed reference time: 2026-12-29 09:00 EAT (+03:00)
    const nowMs = Date.parse("2026-12-29T09:00:00+03:00");
    await client.execute({
      sql: `INSERT INTO care_appointments (id, booking_ref, patient_user_id, practitioner_id, facility_id, affiliation_id, appointment_date, slot_start, slot_end, status) VALUES
            ('a_2h', 'PB-CARE-2H', 'u_pat', 'p1', 'f1', 'aff1', '2026-12-29', '10:30', '11:00', 'confirmed'),
            ('a_24h', 'PB-CARE-24H', 'u_pat', 'p1', 'f1', 'aff1', '2026-12-30', '08:00', '08:30', 'confirmed')`,
      args: [],
    });
    await client.execute({
      sql: `INSERT INTO care_waitlist (id, patient_user_id, practitioner_id, facility_id, affiliation_id, preferred_date, status, expires_at)
            VALUES ('w_exp', 'u_pat', 'p1', 'f1', 'aff1', '2026-12-29', 'offered', '2026-12-29T05:00:00.000Z')`,
      args: [],
    });

    const first = await sweepCareRemindersAndWaitlist(nowMs);
    assert.equal(first.reminders2h, 1);
    assert.equal(first.reminders24h, 1);
    assert.equal(first.waitlistExpired, 1);

    // Second sweep at same timestamp must be idempotent (0 duplicates)
    const second = await sweepCareRemindersAndWaitlist(nowMs);
    assert.equal(second.reminders2h, 0);
    assert.equal(second.reminders24h, 0);
    assert.equal(second.waitlistExpired, 0);
  } finally {
    client.close();
  }
});
