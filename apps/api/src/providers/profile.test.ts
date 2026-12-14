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

test("provider profile layers food business details, editable by the owner, without phone numbers", async () => {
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
      CREATE TABLE restaurants (id TEXT, owner_id TEXT, name TEXT, description TEXT, cuisine TEXT, phone TEXT, address TEXT, status TEXT, is_open INTEGER, open_time TEXT, close_time TEXT, business_type TEXT, environment TEXT);
      INSERT INTO users VALUES ('sarah','Sarah N','s@example.com','+256700000000',NULL,NULL,NULL);
      INSERT INTO restaurants VALUES
        ('r1','sarah','Bistro 256','Wood-fired pizza','Ugandan · Pizza','+256711111111','Plot 24 Kampala Road','active',1,'08:00:00','22:00:00','restaurant','live'),
        ('r2','sarah','Practice Kitchen',NULL,NULL,'+256722222222',NULL,'active',0,NULL,NULL,'kitchen','sandbox'),
        ('r3','someone','Other',NULL,NULL,NULL,NULL,'active',1,NULL,NULL,'restaurant','live');
    `);
    const profile = await providerProfile("sarah", "live");
    assert.ok(profile);
    const section = profile.sections.find(entry => entry.type === "food");
    assert.ok(section, "food details join the profile");
    assert.equal(section.accounts.length, 1, "sandbox and other people's businesses stay out");
    const [bistro] = section.accounts;
    assert.deepEqual(Object.fromEntries(bistro.fields.map(field => [field.key, field.value])), {
      name: "Bistro 256", businessType: "Restaurants", cuisine: "Ugandan · Pizza", description: "Wood-fired pizza", location: "Plot 24 Kampala Road", hours: "08:00–22:00", open: "Open",
    });
    assert.deepEqual(bistro.editable, { name: "Bistro 256", cuisine: "Ugandan · Pizza", description: "Wood-fired pizza", address: "Plot 24 Kampala Road" });
    assert.equal(bistro.membership, "owner");
    assert.ok(!JSON.stringify(profile).includes("+256"), "profiles never carry phone numbers");
  } finally { client.close(); resetSchemaCache(); }
});

test("provider profile layers work provider details, editable by the owner only, without phone numbers", async () => {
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
      CREATE TABLE work_providers (id TEXT, user_id TEXT, kind TEXT, display_name TEXT, company_name TEXT, phone TEXT, bio TEXT, status TEXT,
        rating_sum INTEGER, rating_count INTEGER, jobs_completed INTEGER, environment TEXT, primary_field TEXT, working_zones TEXT, base_area TEXT, verification_status TEXT);
      CREATE TABLE work_provider_members (provider_id TEXT, user_id TEXT, role TEXT, status TEXT);
      CREATE TABLE work_services (id TEXT, type TEXT, category TEXT, name TEXT);
      CREATE TABLE work_provider_services (provider_id TEXT, service_id TEXT);
      INSERT INTO users VALUES ('sarah','Sarah N','s@example.com','+256700000000',NULL,NULL,NULL),('peter','Peter O','p@example.com','+256733333333',NULL,NULL,NULL);
      INSERT INTO work_providers VALUES
        ('w1','sarah','company','Sarah N','Sparkle Cleaners','+256711111111','Home and office cleaning','approved',24,5,142,'live','cleaning','["Kololo","Ntinda"]','Ntinda','verified'),
        ('w2','sarah','individual','Practice',NULL,'+256722222222','','pending',0,0,0,'sandbox',NULL,'[]',NULL,'unsubmitted');
      INSERT INTO work_provider_members VALUES ('w1','sarah','owner','active'),('w1','peter','staff','active');
      INSERT INTO work_services VALUES ('s1','work','cleaning','Deep clean'),('s2','work','cleaning','Regular clean');
      INSERT INTO work_provider_services VALUES ('w1','s1'),('w1','s2');
    `);
    const profile = await providerProfile("sarah", "live");
    assert.ok(profile);
    const section = profile.sections.find(entry => entry.type === "work");
    assert.ok(section, "work details join the profile");
    assert.equal(section.accounts.length, 1, "sandbox work accounts stay out of the live profile");
    const [sparkle] = section.accounts;
    const fields = Object.fromEntries(sparkle.fields.map(field => [field.key, field.value]));
    assert.equal(fields.name, "Sparkle Cleaners");
    assert.equal(fields.kind, "Company");
    assert.ok(fields.primaryField, "main field is labelled");
    assert.deepEqual(fields.services.split(", ").sort(), ["Deep clean", "Regular clean"]);
    assert.equal(fields.zones, "Kololo, Ntinda");
    assert.equal(fields.baseArea, "Ntinda");
    assert.equal(fields.rating, "4.8 (5 reviews)");
    assert.equal(fields.jobs, "142");
    assert.equal(fields.verification, "Verified");
    assert.deepEqual(sparkle.editable, { displayName: "Sarah N", companyName: "Sparkle Cleaners", bio: "Home and office cleaning", baseArea: "Ntinda" });
    assert.equal(sparkle.membership, "owner");
    assert.ok(!JSON.stringify(profile).includes("+256"), "profiles never carry phone numbers");

    const staff = await providerProfile("peter", "live");
    const staffAccount = staff?.sections.find(entry => entry.type === "work")?.accounts[0];
    assert.equal(staffAccount?.membership, "staff");
    assert.equal(staffAccount?.editable, undefined, "staff cannot edit the company's details");
  } finally { client.close(); resetSchemaCache(); }
});
