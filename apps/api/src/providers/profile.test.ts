import test from "node:test";
import assert from "node:assert/strict";
import { createClient, type InArgs } from "@libsql/client/node";
import { setD1Binding, type D1Database } from "../db/client.js";
import { resetSchemaCache } from "../lib/schema.js";
import { providerProfile } from "./profile.js";

test("provider profile layers merchant onboarding details on the identity without phone numbers", async () => {
  const client = createClient({ url: "file::memory:" });
  setD1Binding({ prepare(sql: string) {
    let args: unknown[] = [];
    return { bind(...values: unknown[]) { args = values; return this; }, async all() {
      const result = await client.execute({ sql, args: args as InArgs });
      return { results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: 0 } };
    } };
  } } as unknown as D1Database);
  resetSchemaCache();
  try {
    await client.executeMultiple(`
      CREATE TABLE users (id TEXT, name TEXT, email TEXT, phone TEXT, email_verified_at TEXT, phone_verified_at TEXT, profile_photo_key TEXT);
      CREATE TABLE merchants (id TEXT, display_name TEXT, legal_name TEXT, status TEXT, merchant_code TEXT, environment TEXT);
      CREATE TABLE merchant_members (merchant_id TEXT, user_id TEXT, role TEXT, status TEXT);
      CREATE TABLE merchant_categories (id TEXT, name TEXT);
      CREATE TABLE merchant_outlets (id TEXT, merchant_id TEXT, category_id TEXT, name TEXT, phone TEXT, address TEXT);
      CREATE TABLE merchant_kyc_cases (merchant_id TEXT, status TEXT);
      INSERT INTO users VALUES ('alice','Alice N','a@example.com','+256700000000','2026-01-01',NULL,'k');
      INSERT INTO merchants VALUES ('m1','Fresh Mart','Fresh Mart Ltd','active','PB-1','live'),('m2','Corner','Corner Ltd','active','PB-2','live'),('m3','Practice','P','active','PB-3','sandbox');
      INSERT INTO merchant_members VALUES ('m1','alice','owner','active'),('m2','alice','cashier','active'),('m3','alice','owner','active');
      INSERT INTO merchant_categories VALUES ('c1','Groceries');
      INSERT INTO merchant_outlets VALUES ('o1','m1','c1','Main','+256711111111','Kampala Road'),('o2','m1','c1','Second','+256722222222','Ntinda');
      INSERT INTO merchant_kyc_cases VALUES ('m1','in_review');
    `);
    const profile = await providerProfile("alice", "live");
    assert.ok(profile);
    assert.deepEqual(profile.identity, { id: "alice", name: "Alice N", email: "a@example.com", emailVerified: true, phoneVerified: false, hasPhoto: true });
    assert.equal(profile.sections.length, 1);
    const [fresh, corner] = profile.sections[0].accounts;
    assert.equal(profile.sections[0].accounts.length, 2, "sandbox merchants stay out of the live profile");
    assert.deepEqual(Object.fromEntries(fresh.fields.map(field => [field.key, field.value])), {
      displayName: "Fresh Mart", legalName: "Fresh Mart Ltd", category: "Groceries", location: "Kampala Road", outlets: "2", merchantCode: "PB-1", verification: "In review",
    });
    assert.deepEqual(fresh.editable, { displayName: "Fresh Mart", legalName: "Fresh Mart Ltd" });
    assert.equal(corner.editable, undefined, "cashiers cannot edit business details");
    assert.ok(!JSON.stringify(profile).includes("+256"), "profiles never carry phone numbers");
    assert.equal(await providerProfile("nobody", "live"), null);
  } finally { client.close(); resetSchemaCache(); }
});
