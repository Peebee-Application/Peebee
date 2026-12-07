import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import app from "../app.js";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { resetWorkSchemaCache } from "./service.js";
import { setWorkSettings } from "./settings.js";

process.env.JWT_SECRET = "provider-onboarding-test-secret";

function bindDatabase(client: Client) {
  const prepare = (sql: string) => ({
    sql,
    args: [] as unknown[],
    bind(...args: unknown[]) {
      this.args = args;
      return this;
    },
    async all() {
      const result = await client.execute({ sql: this.sql, args: this.args as InArgs });
      return {
        results: result.rows,
        success: true,
        meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) },
      };
    },
  });
  setD1Binding({
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      const results = await client.batch(
        statements.map(({ sql, args }) => ({ sql, args: args as InArgs })),
        "write",
      );
      return results.map((result) => ({
        results: result.rows,
        success: true,
        meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) },
      }));
    },
  } as unknown as D1Database);
}

type Json = Record<string, any>;

async function setup(opts: { skip0188?: boolean; requireVerification?: boolean; maxCategories?: number } = {}) {
  resetSchemaCache();
  resetWorkSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = join(process.cwd(), "src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    if (opts.skip0188 && file.startsWith("0188_")) continue;
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) {
      await client.execute(sql);
    }
  }
  bindDatabase(client);
  await setWorkSettings({
    enabled: true,
    serviceTypes: ["clean", "fix"],
    pricingModes: ["fixed", "quote"],
    matchingModes: ["broadcast", "customer_picks"],
    defaultMatching: "customer_picks",
    providerKinds: ["individual", "company"],
    requireApproval: true,
    individualMaxCategories: opts.maxCategories ?? 3,
    providerRequireVerification: opts.requireVerification ?? false,
  });

  let n = 0;
  const mkUser = async (id: string, role: "customer" | "admin" = "customer") => {
    n += 1;
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, role, password_hash, wallet_balance, admin_role) VALUES (?, ?, ?, ?, 'x', 0, ?)",
      args: [id, `+25673000${String(n).padStart(4, "0")}`, `User ${id}`, role, role === "admin" ? "super_admin" : null],
    });
    return signToken({ sub: id, role });
  };

  const call = async (path: string, reqOpts: { method?: string; token?: string; body?: unknown } = {}) => {
    const res = await app.request(`/v1/work${path}`, {
      method: reqOpts.method ?? (reqOpts.body !== undefined ? "POST" : "GET"),
      headers: {
        "Content-Type": "application/json",
        ...(reqOpts.token ? { Authorization: `Bearer ${reqOpts.token}` } : {}),
      },
      body: reqOpts.body !== undefined ? JSON.stringify(reqOpts.body) : undefined,
    });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Json };
  };

  const admin = await mkUser("onb_admin", "admin");
  return { call, mkUser, admin };
}

test("onboarding: individual provider capped at 3 categories, company unrestricted, settings & verification work", async () => {
  const { call, mkUser, admin } = await setup();
  const indToken = await mkUser("ind_1");
  const compToken = await mkUser("comp_1");

  // 4 distinct categories rejected for individual
  const tooMany = await call("/provider/register", {
    token: indToken,
    body: {
      kind: "individual",
      displayName: "Samuel Mukasa",
      serviceIds: ["wsv_fix_plumbing", "wsv_fix_electrical", "wsv_fix_carpentry", "wsv_fix_painting"],
    },
  });
  assert.equal(tooMany.status, 400, JSON.stringify(tooMany.json));
  assert.equal(tooMany.json.error, "too_many_categories");

  // 3 distinct categories with full onboarding profile succeeds
  const reg = await call("/provider/register", {
    token: indToken,
    body: {
      kind: "individual",
      displayName: "Samuel Mukasa",
      phone: "+256772111222",
      bio: "Licensed plumber and solar technician",
      serviceIds: ["wsv_fix_plumbing", "wsv_fix_tap_replace", "wsv_fix_electrical", "wsv_fix_solar"],
      primaryField: "fix:plumbing",
      workingZones: ["Ntinda", "Bukoto", "Kololo"],
      serviceRadiusKm: 15,
      baseArea: "Ntinda, Kampala",
      experienceYears: 7,
      idType: "national_id",
      idNumber: "CM90012345ABCD",
      tradeCert: "NWSC-2024-88",
      lat: 0.3512,
      lng: 32.6122,
    },
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.json));
  assert.equal(reg.json.provider.primaryField, "fix:plumbing");
  assert.deepEqual(reg.json.provider.workingZones, ["Ntinda", "Bukoto", "Kololo"]);
  assert.equal(reg.json.provider.serviceRadiusKm, 15);
  assert.equal(reg.json.provider.baseArea, "Ntinda, Kampala");
  assert.equal(reg.json.provider.experienceYears, 7);
  assert.equal(reg.json.provider.idType, "national_id");
  assert.equal(reg.json.provider.idNumber, "CM90012345ABCD");
  assert.equal(reg.json.provider.tradeCert, "NWSC-2024-88");
  assert.equal(reg.json.provider.verificationStatus, "pending");

  // Updating individual via settings to 4 categories is rejected
  const badUpdate = await call("/provider/me", {
    method: "PUT",
    token: indToken,
    body: {
      serviceIds: ["wsv_fix_plumbing", "wsv_fix_electrical", "wsv_fix_carpentry", "wsv_fix_painting"],
    },
  });
  assert.equal(badUpdate.status, 400);
  assert.equal(badUpdate.json.error, "too_many_categories");

  // Admin approval marks verification_status = verified
  const approved = await call(`/admin/providers/${reg.json.provider.id}/approve`, { token: admin, body: {} });
  assert.equal(approved.status, 200);
  const meAfterApprove = await call("/provider/me", { token: indToken });
  assert.equal(meAfterApprove.json.provider.verificationStatus, "verified");

  // Updating working zones & primary field in settings preserves verified status; changing ID resets to pending
  const zoneUpdate = await call("/provider/me", {
    method: "PUT",
    token: indToken,
    body: {
      primaryField: "fix:solar-power",
      workingZones: ["Ntinda", "Kira", "Naalya"],
      serviceRadiusKm: 25,
      baseArea: "Kira, Wakiso",
    },
  });
  assert.equal(zoneUpdate.status, 200, JSON.stringify(zoneUpdate.json));
  assert.equal(zoneUpdate.json.provider.primaryField, "fix:solar-power");
  assert.deepEqual(zoneUpdate.json.provider.workingZones, ["Ntinda", "Kira", "Naalya"]);
  assert.equal(zoneUpdate.json.provider.serviceRadiusKm, 25);
  assert.equal(zoneUpdate.json.provider.verificationStatus, "verified");

  const idUpdate = await call("/provider/me", {
    method: "PUT",
    token: indToken,
    body: { idType: "passport", idNumber: "B0998877" },
  });
  assert.equal(idUpdate.status, 200);
  assert.equal(idUpdate.json.provider.verificationStatus, "pending");

  // Company can offer 5+ distinct categories without restriction
  const compReg = await call("/provider/register", {
    token: compToken,
    body: {
      kind: "company",
      displayName: "Grace Nambi",
      companyName: "Kampala Total Care Ltd",
      serviceIds: [
        "wsv_fix_plumbing",
        "wsv_fix_electrical",
        "wsv_fix_carpentry",
        "wsv_fix_painting",
        "wsv_clean_fumigation_home",
      ],
      workingZones: ["Kampala Central", "Kololo", "Entebbe"],
      serviceRadiusKm: 50,
      idType: "business_reg",
      idNumber: "80020001234567",
    },
  });
  assert.equal(compReg.status, 201, JSON.stringify(compReg.json));
  assert.equal(compReg.json.provider.services.length, 5);
});

test("onboarding: admin providerRequireVerification switch enforces zones and ID on API", async () => {
  const { call, mkUser } = await setup({ requireVerification: true });
  const u1 = await mkUser("req_1");

  const noZones = await call("/provider/register", {
    token: u1,
    body: { kind: "individual", displayName: "No Zones", serviceIds: ["wsv_fix_plumbing"] },
  });
  assert.equal(noZones.status, 400);
  assert.equal(noZones.json.error, "working_zones_required");

  const noId = await call("/provider/register", {
    token: u1,
    body: { kind: "individual", displayName: "No ID", serviceIds: ["wsv_fix_plumbing"], workingZones: ["Ntinda"] },
  });
  assert.equal(noId.status, 400);
  assert.equal(noId.json.error, "verification_required");

  const ok = await call("/provider/register", {
    token: u1,
    body: {
      kind: "individual",
      displayName: "Verified Pro",
      serviceIds: ["wsv_fix_plumbing"],
      workingZones: ["Ntinda"],
      idType: "national_id",
      idNumber: "CM99001122ZZZZ",
    },
  });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
});

test("onboarding: pre-migration safety without 0188 still registers and enforces category cap", async () => {
  const { call, mkUser } = await setup({ skip0188: true });
  const u1 = await mkUser("premig_onb");

  const tooMany = await call("/provider/register", {
    token: u1,
    body: {
      kind: "individual",
      displayName: "Too Many",
      serviceIds: ["wsv_fix_plumbing", "wsv_fix_electrical", "wsv_fix_carpentry", "wsv_fix_painting"],
    },
  });
  assert.equal(tooMany.status, 400);
  assert.equal(tooMany.json.error, "too_many_categories");

  const ok = await call("/provider/register", {
    token: u1,
    body: {
      kind: "individual",
      displayName: "PreMig Pro",
      serviceIds: ["wsv_fix_plumbing", "wsv_fix_electrical"],
      workingZones: ["Ntinda"],
      idType: "national_id",
      idNumber: "CM90000000AAAA",
    },
  });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
});
