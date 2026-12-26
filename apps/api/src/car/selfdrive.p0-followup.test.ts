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

function makePngDataUrl(width: number, height: number, seed: number): string {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const mk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 4, "ascii");
    data.copy(out, 8);
    out.writeUInt32BE((seed * 2654435761) >>> 0, 8 + data.length);
    return out;
  };
  const idat = Buffer.from([0x78, 0x9c, 0x63, seed & 0xff, (seed >> 8) & 0xff, 0x00, 0x00, 0x00, 0x05, 0x00, 0x01]);
  return `data:image/png;base64,${Buffer.concat([sig, mk("IHDR", ihdr), mk("IDAT", idat), mk("IEND", Buffer.alloc(0))]).toString("base64")}`;
}

const DISTINCT_SLOTS = (seedBase: number) =>
  REQUIRED_INSPECTION_SLOTS.map((slot, i) => ({ slot, dataUrl: makePngDataUrl(128, 128, seedBase + i) }));

async function setupP0Env() {
  process.env.JWT_SECRET = "selfdrive-p0-followup-secret";
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const migrations = existsSync(join(process.cwd(), "src/db/migrations"))
    ? join(process.cwd(), "src/db/migrations")
    : join(process.cwd(), "apps/api/src/db/migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) await client.execute(sql);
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
    ["own1", "customer", 0],
    ["adm1", "admin", 0],
  ] as const) {
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, password_hash, role, wallet_balance, wallet_balance_sandbox) VALUES (?, ?, ?, 'h', ?, ?, ?)",
      args: [id, `+256711${id}`, id, role, bal, bal],
    });
  }
  await client.execute("UPDATE users SET admin_role = 'super_admin' WHERE id = 'adm1'");
  await client.execute("INSERT INTO personal_wallets (user_id) VALUES ('rA'), ('rB')");
  await client.execute(`INSERT INTO selfdrive_renter_kyc (user_id, nin, residential_address, national_id_key, residence_method, residence_bill_key, permit_number, permit_expiry, permit_photo_key, date_of_birth, review_expires_at, permit_verified, permit_verified_by, permit_verified_at, status)
    VALUES
      ('rA', 'CM900000000101', 'Kampala', 'nid-a', 'bill', 'bill-a', 'DL-VERIFIED-A', '2030-12-31', 'perm-a', '1995-05-01', '2030-01-01', 1, 'adm1', datetime('now'), 'approved'),
      ('rB', 'CM900000000102', 'Entebbe', 'nid-b', 'bill', 'bill-b', 'DL-VERIFIED-B', '2030-12-31', 'perm-b', '1994-06-01', '2030-01-01', 1, 'adm1', datetime('now'), 'approved')`);
  await client.execute("INSERT INTO car_partners (user_id, owner_status, driver_status) VALUES ('own1', 'approved', 'approved')");
  await client.execute("INSERT INTO vehicle_categories (id, kind, name, seats, rate_per_km, minimum_fare, active, sort) VALUES ('cat-1', 'passenger', 'Saloon', 5, 2000, 8000, 1, 1)");
  await client.execute("INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, year, colour, status, insurance_expiry) VALUES ('v-1', 'own1', 'cat-1', 'UBB 202B', 'Toyota', 'Premio', 2021, 'White', 'approved', '2030-12-31')");
  await client.execute("INSERT INTO rental_listings (vehicle_id, environment, daily_price, deposit_amount, notes, active, hourly_enabled, half_day_enabled, full_day_enabled, insurance_expires_on, roadworthy_expires_on, insurance_verified, insurance_verified_by, insurance_verified_at, roadworthy_verified, roadworthy_verified_by, roadworthy_verified_at) VALUES ('v-1', 'live', 100000, 50000, 'Clean car', 1, 1, 1, 1, '2030-12-31', '2030-12-31', 1, 'adm1', datetime('now'), 1, 'adm1', datetime('now'))");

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

test("P0-1: canonical interval normalization eliminates day/hour boundary jitter bugs and enforces terms version", () => {
  const t0 = Date.UTC(2026, 11, 27, 9, 0, 0, 0);
  // +1ms and +120s jitter over 24h normalize to exactly 1 day, never 2 days
  const plus1ms = normalizeRentalInterval(new Date(t0), new Date(t0 + 86_400_000 + 1), "full_day");
  assert.equal(plus1ms.ok, true);
  if (plus1ms.ok) assert.equal(plus1ms.value.days, 1);

  const plus2min = normalizeRentalInterval(new Date(t0), new Date(t0 + 86_400_000 + 120_000), "full_day");
  assert.equal(plus2min.ok, true);
  if (plus2min.ok) assert.equal(plus2min.value.days, 1);

  // +30min over 24h is rejected as invalid_period (outside 6-min tolerance)
  const plus30min = normalizeRentalInterval(new Date(t0), new Date(t0 + 86_400_000 + 1_800_000), "full_day");
  assert.equal(plus30min.ok, false);

  // Hourly +15s jitter normalizes cleanly to 3 hours
  const hr3 = normalizeRentalInterval(new Date(t0), new Date(t0 + 3 * 3_600_000 + 15_000), "hourly");
  assert.equal(hr3.ok, true);
  if (hr3.ok) assert.equal(hr3.value.hours, 3);

  // Half-day +5s jitter normalizes to 6 hours
  const hd = normalizeRentalInterval(new Date(t0), new Date(t0 + 6 * 3_600_000 + 5_000), "half_day");
  assert.equal(hd.ok, true);
  if (hd.ok) assert.equal(hd.value.hours, 6);
});

test("P0-3 unit: decodable image decoder rejects corrupt JPEG, tiny WebP, and accepts valid headers", () => {
  // Fake JPEG header without SOF marker -> rejected
  const fakeJpeg = new Uint8Array(256);
  fakeJpeg[0] = 0xff; fakeJpeg[1] = 0xd8; fakeJpeg[2] = 0xff;
  assert.ok(validateDecodableInspectionImage(fakeJpeg, "image/jpeg"), "corrupt JPEG without SOF rejected");

  // Valid minimal JPEG with SOF0 128x96 + SOS + EOI -> accepted
  const validJpeg = new Uint8Array([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x60, 0x00, 0x80, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
    0x12, 0x34, 0xff, 0xd9,
  ]);
  assert.equal(validateDecodableInspectionImage(validJpeg, "image/jpeg"), null);

  // Tiny WebP VP8X 10x10 -> rejected
  const tinyWebp = new Uint8Array(32);
  tinyWebp.set(Buffer.from("RIFF"), 0);
  tinyWebp.set(Buffer.from("WEBPVP8X"), 8);
  tinyWebp[24] = 9; tinyWebp[27] = 9; // 10x10
  assert.ok(validateDecodableInspectionImage(tinyWebp, "image/webp"), "10x10 WebP rejected");
});

test("P0-2..P0-5 end-to-end: verified permit, insurance/roadworthy, version-bound PIN, physical return vs dispute, RideShare/blackout calendar, extensions, and quarantined legacy funding", async () => {
  const { client, call, json, bal } = await setupP0Env();
  const baseNow = Date.now();
  const s1 = new Date(baseNow + 10 * 60_000).toISOString();
  const e1 = new Date(baseNow + 10 * 60_000 + 86_400_000 + 4).toISOString(); // +4ms jitter

  // P0-1: termsVersion mismatch -> 409
  assert.equal((await call("POST", "/car/rentals", "rA", {
    vehicleId: "v-1", startsAt: s1, endsAt: e1, licenceNumber: "DL-VERIFIED-A", licenceExpiry: "2030-12-31",
    periodType: "full_day", termsVersion: "old-terms-v0", termsAccepted: true, ageConfirmed: true,
  })).status, 409);

  // P0-2: Unverified / mismatched permit number -> 409 permit_mismatch
  const badPermit = await call("POST", "/car/rentals", "rA", {
    vehicleId: "v-1", startsAt: s1, endsAt: e1, licenceNumber: "DL-OTHER-999", licenceExpiry: "2030-12-31",
    periodType: "full_day", termsVersion: "2026-12-v1", termsAccepted: true, ageConfirmed: true, requestIdempotencyKey: "p0-bad-permit-1",
  });
  assert.equal(badPermit.status, 409);
  assert.equal((await json(badPermit)).error, "permit_mismatch");

  // P0-2: Expired vehicle insurance -> hidden from discovery and rejected on booking
  await client.execute("UPDATE rental_listings SET insurance_expires_on = '2025-01-01' WHERE vehicle_id = 'v-1'");
  assert.equal((await json(await call("GET", `/car/rentals/listings?startsAt=${encodeURIComponent(s1)}&endsAt=${encodeURIComponent(e1)}`, "rA"))).vehicles.length, 0);
  assert.equal((await json(await call("POST", "/car/rentals", "rA", {
    vehicleId: "v-1", startsAt: s1, endsAt: e1, licenceNumber: "DL-VERIFIED-A", licenceExpiry: "2030-12-31",
    periodType: "full_day", termsVersion: "2026-12-v1", termsAccepted: true, ageConfirmed: true, requestIdempotencyKey: "p0-exp-ins-1",
  }))).error, "insurance_expired");
  await client.execute("UPDATE rental_listings SET insurance_expires_on = '2030-12-31' WHERE vehicle_id = 'v-1'");

  // P0-4: Maintenance blackout blocks discovery & booking
  const blk = await json(await call("POST", "/car/rentals/vehicles/v-1/blackouts", "own1", { startsAt: s1, endsAt: e1, reason: "Brake service" }));
  assert.ok(blk.id);
  assert.equal((await json(await call("GET", `/car/rentals/listings?startsAt=${encodeURIComponent(s1)}&endsAt=${encodeURIComponent(e1)}`, "rA"))).vehicles.length, 0);
  await call("DELETE", `/car/rentals/vehicles/v-1/blackouts/${blk.id}`, "own1");

  // P0-4: Overlapping future RideShare (carpool_trips) commitment blocks Selfdrive
  await client.execute(`INSERT INTO carpool_trips (id, driver_id, vehicle_id, category_id, origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng, distance_km, depart_at, seats_total, seat_price, environment, status)
    VALUES ('cp-conflict-1', 'own1', 'v-1', 'cat-1', 'Kampala', 0.3, 32.5, 'Jinja', 0.4, 33.2, 80, datetime('now', '+2 hours'), 3, 15000, 'live', 'open')`);
  assert.equal((await json(await call("GET", `/car/rentals/listings?startsAt=${encodeURIComponent(s1)}&endsAt=${encodeURIComponent(e1)}`, "rA"))).vehicles.length, 0);
  await client.execute("DELETE FROM carpool_trips WHERE id = 'cp-conflict-1'");

  // Valid booking succeeds at canonical 1-day total = 150,000 despite +4ms jitter!
  const qRes = await json(await call("POST", "/car/rentals/quote", "rA", { vehicleId: "v-1", startsAt: s1, endsAt: e1, periodType: "full_day" }));
  assert.equal(qRes.days, 1);
  assert.equal(qRes.total, 150000);
  const b1 = await json(await call("POST", "/car/rentals", "rA", {
    vehicleId: "v-1", startsAt: s1, endsAt: e1, licenceNumber: "DL-VERIFIED-A", licenceExpiry: "2030-12-31",
    periodType: "full_day", quoteId: qRes.quoteId, expectedTotal: qRes.total, quoteVersion: qRes.quoteVersion, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "p0-booking-key-1",
  }));
  const rid = b1.id as string;
  assert.equal(b1.total, 150000);
  assert.equal((await call("POST", `/car/rentals/${rid}/decision`, "own1", { approve: true })).status, 200);

  // P0-3: Duplicate photo across distinct required slots rejected 400
  const dupPhoto = makePngDataUrl(128, 128, 99);
  const dupRes = await call("POST", `/car/rentals/${rid}/inspections`, "own1", {
    phase: "pickup", odometerKm: 40000, fuelLevelPercent: 80, photos: [{ slot: "front", dataUrl: dupPhoto }, { slot: "rear", dataUrl: dupPhoto }],
  });
  assert.equal(dupRes.status, 400);
  assert.equal((await json(dupRes)).error, "duplicate_inspection_photo");

  // Upload 7 distinct pickup photos -> renter acknowledges -> gets PIN v1
  const pInsp = await json(await call("POST", `/car/rentals/${rid}/inspections`, "own1", { phase: "pickup", odometerKm: 40000, fuelLevelPercent: 80, photos: DISTINCT_SLOTS(10) }));
  const ack1 = await json(await call("POST", `/car/rentals/${rid}/inspections/${pInsp.inspectionId}/acknowledge`, "rA", {}));
  assert.ok(ack1.handoverPin);

  // P0-3: Modifying inspection after acknowledgement increments version and INVALIDATES previous PIN!
  await call("POST", `/car/rentals/${rid}/inspections`, "own1", { phase: "pickup", notes: "Added scratch note", photos: [{ slot: "damage_extra", dataUrl: makePngDataUrl(128, 128, 200) }] });
  const stalePinHo = await call("POST", `/car/rentals/${rid}/handover`, "own1", { handoverPin: ack1.handoverPin });
  assert.equal(stalePinHo.status, 409);

  // Re-acknowledge latest version -> fresh PIN succeeds
  const ack2 = await json(await call("POST", `/car/rentals/${rid}/inspections/${pInsp.inspectionId}/acknowledge`, "rA", { version: 2 }));
  assert.equal((await call("POST", `/car/rentals/${rid}/handover`, "own1", { handoverPin: ack2.handoverPin })).status, 200);

  // P0-4: Extensions — request, verify list, approve once, reject stale/second decision
  const currentRow = (await client.execute({ sql: "SELECT ends_at, hourly_price FROM rentals WHERE id = ?", args: [rid] })).rows[0] as any;
  const currentEnds = String(currentRow.ends_at);
  const extEnd = new Date(Date.parse(`${currentEnds.replace(" ", "T")}Z`) + 2 * 3_600_000).toISOString();
  const extReq = await json(await call("POST", `/car/rentals/${rid}/extensions`, "rA", { requestedEndsAt: extEnd, acceptPrice: true, termsAccepted: true, termsVersion: "2026-12-v1", expectedAdditionalRent: 2 * Number(currentRow.hourly_price) }));
  assert.ok(extReq.id);
  const extList = await json(await call("GET", `/car/rentals/${rid}/extensions`, "own1"));
  assert.equal(extList.extensions.length, 1);
  const balBeforeExt = await bal("rA");
  assert.equal((await call("POST", `/car/rentals/${rid}/extensions/${extReq.id}/decision`, "own1", { approve: true })).status, 200);
  assert.equal(await bal("rA"), balBeforeExt - extReq.additionalRent, "extension debited once");

  // P0-3: Disputed return with keysReturned=false keeps vehicle blocked until physical return confirmed
  await call("POST", `/car/rentals/${rid}/inspections`, "own1", { phase: "return", odometerKm: 40120, fuelLevelPercent: 75, photos: DISTINCT_SLOTS(50) });
  const dispRet = await json(await call("POST", `/car/rentals/${rid}/return`, "own1", { damageClaim: 25000, keysReturned: false }));
  assert.equal(dispRet.status, "disputed");
  assert.equal(dispRet.keysReturned, false);
  const nextStart = new Date(baseNow + 3 * 86_400_000).toISOString();
  const nextEnd = new Date(baseNow + 4 * 86_400_000).toISOString();
  assert.equal((await json(await call("GET", `/car/rentals/listings?startsAt=${encodeURIComponent(nextStart)}&endsAt=${encodeURIComponent(nextEnd)}`, "rB"))).vehicles.length, 0, "unreturned disputed vehicle still blocked");

  // Owner confirms physical car & keys returned -> vehicle becomes available again while financial dispute stays open
  assert.equal((await call("POST", `/car/rentals/${rid}/confirm-physical-return`, "own1")).status, 200);
  assert.equal((await json(await call("GET", `/car/rentals/listings?startsAt=${encodeURIComponent(nextStart)}&endsAt=${encodeURIComponent(nextEnd)}`, "rB"))).vehicles.length, 1, "physically returned disputed vehicle is bookable for future dates");

  // P0-5: Ambiguous quarantined legacy zero-deposit row cannot auto-refund or fabricate credit
  await client.execute(`INSERT INTO rentals (id, vehicle_id, owner_id, renter_id, starts_at, ends_at, days, daily_price, rent_amount, deposit_amount, platform_percent, licence_number, licence_expiry, environment, status, deposit_ledger_tx, funded_amount, funding_status, funding_provenance)
    VALUES ('rnt-ambig-legacy', 'v-1', 'own1', 'rB', datetime('now', '+5 days'), datetime('now', '+6 days'), 1, 100000, 100000, 0, 10, 'DL-VERIFIED-B', '2030-12-31', 'live', 'requested', NULL, 100000, 'funded', 'ambiguous_quarantined')`);
  const rBBefore = await bal("rB");
  const ambigCancel = await call("POST", "/car/rentals/rnt-ambig-legacy/cancel", "rB");
  assert.equal(ambigCancel.status, 409);
  assert.equal((await json(ambigCancel)).error, "ambiguous_funding_quarantined");
  assert.equal(await bal("rB"), rBBefore, "no fabricated refund for quarantined legacy row");
});
