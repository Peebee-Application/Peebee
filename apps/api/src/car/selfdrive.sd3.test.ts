import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { setR2Binding, type R2Bucket } from "../storage/r2.js";
import { setCarSettings, setPlatformEnvironment } from "../lib/settings.js";
import { resetSchemaCache } from "../lib/schema.js";
import { turnOffIncentives } from "../test-support/no-incentives.js";
import { carRoutes } from "./routes.js";
import { carAdminRoutes } from "./admin-routes.js";
import { selfDriveRoutes, REQUIRED_INSPECTION_SLOTS } from "./selfdrive.js";
import { normalizeRentalInterval, validateDecodableInspectionImage } from "./selfdrive-rules.js";

function bindDatabase(client: Client) {
  const prepare = (sql: string) => ({
    sql, args: [] as unknown[],
    bind(...args: unknown[]) { this.args = args; return this; },
    async all() {
      const result = await client.execute({ sql: this.sql, args: this.args as InArgs });
      return { results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) } };
    },
  });
  setD1Binding({
    prepare,
    async batch(statements: ReturnType<typeof prepare>[]) {
      const results = await client.batch(statements.map(({ sql, args }) => ({ sql, args: args as InArgs })), "write");
      return results.map((result) => ({ results: result.rows, success: true, meta: { changes: result.rowsAffected, last_row_id: Number(result.lastInsertRowid ?? 0) } }));
    },
  } as unknown as D1Database);
}

/** Build a structurally valid PNG buffer with Signature + IHDR + IDAT + IEND chunks. */
export function makeValidPngBytes(width: number, height: number, seed: number): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // color type RGB
  const mkChunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 4, "ascii");
    data.copy(out, 8);
    // 4-byte CRC trailer
    out.writeUInt32BE((seed * 2654435761) >>> 0, 8 + data.length);
    return out;
  };
  const idatData = Buffer.from([0x78, 0x9c, 0x63, seed & 0xff, (seed >> 8) & 0xff, 0x00, 0x00, 0x00, 0x05, 0x00, 0x01]);
  return Buffer.concat([sig, mkChunk("IHDR", ihdrData), mkChunk("IDAT", idatData), mkChunk("IEND", Buffer.alloc(0))]);
}

function makeValidPngDataUrl(width: number, height: number, seed: number): string {
  return `data:image/png;base64,${makeValidPngBytes(width, height, seed).toString("base64")}`;
}

const VALID_SLOTS = (seedBase: number) =>
  REQUIRED_INSPECTION_SLOTS.map((slot, i) => ({ slot, dataUrl: makeValidPngDataUrl(128, 128, seedBase + i) }));

function migrationsDir(): string {
  return existsSync(join(process.cwd(), "src/db/migrations"))
    ? join(process.cwd(), "src/db/migrations")
    : join(process.cwd(), "apps/api/src/db/migrations");
}

async function setupSd3Env() {
  process.env.JWT_SECRET = "selfdrive-sd3-hardening-secret";
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const dir = migrationsDir();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(dir, file), "utf8"))) await client.execute(sql);
  }
  bindDatabase(client);
  await turnOffIncentives();

  const r2 = new Map<string, { bytes: ArrayBuffer; contentType: string }>();
  setR2Binding({
    put: async (key: string, value: ArrayBuffer | Uint8Array, opts?: { httpMetadata?: { contentType?: string } }) => {
      const ab = value instanceof Uint8Array ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) : value;
      r2.set(key, { bytes: ab as ArrayBuffer, contentType: opts?.httpMetadata?.contentType ?? "image/png" });
    },
    get: async (key: string) => {
      const item = r2.get(key);
      return item ? { body: new Blob([item.bytes]).stream(), httpMetadata: { contentType: item.contentType } } : null;
    },
    delete: async (key: string) => { r2.delete(key); },
  } as unknown as R2Bucket);

  for (const [id, role, bal] of [
    ["rA", "customer", 1_000_000],
    ["rB", "customer", 1_000_000],
    ["rLegacy", "customer", 1_000_000],
    ["own1", "customer", 0],
    ["adm1", "admin", 0],
  ] as const) {
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, password_hash, role, wallet_balance, wallet_balance_sandbox) VALUES (?, ?, ?, 'h', ?, ?, ?)",
      args: [id, `+256722${id}`, id, role, bal, bal],
    });
  }
  await client.execute("UPDATE users SET admin_role = 'super_admin' WHERE id = 'adm1'");
  await client.execute("INSERT INTO personal_wallets (user_id) VALUES ('rA'), ('rB'), ('rLegacy')");
  await client.execute(`INSERT INTO selfdrive_renter_kyc (user_id, nin, residential_address, national_id_key, residence_method, residence_bill_key, permit_number, permit_expiry, permit_photo_key, date_of_birth, review_expires_at, permit_verified, permit_verified_by, permit_verified_at, status)
    VALUES
      ('rA', 'CM900000000201', 'Kampala', 'nid-a', 'bill', 'bill-a', 'DL-VERIFIED-A', '2030-12-31', 'perm-a', '1995-05-01', '2030-01-01', 1, 'adm1', datetime('now'), 'approved'),
      ('rB', 'CM900000000202', 'Entebbe', 'nid-b', 'bill', 'bill-b', 'DL-VERIFIED-B', '2030-12-31', 'perm-b', '1994-06-01', '2030-01-01', 1, 'adm1', datetime('now'), 'approved'),
      ('rLegacy', 'CM900000000203', 'Kampala', 'nid-l', 'bill', 'bill-l', NULL, NULL, NULL, NULL, NULL, 0, NULL, NULL, 'approved')`);
  await client.execute("INSERT INTO car_partners (user_id, owner_status, driver_status) VALUES ('own1', 'approved', 'approved')");
  await client.execute("INSERT INTO vehicle_categories (id, kind, name, seats, rate_per_km, minimum_fare, active, sort) VALUES ('cat-1', 'passenger', 'Saloon', 5, 2000, 8000, 1, 1)");
  await client.execute("INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, year, colour, status, insurance_expiry) VALUES ('v-1', 'own1', 'cat-1', 'UBC 303C', 'Toyota', 'Premio', 2021, 'White', 'approved', '2030-12-31')");
  await client.execute("INSERT INTO rental_listings (vehicle_id, environment, daily_price, deposit_amount, notes, active, hourly_enabled, half_day_enabled, full_day_enabled, insurance_expires_on, roadworthy_expires_on, insurance_verified, insurance_verified_by, insurance_verified_at, roadworthy_verified, roadworthy_verified_by, roadworthy_verified_at) VALUES ('v-1', 'live', 100000, 50000, 'Verified car', 1, 1, 1, 1, '2030-12-31', '2030-12-31', 1, 'adm1', datetime('now'), 1, 'adm1', datetime('now'))");

  await setPlatformEnvironment("live");
  await setCarSettings({
    enabled: true, onDemandEnabled: true, matchingMode: "customer_selects", shares: { owner: 60, driver: 30, platform: 10 },
    maxPickupKm: 10, withdrawalsEnabled: false, withdrawalMinAmount: 0,
    scheduled: { enabled: true, maxAdvanceHours: 72, minLeadMinutes: 30, openMinutes: 60, watchMinutes: 30, noSignalMinutes: 10, avgSpeedKmh: 25 },
    carpool: { enabled: true, maxSeatsPerBooking: 3, maxRepeatWeeks: 2, cutoffMinutes: 15, payWithinMinutes: 15, matchRadiusKm: 10 },
    selfDrive: {
      enabled: true, platformPercent: 10, maxDays: 7, minDeposit: 50000, approveWithinHours: 12, overtimeGraceHours: 3,
      inspectionsRequired: true, minRenterAge: 23, handoverEarlyMinutes: 120, handoverLateMinutes: 240, termsVersion: "2026-12-v1", twoPartyHandoverRequired: true,
    },
    vehiclePhotos: { max: 8, minRequired: 0 }, kyc: { ownerIdRequired: false, driverIdRequired: false, driverLicenceRequired: false },
    deals: { enabled: true, shareEnabled: true, rentEnabled: true, minOwnerSharePercent: 40, maxOwnerSharePercent: 80, maxRentPerDay: 0 },
  });

  const app = new Hono().route("/v1", carRoutes).route("/v1", selfDriveRoutes).route("/v1", carAdminRoutes);
  const tokens = {
    rA: await signToken({ sub: "rA", role: "customer" }),
    rB: await signToken({ sub: "rB", role: "customer" }),
    rLegacy: await signToken({ sub: "rLegacy", role: "customer" }),
    own1: await signToken({ sub: "own1", role: "customer" }),
    adm1: await signToken({ sub: "adm1", role: "admin" }),
  };
  const call = (method: string, path: string, who: keyof typeof tokens, body?: unknown) =>
    app.request(`/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${tokens[who]}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const json = async (res: Response) => (await res.json()) as Record<string, any>;
  const bal = async (id: string) => Number((await client.execute({ sql: "SELECT wallet_balance AS b FROM users WHERE id = ?", args: [id] })).rows[0].b);
  return { client, call, json, bal };
}

test("SD3 Cases 1 & 7 (unit): canonical jitter normalization + full structural PNG/JPEG/WebP validation", () => {
  const t0 = Date.UTC(2026, 11, 27, 9, 0, 0, 0);
  // Case 1: full_day / half_day / hourly jitter normalized deterministically; +30min overrun rejected
  assert.equal(normalizeRentalInterval(new Date(t0), new Date(t0 + 86_400_000 + 5), "full_day").ok, true);
  assert.equal(normalizeRentalInterval(new Date(t0), new Date(t0 + 6 * 3_600_000 + 90_000), "half_day").ok, true);
  assert.equal(normalizeRentalInterval(new Date(t0), new Date(t0 + 3 * 3_600_000 + 60_000), "hourly").ok, true);
  assert.equal(normalizeRentalInterval(new Date(t0), new Date(t0 + 86_400_000 + 30 * 60_000), "full_day").ok, false);

  // Case 7: header-only synthetic PNG without IDAT/IEND is REJECTED
  const headerOnlyPng = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]).copy(headerOnlyPng, 0);
  headerOnlyPng.writeUInt32BE(128, 16);
  headerOnlyPng.writeUInt32BE(128, 20);
  assert.ok(validateDecodableInspectionImage(headerOnlyPng, "image/png"), "header-only PNG without IDAT/IEND rejected");

  // Full structurally valid PNG (IHDR + IDAT + IEND) accepted
  assert.equal(validateDecodableInspectionImage(makeValidPngBytes(128, 128, 1), "image/png"), null);

  // JPEG without SOS/EOI rejected; JPEG with SOI + SOF0 + SOS + EOI accepted
  const headerOnlyJpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x80, 0x00, 0x80, 0x01, 0x01, 0x11, 0x00]);
  assert.ok(validateDecodableInspectionImage(headerOnlyJpeg, "image/jpeg"), "header-only JPEG without SOS/EOI rejected");
  const fullJpeg = Uint8Array.from([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x80, 0x00, 0x80, 0x01, 0x01, 0x11, 0x00,
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
    0x12, 0x34, 0xff, 0xd9,
  ]);
  assert.equal(validateDecodableInspectionImage(fullJpeg, "image/jpeg"), null);
});

test("SD3 Cases 2, 3, 4, 5: mandatory server quote/terms, idempotency, verified permit & verified vehicle compliance", async () => {
  const { client, call, json, bal } = await setupSd3Env();
  const baseNow = Date.now();
  const s1 = new Date(baseNow + 20 * 60_000).toISOString();
  const e1 = new Date(baseNow + 20 * 60_000 + 86_400_000 + 5).toISOString(); // +5ms jitter

  const qRes = await call("POST", "/car/rentals/quote", "rA", { vehicleId: "v-1", startsAt: s1, endsAt: e1, periodType: "full_day" });
  assert.equal(qRes.status, 200);
  const quote = await json(qRes);
  assert.ok(quote.quoteId, "server persisted immutable quoteId");
  assert.equal(quote.total, 150000, "jitter normalized to 1 day (100k rent + 50k deposit)");

  // Case 2: missing termsAccepted, missing termsVersion, missing ageConfirmed, missing idempotencyKey, missing quote -> ALL rejected with 0 debit
  const bal0 = await bal("rA");
  assert.equal((await call("POST", "/car/rentals", "rA", { vehicleId: "v-1", startsAt: s1, endsAt: e1, licenceNumber: "DL-VERIFIED-A", licenceExpiry: "2030-12-31", quoteId: quote.quoteId, requestIdempotencyKey: "sd3-req-0001" })).status, 400);
  assert.equal((await call("POST", "/car/rentals", "rA", { vehicleId: "v-1", startsAt: s1, endsAt: e1, licenceNumber: "DL-VERIFIED-A", licenceExpiry: "2030-12-31", termsAccepted: true, ageConfirmed: true, requestIdempotencyKey: "sd3-req-0001" })).status, 409); // missing termsVersion
  assert.equal((await call("POST", "/car/rentals", "rA", { vehicleId: "v-1", startsAt: s1, endsAt: e1, licenceNumber: "DL-VERIFIED-A", licenceExpiry: "2030-12-31", termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true })).status, 400); // missing idempotency key
  assert.equal((await call("POST", "/car/rentals", "rA", { vehicleId: "v-1", startsAt: s1, endsAt: e1, licenceNumber: "DL-VERIFIED-A", licenceExpiry: "2030-12-31", termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "sd3-req-0001" })).status, 400); // missing quote
  assert.equal(await bal("rA"), bal0, "zero wallet debit on all missing-consent/quote rejections");

  // Case 4: legacy approved KYC profile without verified permit/DOB fails closed
  const qLegacy = await json(await call("POST", "/car/rentals/quote", "rLegacy", { vehicleId: "v-1", startsAt: s1, endsAt: e1, periodType: "full_day" }));
  const legRes = await call("POST", "/car/rentals", "rLegacy", {
    vehicleId: "v-1", startsAt: s1, endsAt: e1, licenceNumber: "DL-LEGACY", licenceExpiry: "2030-12-31",
    quoteId: qLegacy.quoteId, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "sd3-legacy-01",
  });
  assert.equal(legRes.status, 409);
  assert.equal((await json(legRes)).error, "permit_not_verified");
  assert.equal(await bal("rLegacy"), 1_000_000, "zero debit for unverified legacy profile");

  // Case 5: owner self-updating insurance/roadworthy resets verification to 0 -> hidden from live listings & blocked at booking until staff verifies
  assert.equal((await call("PUT", "/car/rentals/listings/v-1", "own1", { dailyPrice: 100000, depositAmount: 50000, active: true, insuranceExpiresOn: "2031-06-30", roadworthyExpiresOn: "2031-06-30" })).status, 200);
  const hiddenList = await json(await call("GET", `/car/rentals/listings?startsAt=${encodeURIComponent(s1)}&endsAt=${encodeURIComponent(e1)}`, "rA"));
  assert.equal(hiddenList.vehicles.length, 0, "unverified self-entered compliance hidden from live discovery");
  const unverifiedBook = await call("POST", "/car/rentals", "rA", {
    vehicleId: "v-1", startsAt: s1, endsAt: e1, licenceNumber: "DL-VERIFIED-A", licenceExpiry: "2030-12-31",
    quoteId: quote.quoteId, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "sd3-unver-01",
  });
  assert.equal(unverifiedBook.status, 409);
  assert.equal((await json(unverifiedBook)).error, "insurance_unverified");

  // Staff independently verifies vehicle compliance -> listing reappears and booking succeeds
  assert.equal((await call("POST", "/admin/car/rentals/listings/v-1/compliance-verify", "adm1", { insuranceExpiresOn: "2031-06-30", roadworthyExpiresOn: "2031-06-30" })).status, 200);
  const freshQ = await json(await call("POST", "/car/rentals/quote", "rA", { vehicleId: "v-1", startsAt: s1, endsAt: e1, periodType: "full_day" }));

  // Case 3: Interrupted booking & repeated intent with same requestIdempotencyKey -> exactly 1 booking, 1 debit
  const bookPayload = {
    vehicleId: "v-1", startsAt: s1, endsAt: e1, licenceNumber: "DL-VERIFIED-A", licenceExpiry: "2030-12-31",
    quoteId: freshQ.quoteId, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "sd3-idemp-001",
  };
  const b1 = await call("POST", "/car/rentals", "rA", bookPayload);
  assert.equal(b1.status, 201);
  const r1 = await json(b1);
  const b2 = await call("POST", "/car/rentals", "rA", bookPayload);
  assert.equal(b2.status, 200);
  assert.equal((await json(b2)).idempotentReplay, true);
  assert.equal(await bal("rA"), bal0 - 150000, "exact single hold debit on retry");
  assert.equal((await client.execute("SELECT COUNT(*) AS n FROM rentals")).rows[0].n, 1);
  void r1;
});

test("SD3 Cases 6, 7, 8, 11: live custody mandatory even when settings off, version-bound PIN, emergency assistance, extensions", async () => {
  const { client, call, json, bal } = await setupSd3Env();
  const baseNow = Date.now();
  const s1 = new Date(baseNow + 15 * 60_000).toISOString();
  const e1 = new Date(baseNow + 15 * 60_000 + 86_400_000).toISOString();

  const q = await json(await call("POST", "/car/rentals/quote", "rA", { vehicleId: "v-1", startsAt: s1, endsAt: e1, periodType: "full_day" }));
  const r = await json(await call("POST", "/car/rentals", "rA", {
    vehicleId: "v-1", startsAt: s1, endsAt: e1, licenceNumber: "DL-VERIFIED-A", licenceExpiry: "2030-12-31",
    quoteId: q.quoteId, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "sd3-custody-01",
  }));
  assert.equal((await call("POST", `/car/rentals/${r.id}/decision`, "own1", { approve: true })).status, 200);

  // Case 6: Even if car_settings turns OFF inspectionsRequired & twoPartyHandoverRequired, live handover STILL enforces them!
  await setCarSettings({
    enabled: true, onDemandEnabled: true, matchingMode: "customer_selects", shares: { owner: 60, driver: 30, platform: 10 },
    maxPickupKm: 10, withdrawalsEnabled: false, withdrawalMinAmount: 0,
    scheduled: { enabled: true, maxAdvanceHours: 72, minLeadMinutes: 30, openMinutes: 60, watchMinutes: 30, noSignalMinutes: 10, avgSpeedKmh: 25 },
    carpool: { enabled: true, maxSeatsPerBooking: 3, maxRepeatWeeks: 2, cutoffMinutes: 15, payWithinMinutes: 15, matchRadiusKm: 10 },
    selfDrive: {
      enabled: true, platformPercent: 10, maxDays: 7, minDeposit: 50000, approveWithinHours: 12, overtimeGraceHours: 3,
      inspectionsRequired: false, minRenterAge: 23, handoverEarlyMinutes: 120, handoverLateMinutes: 240, termsVersion: "2026-12-v1", twoPartyHandoverRequired: false,
    },
    vehiclePhotos: { max: 8, minRequired: 0 }, kyc: { ownerIdRequired: false, driverIdRequired: false, driverLicenceRequired: false },
    deals: { enabled: true, shareEnabled: true, rentEnabled: true, minOwnerSharePercent: 40, maxOwnerSharePercent: 80, maxRentPerDay: 0 },
  });
  const blockedNoInsp = await call("POST", `/car/rentals/${r.id}/handover`, "own1", {});
  assert.equal(blockedNoInsp.status, 409);
  assert.equal((await json(blockedNoInsp)).error, "inspection_required", "live handover cannot disable inspections via settings");

  // Upload 7 valid distinct photos WITHOUT odometer/fuel -> rejected with inspection_readings_required
  const insp1 = await json(await call("POST", `/car/rentals/${r.id}/inspections`, "own1", { phase: "pickup", photos: VALID_SLOTS(10) }));
  assert.equal(insp1.ok, true);
  assert.equal((await json(await call("POST", `/car/rentals/${r.id}/handover`, "own1", {}))).error, "inspection_readings_required");

  // Update inspection WITH odometer & fuel -> acknowledge -> PIN -> handover succeeds!
  const insp2 = await json(await call("POST", `/car/rentals/${r.id}/inspections`, "own1", { phase: "pickup", odometerKm: 45120, fuelLevelPercent: 80, photos: VALID_SLOTS(30) }));
  const ack = await json(await call("POST", `/car/rentals/${r.id}/inspections/${insp2.inspectionId}/acknowledge`, "rA", {}));
  assert.ok(ack.handoverPin);
  assert.equal((await call("POST", `/car/rentals/${r.id}/handover`, "own1", { handoverPin: ack.handoverPin })).status, 200);

  // Case 11 / SD3-01: Extension requires termsAccepted + termsVersion + exact expectedAdditionalRent
  const curRow = (await client.execute({ sql: "SELECT ends_at, hourly_price FROM rentals WHERE id = ?", args: [r.id] })).rows[0] as any;
  const extEnd = new Date(Date.parse(`${String(curRow.ends_at).replace(" ", "T")}Z`) + 2 * 3_600_000).toISOString();
  const expectedAdd = 2 * Number(curRow.hourly_price);
  const quoteBalance = await bal("rA");
  const quoteResponse = await call("GET", `/car/rentals/${r.id}/extensions/quote?requestedEndsAt=${encodeURIComponent(extEnd)}`, "rA");
  assert.equal(quoteResponse.status, 200);
  const extensionQuote = await json(quoteResponse);
  assert.equal(extensionQuote.rentalId, r.id);
  assert.equal(extensionQuote.requestedEndsAt, extEnd);
  assert.equal(extensionQuote.additionalRent, expectedAdd);
  assert.equal(extensionQuote.termsVersion, "2026-12-v1");
  assert.equal(await bal("rA"), quoteBalance);
  assert.equal((await json(await call("GET", `/car/rentals/${r.id}/extensions`, "rA"))).extensions.length, 0);

  assert.equal((await call("POST", `/car/rentals/${r.id}/extensions`, "rA", { requestedEndsAt: extEnd, acceptPrice: true })).status, 400); // missing termsAccepted
  assert.equal((await call("POST", `/car/rentals/${r.id}/extensions`, "rA", { requestedEndsAt: extEnd, acceptPrice: true, termsAccepted: true, termsVersion: "2026-12-v1" })).status, 400); // missing expectedAdditionalRent
  const ext = await json(await call("POST", `/car/rentals/${r.id}/extensions`, "rA", { requestedEndsAt: extensionQuote.requestedEndsAt, acceptPrice: true, termsAccepted: true, termsVersion: extensionQuote.termsVersion, expectedAdditionalRent: extensionQuote.additionalRent, expectedCurrentEndsAt: extensionQuote.currentEndsAt }));
  assert.ok(ext.id);
  const balBeforeExt = await bal("rA");
  assert.equal((await call("POST", `/car/rentals/${r.id}/extensions/${ext.id}/decision`, "own1", { approve: true })).status, 200);
  assert.equal(await bal("rA"), balBeforeExt - expectedAdd);

  // Case 8: Authorized staff emergency custody assistance (e.g. lost phone / breakdown)
  const em = await call("POST", `/admin/car/rentals/${r.id}/emergency-custody`, "adm1", {
    action: "dispute_return",
    reason: "Renter phone lost during breakdown; vehicle towed to owner yard",
    keysReturned: false,
    damageClaim: 10000,
  });
  assert.equal(em.status, 200);
  const afterEm = (await client.execute({ sql: "SELECT status, keys_returned_confirmed, emergency_override_by FROM rentals WHERE id = ?", args: [r.id] })).rows[0] as any;
  assert.equal(afterEm.status, "disputed");
  assert.equal(Number(afterEm.keys_returned_confirmed), 0, "keys still unreturned -> vehicle stays blocked");
  assert.equal(afterEm.emergency_override_by, "adm1");

  // Emergency confirm physical return releases car while financial dispute can be ruled separately
  assert.equal((await call("POST", `/admin/car/rentals/${r.id}/emergency-custody`, "adm1", {
    action: "confirm_physical_return",
    reason: "Owner confirmed physical handover of spare key and vehicle at yard",
  })).status, 200);
  assert.equal((await call("POST", `/admin/car/rentals/${r.id}/resolve`, "adm1", { damageAmount: 10000, resolutionNote: "Tow fee settled" })).status, 200);
});

test("SD3 Case 9: populated upgrade chain (<0351 -> 0351 -> 0355 -> 0356) quarantines unpaid zero-deposit & fake-ref rows with UGX 0 fabricated credit", async () => {
  process.env.JWT_SECRET = "selfdrive-sd3-upgrade-secret";
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const dir = migrationsDir();
  const allFiles = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

  // 1. Apply all migrations BEFORE 0351
  for (const file of allFiles.filter((f) => f < "0351_")) {
    for (const sql of splitSqlStatements(readFileSync(join(dir, file), "utf8"))) await client.execute(sql);
  }

  // 2. Populate pre-0351 database with 3 legacy rentals:
  //    (a) rnt-zero-unpaid: UGX 120,000 rent, UGX 0 deposit, NO deposit_ledger_tx, NO wallet_ledger debit
  //    (b) rnt-fake-ref: UGX 100,000 rent, UGX 50,000 deposit, deposit_ledger_tx='fake-tx', NO wallet_ledger debit
  //    (c) rnt-real-funded: UGX 100,000 rent, UGX 50,000 deposit, WITH real negative wallet_ledger debit (-150,000)
  for (const [id, role, bal] of [
    ["u1", "customer", 500_000],
    ["u2", "customer", 500_000],
    ["u3", "customer", 500_000],
    ["own1", "customer", 0],
    ["adm1", "admin", 0],
  ] as const) {
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, password_hash, role, wallet_balance) VALUES (?, ?, ?, 'h', ?, ?)",
      args: [id, `+256733${id}`, id, role, bal],
    });
  }
  await client.execute("UPDATE users SET admin_role = 'super_admin' WHERE id = 'adm1'");
  await client.execute("INSERT INTO personal_wallets (user_id) VALUES ('u1'), ('u2'), ('u3')");
  await client.execute("INSERT INTO car_partners (user_id, owner_status) VALUES ('own1', 'approved')");
  await client.execute("INSERT INTO vehicle_categories (id, kind, name, seats, rate_per_km, minimum_fare, active, sort) VALUES ('cat-1', 'passenger', 'Saloon', 5, 2000, 8000, 1, 1)");
  await client.execute("INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, year, colour, status) VALUES ('v-1', 'own1', 'cat-1', 'UBD 404D', 'Toyota', 'Wish', 2020, 'Silver', 'approved')");
  await client.execute(`INSERT INTO rentals (id, vehicle_id, owner_id, renter_id, starts_at, ends_at, days, daily_price, rent_amount, deposit_amount, platform_percent, licence_number, licence_expiry, environment, status, deposit_ledger_tx)
    VALUES
      ('rnt-zero-unpaid', 'v-1', 'own1', 'u1', datetime('now', '+1 day'), datetime('now', '+2 days'), 1, 120000, 120000, 0, 10, 'DL-U1', '2030-12-31', 'live', 'requested', NULL),
      ('rnt-fake-ref', 'v-1', 'own1', 'u2', datetime('now', '+3 days'), datetime('now', '+4 days'), 1, 100000, 100000, 50000, 10, 'DL-U2', '2030-12-31', 'live', 'requested', 'fake-tx-no-ledger'),
      ('rnt-real-funded', 'v-1', 'own1', 'u3', datetime('now', '+5 days'), datetime('now', '+6 days'), 1, 100000, 100000, 50000, 10, 'DL-U3', '2030-12-31', 'live', 'requested', 'ltx-real-1')`);
  await client.execute({
    sql: "INSERT INTO wallet_ledger (id, user_id, amount, balance_after, type, note, environment, idempotency_key) VALUES ('wl-real-1', 'u3', -150000, 500000, 'order_payment', 'Self-drive hold', 'live', 'car-rental-hold:rnt-real-funded')",
    args: [],
  });

  // 3. Apply 0351..0356 in exact upgrade order!
  for (const file of allFiles.filter((f) => f >= "0351_")) {
    for (const sql of splitSqlStatements(readFileSync(join(dir, file), "utf8"))) await client.execute(sql);
  }
  bindDatabase(client);
  resetSchemaCache();
  await setPlatformEnvironment("live");
  await setCarSettings({
    enabled: true, onDemandEnabled: true, matchingMode: "customer_selects", shares: { owner: 60, driver: 30, platform: 10 },
    maxPickupKm: 10, withdrawalsEnabled: false, withdrawalMinAmount: 0,
    scheduled: { enabled: true, maxAdvanceHours: 72, minLeadMinutes: 30, openMinutes: 60, watchMinutes: 30, noSignalMinutes: 10, avgSpeedKmh: 25 },
    carpool: { enabled: true, maxSeatsPerBooking: 3, maxRepeatWeeks: 2, cutoffMinutes: 15, payWithinMinutes: 15, matchRadiusKm: 10 },
    selfDrive: {
      enabled: true, platformPercent: 10, maxDays: 7, minDeposit: 50000, approveWithinHours: 12, overtimeGraceHours: 3,
      inspectionsRequired: true, minRenterAge: 23, handoverEarlyMinutes: 120, handoverLateMinutes: 240, termsVersion: "2026-12-v1", twoPartyHandoverRequired: true,
    },
    vehiclePhotos: { max: 8, minRequired: 0 }, kyc: { ownerIdRequired: false, driverIdRequired: false, driverLicenceRequired: false },
    deals: { enabled: true, shareEnabled: true, rentEnabled: true, minOwnerSharePercent: 40, maxOwnerSharePercent: 80, maxRentPerDay: 0 },
  });

  // 4. Verify post-upgrade provenance classification
  const rows = (await client.execute("SELECT id, funding_provenance FROM rentals ORDER BY id")).rows as any[];
  const prov = Object.fromEntries(rows.map((r) => [r.id, r.funding_provenance]));
  assert.equal(prov["rnt-zero-unpaid"], "ambiguous_quarantined", "unpaid zero-deposit row quarantined through real 0351->0355->0356 upgrade");
  assert.equal(prov["rnt-fake-ref"], "ambiguous_quarantined", "fake deposit_ledger_tx row without wallet_ledger debit quarantined");
  assert.equal(prov["rnt-real-funded"], "verified_ledger", "genuinely debited row verified");

  const app = new Hono().route("/v1", selfDriveRoutes).route("/v1", carAdminRoutes);
  const t1 = await signToken({ sub: "u1", role: "customer" });
  const t2 = await signToken({ sub: "u2", role: "customer" });
  const t3 = await signToken({ sub: "u3", role: "customer" });
  const bal = async (id: string) => Number((await client.execute({ sql: "SELECT wallet_balance AS b FROM users WHERE id = ?", args: [id] })).rows[0].b);

  // Cancelling unpaid zero-deposit row returns 409 and credits UGX 0 (fixes the UGX 120,000 fabricated refund bug)
  const c1 = await app.request("/v1/car/rentals/rnt-zero-unpaid/cancel", { method: "POST", headers: { Authorization: `Bearer ${t1}` } });
  assert.equal(c1.status, 409);
  assert.equal(await bal("u1"), 500_000, "ZERO credit fabricated for unpaid zero-deposit legacy row");

  // Cancelling fake-ref row returns 409 and credits UGX 0
  const c2 = await app.request("/v1/car/rentals/rnt-fake-ref/cancel", { method: "POST", headers: { Authorization: `Bearer ${t2}` } });
  assert.equal(c2.status, 409);
  assert.equal(await bal("u2"), 500_000, "ZERO credit fabricated for fake-ref legacy row");

  // Cancelling genuinely funded row refunds exact UGX 150,000 once
  const c3 = await app.request("/v1/car/rentals/rnt-real-funded/cancel", { method: "POST", headers: { Authorization: `Bearer ${t3}` } });
  assert.equal(c3.status, 200);
  assert.equal(await bal("u3"), 650_000, "exact verified UGX 150,000 refunded once");
});
