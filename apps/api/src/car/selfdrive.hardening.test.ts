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
import { selfDriveRoutes, sweepRentalRequests, REQUIRED_INSPECTION_SLOTS } from "./selfdrive.js";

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

function makePngDataUrl(width: number, height: number, seed = 1): string {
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
  const idat = Buffer.from([0x78, 0x9c, 0x63, seed & 0xff, (seed >> 8) & 0xff, 0, 0, 0, 5, 0, 1]);
  return `data:image/png;base64,${Buffer.concat([sig, mk("IHDR", ihdr), mk("IDAT", idat), mk("IEND", Buffer.alloc(0))]).toString("base64")}`;
}

const VALID_PNG = makePngDataUrl(128, 128, 1);
const TINY_PNG = makePngDataUrl(1, 1, 0);
const DISTINCT_SLOTS_PHOTOS = (baseSeed = 10) =>
  REQUIRED_INSPECTION_SLOTS.map((slot, idx) => ({ slot, dataUrl: makePngDataUrl(128, 128, baseSeed + idx) }));

async function setupEnv() {
  process.env.JWT_SECRET = "selfdrive-hardening-test-secret";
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
    ["renterA", "customer", 1_000_000],
    ["renterB", "customer", 1_000_000],
    ["owner1", "customer", 0],
    ["admin1", "admin", 0],
  ] as const) {
    await client.execute({
      sql: "INSERT INTO users (id, phone, name, password_hash, role, wallet_balance, wallet_balance_sandbox) VALUES (?, ?, ?, 'h', ?, ?, ?)",
      args: [id, `+256700${id}`, id, role, bal, bal],
    });
  }
  await client.execute("UPDATE users SET admin_role = 'super_admin' WHERE id = 'admin1'");
  await client.execute("INSERT INTO personal_wallets (user_id) VALUES ('renterA'), ('renterB')");
  await client.execute(`INSERT INTO selfdrive_renter_kyc (user_id, nin, residential_address, national_id_key, residence_method, residence_bill_key, permit_number, permit_expiry, permit_photo_key, date_of_birth, review_expires_at, permit_verified, permit_verified_by, permit_verified_at, status)
    VALUES
      ('renterA', 'CM900000000001', 'Kampala', 'nid-a', 'bill', 'bill-a', 'DL-RENTER-A', '2030-12-31', 'perm-a', '1993-01-01', '2030-01-01', 1, 'admin1', datetime('now'), 'approved'),
      ('renterB', 'CM900000000002', 'Entebbe', 'nid-b', 'bill', 'bill-b', 'DL-RENTER-B', '2030-12-31', 'perm-b', '1992-01-01', '2030-01-01', 1, 'admin1', datetime('now'), 'approved')`);
  await client.execute("INSERT INTO car_partners (user_id, owner_status, driver_status) VALUES ('owner1', 'approved', 'none')");
  await client.execute("INSERT INTO vehicle_categories (id, kind, name, seats, rate_per_km, minimum_fare, active, sort) VALUES ('cat-sd', 'passenger', 'Saloon', 5, 2000, 8000, 1, 1)");
  await client.execute("INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, year, colour, status) VALUES ('veh-live-1', 'owner1', 'cat-sd', 'UBA 101A', 'Toyota', 'Corolla', 2021, 'Silver', 'approved')");
  await client.execute("INSERT INTO rental_listings (vehicle_id, environment, daily_price, deposit_amount, notes, active, hourly_enabled, half_day_enabled, full_day_enabled, pickup_area, insurance_expires_on, roadworthy_expires_on, insurance_verified, insurance_verified_by, insurance_verified_at, roadworthy_verified, roadworthy_verified_by, roadworthy_verified_at) VALUES ('veh-live-1', 'live', 120000, 50000, 'Live listing', 1, 1, 1, 1, 'Kampala', '2030-12-31', '2030-12-31', 1, 'admin1', datetime('now'), 1, 'admin1', datetime('now'))");

  await setPlatformEnvironment("live");
  await setCarSettings({
    enabled: true,
    onDemandEnabled: true,
    matchingMode: "customer_selects",
    shares: { owner: 60, driver: 30, platform: 10 },
    maxPickupKm: 10,
    withdrawalsEnabled: false,
    withdrawalMinAmount: 0,
    scheduled: { enabled: true, maxAdvanceHours: 72, minLeadMinutes: 30, openMinutes: 60, watchMinutes: 30, noSignalMinutes: 10, avgSpeedKmh: 25 },
    carpool: { enabled: true, maxSeatsPerBooking: 3, maxRepeatWeeks: 2, cutoffMinutes: 15, payWithinMinutes: 15, matchRadiusKm: 10 },
    selfDrive: {
      enabled: true,
      platformPercent: 10,
      maxDays: 7,
      minDeposit: 50000,
      approveWithinHours: 12,
      overtimeGraceHours: 3,
      inspectionsRequired: true,
      minRenterAge: 23,
      handoverEarlyMinutes: 120,
      handoverLateMinutes: 240,
      termsVersion: "2026-12-v1",
      twoPartyHandoverRequired: true,
    },
    vehiclePhotos: { max: 8, minRequired: 0 },
    kyc: { ownerIdRequired: false, driverIdRequired: false, driverLicenceRequired: false },
    deals: { enabled: true, shareEnabled: true, rentEnabled: true, minOwnerSharePercent: 40, maxOwnerSharePercent: 80, maxRentPerDay: 0 },
  });

  const app = new Hono().route("/v1", carRoutes).route("/v1", selfDriveRoutes).route("/v1", carAdminRoutes);
  const tokens = {
    renterA: await signToken({ sub: "renterA", role: "customer" }),
    renterB: await signToken({ sub: "renterB", role: "customer" }),
    owner1: await signToken({ sub: "owner1", role: "customer" }),
    admin1: await signToken({ sub: "admin1", role: "admin" }),
  };
  const call = (method: string, path: string, who: keyof typeof tokens, body?: unknown) =>
    app.request(`/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${tokens[who]}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const json = async (res: Response) => (await res.json()) as Record<string, any>;
  const bal = async (id: string, env: "live" | "sandbox" = "live") =>
    Number((await client.execute({ sql: `SELECT ${env === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance"} AS b FROM users WHERE id = ?`, args: [id] })).rows[0].b);
  const ownerBal = async (id: string, env: "live" | "sandbox" = "live") =>
    Number((await client.execute({ sql: "SELECT balance FROM provider_wallets WHERE provider_type='car' AND environment=? AND provider_id=?", args: [env, id] })).rows[0]?.balance ?? 0);

  return { client, r2, app, call, json, bal, ownerBal };
}

test("SD-01: debit failure leaves zero unfunded rental and unfunded rows never create money on cancel/decline/sweep", async () => {
  const { client, call, json, bal } = await setupEnv();
  const startsAt = new Date(Date.now() + 3600_000).toISOString();
  const endsAt = new Date(Date.now() + 3600_000 + 86_400_000).toISOString();

  const q01 = await json(await call("POST", "/car/rentals/quote", "renterA", { vehicleId: "veh-live-1", startsAt, endsAt, periodType: "full_day" }));
  await client.execute(`CREATE TRIGGER fail_sd01_debit BEFORE INSERT ON wallet_ledger
    WHEN NEW.user_id = 'renterA' AND NEW.amount < 0
    BEGIN SELECT RAISE(ABORT, 'synthetic debit failure'); END`);
  try {
    const res = await call("POST", "/car/rentals", "renterA", {
      vehicleId: "veh-live-1", startsAt, endsAt, licenceNumber: "DL-RENTER-A", licenceExpiry: "2030-01-01", periodType: "full_day",
      quoteId: q01.quoteId, expectedTotal: 170000, quoteVersion: q01.quoteVersion, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "sd01-debit-fail-1",
    });
    assert.equal(res.status, 500);
  } finally {
    await client.execute("DROP TRIGGER fail_sd01_debit");
  }

  assert.equal(await bal("renterA"), 1_000_000, "wallet untouched on debit failure");
  assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM rentals")).rows[0].n), 0, "no orphan unfunded rental created");

  // Even if a legacy/corrupted unfunded row exists with funded_amount=0 and deposit_ledger_tx=NULL, cancelling it MUST NOT credit money.
  await client.execute(`INSERT INTO rentals (id, vehicle_id, owner_id, renter_id, starts_at, ends_at, days, daily_price, rent_amount, deposit_amount, platform_percent, licence_number, licence_expiry, environment, status, deposit_ledger_tx, funded_amount, funding_status)
    VALUES ('rnt-corrupt-unfunded', 'veh-live-1', 'owner1', 'renterA', datetime('now', '+1 day'), datetime('now', '+2 days'), 1, 120000, 120000, 50000, 10, 'DL-RENTER-A', '2030-01-01', 'live', 'requested', NULL, 0, 'legacy')`);

  const approveUnfunded = await call("POST", "/car/rentals/rnt-corrupt-unfunded/decision", "owner1", { approve: true });
  assert.equal(approveUnfunded.status, 409, "cannot approve unfunded booking");

  const cancelRes = await call("POST", "/car/rentals/rnt-corrupt-unfunded/cancel", "renterA");
  assert.equal(cancelRes.status, 409, "quarantined legacy row blocked from fabricating refund");
  assert.equal((await json(cancelRes)).error, "ambiguous_funding_quarantined");
  assert.equal(await bal("renterA"), 1_000_000, "wallet did NOT gain phantom money");
});

test("SD-02: atomic settlement rolls back cleanly on fault, retry succeeds once, and Finance recovery repairs legacy half-settled rows", async () => {
  const { client, call, json, bal, ownerBal } = await setupEnv();
  const startsAt = new Date(Date.now() + 10 * 60_000).toISOString();
  const endsAt = new Date(Date.now() + 10 * 60_000 + 86_400_000).toISOString();

  const q02 = await json(await call("POST", "/car/rentals/quote", "renterA", { vehicleId: "veh-live-1", startsAt, endsAt, periodType: "full_day" }));
  const created = await json(await call("POST", "/car/rentals", "renterA", {
    vehicleId: "veh-live-1", startsAt, endsAt, licenceNumber: "DL-RENTER-A", licenceExpiry: "2030-01-01", periodType: "full_day",
    quoteId: q02.quoteId, expectedTotal: 170000, quoteVersion: q02.quoteVersion, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "sd02-atomic-1",
  }));
  const rid = created.id as string;
  assert.equal(await bal("renterA"), 830_000);
  assert.equal((await call("POST", `/car/rentals/${rid}/decision`, "owner1", { approve: true })).status, 200);

  // Full 7-slot pickup + renter ack + PIN
  const pickupInsp = await json(await call("POST", `/car/rentals/${rid}/inspections`, "owner1", {
    phase: "pickup", odometerKm: 10000, fuelLevelPercent: 100,
    photos: DISTINCT_SLOTS_PHOTOS(10),
  }));
  const { handoverPin } = await json(await call("POST", `/car/rentals/${rid}/inspections/${pickupInsp.inspectionId}/acknowledge`, "renterA", {}));
  assert.equal((await call("POST", `/car/rentals/${rid}/handover`, "owner1", { handoverPin })).status, 200);

  // Full 7-slot return + renter ack + PIN
  const retInsp = await json(await call("POST", `/car/rentals/${rid}/inspections`, "owner1", {
    phase: "return", odometerKm: 10120, fuelLevelPercent: 100,
    photos: DISTINCT_SLOTS_PHOTOS(10),
  }));
  const { returnPin } = await json(await call("POST", `/car/rentals/${rid}/inspections/${retInsp.inspectionId}/acknowledge`, "renterA", {}));

  // Inject failure on renter deposit refund credit
  await client.execute(`CREATE TRIGGER fail_sd02_refund BEFORE INSERT ON wallet_ledger
    WHEN NEW.user_id = 'renterA' AND NEW.note = 'Self-drive deposit returned'
    BEGIN SELECT RAISE(ABORT, 'synthetic refund failure'); END`);
  try {
    const failed = await call("POST", `/car/rentals/${rid}/return`, "owner1", { returnPin });
    assert.equal(failed.status, 500);
  } finally {
    await client.execute("DROP TRIGGER fail_sd02_refund");
  }

  // Atomic rollback: owner was NOT paid, renter NOT refunded, rental stays active
  assert.equal(await ownerBal("owner1"), 0, "owner payout rolled back with failed renter refund");
  assert.equal(await bal("renterA"), 830_000, "renter balance unchanged");
  assert.equal((await client.execute({ sql: "SELECT status FROM rentals WHERE id = ?", args: [rid] })).rows[0].status, "active");

  // Retry after storage recovery succeeds 200 and posts both legs exactly once
  const recovered = await call("POST", `/car/rentals/${rid}/return`, "owner1", { returnPin });
  assert.equal(recovered.status, 200);
  assert.equal(await ownerBal("owner1"), 108_000);
  assert.equal(await bal("renterA"), 880_000);
  assert.equal((await call("POST", `/car/rentals/${rid}/return`, "owner1", { returnPin })).status, 409, "cannot settle twice");

  // Simulate a legacy half-settled row with verified ledger hold debit (completed, settled_at NULL, owner already paid in provider_wallet_ledger, renter refund missing)
  await client.execute(`INSERT INTO rentals (id, vehicle_id, owner_id, renter_id, starts_at, ends_at, days, daily_price, rent_amount, deposit_amount, platform_percent, licence_number, licence_expiry, environment, status, owner_amount, platform_amount, refund_amount, deposit_status, deposit_ledger_tx, settled_at, funded_amount, funding_status, funding_provenance)
    VALUES ('rnt-legacy-half', 'veh-live-1', 'owner1', 'renterB', datetime('now', '-2 days'), datetime('now', '-1 day'), 1, 120000, 120000, 50000, 10, 'DL-RENTER-B', '2030-01-01', 'live', 'completed', 108000, 12000, 50000, 'held', 'ltx-legacy-hold-1', NULL, 170000, 'funded', 'verified_ledger')`);
  await client.execute(`INSERT INTO wallet_ledger (id, user_id, amount, balance_after, type, note, environment, idempotency_key)
    VALUES ('wl-legacy-half-hold', 'renterB', -170000, 830000, 'order_payment', 'Self-drive rental hold', 'live', 'car-rental-hold:rnt-legacy-half')`);
  await client.execute(`INSERT INTO provider_wallet_ledger (id, provider_type, provider_id, environment, kind, amount, balance_after, reference_type, reference_id, idempotency_key, note)
    VALUES ('pwl-legacy-1', 'car', 'owner1', 'live', 'earning', 108000, 216000, 'rental', 'rnt-legacy-half', 'car-rental-owner-payout:rnt-legacy-half', 'legacy partial')`);

  const renterBBefore = await bal("renterB");
  const ownerBeforeRec = await ownerBal("owner1");
  const recRes = await call("POST", "/admin/car/rentals/rnt-legacy-half/recover-settlement", "admin1");
  assert.equal(recRes.status, 200);
  const recBody = await json(recRes);
  assert.equal(recBody.recovered, true);
  assert.ok(recBody.legsPosted.includes("renter_deposit_refund"), "posted missing renter refund leg");
  assert.ok(!recBody.legsPosted.includes("owner_payout"), "did NOT double-pay owner");
  assert.equal(await bal("renterB"), renterBBefore + 50_000, "renter received stranded deposit");
  assert.equal(await ownerBal("owner1"), ownerBeforeRec, "owner balance not double-credited");

  // Second recovery call is a safe idempotent no-op
  const recAgain = await json(await call("POST", "/admin/car/rentals/rnt-legacy-half/recover-settlement", "admin1"));
  assert.equal(recAgain.recovered, false);
  assert.equal(recAgain.alreadySettled, true);
});

test("SD-03: rejects early handover, pre-handover return photos, 1x1 PNGs, incomplete slots, and unilateral handover/return", async () => {
  const { client, call, json } = await setupEnv();
  const startsAt = new Date(Date.now() + 3 * 86_400_000).toISOString(); // 3 days ahead
  const endsAt = new Date(Date.now() + 4 * 86_400_000).toISOString();

  const q03 = await json(await call("POST", "/car/rentals/quote", "renterA", { vehicleId: "veh-live-1", startsAt, endsAt, periodType: "full_day" }));
  const created = await json(await call("POST", "/car/rentals", "renterA", {
    vehicleId: "veh-live-1", startsAt, endsAt, licenceNumber: "DL-RENTER-A", licenceExpiry: "2030-01-01", periodType: "full_day",
    quoteId: q03.quoteId, expectedTotal: 170000, quoteVersion: q03.quoteVersion, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "sd03-custody-1",
  }));
  const rid = created.id as string;
  assert.equal((await call("POST", `/car/rentals/${rid}/decision`, "owner1", { approve: true })).status, 200);

  // Return inspection before handover MUST be rejected (409)
  const earlyReturnInsp = await call("POST", `/car/rentals/${rid}/inspections`, "owner1", {
    phase: "return", photos: [{ slot: "front", dataUrl: VALID_PNG }],
  });
  assert.equal(earlyReturnInsp.status, 409, "cannot record return inspection before handover");

  // 1x1 PNG MUST be rejected (400)
  const tinyRes = await call("POST", `/car/rentals/${rid}/inspections`, "owner1", {
    phase: "pickup", photos: [{ slot: "damage_extra", dataUrl: TINY_PNG }],
  });
  assert.equal(tinyRes.status, 400, "1x1 PNG rejected");

  // Single valid photo (missing 7 required slots) -> handover rejected
  const partialRes = await call("POST", `/car/rentals/${rid}/inspections`, "owner1", {
    phase: "pickup", photos: [{ slot: "damage_extra", dataUrl: VALID_PNG }],
  });
  assert.equal(partialRes.status, 200);

  // Early handover 3 days ahead -> 409 outside_handover_window
  const earlyHo = await call("POST", `/car/rentals/${rid}/handover`, "owner1");
  assert.equal(earlyHo.status, 409);
  assert.equal((await json(earlyHo)).error, "outside_handover_window");

  // Bring inside handover window -> still rejected for missing 7 required slots
  await client.execute({ sql: "UPDATE rentals SET starts_at = datetime('now', '+10 minutes'), scheduled_starts_at = datetime('now', '+10 minutes') WHERE id = ?", args: [rid] });
  const missingSlots = await call("POST", `/car/rentals/${rid}/handover`, "owner1");
  assert.equal(missingSlots.status, 409);
  assert.equal((await json(missingSlots)).error, "inspection_required");

  // Upload all 7 required slots -> still rejected until renter acknowledges and provides PIN
  const fullPickup = await json(await call("POST", `/car/rentals/${rid}/inspections`, "owner1", {
    phase: "pickup", odometerKm: 20000, fuelLevelPercent: 80, photos: DISTINCT_SLOTS_PHOTOS(30),
  }));
  const noAck = await call("POST", `/car/rentals/${rid}/handover`, "owner1");
  assert.equal(noAck.status, 409);
  assert.equal((await json(noAck)).error, "renter_acknowledgment_required");

  const { handoverPin } = await json(await call("POST", `/car/rentals/${rid}/inspections/${fullPickup.inspectionId}/acknowledge`, "renterA", {}));
  const wrongPin = await call("POST", `/car/rentals/${rid}/handover`, "owner1", { handoverPin: "000000" });
  assert.equal(wrongPin.status, 409);
  assert.equal((await json(wrongPin)).error, "invalid_handover_pin");

  assert.equal((await call("POST", `/car/rentals/${rid}/handover`, "owner1", { handoverPin })).status, 200);

  // Unilateral return without renter acknowledgment/PIN rejected; escalating as disputed works
  const fullRet = await json(await call("POST", `/car/rentals/${rid}/inspections`, "owner1", {
    phase: "return", odometerKm: 20150, fuelLevelPercent: 75, photos: DISTINCT_SLOTS_PHOTOS(40),
  }));
  const unilateralRet = await call("POST", `/car/rentals/${rid}/return`, "owner1", {});
  assert.equal(unilateralRet.status, 409);
  assert.equal((await json(unilateralRet)).error, "renter_return_acknowledgment_required");

  // Renter can report an incident & escalate dispute response
  assert.equal((await call("POST", `/car/rentals/${rid}/incident`, "renterA", { type: "breakdown", notes: "Flat tyre near Entebbe" })).status, 201);
  const disputed = await call("POST", `/car/rentals/${rid}/return`, "owner1", { damageClaim: 20000 });
  assert.equal(disputed.status, 200);
  assert.equal((await json(disputed)).status, "disputed");
  assert.equal((await call("POST", `/car/rentals/${rid}/dispute-response`, "renterA", { note: "Pre-existing scratch shown on pickup photo" })).status, 200);
  assert.ok(fullRet.inspectionId);
});

test("SD-04: sandbox listing does not overwrite live listing and private inspections/photos never cross worlds", async () => {
  const { client, call, json } = await setupEnv();
  const startsAt = new Date(Date.now() + 10 * 60_000).toISOString();
  const endsAt = new Date(Date.now() + 10 * 60_000 + 86_400_000).toISOString();

  const q04 = await json(await call("POST", "/car/rentals/quote", "renterA", { vehicleId: "veh-live-1", startsAt, endsAt, periodType: "full_day" }));
  const created = await json(await call("POST", "/car/rentals", "renterA", {
    vehicleId: "veh-live-1", startsAt, endsAt, licenceNumber: "DL-RENTER-A", licenceExpiry: "2030-01-01", periodType: "full_day",
    quoteId: q04.quoteId, expectedTotal: q04.total, quoteVersion: q04.quoteVersion, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "sd04-env-1",
  }));
  const rid = created.id as string;
  assert.equal((await call("POST", `/car/rentals/${rid}/decision`, "owner1", { approve: true })).status, 200);
  const insp = await json(await call("POST", `/car/rentals/${rid}/inspections`, "owner1", {
    phase: "pickup", photos: [{ slot: "front", dataUrl: VALID_PNG }],
  }));
  const photoId = insp.photos[0].id as string;

  // Switch platform to sandbox
  await setPlatformEnvironment("sandbox");

  // Cross-world reads MUST fail 404
  assert.equal((await call("GET", `/car/rentals/${rid}/inspections`, "owner1")).status, 404);
  assert.equal((await call("GET", `/car/rentals/inspections/photos/${photoId}`, "owner1")).status, 404);
  assert.equal((await call("POST", `/car/rentals/${rid}/demo-return`, "renterA")).status, 404);

  // Admin default list in sandbox excludes live rental
  const adminSbx = await json(await call("GET", "/admin/car/rentals", "admin1"));
  assert.equal(adminSbx.rentals.some((r: { id: string }) => r.id === rid), false, "live rental hidden in sandbox admin view");
  const adminLive = await json(await call("GET", "/admin/car/rentals?environment=live", "admin1"));
  assert.equal(adminLive.rentals.some((r: { id: string; environment: string }) => r.id === rid && r.environment === "live"), true);

  // Sandbox owner PUT for same physical vehicle creates a separate sandbox listing without touching live
  const sbxPut = await call("PUT", "/car/rentals/listings/veh-live-1", "owner1", {
    dailyPrice: 55000, depositAmount: 50000, active: true, notes: "Sandbox test price",
  });
  assert.equal(sbxPut.status, 200);

  // Switch back to live: live listing is still intact at 120,000!
  await setPlatformEnvironment("live");
  const liveRow = (await client.execute("SELECT daily_price, environment FROM rental_listings WHERE vehicle_id = 'veh-live-1' AND environment = 'live'")).rows[0];
  assert.equal(Number(liveRow.daily_price), 120000, "live listing price untouched by sandbox edit");
  assert.equal((await call("GET", `/car/rentals/inspections/photos/${photoId}`, "owner1")).status, 200, "live photo accessible in live world");
});

test("SD-05: overdue active custody blocks new bookings and revoked KYC/owner/vehicle blocks approve & handover", async () => {
  const { client, call, json } = await setupEnv();
  const startsAt = new Date(Date.now() + 10 * 60_000).toISOString();
  const endsAt = new Date(Date.now() + 10 * 60_000 + 86_400_000).toISOString();

  const q05a = await json(await call("POST", "/car/rentals/quote", "renterA", { vehicleId: "veh-live-1", startsAt, endsAt, periodType: "full_day" }));
  const r1 = await json(await call("POST", "/car/rentals", "renterA", {
    vehicleId: "veh-live-1", startsAt, endsAt, licenceNumber: "DL-RENTER-A", licenceExpiry: "2030-01-01", periodType: "full_day",
    quoteId: q05a.quoteId, expectedTotal: q05a.total, quoteVersion: q05a.quoteVersion, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "sd05-rental-1",
  }));
  assert.equal((await call("POST", `/car/rentals/${r1.id}/decision`, "owner1", { approve: true })).status, 200);
  const p1 = await json(await call("POST", `/car/rentals/${r1.id}/inspections`, "owner1", {
    phase: "pickup", odometerKm: 30000, fuelLevelPercent: 85, photos: DISTINCT_SLOTS_PHOTOS(30),
  }));
  const { handoverPin } = await json(await call("POST", `/car/rentals/${r1.id}/inspections/${p1.inspectionId}/acknowledge`, "renterA", {}));
  assert.equal((await call("POST", `/car/rentals/${r1.id}/handover`, "owner1", { handoverPin })).status, 200);

  // Advance rental into overdue state (ends_at in the past, still active/unreturned)
  await client.execute({ sql: "UPDATE rentals SET starts_at = datetime('now', '-3 days'), ends_at = datetime('now', '-1 day') WHERE id = ?", args: [r1.id] });

  // Future booking by renterB MUST be blocked because car is still in active physical custody!
  const futureStart = new Date(Date.now() + 86_400_000).toISOString();
  const futureEnd = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const listings = await json(await call("GET", `/car/rentals/listings?startsAt=${encodeURIComponent(futureStart)}&endsAt=${encodeURIComponent(futureEnd)}`, "renterB"));
  assert.equal(listings.vehicles.length, 0, "unreturned overdue car hidden from discovery");
  const q05b = await json(await call("POST", "/car/rentals/quote", "renterB", { vehicleId: "veh-live-1", startsAt: futureStart, endsAt: futureEnd, periodType: "full_day" }));
  const blockedBooking = await call("POST", "/car/rentals", "renterB", {
    vehicleId: "veh-live-1", startsAt: futureStart, endsAt: futureEnd, licenceNumber: "DL-RENTER-B", licenceExpiry: "2030-01-01", periodType: "full_day",
    quoteId: q05b.quoteId, expectedTotal: q05b.total, quoteVersion: q05b.quoteVersion, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "sd05-blocked-b",
  });
  assert.equal(blockedBooking.status, 409, "cannot book unreturned overdue car");

  // Complete r1, then test revocation after funding
  await client.execute({ sql: "UPDATE rentals SET status = 'completed', settled_at = datetime('now') WHERE id = ?", args: [r1.id] });
  const r2 = await json(await call("POST", "/car/rentals", "renterB", {
    vehicleId: "veh-live-1", startsAt: futureStart, endsAt: futureEnd, licenceNumber: "DL-RENTER-B", licenceExpiry: "2030-01-01", periodType: "full_day",
    quoteId: q05b.quoteId, expectedTotal: q05b.total, quoteVersion: q05b.quoteVersion, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "sd05-rental-2",
  }));

  // Revoke renterB KYC & suspend vehicle -> owner approve MUST fail 409, while cancel refunds cleanly
  await client.execute("UPDATE selfdrive_renter_kyc SET status = 'rejected' WHERE user_id = 'renterB'");
  assert.equal((await call("POST", `/car/rentals/${r2.id}/decision`, "owner1", { approve: true })).status, 409);
  await client.execute("UPDATE selfdrive_renter_kyc SET status = 'approved' WHERE user_id = 'renterB'");
  assert.equal((await call("POST", "/admin/car/vehicles/veh-live-1/decision", "admin1", { status: "suspended" })).status, 200);
  assert.equal((await call("POST", `/car/rentals/${r2.id}/decision`, "owner1", { approve: true })).status, 409);
  assert.equal((await call("POST", `/car/rentals/${r2.id}/cancel`, "renterB")).status, 200, "cancel & refund still allowed after suspension");
});

test("SD-06: quote price change blocks debit (409), day-boundary jitter normalized, explicit consent enforced, idempotency prevents duplicate booking, kill-switch preserves safe closure", async () => {
  const { call, json, bal } = await setupEnv();
  const baseNow = Date.now();
  // Deliberate +5ms jitter over 24h (reproducing the exact SD-06 failure mode!) must still normalize to 1 day (UGX 200,000), never 2 days (UGX 350,000).
  const startsAt = new Date(baseNow + 3600_000).toISOString();
  const endsAt = new Date(baseNow + 3600_000 + 86_400_000 + 5).toISOString();

  const listed = await json(await call("GET", `/car/rentals/listings?startsAt=${encodeURIComponent(startsAt)}&endsAt=${encodeURIComponent(endsAt)}`, "renterA"));
  const oldQuoteVersion = listed.vehicles[0].quoteVersion as string;
  assert.ok(oldQuoteVersion);

  // Owner raises daily price from 120,000 to 150,000
  assert.equal((await call("PUT", "/car/rentals/listings/veh-live-1", "owner1", { dailyPrice: 150000, depositAmount: 50000, active: true })).status, 200);

  // Explicit false consent rejected
  assert.equal((await call("POST", "/car/rentals", "renterA", {
    vehicleId: "veh-live-1", startsAt, endsAt, licenceNumber: "DL600700", licenceExpiry: "2030-01-01", periodType: "full_day",
    termsAccepted: false,
  })).status, 400);

  // Stale expectedTotal / quoteVersion -> 409 quote_changed with ZERO debit
  const stale = await call("POST", "/car/rentals", "renterA", {
    vehicleId: "veh-live-1", startsAt, endsAt, licenceNumber: "DL-RENTER-A", licenceExpiry: "2030-01-01", periodType: "full_day",
    expectedTotal: 170000, quoteVersion: oldQuoteVersion, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: "sd06-stale-1",
  });
  assert.equal(stale.status, 409);
  const staleBody = await json(stale);
  assert.equal(staleBody.error, "quote_changed");
  assert.equal(staleBody.quote.total, 200000);
  assert.equal(await bal("renterA"), 1_000_000, "zero debit on stale quote");

  // Re-submit with new quote and stable idempotency key
  const reqKey = "sd-idem-key-12345678";
  const payload = {
    vehicleId: "veh-live-1", startsAt, endsAt, licenceNumber: "DL-RENTER-A", licenceExpiry: "2030-01-01", periodType: "full_day" as const,
    expectedTotal: 200000, quoteVersion: staleBody.quote.quoteVersion, termsAccepted: true, termsVersion: "2026-12-v1", ageConfirmed: true, requestIdempotencyKey: reqKey,
  };
  const first = await call("POST", "/car/rentals", "renterA", payload);
  assert.equal(first.status, 201);
  const firstId = (await json(first)).id as string;
  assert.equal(await bal("renterA"), 800_000);

  // Exact replay returns 200 with same id and ZERO second debit
  const replay = await call("POST", "/car/rentals", "renterA", payload);
  assert.equal(replay.status, 200);
  assert.equal((await json(replay)).id, firstId);
  assert.equal(await bal("renterA"), 800_000);

  // Modified payload with same key conflicts 409
  const conflict = await call("POST", "/car/rentals", "renterA", { ...payload, licenceNumber: "DL999999" });
  assert.equal(conflict.status, 409);
  assert.equal((await json(conflict)).error, "idempotency_conflict");

  // Kill-switch: disabling Car / Self-drive blocks new intake (403) but allows safe cancel/refund (200)
  await setCarSettings({
    enabled: false, onDemandEnabled: false, matchingMode: "customer_selects", shares: { owner: 60, driver: 30, platform: 10 }, maxPickupKm: 10,
    withdrawalsEnabled: false, withdrawalMinAmount: 0,
    scheduled: { enabled: false, maxAdvanceHours: 72, minLeadMinutes: 30, openMinutes: 60, watchMinutes: 30, noSignalMinutes: 10, avgSpeedKmh: 25 },
    carpool: { enabled: false, maxSeatsPerBooking: 3, maxRepeatWeeks: 2, cutoffMinutes: 15, payWithinMinutes: 15, matchRadiusKm: 10 },
    selfDrive: { enabled: false, platformPercent: null, maxDays: 7, minDeposit: 50000, approveWithinHours: 12, overtimeGraceHours: 3, inspectionsRequired: true },
    vehiclePhotos: { max: 8, minRequired: 0 }, kyc: { ownerIdRequired: false, driverIdRequired: false, driverLicenceRequired: false },
    deals: { enabled: false, shareEnabled: true, rentEnabled: true, minOwnerSharePercent: 40, maxOwnerSharePercent: 80, maxRentPerDay: 0 },
  });
  assert.equal((await call("POST", "/car/rentals", "renterB", payload)).status, 403, "new booking blocked when disabled");
  assert.equal((await call("POST", `/car/rentals/${firstId}/cancel`, "renterA")).status, 200, "existing booking still safely cancellable");
  assert.equal(await bal("renterA"), 1_000_000, "full refund completed while disabled");
  assert.equal(await sweepRentalRequests(), 0);
});

test("Migration 0351 parity on populated pre-migration database preserves all rows and backfills safely", async () => {
  const client = createClient({ url: "file::memory:" });
  const migrations = existsSync(join(process.cwd(), "src/db/migrations"))
    ? join(process.cwd(), "src/db/migrations")
    : join(process.cwd(), "apps/api/src/db/migrations");
  const files = readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort();
  const preFiles = files.filter((f) => f < "0351_");
  const m0351 = "0351_selfdrive_hardening.sql";

  for (const file of preFiles) {
    for (const sql of splitSqlStatements(readFileSync(join(migrations, file), "utf8"))) await client.execute(sql);
  }

  // Seed populated pre-migration live listing & rentals (one funded, one anomalous unfunded)
  await client.execute("INSERT INTO users (id, phone, name, password_hash, role) VALUES ('o1', '+1', 'O1', 'h', 'customer'), ('r1', '+2', 'R1', 'h', 'customer')");
  await client.execute("INSERT INTO vehicle_categories (id, kind, name, seats, rate_per_km, minimum_fare, active, sort) VALUES ('c1', 'passenger', 'Cat', 4, 1000, 5000, 1, 1)");
  await client.execute("INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, status) VALUES ('v1', 'o1', 'c1', 'UAA 999Z', 'Toyota', 'Wish', 'approved')");
  await client.execute("INSERT INTO rental_listings (vehicle_id, daily_price, deposit_amount, notes, active, hourly_enabled, half_day_enabled, full_day_enabled, environment) VALUES ('v1', 110000, 50000, 'Existing live', 1, 1, 1, 1, 'live')");
  await client.execute("INSERT INTO rentals (id, vehicle_id, owner_id, renter_id, starts_at, ends_at, days, daily_price, rent_amount, deposit_amount, platform_percent, licence_number, licence_expiry, environment, status, deposit_ledger_tx) VALUES ('r-funded', 'v1', 'o1', 'r1', '2026-12-20 09:00:00', '2026-12-21 09:00:00', 1, 110000, 110000, 50000, 10, 'DL1', '2030-01-01', 'live', 'approved', 'ltx-123')");
  await client.execute("INSERT INTO rentals (id, vehicle_id, owner_id, renter_id, starts_at, ends_at, days, daily_price, rent_amount, deposit_amount, platform_percent, licence_number, licence_expiry, environment, status, deposit_ledger_tx) VALUES ('r-unfunded', 'v1', 'o1', 'r1', '2026-12-22 09:00:00', '2026-12-23 09:00:00', 1, 110000, 110000, 50000, 10, 'DL2', '2030-01-01', 'live', 'requested', NULL)");

  // Apply 0351 on populated database
  for (const sql of splitSqlStatements(readFileSync(join(migrations, m0351), "utf8"))) await client.execute(sql);

  const listings = (await client.execute("SELECT * FROM rental_listings WHERE vehicle_id = 'v1'")).rows;
  assert.equal(listings.length, 1);
  assert.equal(Number(listings[0].daily_price), 110000);
  assert.equal(listings[0].environment, "live");

  // Composite PK now allows a separate sandbox listing for v1
  await client.execute("INSERT INTO rental_listings (vehicle_id, environment, daily_price, deposit_amount, active) VALUES ('v1', 'sandbox', 70000, 50000, 1)");
  assert.equal((await client.execute("SELECT COUNT(*) AS n FROM rental_listings WHERE vehicle_id = 'v1'")).rows[0].n, 2);

  const fundedRow = (await client.execute("SELECT funded_amount, funding_status, scheduled_starts_at FROM rentals WHERE id = 'r-funded'")).rows[0];
  assert.equal(Number(fundedRow.funded_amount), 160000);
  assert.equal(fundedRow.funding_status, "funded");
  assert.equal(fundedRow.scheduled_starts_at, "2026-12-20 09:00:00");

  const unfundedRow = (await client.execute("SELECT funded_amount, funding_status FROM rentals WHERE id = 'r-unfunded'")).rows[0];
  assert.equal(Number(unfundedRow.funded_amount), 0, "anomalous unfunded historical row is NOT auto-credited");
  assert.equal(unfundedRow.funding_status, "legacy");
});
